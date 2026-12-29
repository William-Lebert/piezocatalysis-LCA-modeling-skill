from collections import Counter
from contextlib import redirect_stdout
import copy
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import call, patch

from test_treated_water_accounting import reading
from test_treated_water_foreground import FIXTURES, SCRIPTS, paired_input, read_fixture

from foreground_batch import run_batch, verify_batch
from inventory_handoff import load_handoff
from piezolca import main
import treated_water_delivery
from treated_water_delivery import verify_delivery

LICENSE_NOTE = 'Synthetic teaching data distributed with this project.'
BATCH_FILES = {'PC': 'paired-batch-pc.json', 'PPC': 'paired-batch-ppc.json'}


def example_routes():
    observations = read_fixture('observations.json')
    routes = {}
    for run in observations['runs']:
        mode = run['mode']
        model = paired_input(run, observations['shared_conditions'], observations['source'])
        model['service'].update({
            'influent_conditions': 'Synthetic 20 mg/L before dark adsorption; 18 mg/L after',
            'confirmation_rule': 'Direct threshold check on the post-separation terminal sample',
            'observation_window_min': 130, 'evidence_scope': 'synthetic',
        })
        batch = model['water_batches'][0]
        attempt = batch['attempts'][0]
        attempt['required_metering_devices'] = ['treatment', 'separation']
        is_pc = mode == 'PC'
        attempt['activities'] = [reading(f'{mode}-total-meter', 1.2 if is_pc else 1.0,
                                         'treatment', 'separation')]
        batch['initial_influent'].update({'value': 1, 'unit': 'm3'})
        model['terminal_deliveries'][0]['net_delivery'].update(
            {'value': 1 if is_pc else 0.8, 'unit': 'm3'})
        routes[mode] = model
    return routes


def terminal_noncompliance_routes(evidence_class, scope):
    routes = example_routes()
    for route in routes.values():
        route['service']['evidence_scope'] = scope
        terminal = route['terminal_deliveries'][0]
        terminal['net_delivery']['evidence_class'] = 'measured'
        terminal['sample']['evidence_class'] = 'measured'
        meter = route['water_batches'][0]['attempts'][0]['activities'][0]
        meter['quantity']['evidence_class'] = 'measured'

    ppc = routes['PPC']
    batch = copy.deepcopy(ppc['water_batches'][0])
    batch['water_batch_id'] = 'SYN-WATER-PPC-02'
    attempt = batch['attempts'][0]
    attempt['attempt_id'] = 'SYN-PPC-02'
    for sample in attempt['samples']:
        sample['sample_id'] += '-second'
    attempt['activities'][0]['activity_id'] = 'PPC-total-meter-second'
    ppc['water_batches'].append(batch)
    terminal = copy.deepcopy(ppc['terminal_deliveries'][0])
    terminal.update(delivery_id='SYN-DELIVERY-PPC-02', water_batch_id=batch['water_batch_id'],
                    terminal_attempt_id=attempt['attempt_id'])
    terminal['sample'].update(value=4, evidence_class=evidence_class, sample_id='PPC-TERMINAL-02')
    ppc['terminal_deliveries'].append(terminal)
    return routes


