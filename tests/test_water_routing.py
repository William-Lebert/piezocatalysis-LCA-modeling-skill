"""Replay the fixed bilingual A13 examples. This does not test a language model."""
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from test_treated_water_batch import encode, hashes
from test_treated_water_foreground import FIXTURES, ROOT, SCRIPTS, read_fixture
from foreground_batch import run_batch


PREFLIGHT = 'preflight-batch paired-batch.json'
BUILD = 'batch paired-batch.json --output-dir paired-results'
VERIFY = 'verify-batch paired-results --evidence'
COMPARE = 'screen-pair paired-results --spec screen-base.json'
SCREEN = 'screen-pair paired-results --spec screen.json'
DELIVERY = 'verify-delivery paired-results/PPC/delivery'


class WaterRoutingTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.study = Path(tmp.name).resolve() / 'PC 与 PPC'
        self.study.mkdir()
        for name in ('paired-batch.json', 'paired-batch-pc.json', 'paired-batch-ppc.json',
                     'screen-base.json', 'screen.json'):
            shutil.copyfile(FIXTURES / name, self.study / name)
        self.manifest = self.study / 'paired-batch.json'
        self.results = self.study / 'paired-results'
        self.ppc = self.study / 'paired-batch-ppc.json'

    def variant(self, *, missing_sample=False, criterion=3):
        """Create a coherent different input, keeping the original example untouched."""
        data = read_fixture(self.ppc.name)
        data['service']['criterion']['value'] = criterion
        if missing_sample:
            del data['terminal_deliveries'][0]['sample']
        self.ppc.write_bytes(encode(data))
        manifest = read_fixture(self.manifest.name)
        case = next(c for c in manifest['cases'] if c['id'] == 'PPC')
        case['sha256'] = sha256(self.ppc.read_bytes()).hexdigest()
        self.manifest.write_bytes(encode(manifest))
        for name in ('screen-base.json', 'screen.json'):
            spec = read_fixture(name)
            spec['manifest_sha256'] = sha256(self.manifest.read_bytes()).hexdigest()
            (self.study / name).write_bytes(encode(spec))

    def saved_batch(self):
        # Prepare a prior delivery outside the read-only request.
        self.assertEqual(run_batch(self.manifest, self.results)[1], 0)

    def invoke(self, command, code=0):
        before = hashes(self.study)
        run = subprocess.run([sys.executable, '-I', '-S', '-B', str(SCRIPTS / 'piezolca.py'), *command.split()],
                             cwd=self.study, capture_output=True, timeout=30)
        self.assertEqual(run.returncode, code, run.stderr)
        if command != BUILD:
            self.assertEqual(hashes(self.study), before)
        if code == 1:
            self.assertEqual(run.stdout, b'')
            self.assertTrue(run.stderr.startswith(b'ERROR: '), run.stderr)
            return run.stderr
        self.assertEqual(run.stderr, b'')
        return json.loads(run.stdout)

    def test_bilingual_examples_share_declared_offline_paths_and_citations(self):
        # Check the published command table against trusted literal argv. Never run prose.
        ops = json.loads((ROOT / 'assets/capabilities.json').read_bytes())['operations']
        offline = {op['id']: op for op in ops if not op['requires_engine']}
        requests = (FIXTURES / 'routes.md').read_text(encoding='utf-8').splitlines()
        rows = [line.strip('|').split('|') for line in requests if line.startswith('| G')]
        expected = {
            'G37': ('缺哪些记录', 'evidence gaps', [VERIFY]),
            'G38': ('运行前景', 'foreground flows only', [PREFLIGHT, BUILD, VERIFY]),
            'G39': ('更省电', 'electricity per qualifying cubic metre', [COMPARE]),
            'G40': ('反过来', 'break-even volume', [SCREEN]),
            'G41': ('别重新算', 'without rerunning', [DELIVERY]),
        }
        self.assertCountEqual([row[0].strip() for row in rows], expected.keys())
        self.saved_batch()
        reports = {}
        for key, zh, en, commands, evidence in rows:
            intent_zh, intent_en, steps = expected[key.strip()]
            self.assertIn(intent_zh, zh)
            self.assertIn(intent_en, en)
            self.assertEqual(re.findall(r'`([^`]+)`', commands), steps)
            final = steps[-1]
            self.assertIs(offline[final.split()[0]]['read_only'], True)
            if final not in reports:
                reports[final] = self.invoke(final)
            fields = re.findall(r'`([^`]+)`', evidence)
            self.assertTrue(fields)
            for path in fields:
                with self.subTest(request=key, citation=path):
                    value = reports[final]
                    for field in path.split('.'):
                        value = value[field]
                    self.assertIsNotNone(value)
        self.assertTrue(offline['batch']['requires_new_directory'])
        self.assertTrue(offline['preflight-batch']['read_only'])

    def test_g37_saved_evidence_and_unknown_terminal_quality(self):
        self.variant(missing_sample=True)
        self.saved_batch()
        summary = self.invoke(VERIFY)['summary']
        ppc = next(c for c in summary['cases'] if c['id'] == 'PPC')
        self.assertEqual(ppc['delivery_status'], 'review_required')
        self.assertEqual(ppc['route']['water_batches'][0]['terminal_reason'], 'terminal_quality_undetermined')
        self.assertIsNone(ppc['route']['qualifying_water_m3'])
        self.assertEqual(ppc['route']['operating_electricity_kwh'], 1)
        self.assertEqual(summary['comparability']['pairs'][0]['status'], 'not_evaluated')

    def test_g38_preflight_stops_on_missing_file_then_foreground_only(self):
        self.ppc.unlink()
        failure = self.invoke(PREFLIGHT, 2)
        self.assertEqual(failure['failure_count'], 1)
        failed, = (c for c in failure['cases'] if c['status'] == 'failed')
        self.assertEqual(failed['id'], 'PPC')
        self.assertIn(self.ppc.name, failed['reason'])
        self.assertFalse(self.results.exists())
        shutil.copyfile(FIXTURES / self.ppc.name, self.ppc)
        ready = self.invoke(PREFLIGHT)
        self.assertEqual(ready['failure_count'], 0)
        self.assertNotIn('comparability', ready)
        built = self.invoke(BUILD)
        verified = self.invoke(VERIFY)
        self.assertEqual(verified['status'], 'complete')
        self.assertEqual(verified['manifest_sha256'], ready['manifest_sha256'])
        self.assertEqual(verified['summary'], built)
        self.assertEqual(built['lcia_status'], 'NOT_RUN')
        routes = {c['id']: c['route'] for c in built['cases']}
        for key, energy, water in [('PC', 1.2, 1.0), ('PPC', 1.0, 0.8)]:
            route = routes[key]
            self.assertEqual(route['operating_electricity_kwh'], energy)
            self.assertEqual(route['qualifying_water_m3'], water)
            self.assertEqual(route['operating_electricity_kwh_per_m3'], energy / water)
            self.assertIsNone(route['preparation_electricity_kwh_per_m3'])

    def test_g39_electricity_only_and_g40_no_range(self):
        self.saved_batch()
        report = self.invoke(COMPARE)
        self.assertEqual(report['status'], 'evaluated')
        self.assertIs(report['claims']['operating_difference_permitted'], True)
        self.assertEqual(report['baseline']['direction'], 'ppc_higher')
        self.assertAlmostEqual(report['baseline']['ppc_minus_pc_kwh_per_m3'], 0.05)
        self.assertIs(report['claims']['measured_savings_claim_permitted'], False)
        self.assertIs(report['claims']['environmental_ranking_permitted'], False)
        self.assertEqual(report['screen']['status'], 'not_requested')
        self.assertIsNone(report['screen']['continuous_reversal'])
        root = report['screen']['break_even']['at_baseline_electricity']
        self.assertAlmostEqual(root['qualifying_water_m3'], 5 / 6)
        self.assertIsNone(root['in_domain'])
        self.assertEqual(report['recommendations'], [])

    def test_g39_g40_conflicting_endpoints_block_both_claims_even_on_exit_zero(self):
        self.variant(criterion=2)
        self.saved_batch()
        for command in (COMPARE, SCREEN):
            with self.subTest(command=command):
                report = self.invoke(command)
                self.assertEqual(report['status'], 'not_comparable')
                self.assertIn({'field': 'criterion_mg_per_l', 'status': 'mismatch',
                               'pc': '3', 'ppc': '2'}, report['issues'])
                self.assertIs(report['claims']['operating_difference_permitted'], False)
                self.assertIsNone(report['baseline']['ppc_minus_pc_kwh_per_m3'])
                self.assertIsNone(report['screen']['break_even'])

    def test_g40_conditional_root_and_withdrawn_bounds(self):
        self.saved_batch()
        valid = self.invoke(SCREEN)
        self.assertEqual(valid['screen']['status'], 'evaluated')
        root = valid['screen']['break_even']['at_baseline_electricity']
        self.assertAlmostEqual(root['qualifying_water_m3'], 5 / 6)
        self.assertIs(root['in_domain'], True)
        self.assertIs(valid['screen']['continuous_reversal'], True)
        spec = read_fixture('screen.json')
        del spec['domain']['source']
        (self.study / 'screen.json').write_bytes(encode(spec))
        unknown = self.invoke(SCREEN)
        self.assertEqual(unknown['screen']['reason'], 'domain_source_unverified')
        self.assertIsNone(unknown['screen']['continuous_reversal'])
        self.assertEqual(unknown['recommendations'], [])
        shutil.copyfile(FIXTURES / 'screen.json', self.study / 'screen.json')
        self.assertEqual(self.invoke(SCREEN), valid)

    def test_g41_delivery_only_damage_and_restoration(self):
        self.saved_batch()
        intact = self.invoke(DELIVERY)
        self.assertEqual((intact['status'], intact['verified_files']), ('hashes_match', 5))
        item = self.results / 'PPC/delivery/artifacts/inventory.csv'
        original = item.read_bytes()
        item.write_bytes(original + b'\n')
        self.assertIn(b'inventory.csv', self.invoke(DELIVERY, 1))
        item.write_bytes(original)
        self.assertEqual(self.invoke(DELIVERY), intact)
