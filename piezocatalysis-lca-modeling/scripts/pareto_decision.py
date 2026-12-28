#!/usr/bin/env python3
"""Screen comparable engineering results by explicit, unweighted objectives."""

import argparse
from itertools import combinations
import json
from pathlib import Path
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import read_json
from engineering_scenarios import SCHEMA as ENGINEERING_SCHEMA
from sensitivity_report import num, obj, text


SPEC = 'piezolca.pareto-spec/1'
REPORT = 'piezolca.pareto/1'


def objectives(spec, context):
    definitions = spec['objectives']
    if not isinstance(definitions, list) or len(definitions) < 2:
        raise ValueError('at least two objectives are required')
    by_id, lcia_ids = {}, set()
    for row in definitions:
        ident = text(row.get('id'), 'objective ID')
        if ident in by_id:
            raise ValueError(f'duplicate objective: {ident}')
        kind = row.get('kind')
        if kind not in ('lcia', 'cost', 'prospective') or row.get('direction') not in ('minimize', 'maximize'):
            raise ValueError(f'{ident}: explicit objective type and direction required')
        unit = text(row.get('unit'), 'objective unit')
        text(row.get('direction_source'), 'objective direction source')
        if kind == 'lcia':
            category = row.get('category_id')
            if category in lcia_ids or context['categories'].get(category) != unit:
                raise ValueError(f'{ident}: engine category or unit differs, or category already used')
            lcia_ids.add(category)
        by_id[ident] = {**row, 'id': ident, 'unit': unit}
    if not lcia_ids:
        raise ValueError('at least one actual LCIA objective is required')
    return by_id


def check_supplement_basis(definition):
    basis = obj(definition.get('basis'), 'metric basis')
    text(basis.get('source'), 'metric basis source')
    if definition['kind'] == 'cost':
        currency = text(basis.get('currency'), 'currency')
        if definition['unit'] != currency + '/FU':
            raise ValueError('cost unit must match the declared currency per FU')
        year = basis.get('price_year')
        if type(year) is not int or year <= 0:
            raise ValueError('positive integer price year required')
        if num(basis.get('discount_rate'), 'discount rate') <= -1:
            raise ValueError('discount rate must be greater than -1')
        scale = obj(basis.get('scale'), 'economic scale')
        if num(scale.get('value'), 'economic scale amount') <= 0:
            raise ValueError('economic scale amount must be positive')
        text(scale.get('unit'), 'economic scale unit')
    else:
        year = basis.get('horizon_year')
        if type(year) is not int or year <= 0:
            raise ValueError('positive integer prospective horizon year required')
        text(basis.get('technology'), 'technology scenario')
        text(basis.get('electricity_source'), 'prospective electricity source')
    return basis


def supplement(definition, entry, scope, basis_issues):
    if definition['id'] in basis_issues:
        return {'status': 'missing', 'reason': basis_issues[definition['id']]}
    if entry is None:
        return {'status': 'missing', 'reason': 'no supplied value for this design and objective'}
    try:
        source = text(entry.get('source'), 'value source')
        for key in ('functional_unit', 'system_boundary'):
            if entry.get(key) != scope[key]:
                raise ValueError(f'supplemental {key} differs from comparison scope')
        if entry.get('unit') != definition['unit'] or entry.get('basis') != definition['basis']:
            raise ValueError('supplemental unit or basis differs from objective declaration')
        evidence = entry.get('evidence_class')
        if (evidence not in ('measured', 'reported', 'calculated', 'scenario')
                or (definition['kind'] == 'prospective' and evidence != 'scenario')):
            raise ValueError('a supported evidence class is required; prospective inputs must be scenarios')
        return {'status': 'available', 'amount': num(entry.get('amount'), 'supplemental amount'),
                'source': source, 'evidence_class': evidence}
    except (ValueError, TypeError, AttributeError, OverflowError) as exc:
        return {'status': 'missing', 'reason': str(exc)}


def pareto(cases, definitions, selected):
    vectors = {}
    excluded = []
    for case in cases:
        measures = case['objectives']
        missing = {key: measures[key]['reason'] for key in selected if measures[key]['status'] != 'available'}
        if missing:
            excluded.append({'id': case['id'], 'missing_objectives': missing})
        else:
            vectors[case['id']] = tuple(
                measures[key]['amount'] if definitions[key]['direction'] == 'minimize' else -measures[key]['amount']
                for key in selected
            )
    ties, tradeoffs, dominance = [], [], []
    for (left, a), (right, b) in combinations(vectors.items(), 2):
        left_wins = [key for key, x, y in zip(selected, a, b) if x < y]
        right_wins = [key for key, x, y in zip(selected, a, b) if y < x]
        if left_wins and right_wins:
            tradeoffs.append({'left': left, 'right': right, 'left_better_on': left_wins, 'right_better_on': right_wins})
        elif left_wins:
            dominance.append({'dominates': left, 'dominated': right, 'strictly_better_on': left_wins})
        elif right_wins:
            dominance.append({'dominates': right, 'dominated': left, 'strictly_better_on': right_wins})
        else:
            ties.append([left, right])
    dominated = {edge['dominated'] for edge in dominance}
    status = 'no_complete_cases' if not vectors else 'complete_subset_only' if excluded else 'complete'
    return {'status': status, 'objectives': list(selected), 'complete_cases': list(vectors),
            'excluded_cases': excluded, 'non_dominated': [key for key in vectors if key not in dominated],
            'dominance': dominance, 'ties': ties, 'tradeoffs': tradeoffs}


