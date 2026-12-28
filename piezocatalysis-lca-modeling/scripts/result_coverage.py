#!/usr/bin/env python3
"""Interpret an openLCA calculation and inspect selected system links and LCIA factors (read-only)."""
import argparse
from collections import Counter
from contextlib import ExitStack
import hashlib
import json
import math
from pathlib import Path
import sys
from types import SimpleNamespace

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from mapping_coverage import (
    canonical_flow_id, canonical_uuid, factors_by_flow, ident, read_entity, selected_flows,
)
from openlca_readonly import Client, IPCError, calculate, numeric, positive, reconcile_contributions, valid_uuid


def contribution_summary(impact):
    total = numeric(impact['amount'], 'impact total')
    contributions = impact['contributions']
    # Recheck the entries even if an older report already contains a verdict.
    balance = reconcile_contributions(total, contributions)
    # The entries are already validated. Build the output rows once, in input order.
    rows = [{'tech_flow': c['techFlow'], 'amount': float(c['amount']), 'share_percent': None}
            for c in contributions]
    magnitude = math.fsum(abs(row['amount']) for row in rows)
    cancelled = any(row['amount'] > 0 for row in rows) and any(row['amount'] < 0 for row in rows)
    reconciles = balance['within_tolerance'] is True
    usable = reconciles and not cancelled and abs(total) > max(1e-15, magnitude * 1e-9)
    if usable:
        for row in rows:
            row['share_percent'] = 100.0 * row['amount'] / total
    rows.sort(key=lambda x: abs(x['amount']), reverse=True)
    return {'total':total, 'absolute_contribution_sum':magnitude,
            'has_positive_and_negative':cancelled, 'contribution_sum_matches_total':reconciles, 'shares_available':usable,
            'shares_reason': 'same_sign_nonzero_total' if usable else 'empty_near_zero_offsetting_or_unreconciled_contributions',
            'contributions_by_absolute_amount':rows,
            'reconciliation': balance if impact.get('reconciliation') is not None else None}


def _link_key(value):
    """Compare UUIDs by identity and keep opaque legacy IDs case-sensitive."""
    if not isinstance(value, str) or not value.strip():
        return None
    return canonical_uuid(value) or value


def _process_refs(system):
    """Keep the original references, but never expand the same process twice."""
    if not isinstance(system.get('processes'), list):
        raise IPCError('product system has no process list')
    seen = set()
    for ref in system['processes']:
        pid = _link_key(ident(ref))
        if pid is None or pid in seen:
            raise IPCError('missing or duplicate process identifier in product system')
        seen.add(pid)
        yield pid, ref


def _index_links(links):
    """Keep competing records and scope incomplete references to a flow, process or system."""
    indexed = {}
    incomplete_flows = set()
    incomplete_processes = set()
    for link in links:
        pid = _link_key(ident(link.get('process'))) if isinstance(link, dict) else None
        if pid is None:
            # The record could refer to any consuming process.
            incomplete_processes.add(None)
            continue
        exchange = link.get('exchange')
        eid = exchange.get('internalId') if isinstance(exchange, dict) else None
        if type(eid) is not int:
            # A malformed link cannot prove a match or establish a cutoff for this flow.
            flow_id = _link_key(ident(link.get('flow')))
            if flow_id is not None:
                incomplete_flows.add((pid, flow_id))
            else:
                incomplete_processes.add(pid)
            continue
        indexed.setdefault((pid, eid), []).append(link)
    return indexed, incomplete_flows, incomplete_processes


