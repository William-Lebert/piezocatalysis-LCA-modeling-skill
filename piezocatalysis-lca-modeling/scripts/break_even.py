#!/usr/bin/env python3
"""Find single-parameter break-even points within a declared LCIA domain."""

import argparse
import json
from pathlib import Path
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import read_json
from scenario_comparability import assess
from sensitivity_report import num, obj, text


SPEC = 'piezolca.break-even-spec/1'
REPORT = 'piezolca.break-even/1'
SETUP_FIELDS = ('target', 'impactMethod', 'amount', 'unit', 'flowProperty')
CONTEXT_FIELDS = ('software', 'database', 'functional_unit_user_asserted', 'unit_label_user_asserted')


def bounds(value, label):
    if not isinstance(value, list) or len(value) != 2:
        raise ValueError(f'{label}: two endpoints are required')
    start, end = (num(x, label) for x in value)
    if start > end:
        raise ValueError(f'{label}: endpoints must be ordered')
    return start, end


def validate(spec):
    if not isinstance(spec, dict) or spec.get('schema_version') != SPEC:
        raise ValueError(f'specification must use {SPEC}')
    review = assess(spec)
    if not review['ranking_permitted_by_context_check']:
        details = ', '.join(sorted({issue['field'] for issue in review['issues']}))
        raise ValueError(f'comparison contexts are incompatible or incomplete: {details}')
    if len(spec['cases']) != 2:
        raise ValueError('two declared study contexts are required')
    parameter = obj(spec['parameter'], 'parameter')
    text(parameter.get('name'), 'parameter name')
    text(parameter.get('unit'), 'parameter unit')
    text(parameter.get('domain_source'), 'domain source')
    domain = bounds(parameter.get('domain'), 'valid domain')
    evidence = parameter.get('evidence_range')
    if evidence is not None:
        evidence = bounds(evidence, 'evidence range')
        text(parameter.get('evidence_source'), 'evidence range source')
    category = obj(spec['category'], 'category')
    text(category.get('id'), 'category ID')
    text(category.get('unit'), 'category unit')
    if category.get('direction') not in ('lower_is_better', 'higher_is_better'):
        raise ValueError('confirmed category direction is required')
    text(category.get('direction_source'), 'category direction source')
    analysis = obj(spec['analysis'], 'analysis')
    tolerance = num(analysis.get('delta_tolerance'), 'absolute LCIA tolerance')
    if tolerance < 0:
        raise ValueError('absolute LCIA tolerance must be nonnegative')
    kind = analysis.get('kind')
    if kind == 'discrete_integer':
        if any(not x.is_integer() for x in domain):
            raise ValueError('integer search requires an integer valid domain')
        return domain, evidence, tolerance, 0.0, None
    if kind != 'piecewise_affine' or domain[0] >= domain[1]:
        raise ValueError('a supported search kind and a valid domain are required')
    text(analysis.get('shape_source'), 'piecewise affine response basis')
    x_tol = num(analysis.get('parameter_tolerance'), 'parameter tolerance')
    if not 0 < x_tol < num(domain[1] - domain[0], 'domain width'):
        raise ValueError('parameter tolerance must be positive and smaller than the domain')
    raw_knots = analysis.get('knots')
    if not isinstance(raw_knots, list):
        raise ValueError('piecewise affine search requires knots')
    knots = [num(x, 'knot') for x in raw_knots]
    if not knots or (knots[0], knots[-1]) != domain or knots != sorted(set(knots)):
        raise ValueError('knots must uniquely span the full valid domain in order')
    return domain, evidence, tolerance, x_tol, knots