def lcia_targets(value, definitions):
    declared = obj(value, 'LCIA targets')
    if not declared:
        raise ValueError('at least one LCIA target is required')
    targets = {}
    for key, target in declared.items():
        definition = definitions.get(key)
        if not definition or definition['kind'] != 'lcia':
            raise ValueError(f'{key}: target requires a declared LCIA objective')
        entry = obj(target, f'{key} target')
        if entry.get('unit') != definition['unit']:
            raise ValueError(f'{key}: target unit differs from the objective')
        targets[key] = {
            'amount': num(entry.get('amount'), f'{key} target amount'),
            'unit': definition['unit'],
            'source': text(entry.get('source'), f'{key} target source'),
            'relation': '<=' if definition['direction'] == 'minimize' else '>=',
        }
    return targets


def screen_lcia_targets(cases, targets):
    counts = dict.fromkeys(('meets_targets', 'outside_targets', 'unresolved'), 0)
    screened = []
    for case in cases:
        checks = {}
        for key, target in targets.items():
            value = case['objectives'][key]
            if value['status'] != 'available':
                checks[key] = {'status': 'unresolved', 'reason': value['reason']}
                continue
            amount = value['amount']
            meets = amount <= target['amount'] if target['relation'] == '<=' else amount >= target['amount']
            checks[key] = {'status': 'meets_target' if meets else 'outside_target',
                           'amount': amount, 'result_id': value['result_id']}
        outcomes = {check['status'] for check in checks.values()}
        if 'outside_target' in outcomes:
            status = 'outside_targets'
        elif 'unresolved' in outcomes:
            status = 'unresolved'
        else:
            status = 'meets_targets'
        counts[status] += 1
        screened.append({'id': case['id'], 'status': status, 'checks': checks})
    return {'targets': targets, 'counts': counts, 'cases': screened}


