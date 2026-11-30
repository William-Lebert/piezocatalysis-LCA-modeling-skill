"""Hand-calculated anchors and mismatch gate for the public three-mode example."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

EXAMPLE = (Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
           / 'assets/examples/synthetic-mode-comparison')


class SyntheticModeComparisonTests(unittest.TestCase):
    def run_example(self, *args):
        with tempfile.TemporaryDirectory() as cwd:
            return subprocess.run([sys.executable, '-X', 'utf8', str(EXAMPLE / 'run_case.py'), *args],
                                  cwd=cwd, capture_output=True)

    def test_hand_anchors_and_reproducible_output(self):
        run = self.run_example()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(run.stdout, self.run_example().stdout)
        report = json.loads(run.stdout)
        self.assertEqual(report['context_check']['status'], 'declared_contexts_match')
        self.assertEqual(report['lcia'], 'NOT_RUN')
        self.assertEqual(report['independent_reproduction'], 'NOT_EVALUATED')
        expected = {
            'PZC': (10, 10, 1, {'prep-energy': 2, 'ultrasound': 1}, 3),
            'PC': (8, 12.5, 1.25, {'prep-energy': 2.5, 'light': .75}, 3.25),
            'PPC': (16, 6.25, .625, {'prep-energy': 1.25, 'ultrasound': .625, 'light': .375}, 2.25),
        }
        self.assertEqual(set(expected), set(report['cases']))
        for name, (removed, runs, batches, activities, total) in expected.items():
            with self.subTest(case=name):
                case = report['cases'][name]
                foreground = case['foreground']
                self.assertEqual(foreground['removal']['apparent_removed_mg_per_run'], removed)
                self.assertEqual(foreground['treatment']['treatment_runs'], runs)
                self.assertEqual(foreground['treatment']['preparation_batches'], batches)
                electricity = case['electricity_kwh_per_fu']
                self.assertEqual(set(activities), set(electricity['by_activity']))
                for activity, amount in activities.items():
                    self.assertAlmostEqual(electricity['by_activity'][activity], amount)
                self.assertAlmostEqual(electricity['total'], total)

    def test_matching_declarations_cannot_change_the_foreground_functional_unit(self):
        spec = json.loads((EXAMPLE / 'scenarios.json').read_bytes())
        spec['shared_context']['functional_unit'] = '200 mg apparent aqueous removal'
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'wrong-basis.json'
            path.write_text(json.dumps(spec), encoding='utf-8')
            run = self.run_example(str(path))
        self.assertEqual(run.returncode, 1, run.stderr)
        self.assertIn(b'requires the foreground functional unit 100 mg', run.stderr)

    def test_incompatible_functional_unit_type_blocks_even_with_same_caption(self):
        spec = json.loads((EXAMPLE / 'scenarios.json').read_bytes())
        spec['cases'][2]['context'] = {'functional_unit_type': 'catalyst_production'}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'counterexample.json'
            path.write_text(json.dumps(spec), encoding='utf-8')
            run = self.run_example(str(path))
        self.assertEqual(run.returncode, 2, run.stderr)
        data = json.loads(run.stdout)
        self.assertEqual(data['cases'], {})
        self.assertEqual(data['context_check']['issues'][0]['field'], 'functional_unit_type')


if __name__ == '__main__':
    unittest.main()