def openlca_points(spec, report):
    if report.get('report_type') != 'openlca_parameter_recalculation':
        raise ValueError('expected the existing parameter_sensitivity.py report')
    if report['connection'].get('source_metadata_unchanged') is False:
        raise ValueError('source database metadata changed during the OAT run')
    selections = spec.get('candidate_cases')
    ref_id = text(spec.get('reference_case'), 'reference OAT case')
    if (not isinstance(selections, list) or not selections
            or any(not isinstance(name, str) or not name.strip() for name in selections)
            or len(selections) != len(set(selections)) or ref_id in selections or 'baseline' in selections):
        raise ValueError('candidate OAT case IDs must be distinct and exclude the reference and baseline')
    indexed = {case['id']: case for case in report['cases']}
    if len(indexed) != len(report['cases']) or 'baseline' in indexed:
        raise ValueError('duplicate or reserved OAT case ID')
    reference = report['baseline'] if ref_id == 'baseline' else indexed[ref_id]['calculation']
    study = spec['cases'][0]
    fixed = report['software_and_database_user_asserted']
    declarations = {'functional_unit': 'functional_unit', 'system_boundary': 'system_boundary',
                    'database': 'database_label', 'database_version': 'database_version',
                    'system_model': 'system_model', 'lcia_method_version': 'lcia_version'}
    if any(study[key].strip() != fixed[field] for key, field in declarations.items()):
        raise ValueError('OAT study context differs from the declared comparison')
    if (reference['setup']['impactMethod']['@id'] != study['lcia_method_uuid']
            or reference['functional_unit_user_asserted'] != study['functional_unit']
            or num(reference['setup']['amount'], 'OAT functional-unit amount') <= 0):
        raise ValueError('OAT functional unit or method differs from the declared comparison')
    parameter, category = spec['parameter'], spec['category']

    def selected(calculation):
        impacts = [row for row in calculation['impacts'] if row['category']['@id'] == category['id']]
        if len(impacts) != 1 or impacts[0]['category'].get('refUnit') != category['unit']:
            raise ValueError('selected OAT impact category missing, duplicated or has a different unit')
        return num(impacts[0]['amount'], 'absolute OAT impact')

    reference_record = {'amount': selected(reference), 'case_id': ref_id,
                        'result_id': text(reference.get('result_id'), 'reference result ID')}
    used_ids = {reference_record['result_id']}
    points = []
    for case_id in selections:
        case = indexed[case_id]
        calculation = case['calculation']
        if (any(calculation['setup'][k] != reference['setup'][k] for k in SETUP_FIELDS)
                or any(calculation[k] != reference[k] for k in CONTEXT_FIELDS)):
            raise ValueError(f'{case_id}: OAT reference and candidate calculation contexts differ')
        override = case['override_sent']
        change = case['change_user_supplied']
        if ('context_id' not in parameter or override['name'] != parameter['name']
                or (override.get('context') or {}).get('@id') != parameter['context_id']
                or change.get('unit') != parameter['unit'] or change.get('value') != override.get('value')
                or calculation['setup'].get('parameters') != [override]):
            raise ValueError(f'{case_id}: change does not match the declared parameter and unit')
        result_id = text(calculation.get('result_id'), 'candidate result ID')
        if result_id in used_ids:
            raise ValueError(f'{case_id}: repeated calculation result ID')
        used_ids.add(result_id)
        points.append({'value': override['value'], 'status': 'evaluated', 'amount': selected(calculation),
                       'case_id': case_id, 'result_id': result_id})
    return reference_record, points


def point_records(raw, reference, domain, knots, tolerance, direction):
    if not isinstance(raw, list):
        raise ValueError('candidate evaluations must be a list')
    rows = {}
    for point in raw:
        value = num(point.get('value'), 'parameter value')
        if not domain[0] <= value <= domain[1] or (knots is None and not value.is_integer()):
            raise ValueError(f'{value}: evaluation outside the declared parameter domain')
        if value in rows:
            raise ValueError(f'{value}: duplicate parameter evaluation')
        status = point.get('status')
        row = {'value': value, 'status': status, **{k: point[k] for k in ('case_id', 'result_id', 'source') if k in point}}
        if status == 'failed':
            if point.get('amount') is not None:
                raise ValueError(f'{value}: failed evaluation contains an impact result')
            row.update(amount=None, delta=None, reason=text(point.get('reason'), 'failure reason'))
        elif status == 'evaluated':
            amount = num(point.get('amount'), 'candidate absolute impact')
            delta = num(amount - reference, 'candidate minus reference')
            if abs(delta) <= tolerance:
                order = 'tie'
            else:
                order = 'candidate_better' if (delta < 0) == (direction == 'lower_is_better') else 'candidate_worse'
            row.update(amount=amount, delta=delta, order=order)
        else:
            raise ValueError(f'{value}: expected evaluated or failed')
        rows[value] = row
    return dict(sorted(rows.items()))


def affine_checks(rows, knots, tolerance):
    checks, issues = [], []
    for lo, hi in zip(knots, knots[1:]):
        width = num(hi - lo, 'affine segment width')
        mid = lo + width / 2
        if not lo < mid < hi or any(x not in rows for x in (lo, mid, hi)):
            issues.append({'segment': [lo, hi], 'reason': 'missing endpoints or distinct midpoint'})
            continue
        left, right = rows[lo]['delta'], rows[hi]['delta']
        # A validated affine segment cannot leave the order range of its endpoints.
        allowed_orders = {rows[lo]['order'], rows[hi]['order']}
        if len(allowed_orders) > 1:
            allowed_orders.add('tie')
        for x, row in rows.items():
            if lo < x < hi:
                weight = (x - lo) / width
                prediction = num((1 - weight) * left + weight * right, 'predicted affine delta')
                residual = num(row['delta'] - prediction, 'affine residual')
                checks.append({'value': x, 'segment': [lo, hi], 'predicted_delta': prediction,
                               'observed_delta': row['delta'], 'residual': residual})
                if abs(residual) > tolerance:
                    issues.append({'value': x, 'segment': [lo, hi], 'reason': 'affine response check failed'})
                elif row['order'] not in allowed_orders:
                    issues.append({'value': x, 'segment': [lo, hi],
                                   'reason': 'observed LCIA order contradicts the affine endpoints'})
    return checks, issues


