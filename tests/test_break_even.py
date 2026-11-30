from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from break_even import SPEC, solve
from scenario_comparability import FIELDS


def study():
    return {**dict.fromkeys(FIELDS, 'Fictional context'),
            'functional_unit': '100 mg apparent pollutant removal',
            'functional_unit_type': 'apparent_pollutant_removal',
            'lcia_method_uuid': '55555555-5555-4555-9555-555555555555'}


def fixture(points, *, domain=(0, 4), knots=(0, 4), kind='piecewise_affine', evidence=None):
    return {'schema_version': SPEC,
            'cases': [{**study(), 'id': name} for name in ('reference', 'candidate')],
            'parameter': {'name': 'x', 'unit': 'kWh' if kind == 'piecewise_affine' else 'cycles',
                          'context_id': 'process', 'domain': list(domain), 'domain_source': 'Synthetic domain',
                          'evidence_range': evidence, 'evidence_source': 'Synthetic observed range'},
            'category': {'id': 'cat', 'direction': 'lower_is_better', 'unit': 'fictional units',
                         'direction_source': 'Fictional burden definition'},
            'analysis': {'kind': kind, 'knots': list(knots), 'shape_source': 'Exact small response equations',
                         'delta_tolerance': 1e-10, 'parameter_tolerance': 1e-9},
            'result_source': 'Independent arithmetic', 'reference_amount': 10,
            'evaluations': [{'value': x, 'status': 'evaluated', 'amount': 10 + delta} for x, delta in points]}