def link_review(system, processes):
    if not isinstance(system.get('processLinks'), list):
        raise IPCError('product system has no process links')
    by_process = {}
    for raw_id, process in processes.items():
        key = _link_key(raw_id)
        if key is None:
            raise IPCError('missing process identifier in link review')
        if key in by_process:
            raise IPCError('ambiguous process identifier in link review: ' + raw_id)
        by_process[key] = process

    links = system['processLinks']
    indexed, incomplete_flows, incomplete_processes = _index_links(links)
    rows = []
    for pid, ref in _process_refs(system):
        process = by_process.get(pid)
        if process is None:
            raise IPCError('process missing from link review: ' + pid)
        exchanges = process.get('exchanges')
        if not isinstance(exchanges, list):
            raise IPCError('process exchanges unavailable: ' + pid)
        # Count before filtering out reference and elementary exchanges. Numeric
        # aliases such as True and 1.0 can also collide with an integer ID.
        id_counts = Counter()
        for exchange in exchanges:
            if not isinstance(exchange, dict):
                incomplete_processes.add(pid)
                continue
            exchange_id = exchange.get('internalId')
            if isinstance(exchange_id, (int, float)):
                id_counts[exchange_id] += 1
        for exchange in exchanges:
            if not isinstance(exchange, dict) or exchange.get('isQuantitativeReference') is True:
                continue
            raw_flow = exchange.get('flow')
            flow = raw_flow if isinstance(raw_flow, dict) else {}
            flow_type = flow.get('flowType')
            if flow_type == 'ELEMENTARY_FLOW':
                continue
            eid = exchange.get('internalId')
            valid_id = type(eid) is int
            match = indexed.get((pid, eid), []) if valid_id else []
            # A link identifies a reviewable exchange even if its flow reference is damaged.
            technical = flow_type in ('PRODUCT_FLOW', 'WASTE_FLOW')
            if not technical and not match:
                continue
            flow_id = _link_key(ident(flow))
            status = 'link_requires_review'
            if (technical and valid_id and id_counts[eid] == 1 and flow_id is not None
                    and None not in incomplete_processes and pid not in incomplete_processes
                    and (pid, flow_id) not in incomplete_flows):
                if not match:
                    status = 'unlinked_candidate'
                elif len(match) == 1 and _link_key(ident(match[0].get('flow'))) == flow_id:
                    status = 'linked'
            row = {'process': ref, 'exchange_internal_id': eid, 'flow': flow,
                   'is_input': exchange.get('isInput'), 'amount': exchange.get('amount'),
                   'unit': exchange.get('unit'), 'flow_property': exchange.get('flowProperty'),
                   'links': match, 'status': status}
            if not isinstance(raw_flow, dict):
                row['raw_flow'] = raw_flow
            rows.append(row)
    return {'system_link_count':len(links),'process_count':len(processes),'technical_exchanges':rows,
            'scope':'Non-reference product/waste exchanges in listed system processes; linked means one matching link record only, not provider/reference compatibility. Unlinked candidates include intended co-products or cutoffs; review their role.'}


def factors_for_selected(category, flow_ids):
    return list(_factor_checks(category, flow_ids).values())


def _factor_checks(category, flow_ids):
    selected = selected_flows(flow_ids)
    by_flow = factors_by_flow(category.get('impactFactors'))
    if by_flow is None:
        raise IPCError('selected category factor data unavailable')
    result = {}
    for key, fid in selected.items():
        matches = by_flow.get(key, [])
        if not matches: status='no_factor_for_flow_uuid'
        elif len(matches)>1: status='multiple_factors_review_required'
        elif matches[0].get('formula'): status='formula_requires_evaluation'
        else:
            value=matches[0].get('value')
            if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value): status='factor_value_unavailable'
            elif value==0: status='explicit_zero_factor'
            else: status='factor_value_present'
        result[key] = {'flow_uuid': fid, 'status': status, 'matching_factors': matches,
                       'scope': 'Flow UUID only; compartment, geography, direction, property, unit and applicability require review.'}
    return result


def analyze(report,system,processes,category,flow_ids):
    if ident(system)!=ident(report.get('target')): raise IPCError('calculation and system identity differ')
    cid=ident(category)
    matches=[x for x in report['impacts'] if ident(x.get('category'))==cid]
    if len(matches)!=1: raise IPCError('selected category not uniquely present in calculated method')
    inventory=report.get('total_flows')
    if not isinstance(inventory,list):raise IPCError('calculation has no total inventory')
    checks = _factor_checks(category, flow_ids)
    for check in checks.values():
        check['inventory_occurrences'] = []
    counts = {}
    for entry in inventory:
        flow = (entry.get('enviFlow') or {}).get('flow') or {}
        kind = flow.get('flowType') or 'UNKNOWN'
        counts[kind] = counts.get(kind, 0) + 1
        if checks:
            check = checks.get(canonical_flow_id(flow))
            if check is not None:
                check['inventory_occurrences'].append(entry)
    return {'schema_version':'piezolca.result-coverage/1','calculation':report,
            'link_review':link_review(system,processes),
            'inventory':{'counts_by_flow_type':counts,'rows':inventory,
                         'scope':'Intervention flow totals can include unconnected product and waste flows; they are not all elementary emissions.'},
            'selected_category':matches[0]['category'],
            'hotspots':contribution_summary(matches[0]),
            'selected_factor_checks': list(checks.values()),
            'scope':'Factor checks cover only requested flow UUIDs and one selected category; no factor is not proof of no impact. Zero results do not prove completeness.'}


