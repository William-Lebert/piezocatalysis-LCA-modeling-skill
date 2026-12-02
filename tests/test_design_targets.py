from copy import deepcopy
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from design_targets import SPEC, assess_targets, design_axis, make_cases
from foreground_lcia import UUID_FIELDS
from test_cycle_lifetime import campaign


def design(kind):
    cycle_spec, model, binding = campaign()
    cycle_spec['stops'] = [cycle_spec['stops'][1]]
    binding.update(dict.fromkeys(UUID_FIELDS, 'synthetic-test'))
    if kind == 'dry_yield':
        domain, unit, values, limits = [2, 10], 'g', [4.9, 5, 5.1, 6], [16.15, 7.6]
    else:
        domain, unit, values, limits = [0, 4], 'kWh', [1.9, 2.1, 2.5, 3], [17.15, 8.1]
    spec = {'schema_version': SPEC, 'parameter': {'kind': kind, 'domain': domain, 'unit': unit,
                                                  'source': 'Synthetic settings', 'activity_id': 'prep-electricity'},
            'delta_tolerance': 1e-10, 'coordinate_tolerance': 1e-9, 'check_points': values,
            'targets': {cid: {'unit': units, 'amount': goal, 'source': 'Independent cap'}
                        for (cid, units), goal in zip(binding['categories'].items(), limits)}}
    return spec, model, cycle_spec, binding


def prepared(kind, *, delta_tolerance=None):
    spec, model, cycle_spec, binding = design(kind)
    if delta_tolerance is not None:
        spec['delta_tolerance'] = delta_tolerance
    axis = design_axis(spec, model, cycle_spec, binding)
    cases = make_cases(spec, model, cycle_spec, binding, axis)
    for i, case in enumerate(cases):
        x = case['parameter_value']
        impacts = (2.15+70/x, 5.1+15/x) if kind == 'dry_yield' else (12.15+2*x, 7.1+.5*x)
        case.update(status='calculated', result_id=str(i),
                    impacts=[{'category_id': cid, 'amount': val} for cid, val in zip(binding['categories'], impacts)])
    return cases, spec, cycle_spec, binding, {}, axis


