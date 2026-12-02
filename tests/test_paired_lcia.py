from copy import deepcopy
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'
sys.path.insert(0, str(SCRIPTS))
from foreground_lcia import REPORT as LCIA
from foreground_uncertainty import RANDOM_ALGORITHM, REPORT_SCHEMA
from paired_lcia import POLICY, compare, event


def case():
    fu = {'value': 100, 'unit': 'mg'}
    categories = {'a1': 'impact A', 'b1': 'impact B'}
    original = {'schema_version': REPORT_SCHEMA, 'analysis_mode': 'paired_empirical',
                'random_algorithm': RANDOM_ALGORITHM, 'seed': 37, 'paired_observations': {'source': 'Example'},
                'unrepresented_uncertainty': [], 'attempted_samples': 3, 'valid_samples': 3, 'invalid_samples': 0,
                'input_sha256': {'register': 'shared-register', 'plan': 'shared-plan', 'model': 'model-A'},
                'samples': [{'sample_id': n, 'paired_row': n, 'parameter_values': {'p': n}, 'status': 'valid',
                             'foreground': {'functional_unit': fu, 'service': 'apparent_removal'}}
                            for n in (1, 2, 3)]}
    context = {**dict.fromkeys(('database', 'database_sha256', 'openlca_version', 'method_id',
                                'unit_id', 'flow_property_id'), 'test'),
               'amount': 1, 'functional_unit': fu, 'categories': categories, 'samples_sha256': 'A'}

    def make(ledger, hashes, values):
        return {'schema_version': LCIA, 'context': {**context, 'samples_sha256': hashes},
                'seed': 37, 'source_inputs_sha256': ledger['input_sha256'],
                'background_uncertainty_represented': False,
                'attempted_samples': 3, 'calculated_samples': 3, 'invalid_foreground': 0,
                'engine_or_binding_failures': 0, 'samples': [
                    {**{key: source[key] for key in ('sample_id', 'paired_row', 'parameter_values')},
                     'status': 'calculated', 'impacts': [
                         {'category_id': category, 'unit': unit, 'amount': amount}
                         for (category, unit), amount in zip(categories.items(), amounts)]}
                    for source, amounts in zip(ledger['samples'], values)]}

    alt = deepcopy(original)
    alt['input_sha256']['model'] = 'model-B'
    a = make(original, 'A', [(1, 0), (1, 0), (1.5, 1)])
    b = make(alt, 'B', [(1.25, 1), (1.5, 1), (1, 2)])
    policy = {'schema_version': POLICY, 'comparability_basis': 'same synthetic service and method',
              'categories': {key: {'unit': unit, 'direction': 'lower_is_better', 'tie_tolerance': 0.25,
                                   'basis': 'scenario convention'} for key, unit in categories.items()}}
    return a, original, 'A', b, alt, 'B', policy