def estimate_roots(rows, knots):
    if knots is None:
        grid = list(rows)
        roots = [(x, 'evaluated_integer', None) for x in grid if rows[x]['order'] == 'tie']
        transitions = [[lo, hi] for lo, hi in zip(grid, grid[1:])
                       if {rows[lo]['order'], rows[hi]['order']} == {'candidate_better', 'candidate_worse'}]
        return roots, [], transitions
    roots, equality = [], []
    order = {x: rows[x]['order'] for x in knots}
    for lo, hi in zip(knots, knots[1:]):
        if order[lo] == order[hi] == 'tie':
            if equality and equality[-1][1] == lo:
                equality[-1][1] = hi
            else:
                equality.append([lo, hi])
        elif {order[lo], order[hi]} == {'candidate_better', 'candidate_worse'}:
            left, right = rows[lo]['delta'], rows[hi]['delta']
            scale = max(abs(left), abs(right))
            ratio = (abs(left) / scale) / (abs(left) / scale + abs(right) / scale)
            roots.append((lo + (hi - lo) * ratio, 'interpolated_crossing', [lo, hi]))
    for x in knots:
        if order[x] == 'tie' and not any(lo <= x <= hi for lo, hi in equality):
            roots.append((x, 'evaluated_knot', None))
    return sorted(roots), equality, []


def coverage(interval, evidence):
    if evidence is None:
        return 'evidence_range_unknown'
    return 'within_evidence_range' if evidence[0] <= interval[0] <= interval[1] <= evidence[1] else 'extrapolation'


def search_domain(raw, reference, domain, evidence, tolerance, x_tol, knots, direction):
    """Use validated domain geometry to check observations and find equality points."""
    rows = point_records(raw, reference, domain, knots, tolerance, direction)
    issues = [{'value': x, 'reason': row['reason']} for x, row in rows.items() if row['status'] == 'failed']
    checks = []
    if not issues:
        if knots is not None:
            checks, issues = affine_checks(rows, knots, tolerance)
        elif len(rows) != int(domain[1]) - int(domain[0]) + 1:
            issues.append({'reason': 'discrete integer grid is incomplete'})
    roots, equality, transitions = [], [], []
    if issues:
        status = 'model_not_computable'
    else:
        candidates, equality, transitions = estimate_roots(rows, knots)
        for value, kind, bracket in candidates:
            if bracket:
                lo, hi = bracket
                close_rows = [row for x, row in rows.items() if lo < x < hi
                              and abs(x - value) <= x_tol and row['order'] == 'tie']
                verified = min(close_rows, key=lambda row: abs(row['value'] - value), default=None)
            else:
                verified = rows[value]
            anchor = verified['value'] if verified else value
            left = next((row for x, row in reversed(rows.items()) if x < anchor), None)
            right = next((row for x, row in rows.items() if x > anchor), None)
            roots.append({'value': value, 'kind': kind, 'bracket': bracket,
                          'verification': 'evaluated_at_root' if verified else 'estimate',
                          'evaluation': verified, 'left_observed': left, 'right_observed': right,
                          'evidence_status': coverage((anchor, anchor), evidence)})
        if equality:
            status = 'within_tolerance_over_domain' if equality == [list(domain)] else 'equality_intervals'
        elif roots:
            status = 'one_root' if len(roots) == 1 else 'multiple_roots'
        elif transitions:
            status = 'no_root_discrete_order_change'
        else:
            status = next(iter(rows.values()))['order'] + '_throughout'
    return {'status': status, 'evaluations': list(rows.values()), 'affine_checks': checks, 'issues': issues,
            'roots': roots, 'equality_intervals': [{'range': pair, 'evidence_status': coverage(pair, evidence)}
                                                   for pair in equality],
            'discrete_order_changes': transitions}


def solve(spec, oat=None):
    domain, evidence, tolerance, x_tol, knots = validate(spec)
    if oat is None:
        source = text(spec.get('result_source'), 'declared absolute results source')
        ref = {'amount': num(spec.get('reference_amount'), 'reference absolute impact'), 'source': source}
        raw = spec['evaluations']
        backend = 'declared_absolute_results'
    else:
        ref, raw = openlca_points(spec, oat)
        backend = 'openlca_one_parameter_recalculation'
    search = search_domain(raw, ref['amount'], domain, evidence, tolerance, x_tol, knots, spec['category']['direction'])
    return {'schema_version': REPORT, 'backend': backend, 'status': search.pop('status'), 'parameter': spec['parameter'],
            'category': spec['category'], 'analysis': spec['analysis'], 'study_contexts': spec['cases'],
            'domain_evidence_status': coverage(domain, evidence),
            'domain_claim_basis': 'declared_checked_piecewise_affine' if knots is not None else 'complete_discrete_grid',
            'reference': ref, **search}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spec', type=Path)
    parser.add_argument('--openlca-report', type=Path, help='output of parameter_sensitivity.py')
    args = parser.parse_args()
    try:
        spec, digest = read_json(args.spec)
        oat, report_digest = read_json(args.openlca_report) if args.openlca_report else (None, None)
        report = solve(spec, oat)
        report['input_sha256'] = {'specification': digest, 'openlca_oat': report_digest}
        print(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False))
        return 2 if report['status'] == 'model_not_computable' else 0
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
