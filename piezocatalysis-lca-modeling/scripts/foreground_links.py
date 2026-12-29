#!/usr/bin/env python3
"""Read selected foreground exchange connections from an existing openLCA IPC server."""
import argparse
from collections import Counter
import csv
import hashlib
import json
import math
import re
import sys
from pathlib import Path

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_and_scale_inventory import csv_rows, unit_factor
from mapping_coverage import (
    consumer_exchange, ident, link_ref_id, process_links_by_exchange, read_entity,
    reference_exchange, review_exchange_link,
)
from openlca_ipc import Client, IPCError, valid_uuid


def fixed_amount(exchange):
    """Only use explicit, deterministic exchanges. Never evaluate model formulas here."""
    value = exchange.get('amount')
    if (type(value) in (int, float) and math.isfinite(value) and value >= 0
            and not exchange.get('amountFormula') and not exchange.get('isAvoidedProduct')):
        return value


def reference(process):
    if not process or process.get('allocationFactors'):
        return
    ref = reference_exchange(process)
    if ref is not None and ref.get('isInput') is False and fixed_amount(ref):
        return ref


def model_amounts(system, process, bindings, indexed_links):
    """Snapshot a single treatment reference and its optional direct preparation process.

    Scale by the system's own demand, never by the CSV target or its batch factor.
    Multiple paths, loops and unbound or parameterized quantities stay unchecked.
    """
    root = link_ref_id(system.get('refProcess'), 'Process')
    if not root or not any(uid == root for uid, *_ in bindings):
        return
    ref = reference(process(root))
    selected = system.get('refExchange')
    if ref is None or not isinstance(selected, dict):
        return
    # Boolean IDs compare equal to integer 0/1 but cannot identify an exchange.
    if type(selected.get('internalId')) is not int or type(ref.get('internalId')) is not int:
        return
    unit = system.get('targetUnit') or {}
    prop = ident(system.get('targetFlowProperty'))
    demand = system.get('targetAmount')
    providers = Counter(link.provider_id for links in indexed_links.values() for link in links)
    if (root in providers or not ident(unit) or not isinstance(unit.get('name'), str) or not unit['name']
            or ident(unit) != ident(ref.get('unit')) or not prop or prop != ident(ref.get('flowProperty'))
            or not ident(selected.get('flow')) or ident(selected['flow']) != ident(ref.get('flow'))
            or selected['internalId'] != ref['internalId']
            or type(demand) not in (float, int) or not math.isfinite(demand) or demand <= 0):
        return
    scales = {root: demand / ref['amount']}
    if not math.isfinite(scales[root]) or scales[root] <= 0:
        return
    for uid, exchange, pid, row, check in bindings:
        if (uid != root or row['exchange_key'] != 'internal:dry-catalyst'
                or providers[pid] != 1 or check['status'] != 'linked'
                or exchange.get('isInput') is not True):
            continue
        output = reference(process(pid))
        amount = fixed_amount(exchange)
        if output and amount is not None:
            factor = unit_factor(exchange['unit']['name'], output['unit']['name'])
            batches = scales[root] * amount * factor / output['amount']
            if math.isfinite(batches) and (batches > 0 or amount == 0):
                scales[pid] = batches
    for uid, exchange, _, row, check in bindings:
        amount = fixed_amount(exchange)
        if uid not in scales or amount is None or check['status'] not in ('linked', 'not_linked'):
            continue
        factor = unit_factor(exchange['unit']['name'], row['target_unit'])
        modeled = amount * scales[uid] * factor
        if math.isfinite(modeled) and (modeled > 0 or amount == 0 or scales[uid] == 0):
            check.update(model_amount=modeled, model_unit=row['target_unit'])
    return {'amount': demand, 'unit': unit['name'], 'unit_uuid': ident(unit), 'property_uuid': prop}


