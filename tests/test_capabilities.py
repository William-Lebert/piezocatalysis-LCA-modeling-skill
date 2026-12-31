"""The static operation contract is independently readable and matches the native CLI."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'piezocatalysis-lca-modeling'
DECLARATION = SKILL / 'assets/capabilities.json'
sys.path.insert(0, str(ROOT / 'tools'))
sys.path.insert(0, str(SKILL / 'scripts'))
sys.path.insert(0, str(SKILL / 'assets/examples/synthetic-capabilities'))
import build_source_archive as builder
from inspect_package import inspect_package


class CapabilityTests(unittest.TestCase):
    def test_static_discovery_without_importing_skill_or_loading_site(self):
        code = """import json, pathlib, sys
data = json.loads(pathlib.Path(sys.argv[1]).read_bytes())
print(json.dumps([data['product'], data['software_version'], data['release_stage'], data['entrypoint'],
                  [op['id'] for op in data['operations'] if not op['requires_engine']]]))
"""
        with tempfile.TemporaryDirectory() as directory:
            run = subprocess.run([sys.executable, '-I', '-B', '-S', '-c', code, str(DECLARATION)],
                                 cwd=directory, capture_output=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(json.loads(run.stdout), [
                SKILL.name, '2.8.0', 'release', 'scripts/piezolca.py',
                ['doctor', 'plan', 'batch', 'preflight-batch', 'verify-batch', 'verify-delivery', 'review',
                 'screen-pair']])
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_regeneration_and_parser_parameters_match(self):
        import piezolca
        data = json.loads(DECLARATION.read_bytes())
        self.assertEqual(DECLARATION.read_bytes(), builder.capability_bytes(SKILL))
        self.assertEqual(data['schema_version'], 'piezolca.capabilities/1')
        self.assertTrue((SKILL / data['entrypoint']).is_file())
        self.assertEqual(data['dependencies'], [])
        parser = piezolca.build_parser()
        commands, = [a for a in parser._actions if isinstance(a, argparse._SubParsersAction)]
        self.assertEqual(list(commands.choices), [op['id'] for op in data['operations']])
        for op in data['operations']:
            with self.subTest(operation=op['id']):
                actions = [a for a in commands.choices[op['id']]._actions if a.dest != 'help']
                self.assertEqual(len(actions), len(op['arguments']))
                for action, arg in zip(actions, op['arguments']):
                    self.assertEqual(action.option_strings or [action.dest], [arg['name']])
                    self.assertEqual(action.required, arg['required'])
                    self.assertIs(action.default, arg['default'])
                    self.assertEqual(isinstance(action, argparse._AppendAction), arg.get('repeatable', False))
                    kind = 'flag' if action.nargs == 0 else {Path: 'path', int: 'integer', None: 'string'}[action.type]
                    self.assertEqual(kind, arg['type'])
                self.assertEqual(op['read_only'], op['id'] != 'batch')
                self.assertEqual(op['requires_new_directory'], op['id'] == 'batch')
                for asset in op['examples']:
                    self.assertTrue((SKILL / asset).is_file(), asset)
        by_id = {op['id']: op for op in data['operations']}
        self.assertTrue(by_id['review']['modes']['live']['requires_engine'])
        self.assertFalse(by_id['review']['modes']['offline']['requires_engine'])
        self.assertIsNone(by_id['plan']['schema_path'])
        self.assertIsNone(by_id['verify-delivery']['schema_path'])
        self.assertIsNone(by_id['verify-batch']['schema_path'])
        self.assertEqual(by_id['verify-batch']['modes']['--evidence']['schema_path'], 'summary.schema_version')

    def test_plan_example_is_pending_and_keeps_scientific_review_separate(self):
        example = SKILL / 'assets/examples/synthetic-foreground/plan.json'
        result = subprocess.run([sys.executable, '-B', '-I', str(SKILL / 'scripts/piezolca.py'),
                                 'plan', str(example)], capture_output=True)
        self.assertEqual((result.returncode, result.stderr), (2, b''))
        plan = json.loads(result.stdout)
        self.assertEqual(plan['stages']['foreground']['status'], 'PENDING')
        self.assertEqual(plan['scientific_review'], 'NOT_EVALUATED')
        self.assertNotIn('schema_version', plan)

    def test_no_query_command_and_screening_requires_explicit_arguments(self):
        for request in ('capabilities', 'screen-pair'):
            with self.subTest(request=request):
                result = subprocess.run([sys.executable, '-B', '-I', str(SKILL / 'scripts/piezolca.py'), request],
                                        capture_output=True)
                self.assertEqual((result.returncode, result.stdout), (2, b''))
                self.assertIn(request.encode(), result.stderr)


class ConsumerTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.skill = Path(temporary.name) / SKILL.name
        self.archive = self.skill.with_suffix('.zip')
        (self.skill / 'scripts').mkdir(parents=True)
        (self.skill / 'assets').mkdir()
        self.entry = self.skill / 'scripts/piezolca.py'
        self.entry.write_text("raise AssertionError('selected program must never run')", encoding='utf-8')
        self.data = json.loads(DECLARATION.read_bytes())
        self.declaration = self.skill / 'assets/capabilities.json'

    def pack(self, data):
        if data is not None:
            self.declaration.write_text(json.dumps(data), encoding='utf-8')
        with zipfile.ZipFile(self.archive, 'w') as package:
            for path in self.skill.rglob('*'):
                if path.is_file():
                    package.write(path, path.relative_to(self.skill.parent))
        return hashlib.sha256(self.archive.read_bytes()).hexdigest()

    def inspect(self, digest, version='2.8.0', operation='doctor'):
        return inspect_package(self.archive, self.skill, version=version,
                               archive_sha256=digest, operation=operation)

    def test_screening_requires_current_declaration_and_read_only_policy(self):
        digest = self.pack(self.data)
        self.assertEqual(self.inspect(digest, operation='screen-pair'), self.entry)
        op = next(o for o in self.data['operations'] if o['id'] == 'screen-pair')
        self.assertEqual(op['input'], ['piezolca.foreground-batch-result/2', 'piezolca.pair-screen-spec/1'])
        self.assertEqual(op['output'], 'piezolca.pair-screen-result/1')
        with patch.dict(op, output='piezolca.pair-screen-result/99'):
            with self.assertRaisesRegex(ValueError, 'screen-pair format'):
                self.inspect(self.pack(self.data), operation='screen-pair')
        op['read_only'] = False
        with self.assertRaisesRegex(ValueError, 'offline policy'):
            self.inspect(self.pack(self.data), operation='screen-pair')
        self.data['operations'].remove(op)
        with self.assertRaisesRegex(ValueError, 'missing'):
            self.inspect(self.pack(self.data), operation='screen-pair')

    def test_consumer_stops_on_tampering_and_recovers(self):
        digest = self.pack(self.data)
        self.assertEqual(self.inspect(digest), self.entry)
        raw = self.archive.read_bytes()
        self.archive.write_bytes(raw + b'\n')
        with self.assertRaisesRegex(ValueError, 'archive digest'):
            self.inspect(digest)
        self.archive.write_bytes(raw)
        script = self.entry.read_bytes()
        self.entry.write_bytes(script + b'\n')
        with self.assertRaisesRegex(ValueError, 'installation differs'):
            self.inspect(digest)
        self.entry.write_bytes(script)
        self.assertEqual(self.inspect(digest), self.entry)

    def test_cache_does_not_mask_changed_or_missing_files(self):
        pin = self.pack(self.data)
        cache = self.entry.parent / '__pycache__'
        cache.mkdir()
        (cache / 'module.pyc').write_bytes(b'cache')
        self.entry.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'installation differs.*changed file.*fresh'):
            self.inspect(pin)
        self.entry.unlink()
        with self.assertRaisesRegex(ValueError, 'incomplete installation.*fresh'):
            self.inspect(pin)

    def test_cache_directory_does_not_exempt_other_files(self):
        pin = self.pack(self.data)
        cache = self.entry.parent / '__pycache__'
        cache.mkdir()
        (cache / 'module.pyc').write_bytes(b'cache')
        (cache / 'other.py').write_bytes(b'extra')
        with self.assertRaisesRegex(ValueError, 'installation differs.*unexpected file.*fresh'):
            self.inspect(pin)

    def test_consumer_checks_identity_and_policy_even_with_matching_archive_digest(self):
        for key, value in [('entrypoint', '../other.py'), ('software_version', '2.7.0'),
                           ('schema_version', 'piezolca.capabilities/99'), ('product', 'other')]:
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'unexpected format'):
                self.inspect(self.pack({**self.data, key: value}))
        self.data['operations'][0]['id'] = 'unknown'
        with self.assertRaisesRegex(ValueError, 'unknown operation'):
            self.inspect(self.pack(self.data))

    def test_consumer_refuses_a_changed_write_or_engine_requirement(self):
        for key, value in [('requires_engine', True), ('read_only', 1), ('requires_new_directory', True)]:
            self.data['operations'][0][key] = value
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'offline policy'):
                self.inspect(self.pack(self.data))
            self.data = json.loads(DECLARATION.read_bytes())

    def test_missing_declaration_cannot_select_an_unpinned_legacy_release(self):
        digest = self.pack(None)
        with self.assertRaisesRegex(ValueError, 'missing declaration'):
            self.inspect(digest)
        with self.assertRaisesRegex(ValueError, 'unrecognized legacy'):
            self.inspect(digest, version='2.7.0')
        for choice in ({'version': '9.9.9'}, {'operation': 'unknown'},
                       {'operation': 'screen-pair', 'version': '2.7.0'}):
            with self.assertRaisesRegex(ValueError, 'unapproved'):
                self.inspect(digest, **choice)