class BreakEvenTests(unittest.TestCase):
    def test_affine_root_estimated_and_independently_evaluated(self):
        spec = fixture([(0, -1), (2, 1), (4, 3)], evidence=[0, 2])
        result = solve(spec)
        root, = result['roots']
        self.assertEqual(result['status'], 'one_root')
        self.assertEqual((root['value'], root['bracket'], root['verification']), (1, [0, 4], 'estimate'))
        self.assertEqual((root['left_observed']['order'], root['right_observed']['order']),
                         ('candidate_better', 'candidate_worse'))
        spec['evaluations'].append({'value': 1, 'status': 'evaluated', 'amount': 10})
        verified, = solve(spec)['roots']
        self.assertEqual(verified['verification'], 'evaluated_at_root')
        self.assertEqual(verified['evaluation']['delta'], 0)

    def test_all_better_or_worse_in_valid_domain(self):
        for sign, status in [(-1, 'candidate_better_throughout'), (1, 'candidate_worse_throughout')]:
            with self.subTest(sign=sign):
                result = solve(fixture([(x, sign*(x+1)) for x in (0, 2, 4)]))
                self.assertEqual(result['status'], status)
                self.assertEqual(result['roots'], [])
        spec = fixture([(x, x+1) for x in (0, 2, 4)])
        spec['category']['direction'] = 'higher_is_better'
        self.assertEqual(solve(spec)['status'], 'candidate_better_throughout')

    def test_nonmonotone_multi_root_and_touch_at_knot(self):
        multiple = fixture([(0, 1), (1, 0), (2, -1), (3, 0), (4, 1)], knots=(0, 2, 4))
        report = solve(multiple)
        self.assertEqual(report['status'], 'multiple_roots')
        self.assertEqual([root['value'] for root in report['roots']], [1, 3])
        touch = fixture([(x, abs(x-2)) for x in range(5)], knots=(0, 2, 4))
        root, = solve(touch)['roots']
        self.assertEqual(root['kind'], 'evaluated_knot')
        self.assertEqual(root['left_observed']['order'], root['right_observed']['order'])

    def test_flat_equal_sections_are_reported_as_intervals(self):
        partial = fixture([(0, 0), (1, 0), (2, 0), (3, 1), (4, 2)], knots=(0, 2, 4))
        part = solve(partial)
        self.assertEqual(part['status'], 'equality_intervals')
        self.assertEqual(part['equality_intervals'][0]['range'], [0, 2])
        self.assertEqual(part['roots'], [])
        whole = fixture([(x, 1e-11) for x in (0, 2, 4)])
        self.assertEqual(solve(whole)['status'], 'within_tolerance_over_domain')

    def test_discrete_grid_no_interpolation_and_exact_root(self):
        spec = fixture([(1, 2), (2, 1), (3, -1), (4, -1)], domain=(1, 4), kind='discrete_integer')
        result = solve(spec)
        self.assertEqual(result['status'], 'no_root_discrete_order_change')
        self.assertEqual(result['discrete_order_changes'], [[2, 3]])
        self.assertEqual(result['roots'], [])
        spec['evaluations'][1]['amount'] = 10
        root, = solve(spec)['roots']
        self.assertEqual((root['value'], root['kind']), (2, 'evaluated_integer'))
        spec['evaluations'].pop(1)
        self.assertEqual(solve(spec)['status'], 'model_not_computable')

    def test_missing_nonlinear_and_failed_model_never_claim_no_crossing(self):
        for points in ([(0, -1), (4, 3)], [(0, 1), (2, -2), (4, 1)]):
            with self.subTest(points=points):
                report = solve(fixture(points))
                self.assertEqual(report['status'], 'model_not_computable')
                self.assertEqual(report['roots'], [])
        spec = fixture([(0, -1), (2, 1), (4, 3)])
        spec['evaluations'][1] = {'value': 2, 'status': 'failed', 'reason': 'IPC interrupted'}
        report = solve(spec)
        self.assertEqual(report['issues'], [{'value': 2, 'reason': 'IPC interrupted'}])
        self.assertIsNone(report['evaluations'][1]['delta'])

    def test_outside_observed_range_flags_extrapolation(self):
        result = solve(fixture([(0, -3), (2, -1), (4, 1)], evidence=[0, 2]))
        self.assertEqual(result['domain_evidence_status'], 'extrapolation')
        self.assertEqual(result['roots'][0]['evidence_status'], 'extrapolation')

    def test_incompatible_fu_and_out_of_domain_are_rejected(self):
        spec = fixture([(0, -1), (2, 1), (4, 3)])
        spec['cases'][1]['functional_unit'] = '1 kg production'
        with self.assertRaisesRegex(ValueError, 'functional_unit'):
            solve(spec)
        spec = fixture([(0, -1), (2, 1), (5, 3)])
        with self.assertRaisesRegex(ValueError, 'outside the declared'):
            solve(spec)

    def test_openlca_additional_parameter_unit_and_method_are_checked(self):
        spec = fixture([(0, -1), (2, 1), (4, 3)])
        spec['reference_case'], spec['candidate_cases'] = 'baseline', ['a', 'b', 'c']
        ctx = spec['cases'][0]
        setup = {'target': {'@id': 'system'}, 'impactMethod': {'@id': ctx['lcia_method_uuid']},
                 'amount': 1, 'unit': {'@id': 'service-unit'}, 'flowProperty': {'@id': 'service-property'}}
        fixed = {'functional_unit': ctx['functional_unit'], 'system_boundary': ctx['system_boundary'],
                 'database_label': ctx['database'], 'database_version': ctx['database_version'],
                 'system_model': ctx['system_model'], 'lcia_version': ctx['lcia_method_version']}

        def calculation(case_id, amount, parameters=None):
            return {'setup': {**setup, **({'parameters': parameters} if parameters else {})},
                    'result_id': case_id, 'software': {'version': '2.7.0'}, 'database': {'name': 'fictional'},
                    'functional_unit_user_asserted': ctx['functional_unit'], 'unit_label_user_asserted': 'one service',
                    'impacts': [{'category': {'@id': 'cat', 'refUnit': 'fictional units'}, 'amount': amount}]}

        cases = []
        for case_id, value, amount in [('a', 0, 9), ('b', 2, 11), ('c', 4, 13)]:
            change = {'name': 'x', 'value': value, 'context': {'@id': 'process'}}
            cases.append({'id': case_id, 'override_sent': change, 'change_user_supplied': {'unit': 'kWh', 'value': value},
                          'calculation': calculation(case_id, amount, [change])})
        oat = {'report_type': 'openlca_parameter_recalculation', 'connection': {'source_metadata_unchanged': True},
               'software_and_database_user_asserted': fixed, 'baseline': calculation('baseline', 10), 'cases': cases}
        self.assertEqual(solve(spec, oat)['roots'][0]['value'], 1)
        cases[0]['change_user_supplied']['unit'] = 'W'
        with self.assertRaisesRegex(ValueError, 'parameter and unit'):
            solve(spec, oat)
        cases[0]['change_user_supplied']['unit'] = 'kWh'
        cases[0]['calculation']['setup']['impactMethod'] = {'@id': 'unknown'}
        with self.assertRaisesRegex(ValueError, 'calculation contexts differ'):
            solve(spec, oat)


if __name__ == '__main__':
    unittest.main()