class DesignTargetsTests(unittest.TestCase):
    def test_contradictory_checkpoints_leave_the_design_target_unresolved(self):
        tolerance = 0.125
        for left, right, point, observed in (
            (0.0625, 0.0625, 2, 0.15625),
            (0.15625, 0.15625, 2, 0.0625),
            (-0.15625, 0.09375, 3, 0.140625),
        ):
            with self.subTest(left=left, right=right, point=point, observed=observed):
                cases, spec, cycles, binding, context, axis = prepared(
                    'preparation_electricity', delta_tolerance=tolerance
                )
                spec['targets']['a']['amount'] = 16
                for case in cases:
                    value = case['parameter_value']
                    delta = observed if value == point else left + (right - left) * value / 4
                    impact = next(row for row in case['impacts'] if row['category_id'] == 'a')
                    impact['amount'] = 16 + delta

                result = assess_targets(cases, spec, cycles, binding, context, axis)
                category = result['categories']['a']
                self.assertEqual(category['status'], 'unresolved')
                self.assertIsNone(category['acceptable_interval'])
                self.assertIsNone(category['maximum_acceptable_electricity'])
                self.assertEqual(category['solver']['status'], 'model_not_computable')
                issue, = category['solver']['issues']
                self.assertEqual(issue['value'], point)
                self.assertIn('contradicts the affine endpoints', issue['reason'])
                self.assertEqual(result['same_parameter_tradeoff']['status'], 'unresolved')

    def test_yield_reciprocal_threshold_and_exact_probes(self):
        result = assess_targets(*prepared('dry_yield'))
        self.assertEqual(result['solver_coordinate'], 'reciprocal_batch_yield')
        self.assertEqual(result['same_parameter_tradeoff']['common_interval'], [6, 10])
        for label, wanted in [('a', 5), ('b', 6)]:
            row = result['categories'][label]
            self.assertEqual(row['minimum_acceptable_yield'], wanted)
            self.assertEqual(row['boundaries'][0]['evaluated_parameter_value'], wanted)
            self.assertEqual(row['status'], 'threshold_found')
        root = result['categories']['a']['boundaries'][0]
        self.assertEqual(root['lower_observed']['parameter_value'], 4.9)
        self.assertEqual(root['lower_observed']['order'], 'candidate_worse')
        self.assertEqual(root['higher_observed']['parameter_value'], 5.1)
        self.assertEqual(root['higher_observed']['order'], 'candidate_better')

    def test_electricity_threshold_and_zero_endpoint(self):
        result = assess_targets(*prepared('preparation_electricity'))
        self.assertEqual(result['categories']['a']['maximum_acceptable_electricity'], 2.5)
        self.assertEqual(result['categories']['b']['maximum_acceptable_electricity'], 2)
        first = result['evaluations'][0]
        self.assertEqual(first['parameter_value'], 0)
        self.assertEqual(first['inventory']['prep-electricity']['amount'], 0)
        self.assertEqual(result['same_parameter_tradeoff']['common_interval'], [0, 2])
        root = result['categories']['b']['boundaries'][0]
        self.assertEqual(root['lower_observed']['parameter_value'], 1.9)
        self.assertEqual(root['lower_observed']['order'], 'candidate_better')
        self.assertEqual(root['higher_observed']['parameter_value'], 2.1)
        self.assertEqual(root['higher_observed']['order'], 'candidate_worse')

    def test_foreground_rebuild_changes_only_requested_physical_input(self):
        prepared_yield = prepared('dry_yield')
        for point in prepared_yield[0]:
            x = point['parameter_value']
            self.assertAlmostEqual(point['inventory']['prep-electricity']['amount'], 10/x)
            self.assertAlmostEqual(point['inventory']['precursor']['amount'], 50/x)
            self.assertAlmostEqual(point['inventory']['regeneration-electricity']['amount'], .15)
        prepared_energy = prepared('preparation_electricity')
        for point in prepared_energy[0]:
            self.assertAlmostEqual(point['inventory']['prep-electricity']['amount'], point['parameter_value'])
            self.assertAlmostEqual(point['inventory']['precursor']['amount'], 10)

    def test_unattainable_entire_domain_and_failed_point_are_distinct(self):
        args = prepared('dry_yield')
        spec = args[1]
        spec['targets']['b']['amount'] = 6.5
        spec['targets']['a']['amount'] = 40
        result = assess_targets(*args)
        self.assertEqual(result['categories']['a']['status'], 'entire_domain_acceptable')
        self.assertEqual(result['categories']['a']['minimum_acceptable_yield'], 2)
        self.assertEqual(result['categories']['b']['status'], 'unattainable_in_valid_domain')
        self.assertIsNone(result['categories']['b']['minimum_acceptable_yield'])
        args[0][0].update(status='unavailable', reason='synthetic failed calculation')
        result = assess_targets(*args)
        self.assertEqual(result['categories']['b']['status'], 'unresolved')
        self.assertIn('failed calculation', result['categories']['b']['solver']['issues'][0]['reason'])

    def test_category_conflict_reports_no_common_interval(self):
        args = prepared('preparation_electricity')
        args[1]['targets']['b']['amount'] = 8.6
        args[2]['category_rules']['b']['direction'] = 'higher_is_better'
        result = assess_targets(*args)
        self.assertEqual(result['categories']['a']['acceptable_interval'], [0, 2.5])
        self.assertEqual(result['categories']['b']['acceptable_interval'], [3, 4])
        self.assertEqual(result['same_parameter_tradeoff'],
                         {'status': 'category_targets_conflict', 'common_interval': None})

    def test_invalid_physical_yield_or_electricity_is_rejected(self):
        for low in (0, -1):
            args = design('dry_yield')
            args[0]['parameter']['domain'] = [low, 10]
            with self.subTest(low=low), self.assertRaisesRegex(ValueError, 'strictly positive'):
                design_axis(*args)
        args = design('dry_yield')
        args[0]['check_points'] = [0]
        with self.assertRaisesRegex(ValueError, 'strictly positive'):
            design_axis(*args)
        args = design('preparation_electricity')
        args[0]['parameter']['domain'] = [-1, 4]
        with self.assertRaisesRegex(ValueError, 'nonnegative'):
            design_axis(*args)

    def test_units_inputs_and_target_scope_are_validated(self):
        args = design('dry_yield')
        args[0]['parameter']['unit'] = 'kWh'
        with self.assertRaisesRegex(ValueError, 'g per preparation batch'):
            design_axis(*args)
        args = design('preparation_electricity')
        args[0]['parameter']['activity_id'] = 'precursor'
        with self.assertRaisesRegex(ValueError, 'preparation electricity activity'):
            design_axis(*args)
        args = design('dry_yield')
        args[0]['targets']['b']['amount'] = float('nan')
        with self.assertRaisesRegex(ValueError, 'finite'):
            design_axis(*args)
        args = design('dry_yield')
        args[2]['stops'].append(deepcopy(args[2]['stops'][0]))
        with self.assertRaisesRegex(ValueError, 'fixed stopping point'):
            design_axis(*args)

    def test_extrapolated_threshold_is_preserved_and_labeled(self):
        args = design('dry_yield')
        args[0]['parameter'].update(evidence_range=[6, 10], evidence_source='Fictional evidence')
        expected_axis = design_axis(*args)
        cases, _, cycle_spec, binding, context, _ = prepared('dry_yield')
        result = assess_targets(cases, args[0], cycle_spec, binding, context, expected_axis)
        self.assertEqual(result['categories']['a']['objective_evidence_status'], 'extrapolation')
        self.assertEqual(result['categories']['b']['objective_evidence_status'], 'within_evidence_range')


if __name__ == '__main__':
    unittest.main()
