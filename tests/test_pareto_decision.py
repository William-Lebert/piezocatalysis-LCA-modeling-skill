from copy import deepcopy
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from engineering_scenarios import SCHEMA
from pareto_decision import SPEC, analyze, pareto


def example():
    fu = {'unit': 'mg', 'value': 100.0}
    scope = {'functional_unit': fu, 'system_boundary': 'Synthetic fixed boundary'}
    values = [('baseline', 16.9, 13.1), ('bound', 13.3625, 20.325), ('unbound', 16.9, 13.1)]
    rows = [{'role': 'baseline' if i == 0 else 'scenario', 'id': ident, 'effective_input_sha256': f'input-{ident}',
             'status': 'calculated', 'result_id': f'engine-{ident}',
             'impacts': [{'category_id': cid, 'unit': unit, 'amount': impact}
                         for cid, unit, impact in [('a', 'A units', a), ('b', 'B units', b)]]}
            for i, (ident, a, b) in enumerate(values)]
    scenarios = [{'id': ident, 'label': ident, 'input_sha256': f'input-{ident}',
                  'functional_unit_and_boundary_match': True, 'electricity_grid_changed': False}
                 for ident, _, _ in values[1:]]
    context = {**dict.fromkeys(('database_sha256', 'method_id', 'system_id', 'unit_id', 'service'), 'synthetic'),
               'functional_unit': fu, 'amount': 1, 'categories': {'a': 'A units', 'b': 'B units'}}
    report = {'schema_version': SCHEMA, 'baseline': {'functional_unit': fu, 'boundary': scope['system_boundary'],
                                                     'sha256': 'input-baseline'}, 'scenarios': scenarios,
              'openlca_recalculation': {'context': context, 'background_uncertainty_represented': False,
                                       'baseline': rows[0], 'scenarios': rows[1:]}}
    spec = {'schema_version': SPEC, 'engineering_report_sha256': 'fixture-digest', **scope,
            'objectives': [
                {'id': name, 'kind': 'lcia', 'category_id': cid, 'direction': 'minimize', 'unit': unit,
                 'direction_source': 'Synthetic burden'}
                for name, cid, unit in (('impact-a', 'a', 'A units'), ('impact-b', 'b', 'B units'))
            ]}
    cost_basis = {'currency': 'USD', 'price_year': 2025, 'discount_rate': 0.05,
                  'scale': {'value': 100, 'unit': 'FU/year'}, 'source': 'Synthetic assumption'}
    future_basis = {'horizon_year': 2035, 'technology': 'Synthetic tech',
                    'electricity_source': 'Named fictitious source', 'source': 'Synthetic scenario'}
    spec['objectives'].extend([
        {'id': 'cost', 'kind': 'cost', 'unit': 'USD/FU', 'direction': 'minimize',
         'direction_source': 'Economic perspective', 'basis': cost_basis},
        {'id': 'future', 'kind': 'prospective', 'unit': 'score units', 'direction': 'maximize',
         'direction_source': 'Performance measure', 'basis': future_basis}])
    spec['supplemental_values'] = {
        ident: {key: {**scope, 'basis': deepcopy(basis), 'amount': amount,
                      'unit': unit, 'evidence_class': 'scenario', 'source': 'Synthetic scalar'}
                for key, basis, amount, unit in [('cost', cost_basis, cost, 'USD/FU'),
                                                  ('future', future_basis, future, 'score units')]}
        for ident, cost, future in [('baseline', 1, .8), ('bound', 1.8, .9), ('unbound', 1.2, .7)]
    }
    return spec, report


