"""Public entry-point tests for offline diagnostics and planning."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
SCRIPTS = SKILL / 'scripts'


class PiezolcaTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / 'study with spaces'
        self.root.mkdir()
        # A launcher must never resolve bundled dependencies from the working directory.
        for name in ('backend_contract', 'evidence_chain', 'workflow_plan', 'impact_checks'):
            (self.root / (name + '.py')).write_text("raise AssertionError('wrong import')", encoding='utf-8')
        self.original_files = set(self.root.iterdir())

    def run_cli(self, *args, script='piezolca.py', isolated=False):
        flags = ['-I'] if isolated else []
        return subprocess.run([sys.executable, *flags, '-X', 'utf8', str(SCRIPTS / script), *args],
                              cwd=self.root, capture_output=True)

    def test_help_lists_diagnostics_planning_and_explicit_batch_commands(self):
        run = self.run_cli('--help')
        self.assertEqual(run.returncode, 0)
        self.assertIn(b'{doctor,plan,batch,preflight-batch,verify-batch,verify-delivery,review}', run.stdout)
        for command in ('doctor', 'plan', 'batch', 'preflight-batch', 'verify-batch', 'verify-delivery', 'review'):
            self.assertEqual(self.run_cli(command, '--help').returncode, 0)
        self.assertEqual(self.run_cli('run').returncode, 2)

    def test_standalone_scripts_start_in_isolation(self):
        scripts = [p for p in sorted(SCRIPTS.glob('*.py'))
                   if '__main__' in p.read_text(encoding='utf-8')]
        self.assertGreaterEqual(len(scripts), 47)
        for script in scripts:
            with self.subTest(script=script.name):
                result = self.run_cli('--help', script=script.name, isolated=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(b'--help', result.stdout)
        self.assertEqual(set(self.root.iterdir()), self.original_files)

    def test_doctor_supports_offline_use_and_does_not_probe_unspecified_openlca(self):
        run = self.run_cli('doctor')
        self.assertEqual(run.returncode, 0, run.stderr)
        report = json.loads(run.stdout)
        self.assertEqual(report['schema_version'], 'piezolca.doctor/1')
        self.assertEqual(report['workflow_plan']['status'], 'AVAILABLE')
        self.assertEqual(report['guarded_openlca_preflight']['status'], 'NOT_EVALUATED')
        self.assertEqual(report['capabilities'], json.loads(
            self.run_cli('capabilities', script='backend_contract.py').stdout))
        self.assertEqual(set(self.root.iterdir()), self.original_files)

    def test_doctor_reports_missing_environment_and_incomplete_arguments(self):
        missing = self.run_cli('doctor', '--openlca-app', 'absent app.app',
                               '--workspace', 'absent workspace', '--database', 'synthetic')
        self.assertEqual(missing.returncode, 2, missing.stderr)
        preflight = json.loads(missing.stdout)['guarded_openlca_preflight']
        self.assertEqual(preflight['status'], 'BLOCKED')
        self.assertTrue(preflight['reason'])
        incomplete = self.run_cli('doctor', '--database', 'synthetic')
        self.assertEqual(incomplete.returncode, 1)
        self.assertIn(b'provide --openlca-app, --workspace and --database together', incomplete.stderr)
        self.assertEqual(set(self.root.iterdir()), self.original_files)

    def write_plan(self):
        manifest = {
            'schema_version': 'piezolca.workflow-plan/1',
            'stages': {
                'foreground': {
                    'mode': 'foreground', 'run': 'runs/first', 'upstream': [],
                    'inputs': ['case.json'], 'configuration': [],
                    'tool': 'experimental_foreground.py', 'context': {},
                    'outputs': ['foreground.json', 'inventory.csv'], 'review_required': True,
                },
            },
        }
        filename = 'workflow with spaces.json'
        (self.root / filename).write_text(json.dumps(manifest), encoding='utf-8')
        shutil.copyfile(SKILL / 'assets/examples/synthetic-foreground/case-a.json', self.root / 'case.json')
        return filename

    def isolated_json(self, *args, script='piezolca.py', code=0):
        result = self.run_cli(*args, script=script, isolated=True)
        self.assertEqual(result.returncode, code, (script, args, result.stderr))
        return json.loads(result.stdout)

    def test_isolated_backend_capabilities(self):
        self.assertEqual(self.isolated_json('capabilities', script='backend_contract.py'),
                         self.isolated_json('doctor')['capabilities'])

    def test_isolated_workflow_plan(self):
        filename = self.write_plan()
        plan = self.isolated_json('plan', filename, script='workflow_state.py', code=2)
        self.assertEqual(plan, self.isolated_json('plan', filename, code=2))
        self.assertEqual(plan['stages']['foreground']['status'], 'PENDING')
        self.assertFalse((self.root / 'runs').exists())

    def test_isolated_research_delivery(self):
        manifest = SKILL / 'assets/examples/synthetic-cycles/batch.json'
        self.isolated_json('batch', manifest, '--output-dir', 'cycles')
        original = 'cycles/constant/delivery'
        expected = self.isolated_json('verify-delivery', original)
        self.assertEqual(expected['status'], 'hashes_match')
        script = 'research_delivery.py'
        self.assertEqual(self.isolated_json('verify', original, script=script), expected)
        result = self.isolated_json('assemble', original + '/replay-spec.json',
                                    '--output-dir', 'new delivery', script=script)
        self.assertEqual(result['status'], 'review_required')
        self.assertEqual(self.isolated_json('verify', 'new delivery', script=script), expected)

    def test_isolated_cli_runs_all_seven_commands(self):
        examples = SKILL / 'assets/examples'
        manifest = examples / 'synthetic-paired-water-service/paired-batch.json'
        campaigns = examples / 'synthetic-quality/synthetic-campaigns.json'
        invoke = self.isolated_json
        self.assertEqual(invoke('doctor')['guarded_openlca_preflight']['status'], 'NOT_EVALUATED')
        plan = invoke('plan', self.write_plan(), code=2)
        self.assertEqual(plan['stages']['foreground']['status'], 'PENDING')
        self.assertEqual(invoke('preflight-batch', manifest)['failure_count'], 0)
        batch = invoke('batch', manifest, '--output-dir', 'results')
        pair, = batch['comparability']['pairs']
        self.assertAlmostEqual(pair['ppc_minus_pc_kwh_per_m3'], 0.05, delta=1e-12)
        self.assertEqual(invoke('verify-batch', 'results')['status'], 'complete')
        for route in ('PC', 'PPC'):
            delivery = invoke('verify-delivery', f'results/{route}/delivery')
            self.assertEqual(delivery['status'], 'hashes_match')
        self.assertEqual(invoke('review', '--experiments', campaigns)['status'], 'REVIEW_REQUIRED')

    def test_plan_matches_existing_cli_before_and_after_resume(self):
        filename = self.write_plan()
        pending = self.run_cli('plan', str(self.root / filename))
        legacy = self.run_cli('plan', filename, script='workflow_state.py')
        self.assertEqual((pending.returncode, pending.stdout), (legacy.returncode, legacy.stdout))
        self.assertEqual(pending.returncode, 2, pending.stderr)
        stage = json.loads(pending.stdout)['stages']['foreground']
        self.assertEqual(stage['status'], 'PENDING')
        self.assertFalse((self.root / 'runs').exists())
        self.assertTrue(stage['approval_request'])
        approval = {'stage': 'foreground', 'request': stage['approval_request'], 'reviewer': 'synthetic reviewer'}
        (self.root / 'approval.json').write_text(json.dumps(approval), encoding='utf-8')
        completed = self.run_cli('resume', filename, 'foreground', '--approval', 'approval.json',
                                 script='workflow_state.py', isolated=True)
        self.assertEqual(completed.returncode, 0, (completed.stderr, completed.stdout))
        ready = self.run_cli('plan', filename)
        legacy = self.run_cli('plan', filename, script='workflow_state.py')
        self.assertEqual((ready.returncode, ready.stdout), (legacy.returncode, legacy.stdout))
        self.assertEqual(ready.returncode, 0, ready.stderr)

    def test_bad_manifest_keeps_the_legacy_error_exit_and_message(self):
        (self.root / 'invalid.json').write_text('{}', encoding='utf-8')
        for filename in ('invalid.json', 'missing.json'):
            with self.subTest(filename=filename):
                run = self.run_cli('plan', filename)
                legacy = self.run_cli('plan', filename, script='workflow_state.py')
                self.assertEqual(run.returncode, 1)
                self.assertEqual((run.returncode, run.stderr), (legacy.returncode, legacy.stderr))


if __name__ == '__main__':
    unittest.main()