def inspect(client, system_id, rows):
    system = read_entity(client, 'ProductSystem', system_id)
    if not system or not isinstance(system.get('processes'), list) or not isinstance(system.get('processLinks'), list):
        raise ValueError('product system or its link records unavailable')
    members = set()
    for ref in system['processes']:
        uid = link_ref_id(ref, 'Process')
        if uid is not None:
            if uid in members:
                raise ValueError('duplicate process identifier in product system: ' + uid)
            members.add(uid)
    indexed_links = process_links_by_exchange(system)
    inspected = {}

    def process(uid):
        if uid not in inspected:
            inspected[uid] = read_entity(client, 'Process', uid)
        return inspected[uid]

    seen, assigned, checks = set(), set(), []
    bindings = []
    hashes = {row['foreground_sha256'] for row in rows}
    if len(hashes) != 1 or not re.fullmatch(r'[a-f0-9]{64}', next(iter(hashes))):
        raise ValueError('one verified foreground SHA-256 required')
    for row in rows:
        key = row['exchange_key']
        if not key or key in seen:
            raise ValueError('empty or duplicate exchange_key')
        seen.add(key)
        check = {'exchange_key': key, 'status': 'not_checked', 'selected_provider': None,
                 'actual_providers': [], 'waste_output': False}
        checks.append(check)
        raw_id = row.get('exchange_internal_id')
        # Check before the missing-value test and int() so False and fractions cannot alias IDs.
        if raw_id is not None and type(raw_id) not in (int, str):
            raise ValueError(f'{key}: exchange_internal_id must be an integer or integer text')
        if raw_id in (None, '') or not row.get('consumer_uuid') or not row.get('provider_uuid'):
            continue
        consumer_id, provider_id = (valid_uuid(row[k]) for k in ('consumer_uuid', 'provider_uuid'))
        eid = int(raw_id)
        pair = (consumer_id, eid)
        if pair in assigned:
            raise ValueError('multiple mapping rows refer to the same consuming exchange')
        assigned.add(pair)
        provider = process(provider_id)
        check['selected_provider'] = (provider or {}).get('name') or provider_id
        consumer = process(consumer_id) if consumer_id in members else None
        check['status'] = 'requires_review'
        if indexed_links is None:
            continue
        e, error = consumer_exchange(consumer or {}, eid)
        if error:
            continue
        links = indexed_links.get(pair, [])
        check['actual_providers'] = [link.label for link in links]
        ref = reference_exchange(provider or {})
        if ref is None or e.get('isQuantitativeReference') or row['direction'] not in ('input', 'output'):
            continue
        if not isinstance(e.get('flow'), dict):
            continue
        check['waste_output'] = e['flow'].get('flowType') == 'WASTE_FLOW' and e.get('isInput') is False
        if not isinstance(e.get('unit'), dict):
            continue
        unit = e['unit'].get('name')
        ref_unit = (ref.get('unit') or {}).get('name')
        if not isinstance(unit, str) or not isinstance(ref_unit, str):
            continue
        try:
            unit_factor(row['target_unit'], unit)
            unit_factor(unit, ref_unit)
        except ValueError:
            continue
        flow_id = link_ref_id(ref.get('flow'), 'Flow')
        if not flow_id or not ident(ref.get('flowProperty')) or ref.get('isInput') is not (row['direction'] == 'output'):
            continue
        request = {'exchange_internal_id': eid, 'flow_uuid': flow_id,
                   'is_input': row['direction'] == 'input', 'flow_property_uuid': ident(ref['flowProperty'])}
        status = review_exchange_link(request, e, links, provider_id)['status']
        if status == 'not_linked':
            check['status'] = 'not_linked'
        elif status == 'linked_to_selected_provider' and provider_id in members:
            check['status'] = 'linked'
        bindings.append((consumer_id, e, provider_id, row, check))
    report = {'schema_version': 'piezolca.foreground-links/1', 'foreground_sha256': hashes.pop(),
              'system_uuid': system_id, 'system_name': system.get('name') or system_id, 'exchanges': checks}
    model = model_amounts(system, process, bindings, indexed_links) if indexed_links is not None else None
    if model:
        report['model_reference'] = model
    # Include the system links and the entities used to assess the selected exchanges.
    # UUIDs alone survive edits. Do not export raw database entities.
    snapshot = [system, inspected]
    report['model_snapshot_sha256'] = hashlib.sha256(json.dumps(
        snapshot, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    return report


def mapping_rows(path, *, raw=None):
    # Keep the workbench's exchange keys and foreground digest verbatim.
    return csv_rows(path, {'exchange_key', 'foreground_sha256'}, raw=raw, strip_values=False)


def encode_report(report):
    return json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False).encode('utf-8')


def report_bytes(client, system_id, rows):
    return encode_report(inspect(client, system_id, rows))


def calculate_with_mapping(client, args, calculate):
    """Re-read the same selection before and after calculation, without trusting a supplied report."""
    try:
        rows = mapping_rows(args.foreground_mapping)
        before = report_bytes(client, args.system_id, rows)
        result = calculate(client, args)
        if before != report_bytes(client, args.system_id, rows):
            raise ValueError('foreground model changed during calculation; check links and recalculate')
    except (KeyError, csv.Error, argparse.ArgumentTypeError, IPCError) as exc:
        raise ValueError(f'foreground check failed: {exc}') from exc
    result['foreground_links_sha256'] = hashlib.sha256(before).hexdigest()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mapping', type=Path, required=True)
    parser.add_argument('--system-id', type=valid_uuid, required=True)
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--output', type=Path, required=True, help='new JSON report')
    args = parser.parse_args()
    try:
        rows = mapping_rows(args.mapping)
        report = report_bytes(Client(args.port, timeout=120), args.system_id, rows)
        with args.output.open('xb') as f:
            f.write(report)
        return 0
    except (OSError, ValueError, KeyError, csv.Error, argparse.ArgumentTypeError, IPCError) as exc:
        print('ERROR:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
