#!/usr/bin/env python3
"""Read selected foreground exchange connections from an existing openLCA IPC server."""
import argparse
import csv
import json
import math
import re
import sys
from functools import lru_cache
from pathlib import Path

from audit_and_scale_inventory import csv_rows, unit_factor
from mapping_coverage import ident, read_entity, review_link
from openlca_readonly import Client, IPCError, valid_uuid


def fixed_amount(exchange):
    """Only use explicit, deterministic exchanges. Never evaluate model formulas here."""
    value = exchange.get('amount')
    if (type(value) in (int, float) and math.isfinite(value) and value >= 0
            and not exchange.get('amountFormula') and not exchange.get('isAvoidedProduct')):
        return value


def reference(process):
    if not process or process.get('allocationFactors'):
        return
    refs = [e for e in process.get('exchanges', []) if e.get('isQuantitativeReference')]
    if len(refs) == 1 and refs[0].get('isInput') is False and fixed_amount(refs[0]):
        return refs[0]


def model_amounts(system, process, bindings):
    """Snapshot a single treatment reference and its optional direct preparation process.

    Scale by the system's own demand, never by the CSV target or its batch factor.
    Multiple paths, loops and unbound or parameterized quantities stay unchecked.
    """
    root = ident(system.get('refProcess'))
    if not root or not any(uid == root for uid, *_ in bindings):
        return
    ref = reference(process(root))
    selected = system.get('refExchange') or {}
    unit = system.get('targetUnit') or {}
    prop = ident(system.get('targetFlowProperty'))
    demand = system.get('targetAmount')
    providers = [ident(link.get('provider')) for link in system['processLinks']]
    if (not ref or root in providers or not ident(unit) or not unit.get('name')
            or ident(unit) != ident(ref.get('unit')) or not prop or prop != ident(ref.get('flowProperty'))
            or not ident(selected.get('flow')) or ident(selected['flow']) != ident(ref.get('flow'))
            or selected.get('internalId') is None or selected['internalId'] != ref.get('internalId')
            or type(demand) not in (float, int) or not math.isfinite(demand) or demand <= 0):
        return
    scales = {root: demand / ref['amount']}
    if not math.isfinite(scales[root]) or scales[root] <= 0:
        return
    for uid, exchange, pid, row, check in bindings:
        if (uid != root or row['exchange_key'] != 'internal:dry-catalyst'
                or providers.count(pid) != 1 or check['status'] != 'linked'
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


def foreground_coverage(system, process, bindings, checks):
    """Inventory non-reference exchanges only in the mapped consuming processes.

    Keep the amount per process as recorded, never infer total demand or remove a
    suspected duplicate. Process-local identifiers distinguish parallel inputs.
    """
    mapped = {}
    for uid, exchange, *_ in bindings:
        mapped.setdefault(uid, set()).add(exchange['internalId'])
    complete = (ident(system.get('refProcess')) in mapped and len(bindings) == len(checks)
                and all(c['status'] in ('linked', 'not_linked') for c in checks))
    providers = {}
    for link in system['processLinks']:
        key = (ident(link.get('process')), (link.get('exchange') or {}).get('internalId'))
        provider = link.get('provider') or {}
        providers.setdefault(key, []).append(provider.get('name') or ident(provider) or '?')
    extras = []
    for uid, ids in mapped.items():
        consumer = process(uid)
        exchanges = consumer['exchanges']
        flows = {(ident(e.get('flow')), e.get('isInput')) for e in exchanges if e.get('internalId') in ids}
        for exchange in exchanges:
            eid = exchange.get('internalId')
            if exchange.get('isQuantitativeReference') or eid in ids:
                continue
            flow = exchange.get('flow') or {}
            incoming = exchange.get('isInput')
            if type(eid) is not int or type(incoming) is not bool:
                complete = False
                continue
            extras.append({
                'consumer': consumer.get('name') or uid, 'consumer_uuid': uid, 'exchange_id': eid,
                'flow': flow.get('name') or ident(flow) or '?',
                'direction': 'input' if incoming else 'output',
                'amount': fixed_amount(exchange), 'unit': (exchange.get('unit') or {}).get('name') or '?',
                'providers': providers.get((uid, eid), []),
                'same_flow': bool(ident(flow)) and (ident(flow), incoming) in flows,
            })
    return {'status': 'checked' if complete else 'partial', 'extras': extras}


def inspect(client, system_id, rows):
    system = read_entity(client, 'ProductSystem', system_id)
    if not system or not isinstance(system.get('processes'), list) or not isinstance(system.get('processLinks'), list):
        raise ValueError('product system or its link records unavailable')
    members = {ident(p) for p in system['processes']}
    process = lru_cache(maxsize=None)(lambda uid: read_entity(client, 'Process', uid))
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
        if not all(row.get(k) for k in ('consumer_uuid', 'exchange_internal_id', 'provider_uuid')):
            continue
        consumer_id, provider_id = (valid_uuid(row[k]) for k in ('consumer_uuid', 'provider_uuid'))
        eid = int(row['exchange_internal_id'])
        pair = (consumer_id, eid)
        if pair in assigned:
            raise ValueError('multiple mapping rows refer to the same consuming exchange')
        assigned.add(pair)
        provider = process(provider_id)
        check['selected_provider'] = (provider or {}).get('name') or provider_id
        consumer = process(consumer_id) if consumer_id in members else None
        exchanges = [e for e in (consumer or {}).get('exchanges', []) if e.get('internalId') == eid]
        check['status'] = 'requires_review'
        if len(exchanges) != 1:
            continue
        e = exchanges[0]
        links = [l for l in system['processLinks'] if ident(l.get('process')) == consumer_id
                 and (l.get('exchange') or {}).get('internalId') == eid]
        check['actual_providers'] = [(l.get('provider') or {}).get('name') or ident(l.get('provider')) or '?' for l in links]
        refs = [r for r in (provider or {}).get('exchanges', []) if r.get('isQuantitativeReference') is True]
        if len(refs) != 1 or e.get('isQuantitativeReference') or row['direction'] not in ('input', 'output'):
            continue
        ref = refs[0]
        check['waste_output'] = (e.get('flow') or {}).get('flowType') == 'WASTE_FLOW' and e.get('isInput') is False
        try:
            unit_factor(row['target_unit'], (e.get('unit') or {}).get('name'))
            unit_factor((e.get('unit') or {}).get('name'), (ref.get('unit') or {}).get('name'))
        except ValueError:
            continue
        if not ident(ref.get('flow')) or not ident(ref.get('flowProperty')) or ref.get('isInput') is not (row['direction'] == 'output'):
            continue
        request = {'exchange_internal_id': eid, 'flow_uuid': ident(ref['flow']),
                   'is_input': row['direction'] == 'input', 'flow_property_uuid': ident(ref['flowProperty'])}
        status = review_link(request, system, consumer, provider_id)['status']
        if status == 'not_linked':
            check['status'] = 'not_linked'
        elif status == 'linked_to_selected_provider' and provider_id in members:
            check['status'] = 'linked'
        bindings.append((consumer_id, e, provider_id, row, check))
    report = {'schema_version': 'piezolca.foreground-links/1', 'foreground_sha256': hashes.pop(),
              'system_uuid': system_id, 'system_name': system.get('name') or system_id, 'exchanges': checks}
    report['foreground_coverage'] = foreground_coverage(system, process, bindings, checks)
    model = model_amounts(system, process, bindings)
    if model:
        report['model_reference'] = model
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mapping', type=Path, required=True)
    parser.add_argument('--system-id', type=valid_uuid, required=True)
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--output', type=Path, required=True, help='new JSON report')
    args = parser.parse_args()
    try:
        # The workbench matches exchange keys and the foreground digest verbatim.
        rows = csv_rows(args.mapping, {'exchange_key', 'foreground_sha256'}, strip_values=False)
        report = inspect(Client(args.port, timeout=120), args.system_id, rows)
        with args.output.open('x', encoding='utf-8') as f:
            json.dump(report, f, ensure_ascii=False, indent=2, allow_nan=False)
        return 0
    except (OSError, ValueError, KeyError, csv.Error, argparse.ArgumentTypeError, IPCError) as exc:
        print('ERROR:', exc, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
