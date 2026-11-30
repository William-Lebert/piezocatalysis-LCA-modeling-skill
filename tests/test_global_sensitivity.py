from copy import deepcopy
from itertools import product
import math
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from global_sensitivity import DESIGN, finite_design, lcia_samples
from foreground_lcia import REPORT as LCIA_SCHEMA
from foreground_uncertainty import REPORT_SCHEMA as FOREGROUND_SCHEMA


def independent_design():
    return {
        'schema_version': DESIGN,
        'source': 'Synthetic declared equal masses',
        'scope': 'Fictional responses in impact units per one test service',
        'input_law': 'independent',
        'parameters': ['x', 'z', 'dummy'],
        'categories': {name: 'test units' for name in ('linear', 'interaction', 'threshold', 'constant')},
        'support': [{
            'parameters': {'x': x, 'z': z, 'dummy': d},
            'absolute_results': {'linear': 2*x+z, 'interaction': x*z,
                                 'threshold': int(x > 0 and z > 0), 'constant': 42},
            'weight': 1,
        } for x, z, d in product((-1, 1), repeat=3)],
    }


def paired_reports():
    counts = [(-1, -1)]*12 + [(1, 1)]*12 + [(1, -1)]*4 + [(-1, 1)]*4
    parameters = [{'x': x, 'z': z} for x, z in counts]
    fu = {'value': 100, 'unit': 'mg'}
    ledger = {'schema_version': FOREGROUND_SCHEMA, 'analysis_mode': 'paired_empirical',
              'random_algorithm': 'Python random.Random (MT19937) with randrange over ordered empirical rows',
              'seed': 37, 'input_sha256': {'model': 'model-digest'}, 'paired_observations': {},
              'unrepresented_uncertainty': [], 'attempted_samples': 33, 'valid_samples': 32,
              'invalid_samples': 1, 'samples': []}
    data = {'schema_version': LCIA_SCHEMA, 'seed': 37, 'source_inputs_sha256': ledger['input_sha256'],
            'context': {**dict.fromkeys(('database', 'database_sha256', 'system_id', 'method_id', 'unit_id'), 'foo'),
                        'samples_sha256': 'ledger-digest', 'amount': 1,
                        'categories': {'category': 'unit'}, 'functional_unit': fu},
            'attempted_samples': 33, 'calculated_samples': 32, 'invalid_foreground': 1,
            'engine_or_binding_failures': 0, 'background_uncertainty_represented': False, 'samples': []}
    for i, (point, pair) in enumerate(zip(parameters, counts), start=1):
        entry = {'sample_id': i, 'paired_row': sorted(set(counts)).index(pair)+1, 'parameter_values': point}
        ledger['samples'].append({**entry, 'status': 'valid', 'foreground': {'functional_unit': fu}})
        item = {'category_id': 'category', 'unit': 'unit', 'amount': point['x']}
        data['samples'].append({**entry, 'status': 'calculated', 'impacts': [item]})
    entry = {'sample_id': 33, 'paired_row': 5, 'parameter_values': {'x': 0, 'z': 2}, 'reason': 'mass check failed'}
    ledger['samples'].append({**entry, 'status': 'invalid'})
    data['samples'].append({**entry, 'status': 'invalid_foreground'})
    return data, ledger


