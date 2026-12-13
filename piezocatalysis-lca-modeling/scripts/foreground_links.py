#!/usr/bin/env python3
"""Read selected foreground exchange connections from an existing openLCA IPC server."""
import argparse
import csv
import json
import re
import sys
from functools import lru_cache
from pathlib import Path

from audit_and_scale_inventory import csv_rows, unit_factor
from mapping_coverage import ident, read_entity, review_link
from openlca_readonly import Client, IPCError, valid_uuid


def inspect(client, system_id, rows):
    system = read_entity(client, 'ProductSystem', system_id)
    if not system or not isinstance(system.get('processes'), list) or not isinstance(system.get('processLinks'), list):
        raise ValueError('product system or its link records unavailable')
    members = {ident(p) for p in system['processes']}
    process = lru_cache(maxsize=None)(lambda uid: read_entity(client, 'Process', uid))
    seen, assigned, checks = set(), set(), []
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
    return {'schema_version': 'piezolca.foreground-links/1', 'foreground_sha256': hashes.pop(),
            'system_uuid': system_id, 'system_name': system.get('name') or system_id, 'exchanges': checks}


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
