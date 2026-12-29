"""Exercise the batch command through the installed script entry points."""
from collections import Counter
from contextlib import contextmanager, redirect_stderr, redirect_stdout
import csv
import errno
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
SCRIPTS = SKILL / 'scripts'
EXAMPLE = SKILL / 'assets/examples/synthetic-cycles'


@contextmanager
def partial_write_failure(target, failure):
    open_file = Path.open

    def interrupted_open(path, mode='r', *args, **kwargs):
        if path != target or mode[0] not in 'wx':
            return open_file(path, mode, *args, **kwargs)

        @contextmanager
        def stream():
            with open_file(path, mode, *args, **kwargs) as actual:
                def partial_write(data):
                    actual.write(data[:1])
                    actual.flush()
                    raise failure
                yield SimpleNamespace(write=partial_write)
        return stream()

    with patch.object(Path, 'open', interrupted_open):
        yield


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

    def test_cycle_mapping_scope_survives_preflight_and_evidence_replay(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'input.json')
        case = self.case('control', 'input.json')
        manifest = self.write_batch([{**case, 'mapping_scope': 'synthetic'}])
        checked = self.run_cli('piezolca.py', 'preflight-batch', manifest)
        self.assertEqual(checked.returncode, 0, checked.stderr)
        self.assertEqual(json.loads(checked.stdout)['schema_version'], 'piezolca.foreground-batch-preflight/1')
        batch = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', 'results')
        self.assertEqual(batch.returncode, 0, batch.stderr)
        self.assertEqual((self.root / 'results/batch-input.json').read_bytes(), manifest.read_bytes())
        replay = self.run_cli('piezolca.py', 'verify-batch', 'results', '--evidence')
        self.assertEqual(replay.returncode, 0, replay.stderr)
        report = json.loads(replay.stdout)
        self.assertNotIn('schema_version', report)
        self.assertEqual(report['summary']['schema_version'], 'piezolca.foreground-batch-result/1')
        self.assertEqual(report['summary'], json.loads(batch.stdout))

    def test_bad_digest_and_bad_foreground_leave_other_cases_runnable(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'valid.json')
        (self.root / 'invalid.json').write_text('{"not": "a foreground"}', encoding='utf-8')
        valid = self.case('ok', 'valid.json')
        malformed = self.case('broken', 'invalid.json')
        bad_digest = {**valid, 'id': 'wrong', 'sha256': '0' * 64}
        missing = {**valid, 'id': 'missing', 'input': 'missing.json'}
        entries = [bad_digest, malformed, missing, valid]
        result = self.run_cli('piezolca.py', 'batch', self.write_batch(entries), '--output-dir', 'partial')
        self.assertEqual(result.returncode, 2, result.stderr)
        output = self.root / 'partial'
        self.assertTrue((output / 'summary.json').is_file(), result.stderr)
        summary = json.loads((output / 'summary.json').read_bytes())
        wrong, broken, absent, ok = summary['cases']
        self.assertEqual(summary['failure_count'], 3)
        self.assertEqual(wrong['status'], 'failed')
        self.assertIn('input SHA-256', wrong['reason'])
        self.assertEqual(wrong['expected_input_sha256'], bad_digest['sha256'])
        self.assertEqual(wrong['input_sha256'], valid['sha256'])
        self.assertEqual(broken['status'], 'failed')
        self.assertIn('system and boundary are required', broken['reason'])
        self.assertEqual(broken['expected_input_sha256'], malformed['sha256'])
        self.assertEqual(broken['input_sha256'], malformed['sha256'])
        self.assertEqual(absent['status'], 'failed')
        self.assertEqual(absent['expected_input_sha256'], missing['sha256'])
        self.assertNotIn('input_sha256', absent)
        self.assertEqual(ok['status'], 'pass')
        self.assertEqual(summary['comparability']['status'], 'not_evaluated')
        self.assertEqual({p.name for p in output.iterdir()},
                         {'ok', 'batch-input.json', 'batch-failures.json', 'summary.json'})
        failures = (output / 'batch-failures.json').read_bytes()
        self.assertEqual(json.loads(failures), [wrong, broken, absent])
        self.assertEqual(summary['failure_records_sha256'], sha256(failures).hexdigest())
        verification = self.run_cli('piezolca.py', 'verify-batch', output)
        self.assertEqual(verification.returncode, 2, verification.stderr)
        self.assertTrue(verification.stdout, verification.stderr)
        checked = json.loads(verification.stdout)
        self.assertEqual(checked['status'], 'complete_with_failures')
        self.assertEqual(checked['failure_count'], 3)

        for fault, reason in (
            ('missing', b'batch failure records file missing or changed'),
            ('changed', b'summary failure records SHA-256 differs'),
            ('missing-link', b'summary failure records SHA-256 differs'),
            ('legacy', b''),
        ):
            with self.subTest(failure_evidence=fault):
                saved = self.root / fault
                shutil.copytree(output, saved)
                records = saved / 'batch-failures.json'
                if fault in ('missing', 'legacy'):
                    records.unlink()
                elif fault == 'changed':
                    records.write_bytes(failures + b'\n')
                if fault in ('missing-link', 'legacy'):
                    old_summary = {key: value for key, value in summary.items()
                                   if key != 'failure_records_sha256'}
                    (saved / 'summary.json').write_text(json.dumps(old_summary), encoding='utf-8')
                result = self.run_cli('piezolca.py', 'verify-batch', saved)
                if fault == 'legacy':
                    self.assertEqual(result.returncode, 2, result.stderr)
                    self.assertEqual(json.loads(result.stdout), checked)
                else:
                    self.assertEqual(result.returncode, 1, result.stderr)
                    self.assertIn(reason, result.stderr)
                    self.assertEqual(result.stdout, b'')

    def test_verify_batch_rejects_success_reported_as_failed(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'valid.json')
        case = self.case('completed', 'valid.json')
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', self.write_batch([case]), '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        summary = json.loads(result.stdout)
        delivery = output / summary['cases'][0]['delivery']
        summary['cases'] = [{
            'id': case['id'], 'status': 'failed', 'expected_input_sha256': case['sha256'],
            'input_sha256': case['sha256'], 'reason': 'Recorded as failed',
        }]
        summary['failure_count'] = 1
        summary['comparability']['case_ids'] = []
        summary_path = output / 'summary.json'
        raw = json.dumps(summary).encode('utf-8')
        summary_path.write_bytes(raw)
        standalone = self.run_cli('research_delivery.py', 'verify', delivery)
        self.assertEqual(standalone.returncode, 0, standalone.stderr)
        checked = self.run_cli('piezolca.py', 'verify-batch', output)
        self.assertEqual(checked.returncode, 1, checked.stderr)
        self.assertIn(b'completed: failed case has saved case output', checked.stderr)
        self.assertEqual(checked.stdout, b'')
        self.assertEqual(summary_path.read_bytes(), raw)

    def test_verify_batch_rejects_changed_failed_case_reason_or_digest(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'valid.json')
        valid = self.case('ok', 'valid.json')
        wrong = {**valid, 'id': 'wrong', 'sha256': '0' * 64}
        output = self.root / 'partial'
        result = self.run_cli('piezolca.py', 'batch', self.write_batch([wrong, valid]), '--output-dir', output)
        self.assertEqual(result.returncode, 2, result.stderr)
        original = (output / 'summary.json').read_bytes()
        for field, value in (('reason', 'A different failure reason'), ('input_sha256', 'f' * 64)):
            with self.subTest(field=field):
                damaged = self.root / field
                shutil.copytree(output, damaged)
                summary = json.loads(original)
                self.assertNotEqual(summary['cases'][0][field], value)
                summary['cases'][0][field] = value
                summary_path = damaged / 'summary.json'
                raw = json.dumps(summary).encode('utf-8')
                summary_path.write_bytes(raw)
                checked = self.run_cli('piezolca.py', 'verify-batch', damaged)
                self.assertEqual(checked.returncode, 1, checked.stderr)
                self.assertIn(b'summary failure records differ from batch-failures.json', checked.stderr)
                self.assertEqual(checked.stdout, b'')
                self.assertEqual(summary_path.read_bytes(), raw)

    def test_verify_batch_checks_manifest_and_retained_deliveries(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)

        def contents(directory):
            return {path.relative_to(directory): path.read_bytes()
                    for path in directory.rglob('*') if path.is_file()}

        before = contents(output)
        verified = self.run_cli('piezolca.py', 'verify-batch', output)
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(json.loads(verified.stdout), {
            'status': 'complete',
            'manifest_sha256': json.loads(result.stdout)['manifest_sha256'],
            'case_count': 3,
            'failure_count': 0,
        })
        self.assertEqual(contents(output), before)

        faults = (
            ('manifest', b'manifest SHA-256 differs'),
            ('delivery', b'constant: delivery file missing or changed: delivery-manifest.json'),
            ('delivery-file', b'constant: delivery file missing or changed: methods.md'),
            ('case-list', b'case IDs differ'),
            ('swapped-delivery', b'constant: delivery foreground SHA-256 differs'),
        )
        for fault, reason in faults:
            with self.subTest(fault=fault):
                damaged = self.root / fault
                shutil.copytree(output, damaged)
                delivery = damaged / 'constant' / 'delivery'
                summary = damaged / 'summary.json'
                if fault == 'manifest':
                    manifest = damaged / 'batch-input.json'
                    manifest.write_bytes(manifest.read_bytes() + b'\n')
                elif fault == 'delivery':
                    shutil.rmtree(delivery)
                elif fault == 'delivery-file':
                    (delivery / 'methods.md').unlink()
                elif fault == 'case-list':
                    report = json.loads(summary.read_bytes())
                    report['cases'].pop(0)
                    summary.write_text(json.dumps(report), encoding='utf-8')
                else:
                    shutil.rmtree(delivery)
                    shutil.copytree(damaged / 'variable-exact' / 'delivery', delivery)
                residual = contents(damaged)
                verified = self.run_cli('piezolca.py', 'verify-batch', damaged)
                self.assertEqual(verified.returncode, 1, verified.stderr)
                self.assertIn(reason, verified.stderr)
                self.assertEqual(verified.stdout, b'')
                self.assertEqual(contents(damaged), residual)

    def test_verify_batch_rejects_delivery_inventory_paths_that_differ_from_batch_layout(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)

        for role in ('inventory', 'inventory_manifest'):
            with self.subTest(role=role):
                modified = self.root / role
                shutil.copytree(output, modified)
                case = modified / 'constant'
                delivery = case / 'delivery'
                spec = json.loads((delivery / 'source-spec.json').read_bytes())
                spec['artifacts'] = {key: str(case / relative)
                                     for key, relative in spec['artifacts'].items()}
                renamed = self.root / f'{role}.data'
                shutil.copyfile(spec['artifacts'][role], renamed)
                spec['artifacts'][role] = str(renamed)
                spec_path = self.root / f'{role}.json'
                spec_path.write_text(json.dumps(spec), encoding='utf-8')
                shutil.rmtree(delivery)
                assembled = self.run_cli('research_delivery.py', 'assemble', spec_path,
                                         '--output-dir', delivery)
                self.assertEqual(assembled.returncode, 0, assembled.stderr)
                standalone = self.run_cli('research_delivery.py', 'verify', delivery)
                self.assertEqual(standalone.returncode, 0, standalone.stderr)

                checked = self.run_cli('piezolca.py', 'verify-batch', modified)
                self.assertEqual(checked.returncode, 1, checked.stderr)
                self.assertIn(f'constant: delivery {role} path differs'.encode(), checked.stderr)
                self.assertEqual(checked.stdout, b'')

    def test_verify_batch_reads_each_delivery_manifest_and_foreground_once(self):
        output = (self.root / 'finished').resolve()
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        with patch.object(sys, 'path', [str(SCRIPTS), *sys.path]):
            from foreground_batch import verify_batch

        summary = json.loads(result.stdout)
        reads = {
            output / case['delivery'] / relative: 0
            for case in summary['cases']
            for relative in ('delivery-manifest.json', 'artifacts/foreground.json')
        }
        open_file = Path.open

        def count_open(path, *args, **kwargs):
            if path in reads:
                reads[path] += 1
            return open_file(path, *args, **kwargs)

        with patch.object(Path, 'open', count_open):
            verification, code = verify_batch(output)
        self.assertEqual(code, 0)
        self.assertEqual(verification['case_count'], 3)
        self.assertEqual(reads, dict.fromkeys(reads, 1))

    def test_v1_delivery_cli_reads_each_packaged_file_once(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        delivery = (output / 'constant/delivery').resolve()
        files = {path for path in delivery.rglob('*') if path.is_file()}
        manifest = json.loads((delivery / 'delivery-manifest.json').read_bytes())
        opened = Counter()
        open_file = Path.open

        def count_open(path, *args, **kwargs):
            if path.is_relative_to(delivery):
                opened[path] += 1
            return open_file(path, *args, **kwargs)

        stdout = StringIO()
        with (
            patch.object(sys, 'path', [str(SCRIPTS), *sys.path]),
            patch.object(sys, 'argv', ['piezolca.py', 'verify-delivery', str(delivery)]),
            patch.object(Path, 'open', count_open),
            redirect_stdout(stdout),
        ):
            from piezolca import main
            self.assertEqual(main(), 0)
        self.assertEqual(json.loads(stdout.getvalue())['verified_files'], len(manifest['files']))
        self.assertEqual(opened, Counter(files))

    def test_verify_batch_rejects_missing_and_replaced_case_files(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        artifacts = (
            ('foreground-report.json', 'foreground-report.json'),
            ('inventory.csv', 'inventory.csv'),
            ('inventory.csv.manifest.json', 'inventory.csv.manifest.json'),
            ('input/constant.json', 'input/variable-exact.json'),
        )
        for relative, donor in artifacts:
            replacement = (output / 'variable-exact' / donor).read_bytes()
            self.assertNotEqual((output / 'constant' / relative).read_bytes(), replacement)
            for fault in ('missing', 'replaced'):
                with self.subTest(artifact=relative, fault=fault):
                    damaged = self.root / f'{Path(relative).name}-{fault}'
                    shutil.copytree(output, damaged)
                    case = damaged / 'constant'
                    path = case / relative
                    if fault == 'missing':
                        path.unlink()
                    else:
                        path.write_bytes(replacement)
                    delivery = self.run_cli('research_delivery.py', 'verify', case / 'delivery')
                    self.assertEqual(delivery.returncode, 0, delivery.stderr)
                    checked = self.run_cli('piezolca.py', 'verify-batch', damaged)
                    self.assertEqual(checked.returncode, 1, checked.stderr)
                    self.assertIn(b'constant:', checked.stderr)
                    self.assertIn(relative.encode(), checked.stderr)
                    self.assertEqual(checked.stdout, b'')

    def test_verify_batch_rejects_changed_summary_fields(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        original = (output / 'summary.json').read_bytes()
        faults = (
            ('functional-unit', b'constant: summary functional_unit'),
            ('electricity', b'constant: summary inventory_energy_kwh_per_fu'),
            ('unknown-as-zero', b'variable-censored: summary inventory_energy_kwh_per_fu'),
            ('comparability', b'summary comparability'),
        )
        for fault, message in faults:
            with self.subTest(fault=fault):
                damaged = self.root / fault
                shutil.copytree(output, damaged)
                summary = json.loads(original)
                if fault == 'functional-unit':
                    summary['cases'][0]['functional_unit']['value'] *= 2
                elif fault == 'electricity':
                    summary['cases'][0]['inventory_energy_kwh_per_fu'] += 1
                elif fault == 'unknown-as-zero':
                    censored = summary['cases'][2]
                    self.assertIsNone(censored['inventory_energy_kwh_per_fu'])
                    censored['inventory_energy_kwh_per_fu'] = 0
                else:
                    summary['comparability'].update(status='declared_contexts_match',
                                                     ranking_permitted_by_context_check=True, issues=[])
                summary_path = damaged / 'summary.json'
                raw = json.dumps(summary).encode('utf-8')
                summary_path.write_bytes(raw)
                checked = self.run_cli('piezolca.py', 'verify-batch', damaged)
                self.assertEqual(checked.returncode, 1, checked.stderr)
                self.assertIn(message, checked.stderr)
                self.assertEqual(checked.stdout, b'')
                self.assertEqual(summary_path.read_bytes(), raw)

    def test_verify_batch_rejects_changed_foreground_summary_fields(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        original = (output / 'summary.json').read_bytes()
        changes = (
            ('constant', 'boundary', 'a different synthetic system boundary'),
            ('constant', 'inventory_rows', 0),
            ('variable-censored', 'unknown_included_amounts', 0),
            ('variable-censored', 'warnings', []),
        )
        for identifier, field, value in changes:
            with self.subTest(field=field):
                damaged = self.root / field
                shutil.copytree(output, damaged)
                summary = json.loads(original)
                case = next(row for row in summary['cases'] if row['id'] == identifier)
                self.assertNotEqual(case[field], value)
                case[field] = value
                summary_path = damaged / 'summary.json'
                raw = json.dumps(summary).encode('utf-8')
                summary_path.write_bytes(raw)
                checked = self.run_cli('piezolca.py', 'verify-batch', damaged)
                self.assertEqual(checked.returncode, 1, checked.stderr)
                self.assertIn(f'{identifier}: summary {field}'.encode(), checked.stderr)
                self.assertEqual(checked.stdout, b'')
                self.assertEqual(summary_path.read_bytes(), raw)

    def test_verify_batch_rejects_changed_delivery_summary_fields(self):
        output = self.root / 'finished'
        result = self.run_cli('piezolca.py', 'batch', EXAMPLE / 'batch.json', '--output-dir', output)
        self.assertEqual(result.returncode, 0, result.stderr)
        original = (output / 'summary.json').read_bytes()
        verification = json.loads(original)['cases'][0]['verification']
        changes = (
            ('delivery_status', 'delivery_status', 'checks_passed_review_still_required'),
            ('verified_files', 'verification', {**verification, 'verified_files': 0}),
            ('verification-status', 'verification', {**verification, 'status': 'not_checked'}),
            ('verification-note', 'verification', {**verification, 'note': 'Scientific approval granted.'}),
        )
        for field, key, value in changes:
            with self.subTest(field=field):
                damaged = self.root / field
                shutil.copytree(output, damaged)
                summary = json.loads(original)
                case = summary['cases'][0]
                self.assertNotEqual(case[key], value)
                case[key] = value
                summary_path = damaged / 'summary.json'
                raw = json.dumps(summary).encode('utf-8')
                summary_path.write_bytes(raw)
                standalone = self.run_cli('research_delivery.py', 'verify', damaged / case['delivery'])
                self.assertEqual(standalone.returncode, 0, standalone.stderr)
                checked = self.run_cli('piezolca.py', 'verify-batch', damaged)
                self.assertEqual(checked.returncode, 1, checked.stderr)
                self.assertIn(f"constant: summary {key} differs".encode(), checked.stderr)
                self.assertEqual(checked.stdout, b'')
                self.assertEqual(summary_path.read_bytes(), raw)

    def test_delivery_csv_failure_preserves_other_cases(self):
        source = EXAMPLE / 'constant.json'
        shutil.copyfile(source, self.root / 'valid.json')
        large_note = json.loads(source.read_bytes())
        large_note['preparation_activities'][0]['note'] = 'x' * (csv.field_size_limit() + 1)
        (self.root / 'large-note.json').write_text(json.dumps(large_note), encoding='utf-8')
        first = self.case('first', 'valid.json')
        failing = self.case('long-note', 'large-note.json')
        last = self.case('last', 'valid.json')
        normal = self.run_cli('piezolca.py', 'batch', self.write_batch([first, last]),
                              '--output-dir', 'normal')
        self.assertEqual(normal.returncode, 0, normal.stderr)

        mixed = self.run_cli('piezolca.py', 'batch', self.write_batch([first, failing, last]),
                             '--output-dir', 'mixed')
        self.assertEqual(mixed.returncode, 2, mixed.stderr)
        output = self.root / 'mixed'
        summary = json.loads(mixed.stdout)
        self.assertEqual(summary, json.loads((output / 'summary.json').read_bytes()))
        self.assertEqual(summary['failure_count'], 1)
        before, failed, after = summary['cases']
        self.assertEqual([before, after], json.loads(normal.stdout)['cases'])
        self.assertEqual(failed['id'], failing['id'])
        self.assertEqual(failed['status'], 'failed')
        self.assertIn('field limit', failed['reason'])
        self.assertEqual(failed['input_sha256'], failing['sha256'])
        self.assertEqual({path.name for path in output.iterdir()},
                         {'first', 'last', 'batch-input.json', 'batch-failures.json', 'summary.json'})
        for identifier in ('first', 'last'):
            normal_case = self.root / 'normal' / identifier
            mixed_case = output / identifier
            expected = {p.relative_to(normal_case): p.read_bytes()
                        for p in normal_case.rglob('*') if p.is_file()}
            actual = {p.relative_to(mixed_case): p.read_bytes()
                      for p in mixed_case.rglob('*') if p.is_file()}
            self.assertEqual(actual, expected)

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

    def test_batch_cannot_create_one_of_its_declared_inputs(self):
        shutil.copyfile(EXAMPLE / 'constant.json', self.root / 'case.json')
        first = self.case('first', 'case.json')
        second = {**first, 'id': 'second', 'input': 'attempt/first/input/case.json'}
        manifest = self.write_batch([first, second])
        raw_manifest = manifest.read_bytes()

        overlapping = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', 'attempt')
        self.assertEqual(overlapping.returncode, 1, overlapping.stderr)
        self.assertIn(b'batch output would contain its declared input', overlapping.stderr)
        self.assertFalse((self.root / 'attempt').exists())

        fresh = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', 'fresh')
        self.assertEqual(fresh.returncode, 2, fresh.stderr)
        summary = json.loads(fresh.stdout)
        passed, missing = summary['cases']
        self.assertEqual(summary['manifest_sha256'], sha256(raw_manifest).hexdigest())
        self.assertEqual(manifest.read_bytes(), raw_manifest)
        self.assertEqual(passed['status'], 'pass')
        self.assertEqual(missing['status'], 'failed')
        self.assertEqual(missing['expected_input_sha256'], second['sha256'])
        self.assertNotIn('input_sha256', missing)
        self.assertFalse((self.root / 'fresh' / 'second').exists())

    def test_batch_summary_is_published_after_the_complete_write(self):
        imports = patch.object(sys, 'path', [str(SCRIPTS), *sys.path])
        imports.start()
        self.addCleanup(imports.stop)
        from foreground_batch import run_batch

        manifest = EXAMPLE / 'batch.json'
        rename_path = Path.rename
        expected = {}

        for interrupted in (False, True):
            with self.subTest(interrupted_after_rename=interrupted):
                output = self.root / ('interrupted' if interrupted else 'published')
                final = output / 'summary.json'
                published = []

                def inspect_rename(path, destination):
                    if destination != final:
                        return rename_path(path, destination)
                    self.assertFalse(final.exists())
                    self.assertEqual(path.parent, output)
                    published.append(json.loads(path.read_bytes()))
                    renamed = rename_path(path, destination)
                    if interrupted:
                        raise KeyboardInterrupt
                    return renamed

                with patch.object(Path, 'rename', inspect_rename):
                    if interrupted:
                        with self.assertRaises(KeyboardInterrupt):
                            run_batch(manifest, output)
                    else:
                        result, code = run_batch(manifest, output)
                        self.assertEqual(code, 0)
                        self.assertEqual(published, [result])
                        expected = {path.relative_to(output): path.read_bytes()
                                    for path in output.rglob('*') if path.is_file()}
                self.assertEqual(published, [json.loads(final.read_bytes())])
                self.assertFalse((output / '.summary.json.pending').exists())
                self.assertEqual({path.relative_to(output): path.read_bytes()
                                  for path in output.rglob('*') if path.is_file()}, expected)

    def test_batch_write_failure_cleans_up_and_original_manifest_can_be_retried(self):
        imports = patch.object(sys, 'path', [str(SCRIPTS), *sys.path])
        imports.start()
        self.addCleanup(imports.stop)
        from foreground_batch import run_batch

        manifest = EXAMPLE / 'batch.json'
        original = manifest.read_bytes()
        control = self.root / 'control'
        expected, code = run_batch(manifest, control)
        self.assertEqual(code, 0)
        expected_files = {path.relative_to(control): path.read_bytes()
                          for path in control.rglob('*') if path.is_file()}

        for filename, write_name in (('batch-input.json', 'batch-input.json'),
                                     ('summary.json', '.summary.json.pending')):
            with self.subTest(filename=filename):
                failed = self.root / f'failed-{filename}'
                failure = OSError(errno.ENOSPC, 'simulated batch write failure')
                with partial_write_failure(failed / write_name, failure):
                    with self.assertRaisesRegex(OSError, 'simulated batch write failure') as error:
                        run_batch(manifest, failed)
                self.assertEqual(error.exception.errno, errno.ENOSPC)
                self.assertFalse(failed.exists())

                recovered = self.root / f'recovered-{filename}'
                actual, code = run_batch(manifest, recovered)
                self.assertEqual(code, 0)
                self.assertEqual(actual, expected)
                self.assertEqual(manifest.read_bytes(), original)
                self.assertEqual({path.relative_to(recovered): path.read_bytes()
                                  for path in recovered.rglob('*') if path.is_file()}, expected_files)

    def test_cleanup_denial_retains_the_primary_failure_and_protects_output(self):
        manifest = EXAMPLE / 'batch.json'
        raw = manifest.read_bytes()
        normal = self.root / 'normal'
        control = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', normal)
        self.assertEqual(control.returncode, 0, control.stderr)
        expected = {path.relative_to(normal): path.read_bytes()
                    for path in normal.rglob('*') if path.is_file()}
        imports = patch.object(sys, 'path', [str(SCRIPTS), *sys.path])
        imports.start()
        self.addCleanup(imports.stop)
        from piezolca import main

        write_reason = 'simulated batch write failure'
        cases = (
            ('write-denied', OSError(errno.ENOSPC, write_reason), True, 1, write_reason),
            ('interrupt', KeyboardInterrupt(), False, 130, 'batch interrupted'),
            ('interrupt-denied', KeyboardInterrupt(), True, 130, 'batch interrupted'),
        )
        unlink_file = Path.unlink
        for label, failure, deny_cleanup, code, reason in cases:
            with self.subTest(scenario=label):
                failed = self.root / label
                summary = failed / '.summary.json.pending'

                def unlink(path, *args, **kwargs):
                    if deny_cleanup and path == summary:
                        raise PermissionError(errno.EACCES, 'simulated summary cleanup denial', str(path))
                    return unlink_file(path, *args, **kwargs)

                stdout, stderr = StringIO(), StringIO()
                args = ['piezolca.py', 'batch', str(manifest), '--output-dir', str(failed)]
                with patch.object(sys, 'argv', args), patch.object(Path, 'unlink', unlink):
                    with partial_write_failure(summary, failure), redirect_stdout(stdout), redirect_stderr(stderr):
                        try:
                            actual_code = main()
                        except KeyboardInterrupt:
                            actual_code = None
                self.assertEqual(actual_code, code, stderr.getvalue())
                self.assertEqual(stdout.getvalue(), '')
                self.assertIn(reason, stderr.getvalue())
                self.assertFalse((failed / 'summary.json').exists())
                if deny_cleanup:
                    self.assertIn('batch cleanup incomplete', stderr.getvalue())
                    self.assertIn('simulated summary cleanup denial', stderr.getvalue())
                    self.assertIn(str(summary), stderr.getvalue())
                    self.assertEqual(list(failed.iterdir()), [summary])
                    self.assertEqual(summary.read_bytes(), b'{')
                    check = self.run_cli('piezolca.py', 'verify-batch', failed, '--evidence')
                    self.assertEqual((check.returncode, check.stdout), (1, b''))
                    self.assertIn(b'summary.json', check.stderr)
                    refused = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', failed)
                    self.assertEqual(refused.returncode, 1, refused.stderr)
                    self.assertEqual(list(failed.iterdir()), [summary])
                    self.assertEqual(summary.read_bytes(), b'{')
                else:
                    self.assertFalse(failed.exists())

                recovered = self.root / f'recovered-{label}'
                retry = self.run_cli('piezolca.py', 'batch', manifest, '--output-dir', recovered)
                self.assertEqual(retry.returncode, 0, retry.stderr)
                self.assertEqual(manifest.read_bytes(), raw)
                self.assertEqual({path.relative_to(recovered): path.read_bytes()
                                  for path in recovered.rglob('*') if path.is_file()}, expected)


if __name__ == '__main__':
    unittest.main()
