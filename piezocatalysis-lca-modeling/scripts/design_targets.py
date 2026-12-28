#!/usr/bin/env python3
"""Find physical yield or electricity limits from a fixed foreground and openLCA."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_and_scale_inventory import unit_factor
from break_even import bounds, coverage, search_domain
from cycle_lifetime import build_cases, calculate_cases
from evidence_chain import read_json
from foreground_lcia import database_digest, UUID_FIELDS
from openlca_local_launch import launch
from openlca_readonly import Client, IPCError, positive
from sensitivity_report import num, obj, text


SPEC = 'piezolca.design-target-spec/1'
REPORT = 'piezolca.design-target/1'


def design_axis(spec, model, cycle_spec, binding):
    if spec.get('schema_version') != SPEC:
        raise ValueError(f'specification must use {SPEC}')
    stops = cycle_spec['stops']
    if len(stops) != 1 or stops[0]['cycles'] > cycle_spec['lifetime']['observed_cycles']:
        raise ValueError('one fixed stopping point within the declared observation window is required')
    parameter = obj(spec['parameter'], 'parameter')
    kind = parameter.get('kind')
    if kind not in ('dry_yield', 'preparation_electricity'):
        raise ValueError('parameter kind must be dry_yield or preparation_electricity')
    unit = 'g' if kind == 'dry_yield' else 'kWh'
    if parameter.get('unit') != unit:
        raise ValueError(f'{kind} must use {unit} per preparation batch')
    text(parameter.get('source'), 'parameter source')
    if kind == 'dry_yield':
        quantity = model['dry_yield']
        position = None
    else:
        matches = [(i, activity) for i, activity in enumerate(model['preparation_activities'])
                   if activity['activity_id'] == parameter.get('activity_id')]
        if len(matches) != 1 or matches[0][1]['kind'] != 'energy' or 'quantity' not in matches[0][1]:
            raise ValueError('one preparation electricity activity with explicit batch quantity is required')
        position, activity = matches[0]
        quantity = activity['quantity']
    unit_factor(quantity['unit'], unit)

    domain = bounds(parameter.get('domain'), 'physical domain')
    if domain[0] == domain[1]:
        raise ValueError('physical domain must span two distinct settings')
    evidence = parameter.get('evidence_range')
    if evidence is not None:
        evidence = bounds(evidence, 'evidence range')
        text(parameter.get('evidence_source'), 'evidence range source')
    checkpoint_values = spec.get('check_points', [])
    if not isinstance(checkpoint_values, list):
        raise ValueError('check_points must be a list of physical settings')
    checkpoints = [num(value, 'physical checkpoint') for value in checkpoint_values]
    all_bounds = [*domain, *(evidence or ()), *checkpoints]
    if kind == 'dry_yield' and any(value <= 0 for value in all_bounds):
        raise ValueError('dry yield must be strictly positive')
    if kind == 'preparation_electricity' and any(value < 0 for value in all_bounds):
        raise ValueError('preparation electricity must be nonnegative')
    if any(not domain[0] <= x <= domain[1] for x in checkpoints):
        raise ValueError('physical checkpoint outside the valid domain')
    tolerance = num(spec.get('delta_tolerance'), 'absolute LCIA tolerance')
    point_tolerance = num(spec.get('coordinate_tolerance'), 'solver coordinate tolerance')
    if tolerance < 0 or point_tolerance <= 0:
        raise ValueError('LCIA tolerance must be nonnegative and coordinate tolerance must be positive')
    targets = obj(spec['targets'], 'category targets')
    if not targets or targets.keys() != binding['categories'].keys():
        raise ValueError('a target for every bound impact category is required')
    for cid, budget in targets.items():
        if budget.get('unit') != binding['categories'][cid]:
            raise ValueError(f'{cid}: target unit differs from the model category')
        num(budget.get('amount'), 'absolute LCIA target')
        text(budget.get('source'), 'target source')
    return kind, position, domain, evidence, checkpoints, tolerance, point_tolerance


def coordinate(value, kind):
    return num(1 / value, 'reciprocal batch yield') if kind == 'dry_yield' else value


def make_cases(spec, model, cycle_spec, binding, axis):
    kind, position, domain, evidence, checkpoints, tolerance, point_tolerance = axis
    lo, hi = sorted(coordinate(x, kind) for x in domain)
    width = num(hi - lo, 'solver coordinate width')
    midpoint = lo + width / 2
    if not lo < midpoint < hi or point_tolerance >= width:
        raise ValueError('distinct solver endpoints and midpoint with a smaller coordinate tolerance are required')
    # Keep the exact interpolation coordinate independently of round-trip reciprocal rounding.
    points = {coordinate(x, kind): x for x in (*domain, *checkpoints)}
    points.setdefault(midpoint, coordinate(midpoint, kind))
    cases = []
    for x, physical in sorted(points.items()):
        variant = deepcopy(model)
        quantity = (variant['dry_yield'] if position is None
                    else variant['preparation_activities'][position]['quantity'])
        quantity.update(value=physical, unit=spec['parameter']['unit'], evidence_class='scenario',
                        source=spec['parameter']['source'])
        case, = build_cases(cycle_spec, variant, binding)
        case.update(parameter_value=physical, solver_coordinate=x,
                    parameter_evidence_status=coverage((physical, physical), evidence))
        cases.append(case)
    return cases


def category_target(cases, kind, domain, evidence, tolerance, point_tolerance, cid, target, direction):
    coordinates = tuple(sorted(coordinate(x, kind) for x in domain))
    points = []
    for case in cases:
        x = case['solver_coordinate']
        if case['status'] == 'calculated':
            impact = next(item for item in case['impacts'] if item['category_id'] == cid)
            points.append({'value': x, 'status': 'evaluated', 'amount': impact['amount'], 'result_id': case['result_id']})
        else:
            points.append({'value': x, 'status': 'failed', 'reason': case['reason']})
    checked = search_domain(points, target['amount'], coordinates, None, tolerance, point_tolerance,
                            coordinates, direction)
    boundaries = []
    physical_by_coordinate = {case['solver_coordinate']: case['parameter_value'] for case in cases}
    for root in checked['roots']:
        estimate = coordinate(root['value'], kind)
        evaluation = root['evaluation']
        actual = physical_by_coordinate[evaluation['value']] if evaluation else None
        boundary = estimate if actual is None else actual
        lower, higher = root['left_observed'], root['right_observed']
        if kind == 'dry_yield':
            lower, higher = higher, lower
        sides = {
            name: {**row, 'parameter_value': physical_by_coordinate[row['value']]} if row else None
            for name, row in (('lower_observed', lower), ('higher_observed', higher))
        }
        boundaries.append({'parameter_value': boundary, 'estimated_parameter_value': estimate,
                           'verification': root['verification'],
                           'evaluated_parameter_value': actual,
                           'result_id': evaluation['result_id'] if evaluation else None,
                           'delta': evaluation['delta'] if evaluation else None, **sides,
                           'evidence_status': coverage((boundary, boundary), evidence)})
    accepted = None
    if checked['status'] == 'model_not_computable':
        status = 'unresolved'
    else:
        first, last = checked['evaluations'][0], checked['evaluations'][-1]
        first_ok, last_ok = (row['order'] != 'candidate_worse' for row in (first, last))
        if first_ok and last_ok:
            accepted, status = list(domain), 'entire_domain_acceptable'
        elif not (first_ok or last_ok):
            status = 'unattainable_in_valid_domain'
        else:
            boundary, = boundaries
            endpoint = physical_by_coordinate[coordinates[0] if first_ok else coordinates[1]]
            accepted = sorted((endpoint, boundary['parameter_value']))
            status = 'threshold_found'
    objective = 'minimum_acceptable_yield' if kind == 'dry_yield' else 'maximum_acceptable_electricity'
    best = None if accepted is None else accepted[0 if kind == 'dry_yield' else 1]
    return {'target': target, 'direction': direction, 'status': status, 'acceptable_interval': accepted,
            objective: best, 'objective_evidence_status': None if best is None else coverage((best, best), evidence),
            'boundaries': boundaries, 'solver': checked}


def assess_targets(cases, spec, cycle_spec, binding, context, axis):
    kind, _, domain, evidence, _, tolerance, point_tolerance = axis
    categories = {
        cid: category_target(cases, kind, domain, evidence, tolerance, point_tolerance, cid, target,
                             cycle_spec['category_rules'][cid]['direction'])
        for cid, target in spec['targets'].items()
    }
    intervals = [result['acceptable_interval'] for result in categories.values()]
    common = None
    if any(result['status'] == 'unresolved' for result in categories.values()):
        overlap = 'unresolved'
    elif any(interval is None for interval in intervals):
        overlap = 'at_least_one_category_unattainable'
    else:
        low = max(interval[0] for interval in intervals)
        high = min(interval[1] for interval in intervals)
        overlap = 'category_targets_conflict' if low > high else 'common_interval'
        if low <= high:
            common = [low, high]
        elif abs(coordinate(high, kind) - coordinate(low, kind)) <= point_tolerance:
            overlap = 'overlap_unresolved_at_numerical_tolerance'
    return {'schema_version': REPORT,
            'context': {**context, **{key: binding[key] for key in (*UUID_FIELDS, 'functional_unit', 'service')}, 'amount': 1},
            'parameter': spec['parameter'], 'solver_coordinate': 'reciprocal_batch_yield' if kind == 'dry_yield' else 'batch_electricity',
            'solver_response_basis': ('Fixed per-batch preparation inventory scales with reciprocal dry yield.'
                                      if kind == 'dry_yield' else
                                      'A single preparation electricity quantity varies with other conditions fixed.'),
            'stop_cycles': cycle_spec['stops'][0]['cycles'], 'domain_evidence_status': coverage(domain, evidence),
            'background_uncertainty_represented': False, 'categories': categories,
            'same_parameter_tradeoff': {'status': overlap, 'common_interval': common},
            'evaluations': cases}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spec', type=Path)
    for flag in ('foreground', 'lifetime-spec', 'binding', 'workspace'):
        parser.add_argument('--' + flag, type=Path, required=True)
    parser.add_argument('--database', required=True)
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    parser.add_argument('--wait-seconds', type=positive, default=60)
    args = parser.parse_args()
    try:
        inputs = {name: read_json(getattr(args, name)) for name in ('spec', 'foreground', 'lifetime_spec', 'binding')}
        spec, model, cycle_spec, binding = (value[0] for value in inputs.values())
        axis = design_axis(spec, model, cycle_spec, binding)
        cases = make_cases(spec, model, cycle_spec, binding, axis)
        if Path(args.database).name != args.database or args.database in ('', '.', '..'):
            raise ValueError('database must be a workspace database name')
        db = args.workspace / 'databases' / args.database
        fingerprint = database_digest(db)
        context = {'database': args.database, 'database_sha256': fingerprint, 'openlca_version': '2.7.0',
                   'input_sha256': {k: value[1] for k, value in inputs.items()}}
        if any(case['status'] == 'foreground_ready' for case in cases):
            with launch(args.openlca_app, args.workspace, args.database) as port:
                calculate_cases(Client(port), cases, binding, context, args.wait_seconds)
        if database_digest(db) != fingerprint:
            raise ValueError('source database changed during recalculation')
        report = assess_targets(cases, spec, cycle_spec, binding, context, axis)
        print(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False))
        return 2 if any(c['status'] == 'unresolved' for c in report['categories'].values()) else 0
    except (IPCError, OSError, ValueError, TypeError, KeyError, OverflowError, AttributeError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