def analyze(spec, report, report_hash):
    if spec.get('schema_version') != SPEC or report.get('schema_version') != ENGINEERING_SCHEMA:
        raise ValueError('expected Pareto specification and engineering scenario report')
    if 'weights' in spec:
        raise ValueError('Pareto comparisons use unweighted objective vectors')
    if spec.get('engineering_report_sha256') != report_hash:
        raise ValueError('engineering report digest differs')
    live = obj(report.get('openlca_recalculation'), 'actual openLCA recalculation')
    context = obj(live['context'], 'live context')
    base = report['baseline']
    scope = {'functional_unit': base['functional_unit'], 'system_boundary': base['boundary']}
    text(scope['system_boundary'], 'system boundary')
    for key, value in scope.items():
        if spec.get(key) != value:
            raise ValueError(f'comparison {key} differs from source')
    if scope['functional_unit'] != context['functional_unit'] or num(context['amount'], 'calculation amount') != 1:
        raise ValueError('actual functional unit differs from the declared comparison')
    for key in ('database_sha256', 'method_id', 'system_id', 'unit_id', 'service'):
        text(context.get(key), 'actual ' + key)
    if live.get('background_uncertainty_represented') is not False:
        raise ValueError('expected fixed-background T-1104 context')
    definitions = objectives(spec, context)
    targets = lcia_targets(spec['lcia_targets'], definitions) if 'lcia_targets' in spec else {}
    supplemental = {key: row for key, row in definitions.items() if row['kind'] != 'lcia'}
    basis_issues = {}
    for key, definition in supplemental.items():
        try:
            check_supplement_basis(definition)
        except (ValueError, TypeError, AttributeError, OverflowError) as exc:
            basis_issues[key] = str(exc)
    declarations = report['scenarios']
    calculations = [live['baseline'], *live['scenarios']]
    if len(declarations) + 1 != len(calculations):
        raise ValueError('scenario declarations and absolute calculations differ')
    original = [{'id': 'baseline', 'label': 'Baseline', 'input_sha256': base['sha256'],
                 'functional_unit_and_boundary_match': True, 'electricity_grid_changed': False},
                *declarations]
    if len({d['id'] for d in original}) != len(original):
        raise ValueError('design IDs must be unique')
    supplied = obj(spec.get('supplemental_values', {}), 'supplemental values')
    if supplied.keys() - {d['id'] for d in original}:
        raise ValueError('supplemental values reference unknown designs')
    cases, assumptions, result_ids = [], [], set()
    for index, (declared, calculation) in enumerate(zip(original, calculations)):
        ident = declared['id']
        role = 'baseline' if index == 0 else 'scenario'
        if (calculation['id'] != ident or calculation['role'] != role
                or calculation['effective_input_sha256'] != declared['input_sha256']):
            raise ValueError(f'{ident}: effective input or calculation linkage differs')
        effective = (declared.get('scale_up') or {}).get('effective_foreground')
        compatible = (declared['functional_unit_and_boundary_match'] is True
                      and declared['electricity_grid_changed'] is False
                      and (effective is None or (effective['treatment_target'] == scope['functional_unit']
                                                 and effective['boundary'] == scope['system_boundary'])))
        reason = 'functional unit, boundary or background context differs'
        impacts, result_id = {}, None
        if compatible and calculation['status'] == 'calculated':
            result_id = text(calculation.get('result_id'), 'actual result ID')
            if result_id in result_ids:
                raise ValueError(f'{ident}: repeated result ID')
            result_ids.add(result_id)
            entries = calculation.get('impacts')
            if entries is None:
                entries = []
            if not isinstance(entries, list):
                raise ValueError(f'{ident}: invalid absolute LCIA list')
            for item in entries:
                category = item['category_id']
                if (category in impacts or category not in context['categories']
                        or item['unit'] != context['categories'][category]):
                    raise ValueError(f'{ident}: duplicate or incompatible engine category or unit')
                impacts[category] = item.get('amount')
            reason = 'category absolute result absent'
        elif compatible:
            reason = text(calculation.get('reason'), 'calculation failure reason')
        entries = obj(supplied.get(ident, {}), 'design supplemental values')
        if entries.keys() - supplemental.keys():
            raise ValueError(f'{ident}: unknown supplemental objective')
        values = {}
        for key, definition in definitions.items():
            if definition['kind'] == 'lcia':
                amount = impacts.get(definition['category_id'])
                value = ({'status': 'missing', 'reason': reason} if amount is None
                         else {'status': 'available', 'amount': num(amount, 'absolute engine impact'),
                               'result_id': result_id, 'source': 'T-1104 openLCA calculation'})
            else:
                value = (supplement(definition, entries.get(key), scope, basis_issues) if compatible
                         else {'status': 'missing', 'reason': reason})
                if value.get('evidence_class') == 'scenario':
                    assumptions.append({'id': ident, 'objective': key, 'amount': value['amount'],
                                        'unit': definition['unit'], 'source': value['source']})
            values[key] = {**value, 'unit': definition['unit'], 'direction': definition['direction']}
        engineering = [p for p in declared.get('parameters', [])
                       if p.get('evidence_class') == 'scenario' or p.get('basis') != 'experimental_measurement']
        cases.append({'id': ident, 'label': declared['label'], 'input_sha256': declared['input_sha256'],
                      'objectives': values, 'engineering_assumptions': engineering})

    lcia = [k for k, v in definitions.items() if v['kind'] == 'lcia']
    costs = [k for k, v in definitions.items() if v['kind'] == 'cost']
    prospective = [k for k, v in definitions.items() if v['kind'] == 'prospective']
    views = {'lcia_only': pareto(cases, definitions, lcia)}
    if costs:
        views['including_sourced_costs'] = pareto(cases, definitions, lcia + costs)
    if prospective:
        views['including_prospective_scenario'] = pareto(cases, definitions, lcia + costs + prospective)
    result = {'schema_version': REPORT, 'source_report_sha256': report_hash,
              'scope': {**scope, 'openlca': context}, 'definitions': definitions,
              'comparisons': views, 'cases': cases, 'supplemental_scenario_assumptions': assumptions,
              'comparison_basis': 'exact submitted numeric precision, per view complete cases, no weights'}
    if targets:
        result['lcia_target_screen'] = screen_lcia_targets(cases, targets)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('spec', type=Path)
    parser.add_argument('--engineering-report', type=Path, required=True)
    args = parser.parse_args()
    try:
        spec, spec_hash = read_json(args.spec)
        source, source_hash = read_json(args.engineering_report)
        report = analyze(spec, source, source_hash)
        report['spec_sha256'] = spec_hash
        print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))
        return 2 if any(view['excluded_cases'] for view in report['comparisons'].values()) else 0
    except (OSError, ValueError, TypeError, KeyError, OverflowError, AttributeError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