class GlobalSensitivityTests(unittest.TestCase):
    def test_independent_linear_interaction_threshold_and_zero(self):
        outputs = finite_design(independent_design())['outputs']
        anchors = {'linear': (5, (0.8, 0.2), (0.8, 0.2)),
                   'interaction': (1, (0, 0), (1, 1)),
                   'threshold': (3/16, (1/3, 1/3), (2/3, 2/3))}
        for category, (var, first, total) in anchors.items():
            with self.subTest(category=category):
                result = outputs[category]
                self.assertAlmostEqual(result['variance'], var, places=12)
                self.assertEqual(result['interval_status'], 'exact_declared_law')
                for key, measures in [('first_order', first), ('total_order', total)]:
                    for parameter, expected in zip(('x', 'z', 'dummy'), (*measures, 0)):
                        self.assertAlmostEqual(result['effects'][parameter][key], expected, places=12)
        self.assertEqual(outputs['constant']['variance'], 0)
        self.assertIsNone(outputs['constant']['effects']['x']['first_order'])

    def test_correlated_finite_law_shares_dependence_and_rejects_sobol(self):
        case = independent_design()
        case['parameters'] = ['x', 'z']
        case['categories'] = {'effect': 'example'}
        case['input_law'] = 'paired'
        case['support'] = [{'parameters': {'x': x, 'z': z}, 'absolute_results': {'effect': x},
                            'weight': 3 if x == z else 1} for x, z in product((-1, 1), repeat=2)]
        result = finite_design(case)
        self.assertEqual(result['method'], 'shapley')
        effects = result['outputs']['effect']['effects']
        self.assertAlmostEqual(effects['x']['shapley_effect'], 0.875, places=12)
        self.assertAlmostEqual(effects['z']['shapley_effect'], 0.125, places=12)
        case['input_law'] = 'independent'
        with self.assertRaisesRegex(ValueError, 'do not factor'):
            finite_design(case)

    def test_incomplete_or_inconsistent_support_is_rejected(self):
        missing = independent_design()
        missing['support'].pop()
        with self.assertRaisesRegex(ValueError, 'complete Cartesian'):
            finite_design(missing)
        duplicates = independent_design()
        row = deepcopy(duplicates['support'][0])
        row['absolute_results']['linear'] += 1
        duplicates['support'].append(row)
        with self.assertRaisesRegex(ValueError, 'different absolute results'):
            finite_design(duplicates)
        for value in (float('nan'), float('inf'), True):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'finite'):
                invalid = independent_design()
                invalid['support'][0]['absolute_results']['linear'] = value
                finite_design(invalid)

    def test_paired_intervals_reproduce_and_preserve_exclusion(self):
        data, ledger = paired_reports()
        report = lcia_samples(data, ledger, 'ledger-digest', True)
        self.assertEqual(report, lcia_samples(data, ledger, 'ledger-digest', True))
        self.assertEqual(report['excluded_foreground'], [{'sample_id': 33, 'paired_row': 5, 'reason': 'mass check failed'}])
        result = report['outputs']['category']
        self.assertAlmostEqual(result['effects']['x']['shapley_effect'], .875, places=12)
        self.assertAlmostEqual(result['effects']['z']['shapley_effect'], .125, places=12)
        self.assertEqual(result['bootstrap_valid_repeats'], 1000)
        for parameter, expected in [('x', .875), ('z', .125)]:
            low, high = result['shapley_95_percent_intervals'][parameter]
            self.assertLess(low, expected)
            self.assertGreater(high, expected)
        self.assertTrue(math.isclose(sum(item['shapley_effect'] for item in result['effects'].values()), 1))

    def test_perfect_alias_and_constant_parameter_are_explicit(self):
        design = independent_design()
        design['input_law'] = 'paired'
        design['support'] = [
            {'parameters': {'x': x, 'z': x, 'dummy': 1}, 'weight': w,
             'absolute_results': dict.fromkeys(design['categories'], 0.1 if x < 0 else 0.3)}
            for x, w in [(-1, 40), (1, 31)]
        ]
        report = finite_design(design)
        self.assertEqual(report['aliased_parameter_pairs'], [['x', 'z']])
        self.assertEqual(report['constant_parameters'], ['dummy'])
        self.assertEqual(report['outputs']['linear']['effects'],
                         {'x': {'shapley_effect': 0.5}, 'z': {'shapley_effect': 0.5},
                          'dummy': {'shapley_effect': 0.0}})

    def test_reports_reject_unapproved_conditioning_and_bad_provenance_or_response(self):
        data, ledger = paired_reports()
        with self.assertRaisesRegex(ValueError, 'condition-on-valid'):
            lcia_samples(data, ledger, 'ledger-digest', False)
        with self.assertRaisesRegex(ValueError, 'provenance differs'):
            lcia_samples(data, ledger, 'changed-digest', True)
        with self.assertRaisesRegex(ValueError, 'calculation failures'):
            lcia_samples({**data, 'engine_or_binding_failures': 1}, ledger, 'ledger-digest', True)
        for member, value, message in [('paired_row', 44, 'original joint draw'),
                                       ('sample_id', 2, 'original joint draw'),
                                       ('impacts', [{'category_id': 'category', 'unit': 'wrong', 'amount': 1}],
                                        'units differ')]:
            with self.subTest(member=member):
                changed = deepcopy(data)
                changed['samples'][0][member] = value
                with self.assertRaisesRegex(ValueError, message):
                    lcia_samples(changed, ledger, 'ledger-digest', True)
        with self.assertRaisesRegex(ValueError, 'paired empirical'):
            lcia_samples(data, {**ledger, 'analysis_mode': 'deterministic'}, 'ledger-digest', True)


if __name__ == '__main__':
    unittest.main()