class PairedLciaTests(unittest.TestCase):
    def test_strict_order_and_inclusive_tie_are_distinct(self):
        args = case()
        result = compare(*args)
        categories = result['categories']
        category_a = categories['a1']['events']
        self.assertEqual(tuple(category_a[name]['count'] for name in
                               ('a_better', 'b_better', 'tie', 'a_less_than_b', 'exact_equal')), (1, 1, 1, 2, 0))
        self.assertEqual(result['categories']['a1']['delta_range'], [-0.5, 0.5])
        self.assertTrue(categories['a1']['observed_rank_reversal'])
        self.assertFalse(categories['b1']['observed_rank_reversal'])
        self.assertEqual(categories['b1']['events']['a_better']['estimate'], 1)
        args[-1]['categories']['b1']['direction'] = 'higher_is_better'
        higher = compare(*args)['categories']['b1']['events']
        self.assertEqual(higher['a_better']['count'], 0)
        self.assertEqual(higher['a_less_than_b']['count'], 3)

    def test_identical_absolute_results_tie_even_for_zero(self):
        a, ledger_a, hash_a, _, _, _, policy = case()
        report = compare(a, ledger_a, hash_a, a, ledger_a, hash_a, policy)
        for category in report['categories'].values():
            self.assertEqual(category['delta_range'], [0, 0])
            self.assertEqual(category['events']['tie']['count'], 3)
            self.assertEqual(category['events']['exact_equal']['count'], 3)
            self.assertFalse(category['observed_rank_reversal'])

    def test_failure_and_category_only_missing_use_separate_denominators(self):
        a, la, ha, b, lb, hb, policy = case()
        b['samples'][0]['impacts'][0]['amount'] = None
        failed = b['samples'][1]
        failed.pop('impacts')
        failed.update(status='failed', stage='calculation', reason='IPC timeout')
        b.update(calculated_samples=2, engine_or_binding_failures=1)
        result = compare(a, la, ha, b, lb, hb, policy)
        info = result['categories']
        self.assertEqual((info['a1']['complete_pairs'], info['b1']['complete_pairs']), (1, 2))
        self.assertEqual(info['a1']['events']['a_better']['worst_case_bounds_among_jointly_valid'], [0, 2/3])
        pair = result['pairs'][1]['categories']['a1']
        self.assertIsNone(pair['delta_a_minus_b'])
        self.assertEqual(pair['issues']['b'], {'stage': 'calculation', 'reason': 'IPC timeout'})
        self.assertEqual(result['pairs'][0]['categories']['a1']['issues']['b']['stage'], 'category')

    def test_all_category_results_missing_has_no_probability_or_interval(self):
        args = case()
        for row in args[3]['samples']:
            row.pop('impacts')
        result = compare(*args)['categories']['a1']
        self.assertEqual(result['complete_pairs'], 0)
        self.assertIsNone(result['delta_range'])
        self.assertIsNone(result['observed_rank_reversal'])
        self.assertEqual(result['events']['a_better'], {
            'count': 0, 'estimate': None, 'wilson_95': None,
            'worst_case_bounds_among_jointly_valid': [0, 1]})

    def test_invalid_foreground_reason_retained_and_excluded(self):
        args = case()
        for result, ledger in [(args[0], args[1]), (args[3], args[4])]:
            ledger['samples'][0].update(status='invalid', reason='mass balance')
            row = result['samples'][0]
            row.pop('impacts')
            row.update(status='invalid_foreground', reason='mass balance')
            ledger.update(valid_samples=2, invalid_samples=1)
            result.update(calculated_samples=2, invalid_foreground=1)
        report = compare(*args)
        self.assertEqual((report['jointly_valid_foreground_pairs'], report['excluded_foreground_pairs']), (2, 1))
        self.assertEqual(report['pairs'][0]['categories']['a1']['issues']['a']['reason'], 'mass balance')

    def test_wilson_matches_independent_frozen_anchors(self):
        endpoints = {0: (0.0, 0.05132795219689037), 71: (0.9486720478031097, 1.0),
                     40: (0.4477154306941805, 0.6725387725484672)}
        for k, expected in endpoints.items():
            with self.subTest(k=k):
                for a, b in zip(event(k, 71, 71)['wilson_95'], expected):
                    self.assertAlmostEqual(a, b, places=11)

    def test_rejects_direction_tolerance_category_and_incompatible_context(self):
        for key, value in [('method_id', 'other'), ('database_sha256', 'other'), ('unit_id', 'other'),
                           ('functional_unit', {'value': 1, 'unit': 'kg'}), ('categories', {'a1': 'different'})]:
            with self.subTest(key=key):
                args = case()
                args[3]['context'][key] = value
                with self.assertRaisesRegex(ValueError, 'incompatible'):
                    compare(*args)
        for key, value, message in [('direction', '?', 'confirmed category direction'),
                                     ('tie_tolerance', -1, 'cannot be negative')]:
            args = case()
            args[-1]['categories']['a1'][key] = value
            with self.assertRaisesRegex(ValueError, message):
                compare(*args)
        for key, value, message in [('unit', 'different', 'invalid LCIA category or unit'),
                                     ('amount', float('nan'), 'finite')]:
            args = case()
            args[0]['samples'][0]['impacts'][0][key] = value
            with self.assertRaisesRegex(ValueError, message):
                compare(*args)

    def test_wrong_ledger_or_misaligned_joint_draw_is_rejected(self):
        args = case()
        args[3]['context']['samples_sha256'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'sampling provenance differs'):
            compare(*args)
        args = case()
        for source in (args[3], args[4]):
            source['samples'][0]['paired_row'] = 10
        with self.assertRaisesRegex(ValueError, 'same joint draw'):
            compare(*args)
        args = case()
        args[4]['input_sha256']['plan'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'same sampling plan'):
            compare(*args)

    def test_supplied_result_ids_must_be_unique_within_each_report(self):
        args = case()
        legacy = compare(*args)
        for report in (args[0], args[3]):
            for sample in report['samples']:
                sample['result_id'] = f"result-{sample['sample_id']}"
        self.assertEqual(compare(*args), legacy)

        samples = args[3]['samples']
        for value, message in [('result-1', 'sample 2: repeated LCIA result ID.*sample 1'),
                               ('  ', 'sample 2: invalid LCIA result ID'),
                               (None, 'sample 2: invalid LCIA result ID')]:
            with self.subTest(value=value):
                samples[1]['result_id'] = value
                with self.assertRaisesRegex(ValueError, message):
                    compare(*args)


if __name__ == '__main__':
    unittest.main()
