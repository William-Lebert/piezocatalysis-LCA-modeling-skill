"""S28-07. Only the trusted example and public command line are visible to the caller."""
from fractions import Fraction as F
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
sys.path.insert(0, str(SKILL / 'assets/examples/synthetic-capabilities'))
from a13_check import DELTA, ENERGY, HIGH, LOW, WATER, check_screen, digest, document, verified_batch
from replay_a13 import Caller, PAIRED, render, store, workflow


def files(path):
    return {item.relative_to(path): digest(item.read_bytes()) for item in path.rglob('*') if item.is_file()}


class IndependentReplayTests(unittest.TestCase):
    @classmethod
    def installation(cls):
        # Local test fixture. Release acceptance supplies a pinned, independently unpacked ZIP instead.
        temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary.cleanup)
        folder = Path(temporary.name)
        skill = folder / SKILL.name
        shutil.copytree(SKILL, skill, ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        archive = folder / 'fixture.zip'
        with ZipFile(archive, 'w') as package:
            for path in files(skill):
                package.write(skill / path, Path(skill.name) / path)
        return Caller(archive, skill, digest(archive.read_bytes()), folder / 'independent caller')

    @classmethod
    def setUpClass(cls):
        cls.client = cls.installation()
        cls.root = cls.client.root
        cls.src = cls.client.examples / PAIRED
        cls.manifest = cls.src / 'paired-batch.json'
        cls.spec = cls.src / 'screen.json'
        cls.batch = cls.client.build('original', cls.manifest)
        cls.answer = cls.client.screen('positive', cls.manifest, cls.batch, cls.spec)
        cls.summary = (cls.batch / 'summary.json').read_bytes()
        cls.raw = (cls.root / 'positive/stdout').read_bytes()
        cls.original = files(cls.batch)

    def tearDown(self):
        self.assertEqual(files(self.batch), self.original)
        self.assertEqual((self.root / 'positive/stdout').read_bytes(), self.raw)

    def variant(self, name, prefix=''):
        directory = self.root / ('inputs-' + prefix + name)
        directory.mkdir()
        for path in ('paired-batch-pc.json', 'paired-batch-ppc.json'):
            shutil.copyfile(self.src / path, directory / path)
        ppc = directory / 'paired-batch-ppc.json'
        data = document(ppc.read_bytes())
        attempt = data['water_batches'][0]['attempts'][0]
        meter = attempt['activities'][0]
        terminal = data['terminal_deliveries'][0]
        manifest = document(self.manifest.read_bytes())
        if name == 'mixed':
            pc = directory / 'paired-batch-pc.json'
            left = document(pc.read_bytes())
            del left['terminal_deliveries'][0]['sample']
            store(pc, left)
            manifest['cases'][0]['sha256'] = digest(pc.read_bytes())
            terminal['net_delivery']['value'] = None
            meter['covers'] = ['treatment']
        elif name == 'criterion':
            data['service']['criterion']['value'] = 2
        elif name == 'pollutant':
            data['service']['pollutant'] = 'another substance'
        elif name == 'boundary':
            data['boundary'] = 'treatment only'
        elif name == 'terminal':
            del terminal['sample']
        elif name in ('meter', 'scope', 'conflict'):
            meter['covers'] = ['treatment']
            if name in ('scope', 'conflict'):
                attempt['required_metering_devices'] = ['treatment']
            if name == 'conflict':
                data['service']['pollutant'] = 'another substance'
        elif name == 'zero':
            terminal['status'] = 'not_delivered'
            terminal['net_delivery']['value'] = 0
        elif name in ('water', 'invalid'):
            terminal['net_delivery']['value'] = 0.85 if name == 'water' else -1
        elif name in ('tie', 'lower'):
            meter['quantity']['value'] = 0.96 if name == 'tie' else 0.92
        else:
            self.fail(name)
        store(ppc, data)
        manifest['cases'][1]['sha256'] = digest(ppc.read_bytes())
        filename = 'screen-base.json' if name in ('tie', 'lower', 'water') else 'screen.json'
        return self.bind(directory, manifest, filename)

    def bind(self, directory, manifest, filename):
        path = directory / self.manifest.name
        store(path, manifest)
        spec = document((self.src / filename).read_bytes())
        spec['manifest_sha256'] = digest(path.read_bytes())
        store(directory / filename, spec)
        return path, directory / filename

    def test_g42_seven_operations_and_a13(self):
        workflow(self.client, self.client.examples / 'synthetic-foreground/plan.json')
        self.assertEqual((self.root / 'v2/summary.json').read_bytes(), self.summary)
        self.assertEqual(self.client.run('cycles-screen', 'screen-pair', self.root / 'v1',
                                         '--spec', self.spec, code=1), b'')
        self.assertAlmostEqual(self.answer['baseline'][DELTA], 0.05)

    def test_g42_rerun_bound_tie_and_reversals(self):
        for name, e, v, delta in [('tie', F(24, 25), F(4, 5), 0), ('lower', F(23, 25), F(4, 5), F(-1, 20)),
                                  ('water', 1, F(17, 20), F(-2, 85))]:
            with self.subTest(name=name):
                manifest, spec = self.variant(name)
                batch = self.client.build(name, manifest)
                report = self.client.screen('read-' + name, manifest, batch, spec, energy=e, water=v)
                self.assertAlmostEqual(report['baseline'][DELTA], float(delta), places=12)
                with self.assertRaisesRegex(ValueError, 'screen source'):
                    check_screen(self.raw, (batch / 'summary.json').read_bytes(), spec.read_bytes())

    def reject(self, raw, reason, status='evaluated'):
        with self.assertRaisesRegex(ValueError, reason):
            check_screen(raw, self.summary, self.spec.read_bytes(), status=status)

    @staticmethod
    def altered(raw, path, value):
        obj = document(raw)
        *parents, key = path.split('.')
        node = obj
        for parent in parents:
            node = node[int(parent) if isinstance(node, list) else parent]
        node[int(key) if isinstance(node, list) else key] = value
        return json.dumps(obj).encode()

    def mutate(self, path, value, reason):
        self.reject(self.altered(self.raw, path, value), reason)

    def test_g43_preflight_binds_cases_before_batch(self):
        pre = (self.root / 'original-pre/stdout').read_bytes()
        for key, value in [('case_count', False), ('cases', []), ('cases.0.id', 'PPC'),
                           ('cases.0.status', 'failed'), ('cases.1.input_sha256', '0' * 64)]:
            wrong = self.altered(pre, key, value)
            with self.subTest(key=key), patch.object(self.client, 'run', return_value=wrong) as run:
                with self.assertRaisesRegex(ValueError, 'case'):
                    self.client.build('mismatch', self.manifest)
                run.assert_called_once_with('mismatch-pre', 'preflight-batch', self.manifest)
        self.assertEqual(files(self.client.build('after-pre', self.manifest)), self.original)

    def test_g43_manifest_digest_once_per_verification(self):
        raw = self.manifest.read_bytes()
        evidence = document((self.root / 'original-verify/stdout').read_bytes())
        with patch('a13_check.digest', wraps=digest) as hashed:
            for count in (1, 2):
                self.assertEqual(verified_batch(self.manifest, self.batch, evidence), self.summary)
                self.assertEqual(sum(c.args == (raw,) for c in hashed.call_args_list), count)

    def test_g43_screen_checks_bind_paths_and_units(self):
        self.mutate('checks.input_sha256.path', 'route.mode', 'input_sha256')
        self.mutate('checks.metering.unit', 'Wh', 'metering')

    def test_g43_foreground_evidence_matches_each_side(self):
        verification = (self.root / 'positive-verify/stdout').read_bytes()
        for key, value, reason in [
                ('checks.criterion.pc.source', 'other', 'criterion'),
                ('checks.metering.ppc.0.metering.counted_meter_ids', ['PC-total-meter'], 'metering')]:
            wrong = self.altered(self.raw, key, value)
            with self.subTest(key=key), patch.object(self.client, 'run', side_effect=[verification, wrong]):
                with self.assertRaisesRegex(ValueError, reason):
                    self.client.screen('bad-evidence', self.manifest, self.batch, self.spec)
        self.assertEqual(self.client.screen('after-evidence', self.manifest, self.batch, self.spec), self.answer)

    def test_g43_conditional_advice_binds_evidence_to_fixed_field(self):
        self.mutate('recommendations.0.evidence_ref', ['wrong'], 'recommendation evidence')
        water_refs = self.answer['recommendations'][0]['evidence_ref']
        self.mutate('recommendations.1.evidence_ref', water_refs, 'recommendation evidence')

    def test_g43_same_pair_different_assumptions_cannot_swap(self):
        points = self.src / 'screen-points.json'
        self.client.screen('points', self.manifest, self.batch, points)
        self.reject((self.root / 'points/stdout').read_bytes(), 'screen source')
        for other in (points.read_bytes(), self.spec.read_bytes() + b'\n'):
            with self.assertRaisesRegex(ValueError, 'screen source'):
                check_screen(self.raw, self.summary, other)
        with self.assertRaisesRegex(ValueError, 'screen source'):
            check_screen(self.raw, self.summary + b'\n', self.spec.read_bytes())
        for key, value in [('pair_id', 'pair-2'), ('pc.id', 'PPC'), ('ppc.run_id', 'another'),
                           ('pc.foreground_report', 'PPC/foreground-report.json'), ('failure_count', False),
                           ('pc.input_sha256', '0' * 64), ('manifest_sha256', '0' * 64),
                           ('summary_sha256', '0' * 64), ('spec_sha256', '0' * 64)]:
            with self.subTest(key=key):
                self.mutate('source.' + key, value, 'screen source')

    def test_g44_untrusted_versions_streams_and_timeout(self):
        for path, reason in [('producer.operation', 'producer'), ('producer.software_version', 'producer'),
                             ('schema_version', 'result version')]:
            self.mutate(path, 'unknown', reason)
        with self.assertRaisesRegex(ValueError, 'unapproved version'):
            Caller(self.client.archive, self.client.skill, self.client.pin, self.root / 'unknown', '9.0.0')
        self.assertEqual(files(self.root / 'unknown'), {})
        for prefix in (b'"status":null', b'"extra":{"a":1,"a":2}', b'"n":NaN', b'"n":Infinity',
                       b'"n":-Infinity', b'"n":1e999'):
            self.reject(b'{' + prefix + b',' + self.raw[1:], 'duplicate key|non-finite')
        for raw in (self.raw[:-8], self.raw + self.raw, b'\xff', b'[]'):
            with self.assertRaises(ValueError):
                check_screen(raw, self.summary, self.spec.read_bytes())
        with self.assertRaisesRegex(ValueError, 'returned timeout'):
            self.client.run('deadline', 'screen-pair', self.batch, '--spec', self.spec, timeout=1e-9)
        self.assertEqual(document((self.root / 'deadline/receipt.json').read_bytes())['exit'], 'timeout')
        self.assertEqual(self.client.screen('after-timeout', self.manifest, self.batch, self.spec), self.answer)

    def test_g44_partial_batch_and_illegal_input_not_diagnostics(self):
        inputs = self.root / 'inputs-partial'
        inputs.mkdir()
        manifest = document(self.manifest.read_bytes())
        for case in manifest['cases']:
            shutil.copyfile(self.src / case['input'], inputs / case['input'])
        manifest['cases'].append(dict(manifest['cases'][0], id='third', input='missing.json'))
        for name, (path, spec) in [('partial', self.bind(inputs, manifest, self.spec.name)),
                                   ('invalid', self.variant('invalid'))]:
            with self.subTest(name=name):
                dst = self.root / name
                # Deliberately exercise the partial-batch path in a disposable directory.
                result = document(self.client.run(name + '-run', 'batch', path, '--output-dir', dst, code=2))
                self.assertEqual(result['failure_count'], 1)
                if name == 'partial':
                    self.assertEqual([r['status'] for r in result['cases'][:2]], ['pass', 'pass'])
                evidence = document(self.client.run(name + '-verify', 'verify-batch', dst, '--evidence', code=2))
                with self.assertRaisesRegex(ValueError, 'incomplete'):
                    verified_batch(path, dst, evidence)
                self.assertEqual(self.client.run(name + '-screen', 'screen-pair', dst,
                                                 '--spec', spec, code=1), b'')
                self.assertIn(b'incomplete batch', (self.root / (name + '-screen/stderr')).read_bytes())

    def test_g45_refusals_and_diagnostics_only(self):
        for name, issue in [('criterion', 'criterion_mg_per_l'), ('pollutant', 'pollutant'),
                            ('boundary', 'boundary'), ('terminal', 'qualifying_water_unknown'),
                            ('zero', 'zero_qualifying_water'), ('meter', 'operating_electricity_incomplete'),
                            ('scope', 'required_scope_unverified')]:
            with self.subTest(name=name):
                manifest, spec = self.variant(name)
                batch = self.client.build(name, manifest)
                status = 'not_comparable' if name in ('criterion', 'pollutant', 'boundary') else 'not_evaluated'
                result = self.client.screen('read-' + name, manifest, batch, spec, status=status)
                self.assertTrue(any(issue in (i['field'], i['status']) for i in result['issues']))
                if name in ('terminal', 'zero'):
                    self.assertEqual(result['baseline']['ppc'][WATER], None if name == 'terminal' else 0)
                for zh in (False, True):
                    text = render(result, zh)
                    self.assertIn(issue, text)
                    self.assertNotIn('PPC − PC =', text)
                result['baseline'][DELTA] = 0
                with self.assertRaisesRegex(ValueError, 'diagnostic comparison'):
                    check_screen(json.dumps(result).encode(), (batch / 'summary.json').read_bytes(),
                                 spec.read_bytes(), status=status)

    def diagnostic_case(self, name, status):
        label = 'diagnostic-' + name
        manifest, spec = self.variant(name, 'diagnostic-')
        batch = self.client.build(label, manifest)
        original = self.client.screen('read-' + label, manifest, batch, spec, status=status)
        raw = (self.root / ('read-' + label) / 'stdout').read_bytes()
        return original, raw, (batch / 'summary.json').read_bytes(), spec.read_bytes()

    def check_diagnostic_changes(self, name, status, changes):
        original, raw, summary, spec = self.diagnostic_case(name, status)
        for path, value in changes:
            with self.subTest(name=name, path=path), self.assertRaisesRegex(ValueError, 'diagnostic issues'):
                check_screen(self.altered(raw, path, value), summary, spec, status=status)
        self.assertEqual(check_screen(raw, summary, spec, status=status), original)

    def test_g45_diagnostics_bind_conflict_and_both_values(self):
        self.check_diagnostic_changes('pollutant', 'not_comparable', [
            ('issues.0.field', 'boundary'), ('issues.0.status', 'match'),
            ('issues.0.pc', 'another substance'), ('issues.0.ppc', 'tetracycline')])

    def test_g45_diagnostics_preserve_missing_water_and_secondary_issue(self):
        missing = {'field': 'ppc', 'status': 'qualifying_water_unknown'}
        self.check_diagnostic_changes('terminal', 'not_evaluated', [
            ('issues.0.status', 'zero_qualifying_water'), ('issues.0.field', 'pc'),
            ('issues', [missing]), ('issues.1.status', 'qualifying_water_unknown')])

    def test_g45_diagnostics_bind_scope_to_meter_attempt(self):
        self.check_diagnostic_changes('scope', 'not_evaluated', [
            ('issues.0.field', 'pc'), ('issues.0.missing', ['treatment']),
            ('issues.0.water_batch_id', 'SYN-WATER-PC-01'), ('issues.0.attempt_id', 'SYN-PC-01')])

    def check_gap_advice(self, name, status, expected):
        original, raw, summary, spec = self.diagnostic_case(name, status)
        items = original['recommendations']
        self.assertEqual([(r['side'], r['reason'], r['evidence_ref'][1]) for r in items], expected)
        for change, path, value in [
                ('reverse', 'recommendations', items[::-1]),
                ('omit', 'recommendations', items[:-1]),
                ('duplicate', 'recommendations', [items[0]] * len(items)),
                ('side', 'recommendations.0.side', 'ppc'),
                ('priority', 'recommendations.0.priority', True),
                ('reason', 'recommendations.0.reason', items[-1]['reason']),
                ('field', 'recommendations.0.field', ENERGY),
                ('issue', 'recommendations.0.evidence_ref.1', '#/issues/1'),
                ('check', 'recommendations.0.evidence_ref.2', items[-1]['evidence_ref'][2]),
                ('input', 'recommendations.0.evidence_ref.3', items[-1]['evidence_ref'][3])]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'diagnostic recommendation'):
                check_screen(self.altered(raw, path, value), summary, spec, status=status)
        self.assertEqual(check_screen(raw, summary, spec, status=status), original)

    def test_g45_advice_preserves_issue_indices_across_missing_evidence(self):
        # PC has a complete meter. Missing water prevents normalization but needs no meter check.
        self.check_gap_advice('mixed', 'not_evaluated', [
            ('pc', 'terminal_quality_undetermined', '#/issues/0'),
            ('ppc', 'net_delivery_unmeasured', '#/issues/2'),
            ('ppc', 'operating_electricity_incomplete', '#/issues/3')])

    def test_g45_advice_separates_pair_conflict_from_route_scope(self):
        self.check_gap_advice('conflict', 'not_comparable', [
            ('pair', 'mismatch', '#/issues/0'), ('ppc', 'required_scope_unverified', '#/issues/1')])

    def test_g45_no_status_or_claim_upgrade(self):
        for key, value, reason in [
                ('status', 'unknown', 'screen status'), ('native_status', 'not_evaluated', 'native status'),
                ('claims.operating_difference_permitted', 1, 'claim upgrade'),
                ('claims.measured_savings_claim_permitted', True, 'claim upgrade'),
                ('claims.environmental_ranking_permitted', True, 'claim upgrade'),
                ('claims.lcia_status', 'PASS', 'claim upgrade'), ('baseline.direction', 'ppc_lower', 'direction'),
                ('baseline.ppc.qualifying_water_m3', 0, 'ppc'), ('screen.status', 'not_evaluated', 'domain status'),
                ('checks.boundary.status', 'mismatch', 'conflicting check'),
                ('screen.baseline_in_domain', False, 'baseline location'),
                ('screen.break_even_witness.qualifying_water_m3', 2, 'tie outside domain'),
                ('checks.operating_electricity_kwh.unit', 'Wh', 'operating_electricity_kwh')]:
            with self.subTest(key=key):
                self.mutate(key, value, reason)

    def test_g45_analytic_roots_and_witness_must_agree(self):
        for key, value, reason in [
                ('break_even.equation', 'E = I / V', 'equation'),
                ('break_even.at_baseline_electricity.solution', 'none', 'solution'),
                ('break_even.at_baseline_water.' + ENERGY, 0.9600000001, 'tie electricity'),
                ('break_even.at_baseline_electricity.' + WATER, 0.8333333334, 'tie water'),
                ('break_even_witness.' + WATER, 0.8166666667, 'tie witness'),
                ('break_even_witness.' + DELTA, 1e-13, 'tie delta'),
                ('break_even_witness.' + DELTA, False, 'tie')]:
            with self.subTest(key=key, value=value):
                self.mutate('screen.' + key, value, reason)
        self.assertEqual(check_screen(self.raw, self.summary, self.spec.read_bytes()), self.answer)

    def test_g45_witness_can_start_from_either_coordinate(self):
        # Here V is the given decimal and E is rounded once. Solving back from E loses a digit.
        alt = document(self.raw)
        point = alt['screen']['break_even_witness']
        point[ENERGY] = float(F(str(point[WATER])) * F(6, 5))
        self.assertEqual(point[ENERGY], 0.9800000000000001)
        self.assertEqual(check_screen(json.dumps(alt).encode(), self.summary, self.spec.read_bytes()), alt)

    def test_g45_displayed_extrema_and_conditional_bounds(self):
        for path, expected, reason in [
                ('screen.' + LOW, F(-13, 215), LOW), ('screen.' + HIGH, F(7, 65), HIGH),
                ('screen.break_even.pc_intensity_kwh_per_m3', F(6, 5), 'PC intensity'),
                ('recommendations.0.before.' + LOW, F(-13, 215), 'original interval'),
                ('recommendations.1.after.' + HIGH, F(16, 195), 'conditional interval')]:
            with self.subTest(path=path):
                self.mutate(path, float(expected) + 1e-11, reason)

        alt = document(self.raw)
        for row in (alt['screen']['points'][1], alt['screen']['minimum']):
            row[DELTA] += 1e-11
        self.reject(json.dumps(alt).encode(), 'minimum')

    def test_g45_no_domain_cannot_claim_root_membership(self):
        spec = self.src / 'screen-base.json'
        answer = self.client.screen('no-range', self.manifest, self.batch, spec)
        raw = (self.root / 'no-range/stdout').read_bytes()
        for root in ('at_baseline_water', 'at_baseline_electricity'):
            for value in (True, False):
                with self.subTest(root=root, value=value):
                    alt = document(raw)
                    alt['screen']['break_even'][root]['in_domain'] = value
                    with self.assertRaisesRegex(ValueError, 'location'):
                        check_screen(json.dumps(alt).encode(), self.summary, spec.read_bytes())
        self.assertEqual(check_screen(raw, self.summary, spec.read_bytes()), answer)

    def test_g45_conditional_direction_and_fixed_coordinate(self):
        for key, value, reason in [
                ('0.before.both_signs_reachable', False, 'original interval'),
                ('1.before.direction', 'ppc_lower', 'original interval'),
                ('0.after.both_signs_reachable', True, 'conditional interval'),
                ('1.after.direction', 'ppc_higher', 'conditional interval'),
                ('0.fixed_value', 0.84, 'fixed'),
                ('1.side', 'pc', 'fixed'),
                ('1.reason', 'resolves_direction', 'reason')]:
            with self.subTest(key=key):
                self.mutate('recommendations.' + key, value, reason)
        self.assertEqual(check_screen(self.raw, self.summary, self.spec.read_bytes()), self.answer)

    def test_g45_display_rounding_cannot_hide_changed_a13_bounds(self):
        for label in ('screen', 'screen-points'):
            with self.subTest(label=label):
                spec = self.src / (label + '.json')
                changed = self.root / (label + '-changed.json')
                changed.write_bytes(spec.read_bytes().replace(b'0.98', b'0.98000000000000001', 1))
                raw = self.client.run(label + '-rounded', 'screen-pair', self.batch, '--spec', changed)
                self.assertEqual(document(raw)['source']['spec_sha256'], digest(changed.read_bytes()))
                with self.assertRaisesRegex(ValueError, 'precision'):
                    check_screen(raw, self.summary, changed.read_bytes())
                self.client.screen(label + '-restored', self.manifest, self.batch, spec)

    def test_g45_reject_lost_root_digits_and_underflow(self):
        for token, changed in [(b'0.96,', b'0.96000000000000001,'),
                               (b'0.8166666666666667,', b'0.81666666666666671,'),
                               (b'"ppc_minus_pc_kwh_per_m3": 0.0,', b'"ppc_minus_pc_kwh_per_m3": 1e-500,')]:
            with self.subTest(token=token):
                self.assertEqual(self.raw.count(token), 1)
                self.reject(self.raw.replace(token, changed), 'precision')
        self.assertEqual(check_screen(self.raw, self.summary, self.spec.read_bytes()), self.answer)

    def test_g46_bilingual_rendering_keeps_sources_units_and_limits(self):
        for zh in (False, True):
            text = render(self.answer, zh)
            for token in ('PPC − PC = +0.05 kWh/m³', '0.96 kWh @ 0.8 m³', '0.833333333333 m³ @ 1.0 kWh',
                          'LCIA NOT_RUN', 'ppc_higher', '禁止实测节能' if zh else 'No measured savings'):
                self.assertIn(token, text)
            for key in ('manifest_sha256', 'summary_sha256', 'spec_sha256'):
                self.assertIn(self.answer['source'][key], text)
            for side in ('pc', 'ppc'):
                self.assertIn(self.answer['source'][side]['input_sha256'], text)

    def test_g47_wrong_pin_or_changed_installation_never_runs(self):
        with self.assertRaisesRegex(ValueError, 'archive digest mismatch'):
            Caller(self.client.archive, self.client.skill, '0' * 64, self.root / 'bad-pin')
        copy = self.root / 'altered'
        shutil.copytree(self.client.skill, copy, copy_function=shutil.copyfile)
        # A read-only release may also have read-only subdirectories.
        for path in (copy, *copy.rglob('*')):
            if path.is_dir():
                path.chmod(0o755)
        with (copy / 'scripts/piezolca.py').open('ab') as stream:
            stream.write(b'\n')
        with self.assertRaisesRegex(ValueError, 'installation differs'):
            Caller(self.client.archive, copy, self.client.pin, self.root / 'bad-installation')
        for name in ('bad-pin', 'bad-installation'):
            self.assertEqual(files(self.root / name), {})

    def test_g47_uppercase_zip_digest_keeps_receipt_and_installation_checks(self):
        client = self.installation()
        caller = Caller(client.archive, client.skill, client.pin.upper(), client.root / 'uppercase')
        caller.run('initial', 'doctor')
        receipt = document((caller.root / 'initial/receipt.json').read_bytes())
        self.assertEqual(receipt['archive_sha256'], client.pin)
        entry = client.skill / 'scripts/piezolca.py'
        original = entry.read_bytes()
        entry.write_bytes(original + b'\n')
        with self.assertRaisesRegex(ValueError, 'changed file'):
            caller.run('altered', 'doctor')
        self.assertFalse((caller.root / 'altered').exists())
        entry.write_bytes(original)
        self.assertEqual(caller.run('restored', 'doctor'), (caller.root / 'initial/stdout').read_bytes())

    def test_g47_python_cache_blocks_replay_until_fresh_extraction(self):
        client = self.installation()
        original = files(client.skill)
        subprocess.run([sys.executable, '-I', '-S', client.entry('doctor'), 'doctor'],
                       check=True, capture_output=True)
        cached = files(client.skill)
        self.assertTrue(any(p.parent.name == '__pycache__' and p.suffix == '.pyc'
                            for p in cached.keys() - original.keys()))
        with self.assertRaisesRegex(ValueError, r'Python bytecode.*__pycache__.*fresh.*-B'):
            client.run('blocked', 'doctor')
        self.assertFalse((client.root / 'blocked').exists())
        self.assertEqual(files(client.skill), cached)

        fresh = client.root / 'fresh'
        with ZipFile(client.archive) as package:
            package.extractall(fresh)
        restored = Caller(client.archive, fresh / SKILL.name, client.pin, client.root / 'retry')
        self.assertEqual(document(restored.run('check', 'doctor'))['schema_version'], 'piezolca.doctor/1')
        self.assertEqual(files(restored.skill), original)

    def test_g48_input_newline_stops_before_batch_then_new_run(self):
        folder = self.root / 'retry-inputs'
        folder.mkdir()
        for name in ('paired-batch.json', 'paired-batch-pc.json', 'paired-batch-ppc.json'):
            shutil.copyfile(self.src / name, folder / name)
        path = folder / 'paired-batch-ppc.json'
        original = path.read_bytes()
        path.write_bytes(original + b'\n')
        manifest = folder / self.manifest.name
        with self.assertRaisesRegex(ValueError, 'returned 2'):
            self.client.build('stopped', manifest)
        self.assertFalse((self.root / 'stopped').exists())
        self.assertFalse((self.root / 'stopped-run').exists())
        path.write_bytes(original)
        restored = self.client.build('retry', manifest)
        self.assertEqual(files(restored), self.original)
        self.assertEqual(self.client.screen('restored', manifest, restored, self.spec), self.answer)

    def test_g48_read_failure_preserves_original_and_recovers(self):
        copy = self.root / 'temporary'
        shutil.copytree(self.batch, copy)
        for name, relative in [('missing', 'PC/foreground-report.json'), ('modified', 'summary.json'),
                               ('newline', 'batch-input.json')]:
            path = copy / relative
            raw = path.read_bytes()
            if name == 'missing':
                path.unlink()
            elif name == 'modified':
                store(path, dict(document(raw), lcia_status='RUN'))
            else:
                path.write_bytes(raw + b'\n')
            before = files(copy)
            with self.assertRaisesRegex(ValueError, 'returned 1'):
                self.client.screen(name, self.manifest, copy, self.spec)
            self.assertFalse((self.root / name).exists())
            self.assertEqual(files(copy), before)
            path.write_bytes(raw)
            self.assertEqual(self.client.screen('after-' + name, self.manifest, copy, self.spec), self.answer)
        self.assertEqual(files(copy), self.original)
        with self.assertRaises(FileExistsError):
            self.client.run('positive', 'doctor')