def encode(data):
    return (json.dumps(data, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def case_entry(identifier, filename, raw):
    return {'id': identifier, 'input': filename, 'sha256': sha256(raw).hexdigest(), 'license_note': LICENSE_NOTE}


def hashes(directory):
    return {path.relative_to(directory): sha256(path.read_bytes()).hexdigest()
            for path in directory.rglob('*') if path.is_file()}


class TreatedWaterBatchTests(unittest.TestCase):
    def setUp(self):
        workdir = TemporaryDirectory()
        self.addCleanup(workdir.cleanup)
        self.root = Path(workdir.name).resolve()
        self.manifest = self.root / 'batch.json'
        self.output = self.root / 'results'
        self.routes = example_routes()
        self.pair = {'id': 'pair-1', 'pc': 'PC', 'ppc': 'PPC'}

    def create(self, pairs=None, missing=None):
        cases = []
        for identifier, model in self.routes.items():
            raw = encode(model)
            filename = identifier + '.json'
            if identifier != missing:
                (self.root / filename).write_bytes(raw)
            cases.append(case_entry(identifier, filename, raw))
        document = {'schema_version': 'piezolca.foreground-batch/2', 'cases': cases,
                    'pairs': [self.pair] if pairs is None else pairs}
        self.manifest.write_bytes(encode(document))

    def comparison(self, directory):
        result, code = run_batch(self.manifest, self.root / directory)
        self.assertEqual(code, 0)
        return result['comparability']['pairs'][0]

    def cli(self, *args):
        return subprocess.run([sys.executable, '-B', '-X', 'utf8', str(SCRIPTS / 'piezolca.py'), *args],
                              cwd=self.root, capture_output=True)

    def test_a13_public_cli_example_rebuilds_and_verifies_both_deliveries(self):
        for identifier, filename in BATCH_FILES.items():
            source = FIXTURES / filename
            self.assertEqual(json.loads(source.read_bytes()), self.routes[identifier])
            shutil.copyfile(source, self.root / filename)
        shutil.copyfile(FIXTURES / 'paired-batch.json', self.manifest)
        process = self.cli('batch', str(self.manifest), '--output-dir', 'results')
        self.assertEqual(process.returncode, 0, process.stderr)
        result = json.loads(process.stdout)
        self.assertEqual(result['schema_version'], 'piezolca.foreground-batch-result/2')
        self.assertEqual(result['lcia_status'], 'NOT_RUN')
        routes = {row['id']: row['route'] for row in result['cases']}
        self.assertEqual(routes['PC']['operating_electricity_kwh'], 1.2)
        self.assertEqual(routes['PC']['qualifying_water_m3'], 1)
        self.assertEqual(routes['PPC']['operating_electricity_kwh'], 1)
        self.assertEqual(routes['PPC']['qualifying_water_m3'], 0.8)
        self.assertEqual(routes['PC']['operating_electricity_kwh_per_m3'], 1.2)
        self.assertEqual(routes['PPC']['operating_electricity_kwh_per_m3'], 1.25)
        self.assertEqual(routes['PPC']['water_batches'][0]['actual_stops_min'], [110])
        pair, = result['comparability']['pairs']
        self.assertAlmostEqual(pair['ppc_minus_pc_kwh_per_m3'], 0.05, delta=1e-12)
        self.assertEqual(pair['evidence_scope'], 'synthetic')
        self.assertFalse(pair['measured_savings_claim_permitted'])
        self.assertFalse(pair['environmental_ranking_permitted'])

        before = hashes(self.output)
        checked = self.cli('verify-batch', 'results')
        self.assertEqual(checked.returncode, 0, checked.stderr)
        self.assertEqual(json.loads(checked.stdout)['case_count'], 2)
        for identifier in routes:
            single = self.cli('verify-delivery', f'results/{identifier}/delivery')
            self.assertEqual(single.returncode, 0, single.stderr)
            self.assertEqual(json.loads(single.stdout)['verified_files'], 5)
            directory = self.output / identifier
            handoff = load_handoff(directory / 'inventory.csv', directory / 'inventory.csv.manifest.json')
            self.assertEqual(handoff['functional_unit_type'], 'treated_water_to_threshold')
        self.assertEqual(hashes(self.output), before)

    def test_preflight_and_opt_in_verification_evidence_are_read_only(self):
        self.create()
        before = hashes(self.root)
        checked = self.cli('preflight-batch', 'batch.json')
        self.assertEqual(checked.returncode, 0, checked.stderr)
        preflight = json.loads(checked.stdout)
        self.assertEqual(preflight['manifest_sha256'], before[Path('batch.json')])
        self.assertEqual([row['status'] for row in preflight['cases']], ['pass', 'pass'])
        self.assertEqual(hashes(self.root), before)

        changed = self.root / 'PC.json'
        changed.write_bytes(changed.read_bytes() + b' ')
        (self.root / 'PPC.json').unlink()
        before = hashes(self.root)
        checked = self.cli('preflight-batch', 'batch.json')
        self.assertEqual(checked.returncode, 2, checked.stderr)
        mismatch, missing = json.loads(checked.stdout)['cases']
        self.assertEqual(mismatch['input_sha256'], before[Path('PC.json')])
        self.assertNotEqual(mismatch['input_sha256'], mismatch['expected_input_sha256'])
        self.assertEqual(missing['status'], 'failed')
        self.assertNotIn('input_sha256', missing)
        self.assertEqual(hashes(self.root), before)

        self.create()
        self.assertEqual(self.cli('batch', 'batch.json', '--output-dir', 'results').returncode, 0)
        before = hashes(self.root)
        legacy = self.cli('verify-batch', 'results')
        evidence = self.cli('verify-batch', 'results', '--evidence')
        self.assertEqual((legacy.returncode, evidence.returncode), (0, 0), evidence.stderr)
        report = json.loads(evidence.stdout)
        self.assertEqual(report.pop('summary'), json.loads((self.output / 'summary.json').read_bytes()))
        self.assertEqual(report, json.loads(legacy.stdout))
        self.assertEqual(set(report), {'status', 'manifest_sha256', 'case_count', 'failure_count'})
        self.assertEqual(hashes(self.root), before)

    def test_water_rejects_cycle_mapping_scope_even_with_matching_digest(self):
        self.create()
        self.assertEqual(self.cli('batch', 'batch.json', '--output-dir', 'results').returncode, 0)
        manifest = json.loads(self.manifest.read_bytes())
        manifest['cases'][0]['mapping_scope'] = 'synthetic'
        raw = encode(manifest)
        self.manifest.write_bytes(raw)
        (self.output / 'batch-input.json').write_bytes(raw)
        summary_path = self.output / 'summary.json'
        summary = json.loads(summary_path.read_bytes())
        summary['manifest_sha256'] = sha256(raw).hexdigest()
        summary_path.write_bytes(encode(summary))
        before = hashes(self.root)
        for args in (('preflight-batch', 'batch.json'), ('batch', 'batch.json', '--output-dir', 'new'),
                     ('verify-batch', 'results', '--evidence')):
            with self.subTest(command=args[0]):
                run = self.cli(*args)
                self.assertEqual((run.returncode, run.stdout), (1, b''))
                self.assertIn(b'mapping_scope', run.stderr)
                self.assertFalse((self.root / 'new').exists())
                self.assertEqual(hashes(self.root), before)

    def test_digest_drift_keeps_partial_evidence_distinct_from_complete(self):
        self.create()
        path = self.root / 'PPC.json'
        original = path.read_bytes()
        path.write_bytes(original + b'\n')
        checked = self.cli('preflight-batch', 'batch.json')
        self.assertEqual((checked.returncode, checked.stderr), (2, b''))
        failure = json.loads(checked.stdout)['cases'][1]
        self.assertEqual(failure['input_sha256'], sha256(path.read_bytes()).hexdigest())
        self.assertEqual(failure['expected_input_sha256'], sha256(original).hexdigest())

        # Bypass failed preflight only to exercise the legacy partial-result contract.
        built = self.cli('batch', 'batch.json', '--output-dir', 'results')
        self.assertEqual((built.returncode, built.stderr), (2, b''))
        summary = json.loads(built.stdout)
        self.assertEqual(summary['cases'][1], failure)
        self.assertIsNone(summary['comparability']['pairs'][0]['ppc_minus_pc_kwh_per_m3'])
        before = hashes(self.output)
        expected = {'status': 'complete_with_failures', 'case_count': 2, 'failure_count': 1,
                    'manifest_sha256': sha256(self.manifest.read_bytes()).hexdigest()}
        for options in ((), ('--evidence',)):
            run = self.cli('verify-batch', 'results', *options)
            self.assertEqual((run.returncode, run.stderr), (2, b''))
            self.assertEqual(json.loads(run.stdout), {**expected, 'summary': summary} if options else expected)
        path.write_bytes(original)
        self.assertEqual(self.cli('preflight-batch', 'batch.json').returncode, 0)
        self.assertEqual(self.cli('batch', 'batch.json', '--output-dir', 'fresh').returncode, 0)
        recovered = self.cli('verify-batch', 'fresh', '--evidence')
        self.assertEqual(recovered.returncode, 0, recovered.stderr)
        self.assertEqual(json.loads(recovered.stdout)['status'], 'complete')
        self.assertEqual(hashes(self.output), before)

    def test_v2_delivery_cli_reads_each_packaged_file_once(self):
        self.create()
        self.assertEqual(run_batch(self.manifest, self.output)[1], 0)
        directory = self.output / 'PC/delivery'
        before = hashes(directory)
        opened = Counter()
        open_path = Path.open

        def track(path, *args, **kwargs):
            if path.is_relative_to(directory):
                opened[path.relative_to(directory)] += 1
            return open_path(path, *args, **kwargs)

        stdout = StringIO()
        with patch.object(Path, 'open', track), redirect_stdout(stdout):
            with patch.object(sys, 'argv', ['piezolca.py', 'verify-delivery', str(directory)]):
                self.assertEqual(main(), 0)
        self.assertEqual(json.loads(stdout.getvalue())['verified_files'], 5)
        self.assertEqual(opened, Counter(before.keys()))
        self.assertEqual(hashes(directory), before)

    def test_v2_verifiers_hash_each_foreground_snapshot_once(self):
        self.create()
        self.assertEqual(run_batch(self.manifest, self.output)[1], 0)
        inputs = {(self.output / case / 'input' / f'{case}.json').read_bytes(): case for case in self.routes}
        copies = {self.output / case / 'delivery/artifacts/foreground.json': case for case in self.routes}
        hash_file = treated_water_delivery.file_sha256
        for operation, directory, expected_inputs, expected_copies in (
            ('verify-delivery', self.output / 'PC/delivery', ['PC'], []),
            ('verify-batch', self.output, ['PC', 'PPC'], ['PC', 'PPC']),
        ):
            with self.subTest(operation=operation):
                hashed_inputs, hashed_copies = Counter(), Counter()

                def count_input(raw):
                    if raw in inputs:
                        hashed_inputs[inputs[raw]] += 1
                    return sha256(raw)

                def count_copy(path):
                    if path in copies:
                        hashed_copies[copies[path]] += 1
                    return hash_file(path)

                with (
                    patch.object(treated_water_delivery, 'sha256', count_input),
                    patch.object(treated_water_delivery, 'file_sha256', count_copy),
                    patch.object(sys, 'argv', ['piezolca.py', operation, str(directory)]),
                    redirect_stdout(StringIO()),
                ):
                    self.assertEqual(main(), 0)
                self.assertEqual(hashed_inputs, Counter(expected_inputs))
                self.assertEqual(hashed_copies, Counter(expected_copies))

    def test_v2_rebuild_reuses_the_inventory_digest(self):
        raw = encode(self.routes['PC'])
        with patch.object(treated_water_delivery, 'sha256', wraps=sha256) as hash_bytes:
            artifacts, _, manifest, _ = treated_water_delivery.delivery_data(raw, 'PC.json', 'PC', LICENSE_NOTE)

        inventory = artifacts['inventory.csv']
        self.assertEqual(hash_bytes.call_args_list.count(call(inventory)), 1)
        digest = sha256(inventory).hexdigest()
        metadata = json.loads(artifacts['inventory.csv.manifest.json'])
        self.assertEqual(metadata['inventory_sha256'], digest)
        self.assertEqual(manifest['files']['artifacts/inventory.csv'], digest)

    def test_v2_large_foreground_json_preserves_bytes_with_buffered_encoding(self):
        data = {'records': [{'label': '合格净交付 m³\n"测量"', 'value': -0.0, 'confirmed': True, 'extra': None}
                            for _ in range(512)]}
        expected = encode(data)
        writes = []

        class RecordedBuffer(BytesIO):
            def write(self, chunk):
                writes.append(len(chunk))
                return super().write(chunk)

        with patch.object(treated_water_delivery.io, 'BytesIO', RecordedBuffer):
            self.assertEqual(treated_water_delivery.render_json(data), expected)
        self.assertEqual(sum(writes), len(expected))
        self.assertGreater(len(writes), 2)
        self.assertLess(max(writes), len(expected))
        with self.assertRaises(ValueError):
            treated_water_delivery.render_json({'records': [float('inf')]})

    def test_v2_case_summary_comparison_preserves_json_types_without_reencoding(self):
        pc_meter = self.routes['PC']['water_batches'][0]['attempts'][0]['activities'][0]
        pc_meter['quantity']['value'] = 0
        self.create()
        result, code = run_batch(self.manifest, self.output)
        self.assertEqual(code, 0)
        path = self.output / 'summary.json'
        path.write_bytes(json.dumps(result, ensure_ascii=False, sort_keys=True).encode('utf-8'))
        before = hashes(self.output)
        with patch.object(treated_water_delivery, 'json_bytes', wraps=treated_water_delivery.json_bytes) as encode_json:
            self.assertEqual(verify_batch(self.output)[1], 0)
        self.assertEqual(hashes(self.output), before)

        for field, value in (('qualifying_water_m3', 1), ('qualifying_water_m3', True),
                             ('operating_electricity_kwh', -0.0)):
            with self.subTest(field=field, value=value):
                changed = copy.deepcopy(result)
                route = changed['cases'][0]['route']
                self.assertEqual(route[field], value)
                self.assertNotEqual(encode(route[field]), encode(value))
                route[field] = value
                path.write_bytes(encode(changed))
                before = hashes(self.output)
                with self.assertRaisesRegex(ValueError, 'case summary differs from the rebuilt delivery'):
                    verify_batch(self.output)
                self.assertEqual(hashes(self.output), before)

        serialized_summaries = [args[0] for args, _ in encode_json.call_args_list if 'route' in args[0]]
        self.assertEqual(len(serialized_summaries), 0)

    def test_v2_verifies_deep_legacy_summary_context(self):
        nested = 'synthetic declaration'
        for _ in range(600):
            nested = [nested]
        self.routes = {'PC': self.routes['PC']}
        self.routes['PC']['service']['influent_conditions'] = nested
        self.create(pairs=[])
        self.assertEqual(run_batch(self.manifest, self.output)[1], 0)
        before = hashes(self.output)
        self.assertEqual(verify_batch(self.output)[1], 0)
        self.assertEqual(hashes(self.output), before)

    def test_a12_conflicting_context_withholds_operating_difference(self):
        alterations = [
            ('criterion_mg_per_l', 'criterion', {'value': 4}),
            ('water_matrix', 'water_matrix', 'different water matrix'),
            ('terminal_sample_location', 'terminal_sample_location', 'reactor exit'),
            ('pollutant', 'pollutant', 'other pollutant'),
            ('confirmation_rule', 'confirmation_rule', 'two qualifying samples required'),
            ('observation_window_min', 'observation_window_min', 120),
        ]
        for index, (field, key, change) in enumerate(alterations):
            with self.subTest(field=field):
                self.routes = example_routes()
                service = self.routes['PPC']['service']
                if key == 'criterion':
                    service[key].update(change)
                else:
                    service[key] = change
                self.create()
                pair = self.comparison(f'conflict-{index}')
                self.assertEqual(pair['status'], 'not_comparable')
                self.assertIn(field, [issue['field'] for issue in pair['issues']])
                self.assertIsNone(pair['ppc_minus_pc_kwh_per_m3'])
                self.assertFalse(pair['measured_savings_claim_permitted'])

        self.routes = example_routes()
        self.routes['PPC']['service']['criterion'].update({'value': 3000, 'unit': 'μg/L'})
        self.create()
        self.assertAlmostEqual(self.comparison('equivalent-unit')['ppc_minus_pc_kwh_per_m3'], 0.05)

        self.routes = example_routes()
        self.routes['PPC']['service']['kind'] = 'apparent_pollutant_removal'
        self.create()
        result, code = run_batch(self.manifest, self.root / 'wrong-service')
        self.assertEqual(code, 2)
        self.assertIn('service.kind', result['cases'][1]['reason'])
        self.assertIsNone(result['comparability']['pairs'][0]['ppc_minus_pc_kwh_per_m3'])

    def test_a14_missing_pairs_and_unsupported_claims(self):
        self.create(pairs=[])
        result, code = run_batch(self.manifest, self.root / 'unpaired')
        self.assertEqual(code, 0)
        self.assertEqual(result['comparability']['unpaired_case_ids'], ['PC', 'PPC'])
        self.assertEqual(result['comparability']['pairs'], [])

        self.create(pairs=[{**self.pair, 'pc': None}])
        pair = self.comparison('no-pc')
        self.assertEqual(pair['issues'], [{'field': 'pc', 'status': 'missing_pair_member'}])
        self.assertIsNone(pair['ppc_minus_pc_kwh_per_m3'])

        for control, reason in (
            ('not_qualified', 'zero_qualifying_water'),
            ('outside_window', 'qualification_outside_observation_window'),
            ('fitted', 'fitted_endpoint_only'),
            ('unverified', 'terminal_observation_unverified'),
            ('meter_missing', 'operating_electricity_incomplete'),
            ('context_missing', 'missing_or_unverified'),
        ):
            with self.subTest(control=control):
                self.routes = example_routes()
                ppc = self.routes['PPC']
                if control == 'not_qualified':
                    ppc['terminal_deliveries'][0]['sample']['value'] = 4
                elif control == 'outside_window':
                    for route in self.routes.values():
                        route['service']['observation_window_min'] = 110
                elif control == 'fitted':
                    for route in self.routes.values():
                        route['service']['evidence_scope'] = 'fitted'
                elif control == 'unverified':
                    for route in self.routes.values():
                        route['service']['evidence_scope'] = 'observed'
                elif control == 'meter_missing':
                    ppc['water_batches'][0]['attempts'][0]['activities'][0]['quantity']['value'] = None
                else:
                    del ppc['service']['influent_conditions']
                self.create()
                pair = self.comparison(control)
                self.assertIn(reason, [issue['status'] for issue in pair['issues']])
                self.assertIsNone(pair['ppc_minus_pc_kwh_per_m3'])
                self.assertFalse(pair['measured_savings_claim_permitted'])

        self.routes = example_routes()
        for route in self.routes.values():
            route['service']['evidence_scope'] = 'scenario'
        self.create()
        pair = self.comparison('scenario')
        self.assertEqual(pair['evidence_scope'], 'scenario')
        self.assertAlmostEqual(pair['ppc_minus_pc_kwh_per_m3'], 0.05)
        self.assertFalse(pair['measured_savings_claim_permitted'])
        self.assertFalse(pair['environmental_ranking_permitted'])

    def test_a15_read_only_verification_rejects_changed_inputs_results_and_delivery(self):
        self.create()
        result, code = run_batch(self.manifest, self.output)
        self.assertEqual(code, 0)
        for change in ('threshold', 'water', 'meter_coverage', 'pair_evidence', 'case_report', 'inventory',
                       'delivery_missing', 'delivered_inventory_changed',
                       'delivery_foreground_missing', 'delivery_foreground_changed',
                       'summary_delta', 'summary_lcia', 'summary_extra', 'delivery_digest', 'schema'):
            with self.subTest(change=change):
                directory = self.root / change
                shutil.copytree(self.output, directory)
                if change in ('threshold', 'water', 'meter_coverage'):
                    path = directory / 'PPC/input/PPC.json'
                    model = json.loads(path.read_bytes())
                    if change == 'threshold':
                        model['service']['criterion']['value'] = 4
                    elif change == 'water':
                        model['terminal_deliveries'][0]['net_delivery']['value'] = 0.9
                    else:
                        model['water_batches'][0]['attempts'][0]['activities'][0]['covers'] = ['treatment']
                    path.write_bytes(encode(model))
                elif change == 'pair_evidence':
                    path = directory / 'batch-input.json'
                    manifest = json.loads(path.read_bytes())
                    manifest['pairs'][0]['pc'] = None
                    path.write_bytes(encode(manifest))
                elif change in ('case_report', 'inventory'):
                    filename = 'foreground-report.json' if change == 'case_report' else 'inventory.csv'
                    path = directory / 'PPC' / filename
                    path.write_bytes(path.read_bytes() + b'\n')
                elif change == 'delivery_missing':
                    (directory / 'PPC/delivery/artifacts/inventory.csv').unlink()
                    self.assertEqual(verify_delivery(directory / 'PC/delivery')['verified_files'], 5)
                elif change == 'delivered_inventory_changed':
                    delivery = directory / 'PPC/delivery'
                    path = delivery / 'artifacts/inventory.csv'
                    path.write_bytes(path.read_bytes() + b'\n')
                    with self.assertRaisesRegex(ValueError, 'delivery file SHA-256 differs: artifacts/inventory.csv'):
                        verify_delivery(delivery)
                elif change in ('delivery_foreground_missing', 'delivery_foreground_changed'):
                    delivery = directory / 'PPC/delivery'
                    path = delivery / 'artifacts/foreground.json'
                    if change == 'delivery_foreground_missing':
                        path.unlink()
                    else:
                        path.write_bytes(path.read_bytes() + b'\n')
                    with self.assertRaisesRegex(ValueError, 'foreground'):
                        verify_delivery(delivery)
                elif change == 'delivery_digest':
                    path = directory / 'PPC/delivery/delivery-manifest.json'
                    manifest = json.loads(path.read_bytes())
                    report_path = 'artifacts/foreground-report.json'
                    fg = (path.parent / report_path).read_bytes().replace(b'1.25', b'1.00')
                    self.assertNotEqual(fg, (path.parent / report_path).read_bytes())
                    (path.parent / report_path).write_bytes(fg)
                    manifest['files'][report_path] = sha256(fg).hexdigest()
                    path.write_bytes(encode(manifest))
                    with self.assertRaisesRegex(ValueError, 'rebuilt'):
                        verify_delivery(path.parent)
                else:
                    path = directory / 'summary.json'
                    summary = copy.deepcopy(result)
                    if change == 'summary_delta':
                        summary['comparability']['pairs'][0]['ppc_minus_pc_kwh_per_m3'] = -0.05
                    elif change == 'summary_lcia':
                        summary['lcia_status'] = 'PASS'
                    elif change == 'summary_extra':
                        summary['measured_savings'] = 'unexpected'
                    else:
                        summary['schema_version'] = 'piezolca.foreground-batch-result/1'
                    path.write_bytes(encode(summary))
                before = hashes(directory)
                with self.assertRaises((ValueError, OSError)):
                    verify_batch(directory)
                self.assertEqual(hashes(directory), before)

    def test_observed_pair_checks_the_evidence_used_by_its_numerator_and_denominator(self):
        for control, status, difference in (
            ('measured', None, 0.05),
            ('scenario-water', 'observed_delivery_evidence_unverified', None),
            ('proxy-meter', 'observed_meter_evidence_unverified', None),
            ('assumed-duration', 'observed_meter_evidence_unverified', None),
            ('reported-duration', None, 0.05),
            ('covered-proxy', None, 0.05),
            ('explicit-scenario', None, 0.8),
        ):
            with self.subTest(control=control):
                self.routes = example_routes()
                for route in self.routes.values():
                    route['service']['evidence_scope'] = 'scenario' if control == 'explicit-scenario' else 'observed'
                    terminal = route['terminal_deliveries'][0]
                    terminal['net_delivery']['evidence_class'] = 'measured'
                    terminal['sample']['evidence_class'] = 'measured'
                    activities = route['water_batches'][0]['attempts'][0]['activities']
                    activities[0]['quantity']['evidence_class'] = 'measured'
                ppc = self.routes['PPC']
                activities = ppc['water_batches'][0]['attempts'][0]['activities']
                meter = activities[0]
                if control in ('scenario-water', 'explicit-scenario'):
                    ppc['terminal_deliveries'][0]['net_delivery'].update(value=0.5, evidence_class='scenario')
                elif control == 'proxy-meter':
                    meter['quantity'].update(value=0.4, evidence_class='proxy')
                elif control in ('assumed-duration', 'reported-duration'):
                    source = meter.pop('quantity')
                    meter['power'] = {**source, 'value': 1, 'unit': 'kW'}
                    meter['duration'] = {**source, 'value': 1, 'unit': 'h',
                                         'evidence_class': 'scenario' if control == 'assumed-duration' else 'reported'}
                elif control == 'covered-proxy':
                    part = reading('PPC-treatment-submeter', 0.4, 'treatment')
                    part['quantity']['evidence_class'] = 'proxy'
                    activities.append(part)
                self.create()
                pair = self.comparison(control)
                self.assertFalse(pair['measured_savings_claim_permitted'])
                if status is None:
                    self.assertAlmostEqual(pair['ppc_minus_pc_kwh_per_m3'], difference, delta=1e-12)
                else:
                    self.assertIsNone(pair['ppc_minus_pc_kwh_per_m3'])
                    self.assertIn(status, [x['status'] for x in pair['issues'] if x['field'] == 'ppc'])
                self.assertEqual(verify_batch(self.root / control)[1], 0)

    def test_observed_pair_requires_evidence_for_terminal_noncompliance(self):
        for scope, evidence in (('observed', 'scenario'), ('observed', 'proxy'),
                                ('observed', 'measured'), ('observed', 'reported'), ('scenario', 'scenario')):
            with self.subTest(scope=scope, evidence=evidence):
                self.routes = terminal_noncompliance_routes(evidence, scope)
                self.create()
                directory = self.root / f'{scope}-{evidence}'
                result, code = run_batch(self.manifest, directory)
                self.assertEqual(code, 0)
                ppc = next(row['route'] for row in result['cases'] if row['id'] == 'PPC')
                excluded = ppc['water_batches'][1]
                self.assertEqual(excluded['terminal_reason'], 'terminal_criterion_not_met')
                self.assertEqual(excluded['qualifying_water_m3'], 0)
                self.assertEqual(ppc['qualifying_water_m3'], 0.8)
                self.assertEqual(ppc['operating_electricity_kwh'], 2.0)
                pair, = result['comparability']['pairs']
                if scope == 'observed' and evidence in ('scenario', 'proxy'):
                    self.assertEqual(pair['status'], 'not_evaluated')
                    self.assertIsNone(pair['ppc_minus_pc_kwh_per_m3'])
                    self.assertEqual(pair['issues'], [{
                        'field': 'ppc', 'status': 'terminal_observation_unverified',
                        'water_batch_id': 'SYN-WATER-PPC-02', 'evidence_class': evidence,
                    }])
                else:
                    self.assertEqual(pair['status'], 'operating_difference_evaluated')
                    self.assertAlmostEqual(pair['ppc_minus_pc_kwh_per_m3'], 2 / 0.8 - 1.2, delta=1e-12)
                self.assertEqual(verify_batch(directory)[1], 0)

    def test_a15_missing_case_isolated_then_original_manifest_replayed(self):
        missing = copy.deepcopy(self.routes['PPC'])
        missing['run_id'] = 'PPC-RESTORED'
        self.routes = {'PC': self.routes['PC'], 'MISSING': missing, 'PPC': self.routes['PPC']}
        self.create(pairs=[{**self.pair, 'ppc': 'MISSING'}, {**self.pair, 'id': 'normal'}], missing='MISSING')
        original = self.manifest.read_bytes()
        result, code = run_batch(self.manifest, self.output)
        self.assertEqual(code, 2)
        self.assertEqual([row['status'] for row in result['cases']], ['pass', 'failed', 'pass'])
        self.assertNotIn('input_sha256', result['cases'][1])
        self.assertIsNone(result['comparability']['pairs'][0]['ppc_minus_pc_kwh_per_m3'])
        self.assertAlmostEqual(result['comparability']['pairs'][1]['ppc_minus_pc_kwh_per_m3'], 0.05)
        self.assertFalse((self.output / 'MISSING').exists())
        before = hashes(self.output)
        self.assertEqual(verify_batch(self.output)[1], 2)
        with self.assertRaises(FileExistsError):
            run_batch(self.manifest, self.output)
        self.assertEqual(hashes(self.output), before)
        tampered = self.root / 'missing-ledger'
        shutil.copytree(self.output, tampered)
        (tampered / 'batch-failures.json').unlink()
        path = tampered / 'summary.json'
        summary = copy.deepcopy(result)
        del summary['failure_records_sha256']
        path.write_bytes(encode(summary))
        with self.assertRaisesRegex(ValueError, 'failure records'):
            verify_batch(tampered)

        (self.root / 'MISSING.json').write_bytes(encode(missing))
        repaired = self.root / 'repaired'
        recovery, status = run_batch(self.manifest, repaired)
        self.assertEqual(status, 0)
        self.assertEqual(recovery['failure_count'], 0)
        self.assertEqual(verify_batch(repaired)[1], 0)
        self.assertEqual(self.manifest.read_bytes(), original)
        self.assertEqual(hashes(self.output), before)
        for identifier in ('PC', 'PPC'):
            self.assertEqual(hashes(repaired / identifier), hashes(self.output / identifier))
