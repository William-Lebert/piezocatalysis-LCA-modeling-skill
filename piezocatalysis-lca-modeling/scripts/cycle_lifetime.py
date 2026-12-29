#!/usr/bin/env python3
"""Evaluate declared stopping points for one recorded or scenario catalyst campaign."""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import sys
from types import SimpleNamespace

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from cycle_scenario_compare import activity_rows
from cycle_service_review import removal_criterion
from cyclic_foreground import TERMINAL_CATALYST_ACTIVITY
from evidence_chain import conversion, read_json
from foreground_lcia import BINDING, database_digest, prepare, verify_result
from openlca_local_launch import launch
from openlca_readonly import Client, IPCError, calculate, positive
from sensitivity_report import num, obj, text
from validate_inventory import EVIDENCE


SPEC = 'piezolca.cycle-lifetime-spec/1'
REPORT = 'piezolca.cycle-lifetime/1'
LOSS_ID = 'collected-dry-catalyst-loss'
SERVICE = 'apparent_pollutant_removal'


def fate(value, destinations):
    record = obj(value, 'catalyst fate')
    if record.get('destination') not in destinations or record.get('evidence_class') not in EVIDENCE:
        raise ValueError('a supported catalyst destination and evidence class are required')
    return {**record, 'route': text(record.get('route'), 'catalyst fate route'),
            'source': text(record.get('source'), 'catalyst fate source')}


def validate(spec, model, binding):
    if spec.get('schema_version') != SPEC or binding.get('schema_version') != BINDING:
        raise ValueError('cycle lifetime specification and foreground LCIA binding are required')
    if binding['service'] != SERVICE or model['treatment_target'] != binding['functional_unit']:
        raise ValueError('catalogued functional unit or service differs from the fixed binding')
    cycles = model['cycles']
    if not isinstance(cycles, list) or not cycles:
        raise ValueError('at least one foreground cycle is required')
    lifetime = obj(spec['lifetime'], 'lifetime')
    observed = lifetime.get('observed_cycles')
    if (lifetime.get('kind') not in ('finite', 'right_censored') or type(observed) is not int
            or not 1 <= observed <= len(cycles) or lifetime.get('evidence_class') not in EVIDENCE):
        raise ValueError('declare a finite or right-censored lifetime with an observed count and evidence class')
    text(lifetime.get('source'), 'lifetime source')
    criterion = obj(spec['criterion'], 'cycle criterion')
    text(criterion.get('source'), 'criterion source')
    if criterion.get('evidence_class') not in EVIDENCE:
        raise ValueError('criterion evidence class is required')
    threshold = num(num(criterion.get('value'), 'minimum removal') * conversion(criterion.get('unit'), 'mg'),
                    'minimum removal in mg')
    if threshold <= 0:
        raise ValueError('per-cycle removal criterion must be positive')
    stops = spec['stops']
    if not isinstance(stops, list) or not stops:
        raise ValueError('stops must be a nonempty list')
    stop_counts = [stop['cycles'] for stop in stops]
    if any(type(n) is not int or n < 1 for n in stop_counts) or len(set(stop_counts)) != len(stops):
        raise ValueError('stopping counts must be unique positive integers')
    loss_fate = fate(spec['loss_fate'], ('disposed',)) if spec.get('loss_fate') is not None else None
    raw_ids = {row['activity_id'] for row in model['preparation_activities']}
    raw_ids.update(row['activity_id'] for cycle in cycles for row in cycle['activities'])
    if LOSS_ID in raw_ids:
        raise ValueError('collected catalyst loss identifier is reserved')
    raw_ids.update((LOSS_ID, TERMINAL_CATALYST_ACTIVITY))
    groups = obj(spec['groups'], 'groups')
    if groups.keys() != binding['activities'].keys() or not groups:
        raise ValueError('each engine activity needs exactly one inventory group')
    members = {}
    for group_id, group in groups.items():
        text(group.get('source'), 'inventory group source')
        ids = group['activity_ids']
        if not isinstance(ids, list) or not ids:
            raise ValueError(f'{group_id}: explicit group membership is required')
        for activity_id in ids:
            if activity_id in members or activity_id not in raw_ids:
                raise ValueError(f'{activity_id}: duplicate or unknown mapping activity')
            members[activity_id] = group_id
    categories = obj(spec['category_rules'], 'category rules')
    if not categories or categories.keys() != binding['categories'].keys():
        raise ValueError('rules for all bound impact categories are required')
    for category, rule in categories.items():
        if (rule.get('direction') not in ('lower_is_better', 'higher_is_better')
                or rule.get('unit') != binding['categories'][category]
                or num(rule.get('tie_tolerance'), 'tie tolerance') < 0):
            raise ValueError(f'{category}: invalid category rule, unit or tolerance')
        text(rule.get('source'), 'category rule source')
    return threshold, loss_fate, members


