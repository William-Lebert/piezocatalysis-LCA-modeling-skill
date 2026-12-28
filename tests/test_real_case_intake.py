"""Exercise the intake entry point and replay with realistic fictional records."""
import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'piezocatalysis-lca-modeling'
SCRIPTS = SKILL / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from real_case_intake import import_case


class RealCaseIntakeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.example = self.path / 'example'
        shutil.copytree(SKILL / 'assets/examples/synthetic-intake', self.example)

    def data(self, name):
        return json.loads((self.path / 'output' / name).read_bytes())

    def csv_rows(self, path):
        with path.open(newline='', encoding='utf-8') as stream:
            return list(csv.DictReader(stream))

    def edit_rows(self, change):
        path = self.example / 'exact-observations.csv'
        with path.open(newline='', encoding='utf-8') as stream:
            reader = csv.DictReader(stream)
            rows, fields = list(reader), reader.fieldnames
        change(rows)
        with path.open('w', newline='', encoding='utf-8') as stream:
            writer = csv.DictWriter(stream, fieldnames=fields)
            writer.writeheader()
            writer.writerows(rows)

    def test_exact_import_and_existing_audit_replay(self):
        output = self.path / 'output'
        # -I ignores PYTHONUTF8, so make the pipe encoding explicit on Windows.
        python = [sys.executable, '-I', '-X', 'utf8']
        completed = subprocess.run([*python, str(SCRIPTS / 'real_case_intake.py'),
                                    str(self.example / 'exact-intake.json'), '--output-dir', str(output)],
                                   capture_output=True)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        summary = json.loads(completed.stdout)
        self.assertEqual(summary['status'], 'review_required')
        self.assertEqual(summary['coverage'], {'quantity_count': 26, 'linked_count': 26, 'unlinked_count': 0})
        self.assertEqual(summary['unselected_record_ids'], ['R-repeat'])
        evidence = self.data('evidence-report.json')
        self.assertAlmostEqual(evidence['campaign']['apparent_removal_mg'], 32.5, delta=1e-12)
        self.assertAlmostEqual(summary['campaigns_per_functional_unit'], 2, delta=1e-12)
        foreground = self.data('foreground.json')
        self.assertEqual(foreground['cycles'][0]['effluent_concentration']['value'], 0)
        flows = {row['activity_id']: row for row in evidence['functional_unit_flows']}
        self.assertAlmostEqual(flows['ultrasound-1']['amount'], 0.12)
        self.assertAlmostEqual(flows['ultrasound-2']['amount'], 0.18)
        self.assertIn('meter-log:', flows['ultrasound-2']['source'])
        quantity_link = next(row for row in evidence['links'] if row['target'] == '/cycles/1/activities/0/quantity')
        self.assertEqual(quantity_link['original']['locator_user_asserted'], 'CSV data record 1, column reading_wh')
        self.assertEqual(quantity_link['original']['sha256'], hashlib.sha256((self.example / 'meter-log.csv').read_bytes()).hexdigest())
        self.assertEqual(quantity_link['original']['verification'], 'file_hash_only_not_original_cell')
        original_meter_row = self.csv_rows(self.example / 'meter-log.csv')[0]
        normalized_row = self.csv_rows(output / 'observations.csv')[quantity_link['record'] - 1]
        self.assertEqual((normalized_row['record_id'], normalized_row['unit']), ('R24', 'Wh'))
        self.assertEqual(normalized_row['value'], original_meter_row['reading_wh'])
        self.assertEqual(normalized_row['instrument_id'], original_meter_row['instrument_id'])
        self.assertEqual((normalized_row['campaign_id'], normalized_row['cycle_id']),
                         (original_meter_row['campaign_id'], original_meter_row['cycle_id']))
        self.assertAlmostEqual(foreground['cycles'][1]['activities'][0]['quantity']['value'], 0.09)
        trace = next(row for row in evidence['inventory_traces'] if row['activity_id'] == 'ultrasound-2')
        self.assertEqual(trace['direct_input_pointers'], [quantity_link['target']])
        self.assertEqual(trace['unlinked_input_pointers'], [])
        self.assertEqual(trace['functional_unit_allocation_factor'], 2)
        inlet = next(row for row in evidence['links'] if row['target'] == '/cycles/0/influent_concentration')
        self.assertEqual((inlet['source_unit'], inlet['target_unit'], inlet['target_value_or_limit']),
                         ('µg/L', 'mg/L', 20))
        sample_link = next(row for row in evidence['links'] if row['target'] == '/cycles/0/effluent_concentration')
        self.assertEqual(sample_link['sample_user_asserted']['sample_id'], 'effluent-1')
        self.assertIn('/cycles/1/effluent_volume', evidence['inventory_traces'][0]['allocation_input_pointers'])
        command = [*python, str(SCRIPTS / 'evidence_chain.py'), str(output / 'evidence.json'),
                   '--foreground', str(output / 'foreground.json'), '--inventory', str(output / 'inventory.csv'),
                   '--manifest', str(output / 'inventory.csv.manifest.json')]
        replay = subprocess.run(command, capture_output=True)
        self.assertEqual(replay.returncode, 0, replay.stderr)
        self.assertEqual(json.loads(replay.stdout)['links'], evidence['links'])
        meter = self.example / 'meter-log.csv'
        original = meter.read_bytes()
        meter.write_text('changed\n')
        changed = subprocess.run(command, capture_output=True)
        self.assertEqual(changed.returncode, 1)
        self.assertIn(b'original source SHA-256 mismatch', changed.stderr)
        meter.write_bytes(original)
        recovered = subprocess.run(command, capture_output=True)
        self.assertEqual(recovered.returncode, 0, recovered.stderr)
        self.assertEqual(recovered.stdout, replay.stdout)

    def test_inventory_matches_independent_mass_and_energy_anchors(self):
        # Hand calculations from the fictional source records, in docs and the example README.
        # 20 mg + (1.2 L * 15 mg/L - 1.1 L * 5 mg/L) = 32.5 mg; 65 / 32.5 = 2.
        # 1 g initial dry catalyst / 5 g per batch = 0.2 batches per campaign.
        output = self.path / 'output'
        import_case(self.example / 'exact-intake.json', output)
        report = self.data('evidence-report.json')
        campaign = report['campaign']
        self.assertAlmostEqual(campaign['preparation_batches'], 0.2, delta=1e-12)
        self.assertEqual(campaign['unaccounted_catalyst_g'], 0)
        self.assertEqual(campaign['final_recovered_g'], 1)
        rows = {row['activity_id']: row for row in self.csv_rows(output / 'inventory.csv')}
        for activity, amount, unit in (
            ('precursor', 4, 'g'),            # 10 g/batch * 0.2 batch/campaign * 2 campaigns/FU
            ('prep-electricity', 0.8, 'kWh'), # 2 kWh/batch * 0.2 * 2
            ('ultrasound-1', 0.12, 'kWh'),    # 0.12 kW * 0.5 h * 2
            ('ultrasound-2', 0.18, 'kWh'),    # 90 Wh / 1000 * 2
            ('clean-water-1', 0.4, 'L'),
            ('clean-waste-2', 0.4, 'L'),
        ):
            with self.subTest(activity=activity):
                self.assertEqual(rows[activity]['amount_basis'], 'per_functional_unit')
                self.assertEqual(rows[activity]['unit'], unit)
                self.assertAlmostEqual(float(rows[activity]['amount']), amount, delta=1e-12)
        for key, name in (('inventory_sha256', 'inventory.csv'),
                          ('manifest_sha256', 'inventory.csv.manifest.json')):
            self.assertEqual(report['inventory_rebuilt_and_verified'][key],
                             hashlib.sha256((output / name).read_bytes()).hexdigest())

    def test_censored_and_missing_observations_leave_scaling_unavailable(self):
        summary = import_case(self.example / 'gaps-intake.json', self.path / 'output')
        self.assertEqual(summary['records'], {'exact': 23, 'missing': 1, 'below_lod': 1, 'below_loq': 1})
        self.assertIsNone(summary['campaigns_per_functional_unit'])
        evidence = self.data('evidence-report.json')
        self.assertAlmostEqual(evidence['campaign']['apparent_removal_interval_mg'][0], 35.9, delta=1e-12)
        self.assertAlmostEqual(evidence['campaign']['apparent_removal_interval_mg'][1], 38, delta=1e-12)
        self.assertIsNone(evidence['campaign']['apparent_removal_mg'])
        self.assertTrue(all(flow['amount'] is None for flow in evidence['functional_unit_flows']))
        inventory = self.csv_rows(self.path / 'output' / 'inventory.csv')
        self.assertTrue(inventory)
        self.assertTrue(all(row['amount'] == '' for row in inventory))
        foreground = self.data('foreground.json')
        self.assertEqual(foreground['cycles'][0]['effluent_concentration']['limit'], 0.5)
        self.assertEqual(foreground['cycles'][1]['effluent_concentration']['limit'], 1.5)
        self.assertIsNone(foreground['cycles'][0]['activities'][0]['duration']['value'])
        with self.assertRaises(FileExistsError):
            import_case(self.example / 'gaps-intake.json', self.path / 'output')

    def test_missing_runtime_does_not_erase_known_inventory_amounts(self):
        def omit_runtime(rows):
            duration = next(row for row in rows if row['target'] == '/cycles/0/activities/0/duration')
            duration.update(qualifier='missing', value='')
        self.edit_rows(omit_runtime)
        summary = import_case(self.example / 'exact-intake.json', self.path / 'output')
        self.assertEqual(summary['records']['missing'], 1)
        self.assertEqual(summary['campaigns_per_functional_unit'], 2)
        rows = {row['activity_id']: row for row in self.data('evidence-report.json')['functional_unit_flows']}
        self.assertIsNone(rows['ultrasound-1']['amount'])
        self.assertAlmostEqual(rows['ultrasound-2']['amount'], 0.18)

    def test_missing_dry_yield_leaves_preparation_unallocated(self):
        self.edit_rows(lambda rows: rows[0].update(qualifier='missing', value=''))
        output = self.path / 'output'
        summary = import_case(self.example / 'exact-intake.json', output)
        self.assertEqual(summary['status'], 'review_required')
        self.assertEqual(summary['campaigns_per_functional_unit'], 2)
        self.assertIsNone(self.data('evidence-report.json')['campaign']['preparation_batches'])
        rows = {row['activity_id']: row for row in self.csv_rows(output / 'inventory.csv')}
        self.assertEqual(rows['precursor']['amount'], '')
        self.assertEqual(rows['prep-electricity']['amount'], '')
        self.assertAlmostEqual(float(rows['ultrasound-2']['amount']), 0.18)

    def test_missing_recovery_does_not_assume_a_closed_catalyst_balance(self):
        def omit_recovery(rows):
            recovery = next(row for row in rows if row['target'] == '/cycles/0/catalyst_recovered')
            recovery.update(qualifier='missing', value='')

        self.edit_rows(omit_recovery)
        summary = import_case(self.example / 'exact-intake.json', self.path / 'output')
        self.assertIsNone(self.data('evidence-report.json')['campaign']['unaccounted_catalyst_g'])
        self.assertIn('Some catalyst continuity checks are unavailable.', summary['model_warnings'])

    def test_rejects_ambiguous_or_invalid_inputs_without_outputs(self):
        original = (self.example / 'exact-observations.csv').read_bytes()
        checks = [
            (lambda rows: rows[-1].update(selected='yes'), 'multiple records selected'),
            (lambda rows: next(r for r in rows if r['target'] == '/cycles/1/effluent_concentration' and r['selected'] == 'yes').update(sample_id='effluent-1'), 'reused across cycles'),
            (lambda rows: next(r for r in rows if r['target'] == '/cycles/1/effluent_volume').update(sample_id='other-sample'), 'refer to different samples'),
            (lambda rows: next(r for r in rows if r['target'] == '/cycles/0/activities/0/power').update(unit='kg'), 'incompatible or unsupported unit'),
            (lambda rows: next(r for r in rows if r['target'] == '/cycles/0/activities/0/power').update(energy_basis='rated_power', evidence_class='measured'), 'cannot be marked measured'),
            (lambda rows: rows[0].update(selected='no'), 'no record selected'),
            (lambda rows: next(r for r in rows if r['record_id'] == 'R12').update(
                qualifier='below_lod', value='', limit='0'), 'limit must be positive'),
            (lambda rows: next(r for r in rows if r['record_id'] == 'R08').update(
                value='1050', unit='mg'), 'recovered catalyst exceeds loaded mass'),
            (lambda rows: next(r for r in rows if r['record_id'] == 'R18').update(
                value='1100', unit='mg'), 'loaded disagrees with prior recovered plus added'),
        ]
        for change, message in checks:
            with self.subTest(message=message):
                (self.example / 'exact-observations.csv').write_bytes(original)
                self.edit_rows(change)
                with self.assertRaisesRegex(ValueError, message):
                    import_case(self.example / 'exact-intake.json', self.path / 'output')
                self.assertFalse((self.path / 'output').exists())
