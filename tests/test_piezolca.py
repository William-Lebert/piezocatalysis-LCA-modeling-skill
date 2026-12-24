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

    def run_cli(self, *args, script='piezolca.py'):
        return subprocess.run([sys.executable, '-X', 'utf8', str(SCRIPTS / script), *args],
                              cwd=self.root, capture_output=True)

    def test_help_lists_diagnostics_planning_and_explicit_batch_commands(self):
        run = self.run_cli('--help')
        self.assertEqual(run.returncode, 0)
        self.assertIn(b'{doctor,plan,batch,preflight-batch,verify-batch,verify-delivery,review}', run.stdout)
        for command in ('doctor', 'plan', 'batch', 'preflight-batch', 'verify-batch', 'verify-delivery', 'review'):
            self.assertEqual(self.run_cli(command, '--help').returncode, 0)
        self.assertEqual(self.run_cli('run').returncode, 2)

    def test_doctor_supports_offline_use_and_does_not_probe_unspecified_openlca(self):
        run = self.run_cli('doctor')
        self.assertEqual(run.returncode, 0, run.stderr)
        report = json.loads(run.stdout)
        self.assertEqual(report['schema_version'], 'piezolca.doctor/1')
        self.assertEqual(report['workflow_plan']['status'], 'AVAILABLE')
        self.assertEqual(report['guarded_openlca_preflight']['status'], 'NOT_EVALUATED')
        self.assertEqual(report['capabilities'], json.loads(
            self.run_cli('capabilities', script='backend_contract.py').stdout))
        self.assertEqual(list(self.root.iterdir()), [])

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
        self.assertEqual(list(self.root.iterdir()), [])

    def test_plan_matches_existing_cli_before_and_after_resume(self):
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
                                 script='workflow_state.py')
        self.assertEqual(completed.returncode, 0, completed.stderr)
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
