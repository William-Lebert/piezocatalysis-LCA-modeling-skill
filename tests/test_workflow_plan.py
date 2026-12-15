"""End-to-end portable workflow CLI and legacy-state interoperability."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
CLI = SCRIPTS / 'workflow_state.py'
CASE = SCRIPTS.parent / 'assets/examples/synthetic-foreground/case-b.json'


class PortableWorkflowTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.parent = Path(temp.name)
        self.root = self.parent / 'project'
        self.root.mkdir()
        self.source = self.root / 'electricity.json'
        shutil.copyfile(CASE, self.source)
        for name in ('tool.txt', 'scope.txt', 'software.txt', 'db.json', 'method.json'):
            (self.root / name).write_text(name, encoding='utf-8')
        fixture = {'name': 'test-fixture', 'version': '1', 'files': ['tool.txt']}
        self.data = {
            'schema_version': 'piezolca.workflow-plan/1',
            'stages': {
                'execution': self.stage(
                    'engine', 'runs/engine-1', ['foreground'], [], fixture, ['lcia.json'],
                    context={key: {'id': key + '-1', 'files': [filename]}
                             for key, filename in [('software', 'software.txt'), ('database', 'db.json'),
                                                   ('method', 'method.json')]},
                ),
                'scope': self.stage('manual', 'runs/scope-1', [], ['scope.txt'], fixture, ['scope.json']),
                'foreground': self.stage('foreground', 'runs/foreground-1', [], ['electricity.json'],
                                         'experimental_foreground.py', ['foreground.json', 'inventory.csv']),
            },
        }
        self.stages = self.data['stages']

    @staticmethod
    def stage(mode, run, upstream, inputs, tool, outputs, *, context=None, review=False):
        return {'mode': mode, 'run': run, 'upstream': upstream, 'inputs': inputs, 'configuration': [],
                'tool': copy.deepcopy(tool), 'context': context or {}, 'outputs': outputs,
                'review_required': review}

    def save(self):
        (self.root / 'plan.json').write_text(json.dumps(self.data), encoding='utf-8')

    def command(self, command, *args, code=0):
        run = subprocess.run([sys.executable, '-X', 'utf8', str(CLI), command,
                              str(self.root / 'plan.json'), *map(str, args)],
                             capture_output=True, encoding='utf-8')
        self.assertEqual(run.returncode, code, run.stderr + run.stdout)
        return json.loads(run.stdout) if run.stdout else run.stderr

    def states(self, *, code=0, command='status'):
        return self.command(command, code=code)['stages']

    def capture(self, name, value='synthetic'):
        stage = self.stages[name]
        directory = self.root / stage['run']
        directory.mkdir(parents=True)
        for filename in stage['outputs']:
            (directory / filename).write_text(value, encoding='utf-8')
        self.command('capture', name)

    def warm(self):
        self.save()
        self.command('resume', 'foreground')
        self.capture('scope')
        self.capture('execution')

    def test_portable_resume_matches_direct_builder_and_survives_relocation(self):
        self.warm()
        self.assertTrue(all(row['status'] == 'PASS' for row in self.states().values()))
        expected_csv = self.parent / 'direct.csv'
        direct = subprocess.run([sys.executable, '-X', 'utf8', str(SCRIPTS / 'experimental_foreground.py'),
                                 str(CASE), '--inventory-csv', str(expected_csv)], capture_output=True, check=True)
        outputs = self.root / self.stages['foreground']['run']
        self.assertEqual((outputs / 'inventory.csv').read_bytes(), expected_csv.read_bytes())
        self.assertEqual((outputs / 'foreground.json').read_bytes(), direct.stdout)
        report = json.loads(direct.stdout)
        production = {row['activity_id']: row for row in report['production']['flows']}
        self.assertAlmostEqual(production['prep-energy']['amount'], 200)
        relocated = self.parent / 'moved with spaces'
        self.root.rename(relocated)
        self.root = relocated
        self.assertTrue(all(row['status'] == 'PASS' for row in self.states().values()))
        state_file = self.root / self.stages['foreground']['run'] / 'workflow-state.json'
        self.assertNotIn(str(self.parent), state_file.read_text(encoding='utf-8'))

    def test_electricity_edit_stales_only_consumers_and_resume_uses_new_directory(self):
        self.warm()
        old = self.root / self.stages['foreground']['run'] / 'inventory.csv'
        previous = old.read_bytes()
        case = json.loads(self.source.read_bytes())
        next(flow for flow in case['flows'] if flow['activity_id'] == 'prep-energy')['quantity']['value'] *= 2
        self.source.write_text(json.dumps(case), encoding='utf-8')
        state = self.states(code=2, command='plan')
        self.assertEqual(state['foreground']['reasons'], ['inputs changed'])
        self.assertEqual(state['execution']['reasons'], ['upstream unavailable: foreground'])
        self.assertEqual(state['scope']['status'], 'PASS')
        self.command('resume', 'foreground', code=1)
        self.stages['foreground']['run'] = 'runs/foreground-2'
        self.save()
        self.command('resume', 'foreground')
        state = self.states(code=2)
        self.assertEqual(state['foreground']['status'], 'PASS')
        self.assertEqual(state['execution']['reasons'], ['upstream changed'])
        self.assertEqual(old.read_bytes(), previous)
        report = json.loads((self.root / self.stages['foreground']['run'] / 'foreground.json').read_bytes())
        self.assertAlmostEqual(next(row['amount'] for row in report['production']['flows']
                                    if row['activity_id'] == 'prep-energy'), 400)

    def test_context_tool_configuration_and_paths_are_separate_dependencies(self):
        self.stages['execution']['configuration'] = ['scope.txt']
        self.warm()
        execution = self.stages['execution']
        for key in ('database', 'method', 'software'):
            with self.subTest(key=key):
                existing = execution['context'][key]['id']
                execution['context'][key]['id'] = 'new-' + existing
                self.save()
                state = self.states(code=2)
                self.assertEqual(state['execution']['reasons'], [f'{key} context changed'])
                self.assertEqual(state['foreground']['status'], 'PASS')
                self.assertEqual(state['scope']['status'], 'PASS')
                execution['context'][key]['id'] = existing
        execution['tool']['version'] = '2'
        self.save()
        self.assertEqual(self.states(code=2)['execution']['reasons'], ['tool changed'])
        execution['tool']['version'] = '1'
        (self.root / 'scope.txt').write_text('new settings', encoding='utf-8')
        self.save()
        self.assertEqual(self.states(code=2)['execution']['reasons'], ['configuration changed'])
        (self.root / 'scope.txt').write_text('scope.txt', encoding='utf-8')
        shutil.copyfile(self.source, self.root / 'other-electricity.json')
        self.stages['foreground']['inputs'] = ['other-electricity.json']
        self.save()
        self.assertEqual(self.states(code=2)['foreground']['reasons'], ['inputs changed'])

    def test_explicit_external_input_is_retained_and_missing_evidence_blocks(self):
        external = self.parent / 'meter-source.json'
        self.source.rename(external)
        self.stages['foreground']['inputs'] = [{'external': str(external)}]
        self.warm()
        relocated = self.parent / 'moved'
        self.root.rename(relocated)
        self.root = relocated
        self.assertEqual(self.states()['foreground']['status'], 'PASS')
        external.unlink()
        state = self.states(code=2)
        self.assertIn('dependency unavailable', state['foreground']['reasons'][0])
        self.assertEqual(state['execution']['status'], 'BLOCKED')
        self.assertEqual(state['scope']['status'], 'PASS')

    def test_missing_changed_and_partial_outputs_block_reuse(self):
        self.warm()
        inventory = self.root / self.stages['foreground']['run'] / 'inventory.csv'
        original = inventory.read_bytes()
        inventory.write_bytes(original + b'changed')
        self.assertEqual(self.states(code=2)['foreground']['reasons'], ['output content or paths changed'])
        inventory.unlink()
        self.assertIn('output unavailable', self.states(code=2)['foreground']['reasons'][0])
        inventory.write_bytes(original)
        execution = self.stages['execution']
        execution['run'] = 'runs/engine-2'
        execution['outputs'].append('contribution.json')
        self.save()
        target = self.root / execution['run']
        target.mkdir()
        (target / 'lcia.json').write_text('{}', encoding='utf-8')
        result = self.command('capture', 'execution', code=2)
        self.assertEqual(result['status'], 'FAILED')
        self.assertIn('contribution.json', result['error'])
        self.assertEqual(self.states(code=2)['execution']['status'], 'FAILED')
        execution['run'] = 'runs/engine-3'
        self.save()
        complete = self.root / execution['run']
        complete.mkdir()
        for filename in execution['outputs']:
            (complete / filename).write_text('{}', encoding='utf-8')
        result = self.command('capture', 'execution', '--failure', 'engine terminated', code=2)
        self.assertEqual(result['error'], 'engine terminated')
        self.assertEqual(self.states(code=2)['execution']['status'], 'FAILED')

    def test_failed_offline_attempt_keeps_error_and_blocks_dependents(self):
        self.source.write_text('{}', encoding='utf-8')
        self.save()
        failed = self.command('resume', 'foreground', code=2)
        self.assertEqual(failed['status'], 'FAILED')
        self.assertIn('foreground exited 1', failed['error'])
        rows = self.states(code=2)
        self.assertEqual(rows['foreground']['status'], 'FAILED')
        self.assertEqual(rows['execution']['status'], 'BLOCKED')
        self.command('resume', 'foreground', code=1)
        shutil.copyfile(CASE, self.source)
        self.stages['foreground']['run'] = 'runs/foreground-2'
        self.save()
        self.command('resume', 'foreground')
        self.assertEqual(self.states(code=2)['foreground']['status'], 'PASS')
        state = json.loads((self.root / 'runs/foreground-1/workflow-state.json').read_bytes())
        self.assertEqual(state['status'], 'FAILED')

    def test_approval_bound_to_current_inputs_and_never_automatically_renewed(self):
        self.stages['foreground']['review_required'] = True
        self.save()
        original = self.states(code=2)['foreground']['approval_request']
        self.command('resume', 'foreground', code=1)
        self.assertFalse((self.root / 'runs').exists())
        self.source.write_bytes(self.source.read_bytes() + b'\n')
        current = self.states(code=2)['foreground']['approval_request']
        self.assertNotEqual(original, current)
        path = self.root / 'signoff.json'
        approval = {'stage': 'foreground', 'request': original, 'reviewer': 'synthetic fixture reviewer'}
        path.write_text(json.dumps(approval), encoding='utf-8')
        self.assertIn('current request', self.command('resume', 'foreground', '--approval', path.name, code=1))
        approval['request'] = current
        path.write_text(json.dumps(approval), encoding='utf-8')
        self.command('resume', 'foreground', '--approval', path.name)
        self.assertEqual(self.states(code=2)['foreground']['status'], 'PASS')
        path.unlink()
        self.assertIn('approval unavailable', self.states(code=2)['foreground']['reasons'][0])

    def test_invalid_graph_and_undeclared_artifact_are_rejected_without_execution(self):
        self.stages['foreground']['upstream'] = ['execution']
        self.save()
        self.assertIn('cyclic', self.command('plan', code=1))
        self.stages['foreground']['upstream'] = ['unknown']
        self.save()
        self.assertIn('unknown upstream', self.command('plan', code=1))
        self.stages['foreground']['upstream'] = []
        self.stages['scope']['inputs'] = ['runs/foreground-1/inventory.csv']
        self.save()
        self.assertIn('declared upstream artifact', self.command('plan', code=1))
        self.stages['scope']['inputs'] = ['../scope.txt']
        self.save()
        self.assertIn('project-relative', self.command('plan', code=1))
        self.stages['scope']['inputs'] = ['scope.txt']
        self.stages['scope']['run'] = 'runs/FOREGROUND-1/nested'
        self.save()
        self.assertIn('overlapping run', self.command('plan', code=1))
        self.assertFalse((self.root / 'runs').exists())

    def test_run_path_alias_still_requires_a_declared_upstream(self):
        self.stages['scope']['inputs'] = ['runs/FOREGROUND-1/INVENTORY.CSV']
        self.save()
        self.assertIn('declared upstream artifact', self.command('plan', code=1))
        self.assertFalse((self.root / 'runs').exists())
        self.stages['scope']['upstream'] = ['foreground']
        self.save()
        self.assertEqual(self.states(code=2)['scope']['reasons'], ['upstream unavailable: foreground'])

    def test_approval_path_alias_is_rejected_inside_a_run(self):
        self.stages['scope']['review_required'] = True
        self.save()
        request = self.states(code=2)['scope']['approval_request']
        directory = self.root / self.stages['scope']['run']
        directory.mkdir(parents=True)
        (directory / 'scope.json').write_text('synthetic scope', encoding='utf-8')
        approval = {'stage': 'scope', 'request': request, 'reviewer': 'fixture reviewer'}
        (directory / 'approval.json').write_text(json.dumps(approval), encoding='utf-8')
        error = self.command('capture', 'scope', '--approval', 'runs/SCOPE-1/approval.json', code=1)
        self.assertIn('store approvals outside stage run directories', error)
        self.assertFalse((directory / 'workflow-state.json').exists())

    def test_unicode_alias_of_upstream_output_requires_the_dependency(self):
        self.stages['scope']['run'] = 'runs/café'
        self.stages['scope']['outputs'] = ['résumé.json']
        execution = self.stages['execution']
        execution['inputs'] = ['runs/cafe\u0301/re\u0301sume\u0301.json']
        self.save()
        self.assertIn('declared upstream artifact', self.command('plan', code=1))
        self.assertFalse((self.root / 'runs').exists())

        execution['upstream'] = ['scope']
        self.save()
        self.assertEqual(self.states(code=2)['execution']['reasons'], ['upstream unavailable: scope'])

    def test_unicode_alias_of_run_directory_cannot_contain_approval(self):
        scope = self.stages['scope']
        scope.update(run='runs/café', review_required=True)
        self.save()
        request = self.states(code=2)['scope']['approval_request']
        directory = self.root / scope['run']
        directory.mkdir(parents=True)
        (directory / 'scope.json').write_text('synthetic scope', encoding='utf-8')
        (directory / 'approval.json').write_text(
            json.dumps({'stage': 'scope', 'request': request, 'reviewer': 'fixture reviewer'}),
            encoding='utf-8',
        )
        error = self.command('capture', 'scope', '--approval', 'runs/cafe\u0301/approval.json', code=1)
        self.assertIn('store approvals outside stage run directories', error)
        self.assertFalse((directory / 'workflow-state.json').exists())

    def test_unicode_equivalent_run_directories_overlap(self):
        self.stages['scope']['run'] = 'runs/café'
        self.stages['foreground']['run'] = 'runs/cafe\u0301/nested'
        self.save()
        self.assertIn('overlapping run directories', self.command('plan', code=1))

    def test_unicode_equivalent_output_names_are_duplicates(self):
        self.stages['scope']['outputs'] = ['résumé.json', 're\u0301sume\u0301.json']
        self.save()
        self.assertIn('outputs must be distinct', self.command('plan', code=1))

    def test_engine_is_never_resumed_and_context_requires_file_evidence(self):
        self.save()
        self.command('resume', 'foreground')
        self.assertIn('only the offline', self.command('resume', 'execution', code=1))
        self.assertFalse((self.root / self.stages['execution']['run']).exists())
        self.stages['execution']['context']['database']['files'] = []
        self.save()
        self.assertIn('declared file list', self.command('plan', code=1))

    def test_migrate_verified_legacy_graph_with_unchanged_outputs(self):
        document = self.root / 'original'
        document.mkdir()
        software = self.root / 'tool.txt'
        old_records = {}
        revised_stages = {}
        inputs = [self.source, software]
        for name in ('foreground', 'reporting'):
            output = document / (name + '.csv')
            output.write_text('unchanged,' + name, encoding='utf-8')
            state = document / (name + '.json')
            legacy = [sys.executable, str(CLI), 'record', '--stage', name, '--output', str(output), '--state', str(state)]
            for source in inputs:
                legacy.extend(('--input', str(source)))
            upstream = ['foreground'] if name == 'reporting' else []
            for key in upstream:
                legacy.extend(('--depends-on', str(old_records[key]), '--input', str(document / (key + '.csv'))))
            subprocess.run(legacy, capture_output=True, check=True)
            old_records[name] = state
            declared = [self.source.name] + [f'runs/{key}/{key}.csv' for key in upstream]
            revised_stages[name] = self.stage('manual', f'runs/{name}', upstream, declared,
                                              {'name': 'observed', 'version': '1', 'files': [software.name]},
                                              [output.name])
        self.data['stages'] = revised_stages
        self.save()
        self.stages = revised_stages
        self.command('migrate', 'reporting', old_records['reporting'], code=1)
        for name, legacy in old_records.items():
            old_raw = legacy.read_bytes()
            if name == 'reporting':
                self.stages[name]['inputs'].pop()
                self.save()
                self.assertIn('legacy inputs', self.command('migrate', name, legacy, code=1))
                self.stages[name]['inputs'].append('runs/foreground/foreground.csv')
                self.save()
            self.command('migrate', name, legacy)
            run = self.root / self.stages[name]['run']
            self.assertEqual((run / (name + '.csv')).read_bytes(), (document / (name + '.csv')).read_bytes())
            state = json.loads((run / 'workflow-state.json').read_bytes())
            self.assertEqual(state['legacy_sha256'], hashlib.sha256(old_raw).hexdigest())
            self.assertEqual(legacy.read_bytes(), old_raw)
        relocated = self.parent / 'migrated-moved'
        self.root.rename(relocated)
        self.root = relocated
        self.assertTrue(all(row['status'] == 'PASS' for row in self.states().values()))


class WindowsReservedNameTests(unittest.TestCase):
    """Device-name checks must not depend on PurePath.is_reserved(), removed in Python 3.15."""

    def setUp(self):
        sys.path.insert(0, str(SCRIPTS))
        self.addCleanup(sys.path.remove, str(SCRIPTS))
        from workflow_plan import windows_reserved
        self.reserved = windows_reserved

    def test_device_names_with_case_extensions_and_superscripts(self):
        for name in ('CON', 'con', 'Nul', 'PRN.txt', 'aux.tar.gz', 'com1', 'LPT9', 'CON .txt',
                     'CONIN$', 'conout$', 'COM\u00b9', 'LPT\u00b3', 'NUL:stream'):
            with self.subTest(name=name):
                self.assertTrue(self.reserved(name))

    def test_ordinary_names_are_not_reserved(self):
        for name in ('COM0', 'LPT10', 'CONSOLE', 'console.json', 'case-1', 'nul_case', 'AUXILIARY', '.', ''):
            with self.subTest(name=name):
                self.assertFalse(self.reserved(name))

    def test_matches_standard_library_where_still_available(self):
        from pathlib import PureWindowsPath
        if not hasattr(PureWindowsPath, 'is_reserved'):
            self.skipTest('PurePath.is_reserved() is unavailable')
        import warnings
        for name in ('CON', 'prn.txt', 'COM1', 'LPT\u00b2', 'COM0', 'case-1', 'CONSOLE'):
            with self.subTest(name=name), warnings.catch_warnings():
                warnings.simplefilter('ignore', DeprecationWarning)
                expected = PureWindowsPath(name).is_reserved()
            self.assertEqual(self.reserved(name), expected)


if __name__ == '__main__':
    unittest.main()