def group_inventory(flows, members, groups, binding):
    grouped = defaultdict(list)
    for activity_id, flow in flows.items():
        group_id = members.get(activity_id)
        if group_id is None:
            raise ValueError(f'{activity_id}: included activity is unmapped')
        group = groups[group_id]
        expected = binding['activities'][group_id]
        if (flow['unit'] != expected['unit'] or flow['direction'] != expected['direction']
                or flow.get('fate_route') != group.get('fate_route')):
            raise ValueError(f'{activity_id}: mapped unit, direction or catalyst route differs')
        amount = num(flow['amount'], f'{activity_id} per-FU amount')
        if amount < 0:
            raise ValueError(f'{activity_id}: negative per-FU amount')
        grouped[group_id].append({'activity_id': activity_id, 'amount': amount, 'source': flow['source']})
    return {group: {'amount': math.fsum(row['amount'] for row in grouped[group]),
                    'unit': binding['activities'][group]['unit'], 'members': grouped[group],
                    'basis': 'included_activities' if grouped[group] else 'declared_members_absent_from_this_prefix'}
            for group in groups}


def build_cases(spec, model, binding):
    threshold, loss_fate, members = validate(spec, model, binding)
    lifetime = spec['lifetime']
    observed = lifetime['observed_cycles']
    cases = []
    for stop in sorted(spec['stops'], key=lambda row: row['cycles']):
        count = stop['cycles']
        item = {'cycles': count, 'range_status': 'within_observed_window' if count <= observed else 'scenario_beyond_observation'}
        cases.append(item)
        if count > observed and lifetime['kind'] == 'finite':
            item.update(status='ineligible', stage='lifetime', reason='stopping point exceeds declared finite lifetime')
            continue
        stage = 'foreground'
        try:
            if count > len(model['cycles']):
                raise ValueError('cycle inputs missing at proposed stopping point')
            terminal = fate(stop.get('terminal'), ('disposed', 'retained'))
            item['terminal_fate'] = terminal
            prefix = {**model, 'cycles': model['cycles'][:count],
                      'final_recovered_destination': terminal['destination'],
                      'final_recovered_fate': {k: terminal[k] for k in ('route', 'source', 'evidence_class')}}
            foreground, flows = activity_rows(prefix)
            campaign = foreground['campaign']
            rows = foreground['cycles']
            item.update(campaign=campaign, per_cycle=rows)
            for row in rows:
                outcome, reason = removal_criterion(row['apparent_removal_interval_mg'], threshold)
                row.update(criterion_status=outcome, criterion_reason=reason)
            stage = 'mass_balance'
            if campaign['catalyst_mass_basis'] != 'dry' or any(r['catalyst_continuity_verified'] is not True for r in rows):
                raise ValueError('dry mass and complete catalyst continuity are required')
            added = math.fsum(num(r['catalyst_added_g'], 'added catalyst') for r in rows)
            loss = num(campaign['unaccounted_catalyst_g'], 'campaign unrecovered catalyst')
            fresh = num(campaign['fresh_catalyst_g'], 'fresh catalyst')
            remaining = num(campaign['final_recovered_g'], 'terminal recovered catalyst')
            residual = fresh - remaining - loss
            item['mass_balance_g'] = {'initial': campaign['initial_catalyst_g'], 'supplemented': added,
                                      'fresh': fresh, 'terminal_recovered': remaining, 'unrecovered': loss,
                                      'residual': residual, 'loss_fate': loss_fate if loss else None}
            if not math.isclose(fresh, remaining + loss, rel_tol=1e-7, abs_tol=1e-12):
                raise ValueError('campaign dry catalyst mass balance does not close')
            if loss > 0 and loss_fate is None:
                raise ValueError('positive unrecovered catalyst needs a declared collection and disposal route')
            stage = 'service'
            unmet = next((r for r in rows if r['criterion_status'] != 'meets_declared_criterion'), None)
            if unmet is not None:
                status = 'ineligible' if unmet['criterion_status'] == 'does_not_meet_declared_criterion' else 'unavailable'
                item.update(status=status, stage=stage, reason=f"{unmet['cycle_id']}: {unmet['criterion_reason']}")
                continue
            scale = campaign['campaigns_per_functional_unit']
            if scale is None:
                raise ValueError('exact positive removal unavailable for functional-unit scaling')
            stage = 'inventory'
            if TERMINAL_CATALYST_ACTIVITY in flows:
                flows[TERMINAL_CATALYST_ACTIVITY]['fate_route'] = terminal['route']
            if loss > 0:
                flows[LOSS_ID] = {'unit': 'g', 'direction': 'output', 'amount': loss * scale,
                                  'fate_route': loss_fate['route'], 'source': loss_fate['source']}
            item['inventory'] = group_inventory(flows, members, spec['groups'], binding)
            item['status'] = 'foreground_ready'
        except (KeyError, TypeError, ValueError, OverflowError, AttributeError) as exc:
            item.update(status='unavailable', stage=stage, reason=str(exc))
    return cases


