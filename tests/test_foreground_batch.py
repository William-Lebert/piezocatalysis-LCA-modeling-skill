"""Exercise the batch command through the installed script entry points."""
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
SCRIPTS = SKILL / 'scripts'
EXAMPLE = SKILL / 'assets/examples/synthetic-cycles'


class ForegroundBatchTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name) / 'batch study 中文'
        self.root.mkdir()

    def run_cli(self, script, *args):
        return subprocess.run([sys.executable, '-B', '-X', 'utf8', str(SCRIPTS / script), *map(str, args)],
                              cwd=self.root, capture_output=True)

    def write_batch(self, cases):
        path = self.root / 'batch.json'
        data = {'schema_version': 'piezolca.foreground-batch/1', 'cases': cases}
        path.write_text(json.dumps(data), encoding='utf-8')
        return path

    def case(self, identifier, filename):
        source = self.root / filename
        return {'id': identifier, 'input': filename, 'sha256': sha256(source.read_bytes()).hexdigest(),
                'license_note': 'Fictional regression fixture'}

    def test_public_batch_preserves_inventory_and_censored_results(self):
        manifest = EXAMPLE / 'batch.json'
        result = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', 'fresh output')
        self.assertEqual(result.returncode, 0, result.stderr)
        output = self.root / 'fresh output'
        summary = json.loads(result.stdout)
        self.assertEqual(summary, json.loads((output / 'summary.json').read_bytes()))
        self.assertEqual((output / 'batch-input.json').read_bytes(), manifest.read_bytes())
        self.assertEqual(summary['manifest_sha256'], sha256(manifest.read_bytes()).hexdigest())
        self.assertEqual(summary['lcia_status'], 'NOT_RUN')
        cases = {case['id']: case for case in summary['cases']}
        self.assertEqual(list(cases), ['constant', 'variable-exact', 'variable-censored'])
        self.assertEqual(summary['failure_count'], 0)
        self.assertEqual(cases['constant']['inventory_energy_kwh_per_fu'], 3)
        self.assertIsNone(cases['variable-censored']['inventory_energy_kwh_per_fu'])
        self.assertGreater(cases['variable-censored']['unknown_included_amounts'], 0)
        check = summary['comparability']
        self.assertEqual(check['status'], 'not_comparable')
        self.assertFalse(check['ranking_permitted_by_context_check'])
        self.assertTrue(any(item['field'] == 'functional_unit' and item['status'] == 'mismatch'
                            for item in check['issues']))
        for identifier, case in cases.items():
            with self.subTest(case=identifier):
                source = EXAMPLE / f'{identifier}.json'
                original = self.root / f'{identifier}.csv'
                standalone = self.run_cli('cyclic_foreground.py', source, '--inventory-csv', original)
                self.assertEqual(standalone.returncode, 0, standalone.stderr)
                case_dir = output / identifier
                self.assertEqual(case['status'], 'pass')
                self.assertEqual(case['input_sha256'], sha256(source.read_bytes()).hexdigest())
                self.assertEqual((case_dir / 'foreground-report.json').read_bytes(), standalone.stdout)
                self.assertEqual((case_dir / 'inventory.csv').read_bytes(), original.read_bytes())
                self.assertEqual((case_dir / 'inventory.csv.manifest.json').read_bytes(),
                                 Path(str(original) + '.manifest.json').read_bytes())
                self.assertEqual(case['delivery_status'], 'review_required')
                verification = self.run_cli('research_delivery.py', 'verify', output / case['delivery'])
                self.assertEqual(verification.returncode, 0, verification.stderr)
                self.assertEqual(json.loads(verification.stdout)['status'], 'hashes_match')

    def test_bad_digest_and_bad_foreground_leave_other_cases_runnable(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'valid.json')
        (self.root / 'invalid.json').write_text('{"not": "a foreground"}', encoding='utf-8')
        bad_digest = {**self.case('wrong', 'valid.json'), 'sha256': '0' * 64}
        entries = [bad_digest, self.case('broken', 'invalid.json'), self.case('ok', 'valid.json')]
        result = self.run_cli('piezolca.py', 'batch', self.write_batch(entries), '--output-dir', 'partial')
        self.assertEqual(result.returncode, 2, result.stderr)
        output = self.root / 'partial'
        self.assertTrue((output / 'summary.json').is_file(), result.stderr)
        summary = json.loads((output / 'summary.json').read_bytes())
        wrong, broken, ok = summary['cases']
        self.assertEqual(summary['failure_count'], 2)
        self.assertEqual(wrong['status'], 'failed')
        self.assertIn('input SHA-256', wrong['reason'])
        self.assertEqual(broken['status'], 'failed')
        self.assertIn('system and boundary are required', broken['reason'])
        self.assertEqual(ok['status'], 'pass')
        self.assertEqual(summary['comparability']['status'], 'not_evaluated')
        self.assertEqual({p.name for p in output.iterdir()}, {'ok', 'batch-input.json', 'summary.json'})

    def test_conflicting_or_nonportable_ids_leave_no_output(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'case.json')
        for identifiers in (('Case', 'case'), ('../escape',), ('AUX',)):
            with self.subTest(ids=identifiers):
                manifest = self.write_batch([self.case(item, 'case.json') for item in identifiers])
                result = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', 'rejected')
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertIn(b'case ID', result.stderr)
                self.assertFalse((self.root / 'rejected').exists())

    def test_existing_output_is_left_intact(self):
        output = self.root / 'existing'
        output.mkdir()
        marker = output / 'summary.json'
        marker.write_bytes(b'previous result')
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(marker.read_bytes(), b'previous result')
        self.assertEqual(list(output.iterdir()), [marker])


if __name__ == '__main__':
    unittest.main()