def redacted_summary(report):
    rows = report['link_review']['technical_exchanges']
    return {'schema_version': 'piezolca.result-coverage-summary/1',
            'functional_unit_user_asserted': report['calculation']['functional_unit_user_asserted'],
            'inventory_counts_by_flow_type': report['inventory']['counts_by_flow_type'],
            'system_link_count': report['link_review']['system_link_count'],
            'unlinked_exchange_candidates': sum(r['status'] == 'unlinked_candidate' for r in rows),
            'links_requiring_review': sum(r['status'] == 'link_requires_review' for r in rows),
            'selected_category': report['selected_category'].get('name'),
            'category_unit': report['selected_category'].get('refUnit'),
            'total': report['hotspots']['total'],
            'has_offsetting_contributions': report['hotspots']['has_positive_and_negative'],
            'factor_statuses': [r['status'] for r in report['selected_factor_checks']],
            'warning': 'Process and flow names omitted; data and results may still be subject to license restrictions.'}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    c=p.add_mutually_exclusive_group(required=True);c.add_argument('--port',type=int);c.add_argument('--start-local',action='store_true')
    p.add_argument('--workspace',type=Path);p.add_argument('--database',required=True);p.add_argument('--openlca-app',type=Path,default=Path('/Applications/openLCA.app'))
    for key in ('system-id','method-id','unit-id','flow-property-id','category-id'):p.add_argument('--'+key,type=valid_uuid,required=True)
    p.add_argument('--flow-id',type=valid_uuid,action='append',required=True,help='selected elementary flow UUID; repeat as needed')
    p.add_argument('--amount',type=positive,required=True);p.add_argument('--functional-unit',required=True)
    p.add_argument('--summary-output',type=Path,help='new path for reduced summary; license restrictions may still apply')
    p.add_argument('--database-version',required=True);p.add_argument('--system-model',required=True);p.add_argument('--software-version',default='2.7.0');p.add_argument('--unit-label',required=True)
    args=p.parse_args()
    if len(set(args.flow_id)) != len(args.flow_id):
        p.error('select distinct flow UUIDs')
    if args.start_local != (args.workspace is not None):p.error('--workspace is required only with --start-local')
    try:
        with ExitStack() as stack:
            if args.start_local:
                from openlca_local_launch import launch
                port=stack.enter_context(launch(args.openlca_app,args.workspace,args.database))
            else:port=args.port
            client=Client(port,timeout=120)
            setup=SimpleNamespace(system_id=args.system_id,method_id=args.method_id,unit_id=args.unit_id,
                  flow_property_id=args.flow_property_id,amount=args.amount,wait_seconds=120,
                  software_version=args.software_version,database_label=args.database,database_version=args.database_version,
                  system_model=args.system_model,functional_unit=args.functional_unit,unit_label=args.unit_label,include_total_flows=True)
            calc=calculate(client,setup)
            system=read_entity(client,'ProductSystem',args.system_id)
            if system is None:raise IPCError('product system not found')
            procs = {pid: read_entity(client, 'Process', pid) for pid, _ in _process_refs(system)}
            cat=read_entity(client,'ImpactCategory',args.category_id)
            if cat is None:raise IPCError('impact category not found')
            result=analyze(calc,system,procs,cat,args.flow_id)
        result['code_sha256']=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
        if args.summary_output:
            with args.summary_output.open('x',encoding='utf-8') as f:
                json.dump(redacted_summary(result),f,ensure_ascii=False,indent=2,allow_nan=False)
        print(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False));return 0
    except (OSError,ValueError,TypeError,KeyError,IPCError) as exc:
        print('ERROR:',exc,file=sys.stderr);return 1

if __name__=='__main__':sys.exit(main())