def conditional_optima(cases, rules):
    scopes = {'observed_window': [c for c in cases if c['range_status'] == 'within_observed_window'],
              'including_scenarios': cases}
    results = {}
    for scope, candidates in scopes.items():
        evaluated = [c for c in candidates if c['status'] == 'calculated']
        results[scope] = {'evaluated_cycle_counts': [c['cycles'] for c in evaluated],
                          'unresolved_cycle_counts': [c['cycles'] for c in candidates if c['status'] == 'unavailable'],
                          'ineligible_cycle_counts': [c['cycles'] for c in candidates if c['status'] == 'ineligible'],
                          'categories': {}}
        for cid, rule in rules.items():
            choose = min if rule['direction'] == 'lower_is_better' else max
            values = [(case, next(row['amount'] for row in case['impacts'] if row['category_id'] == cid))
                      for case in evaluated]
            best = choose((amount for _, amount in values), default=None)
            results[scope]['categories'][cid] = {'rule': rule, 'best_amount': best,
                                               'stops': [{'cycles': case['cycles'], 'amount': amount,
                                                          'range_status': case['range_status']}
                                                         for case, amount in values
                                                         if abs(amount - best) <= rule['tie_tolerance']]}
    return results


def calculate_cases(client, cases, binding, context, wait_seconds):
    ready = [case for case in cases if case['status'] == 'foreground_ready']
    setup = SimpleNamespace(**{key: binding[key] for key in ('system_id', 'method_id', 'unit_id', 'flow_property_id')},
                            amount=1, wait_seconds=wait_seconds, include_total_flows=True,
                            software_version='2.7.0', database_label=context['database'],
                            database_version=context['database_sha256'], system_model='bound single process',
                            functional_unit=binding['functional_unit'], unit_label='one model functional unit')
    error = None
    if ready:
        try:
            overrides = prepare(client, binding)
        except (IPCError, KeyError, TypeError, ValueError, OverflowError) as exc:
            error = str(exc)
    for case in ready:
        if error is not None:
            case.update(status='unavailable', stage='preflight', reason=error)
            continue
        amounts = {activity: row['amount'] for activity, row in case['inventory'].items()}
        setup.parameters = [{**over, 'value': amounts[activity]}
                            for activity, over in zip(binding['activities'], overrides)]
        try:
            result = verify_result(calculate(client, setup), amounts, binding)
            case.update(result_id=result['result_id'], impacts=result['impacts'],
                        engine_inventory=result['inventory'], status='calculated')
        except (IPCError, KeyError, TypeError, ValueError, OverflowError) as exc:
            case.update(status='unavailable', stage='calculation', reason=str(exc))


def evaluate(client, cases, spec, binding, context, wait_seconds):
    calculate_cases(client, cases, binding, context, wait_seconds)
    return {'schema_version': REPORT, 'context': {**context, 'amount': 1,
            **{key: binding[key] for key in ('system_id', 'process_id', 'method_id', 'unit_id', 'flow_property_id',
                                            'functional_unit', 'categories', 'service')}},
            'lifetime': spec['lifetime'], 'criterion': spec['criterion'], 'groups': spec['groups'],
            'optimization_basis': 'conditional_on_declared_eligible_and_calculated_stops',
            'background_uncertainty_represented': False, 'cases': cases,
            'optima': conditional_optima(cases, spec['category_rules'])}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spec', type=Path)
    parser.add_argument('--foreground', required=True, type=Path)
    parser.add_argument('--binding', required=True, type=Path)
    parser.add_argument('--workspace', required=True, type=Path)
    parser.add_argument('--database', required=True)
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    parser.add_argument('--wait-seconds', type=positive, default=60)
    args = parser.parse_args()
    try:
        spec, spec_hash = read_json(args.spec)
        model, model_hash = read_json(args.foreground)
        binding, binding_hash = read_json(args.binding)
        cases = build_cases(spec, model, binding)
        if Path(args.database).name != args.database or args.database in ('', '.', '..'):
            raise ValueError('database must be a workspace database name')
        db = args.workspace / 'databases' / args.database
        before = database_digest(db)
        context = {'database': args.database, 'database_sha256': before, 'openlca_version': '2.7.0',
                   'input_sha256': {'spec': spec_hash, 'foreground': model_hash, 'binding': binding_hash}}
        if any(case['status'] == 'foreground_ready' for case in cases):
            with launch(args.openlca_app, args.workspace, args.database) as port:
                report = evaluate(Client(port), cases, spec, binding, context, args.wait_seconds)
        else:
            report = evaluate(None, cases, spec, binding, context, args.wait_seconds)
        if database_digest(db) != before:
            raise ValueError('source database changed during recalculation')
        print(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False))
        return 2 if (not any(c['status'] == 'calculated' for c in cases)
                     or any(c['status'] == 'unavailable' for c in cases)) else 0
    except (IPCError, OSError, ValueError, TypeError, KeyError, OverflowError, AttributeError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