class ParetoTests(unittest.TestCase):
    def test_category_ties_cost_dominance_and_tradeoffs(self):
        spec, report = example()
        result = analyze(spec, report, 'fixture-digest')
        env = result['comparisons']['lcia_only']
        self.assertEqual(env['non_dominated'], ['baseline', 'bound', 'unbound'])
        self.assertEqual(env['ties'], [['baseline', 'unbound']])
        self.assertEqual(len(env['tradeoffs']), 2)
        costs = result['comparisons']['including_sourced_costs']
        self.assertEqual(costs['non_dominated'], ['baseline', 'bound'])
        self.assertEqual(costs['dominance'], [{'dominates': 'baseline', 'dominated': 'unbound',
                                               'strictly_better_on': ['cost']}])
        self.assertEqual(len(result['supplemental_scenario_assumptions']), 6)

    def test_larger_objective_reverses_which_case_dominates(self):
        objectives = {'x': {'direction': 'maximize'}, 'y': {'direction': 'minimize'}}
        cases = [{'id': ident, 'objectives': {'x': {'status': 'available', 'amount': x},
                                             'y': {'status': 'available', 'amount': y}}}
                 for ident, x, y in [('a', 5, 0), ('b', 3, 0)]]
        result = pareto(cases, objectives, list(objectives))
        self.assertEqual(result['non_dominated'], ['a'])
        objectives['x']['direction'] = 'minimize'
        self.assertEqual(pareto(cases, objectives, list(objectives))['non_dominated'], ['b'])

    def test_missing_engine_result_is_not_zero_or_dominated(self):
        spec, report = example()
        calculation = report['openlca_recalculation']['baseline']
        calculation['impacts'][0]['amount'] = None
        out = analyze(spec, report, 'fixture-digest')
        self.assertNotIn('amount', out['cases'][0]['objectives']['impact-a'])
        env = out['comparisons']['lcia_only']
        self.assertEqual(env['status'], 'complete_subset_only')
        self.assertEqual(env['excluded_cases'][0]['id'], 'baseline')
        self.assertFalse(any(d['dominated'] == 'baseline' for d in env['dominance']))

    def test_all_missing_does_not_produce_frontier(self):
        spec, report = example()
        for c in [report['openlca_recalculation']['baseline'], *report['openlca_recalculation']['scenarios']]:
            c['impacts'] = None
        out = analyze(spec, report, 'fixture-digest')
        self.assertTrue(all(v['status'] == 'no_complete_cases' and not v['non_dominated']
                            for v in out['comparisons'].values()))

    def test_missing_optional_sources_and_incompatible_basis_preserve_lcia(self):
        spec, report = example()
        spec['supplemental_values']['unbound']['future']['source'] = None
        spec['supplemental_values']['baseline']['cost']['basis']['price_year'] = 2024
        result = analyze(spec, report, 'fixture-digest')
        self.assertFalse(result['comparisons']['lcia_only']['excluded_cases'])
        cost = result['cases'][0]['objectives']['cost']
        self.assertIn('basis differs', cost['reason'])
        future = result['cases'][2]['objectives']['future']
        self.assertIn('value source', future['reason'])
        self.assertNotIn('amount', future)
        spec['objectives'][2]['basis']['source'] = None
        result = analyze(spec, report, 'fixture-digest')
        self.assertEqual(result['comparisons']['including_sourced_costs']['status'], 'no_complete_cases')

    def test_rejects_boundary_hash_directions_weights_and_incompatible_units(self):
        for key, value, message in [('system_boundary','other','system_boundary differs'),
                                    ('functional_unit',{'value': 1,'unit':'g'},'functional_unit differs'),
                                    ('engineering_report_sha256','other','digest differs'),
                                    ('weights',[1, 1],'unweighted')]:
            spec, report = example()
            spec[key] = value
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, message):
                analyze(spec, report, 'fixture-digest')
        spec, report = example()
        spec['objectives'][0]['direction'] = None
        with self.assertRaisesRegex(ValueError, 'objective type and direction'):
            analyze(spec, report, 'fixture-digest')
        spec, report = example()
        report['openlca_recalculation']['baseline']['impacts'][0]['unit'] = 'other'
        with self.assertRaisesRegex(ValueError, 'category or unit'):
            analyze(spec, report, 'fixture-digest')

    def test_unavailable_calculation_and_changed_electricity_retain_own_reasons(self):
        spec, report = example()
        report['openlca_recalculation']['scenarios'][0].update(status='unavailable', reason='missing characterization')
        report['scenarios'][1]['electricity_grid_changed'] = True
        result = analyze(spec, report, 'fixture-digest')
        self.assertEqual(result['cases'][1]['objectives']['impact-a']['reason'], 'missing characterization')
        self.assertIn('context differs', result['cases'][2]['objectives']['cost']['reason'])
        self.assertEqual(result['comparisons']['lcia_only']['non_dominated'], ['baseline'])
        self.assertEqual(result['comparisons']['lcia_only']['status'], 'complete_subset_only')

    def test_rejects_mismatched_input_and_result_id(self):
        spec, report = example()
        report['openlca_recalculation']['scenarios'][0]['effective_input_sha256'] = 'other'
        with self.assertRaisesRegex(ValueError, 'calculation linkage differs'):
            analyze(spec, report, 'fixture-digest')
        spec, report = example()
        report['openlca_recalculation']['scenarios'][0]['result_id'] = 'engine-baseline'
        with self.assertRaisesRegex(ValueError, 'repeated result ID'):
            analyze(spec, report, 'fixture-digest')

    def test_lcia_targets_use_inclusive_limits_and_keep_pareto_results(self):
        spec, report = example()
        spec['objectives'][1]['direction'] = 'maximize'
        legacy = analyze(spec, report, 'fixture-digest')
        spec['lcia_targets'] = {
            'impact-a': {'amount': 16.9, 'unit': 'A units', 'source': 'Synthetic upper limit'},
            'impact-b': {'amount': 20.325, 'unit': 'B units', 'source': 'Synthetic lower limit'},
        }
        screened = analyze(spec, report, 'fixture-digest')
        screen = screened.pop('lcia_target_screen')
        self.assertEqual(screened, legacy)
        self.assertEqual(screen['counts'], {'meets_targets': 1, 'outside_targets': 2, 'unresolved': 0})
        self.assertEqual(screen['targets']['impact-a']['relation'], '<=')
        self.assertEqual(screen['targets']['impact-b']['relation'], '>=')
        base, bound, control = screen['cases']
        self.assertEqual([row['status'] for row in (base, bound, control)],
                         ['outside_targets', 'meets_targets', 'outside_targets'])
        self.assertEqual(base['checks']['impact-a'],
                         {'status': 'meets_target', 'amount': 16.9, 'result_id': 'engine-baseline'})
        self.assertEqual(bound['checks']['impact-b']['status'], 'meets_target')

        report['openlca_recalculation']['baseline']['impacts'][0]['amount'] = None
        report['openlca_recalculation']['scenarios'][1]['impacts'][1]['amount'] = None
        screen = analyze(spec, report, 'fixture-digest')['lcia_target_screen']
        self.assertEqual(screen['counts'], {'meets_targets': 1, 'outside_targets': 1, 'unresolved': 1})
        self.assertEqual(screen['cases'][0]['status'], 'outside_targets')
        self.assertEqual(screen['cases'][2]['checks']['impact-b'],
                         {'status': 'unresolved', 'reason': 'category absolute result absent'})

    def test_lcia_targets_require_a_known_lcia_objective_unit_finite_limit_and_source(self):
        entry = {'amount': 1, 'unit': 'A units', 'source': 'Synthetic threshold'}
        for definitions, error in [
            ({}, 'at least one LCIA target'),
            ({'unknown': entry}, 'target requires a declared LCIA objective'),
            ({'cost': entry}, 'target requires a declared LCIA objective'),
            ({'impact-a': {**entry, 'unit': 'other'}}, 'unit differs'),
            ({'impact-a': {**entry, 'amount': float('inf')}}, 'finite'),
            ({'impact-a': {**entry, 'amount': True}}, 'finite JSON number'),
            ({'impact-a': {**entry, 'source': ''}}, 'target source'),
        ]:
            spec, report = example()
            spec['lcia_targets'] = definitions
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                analyze(spec, report, 'fixture-digest')


if __name__ == '__main__':
    unittest.main()
