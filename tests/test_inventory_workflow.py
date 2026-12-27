"""End-to-end checks using an invented treatment-service inventory."""
import csv
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'piezocatalysis-lca-modeling'
SCRIPT = SKILL / 'scripts/audit_and_scale_inventory.py'
EXAMPLE = SKILL / 'assets/examples/synthetic-treatment'

class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.case = Path(self.tmp.name)
        for p in EXAMPLE.iterdir(): shutil.copy2(p, self.case / p.name)
    def run_case(self, *flags):
        return subprocess.run([sys.executable, *flags, str(SCRIPT), '--inventory', str(self.case/'inventory.csv'),
            '--mapping', str(self.case/'dataset_mapping.csv'), '--parameters', str(self.case/'parameters.json'),
            '--system', 'Synthetic-A', '--reference-flow', 'dry catalyst'], capture_output=True, text=True)
    def change_csv(self, name, index, key, value):
        path = self.case/name
        with path.open(newline='') as f: reader = csv.DictReader(f); rows = list(reader); fields = reader.fieldnames
        rows[index][key] = value
        with path.open('w', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=fields); writer.writeheader(); writer.writerows(rows)
    def test_synthetic_service_and_unmapped_flow(self):
        result = self.run_case(); self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual(report, json.loads((self.case/'expected-report.json').read_text()))
        self.assertEqual(report['scaling']['runs_per_fu'], 10)
        self.assertEqual(report['scaling']['preparation_batches_per_fu'], 1)
        rows = report['flows']; precursor = next(x for x in rows if x['flow_name'] == 'precursor A')
        self.assertAlmostEqual(precursor['amount_per_fu'], 10)
        self.assertAlmostEqual(precursor['dataset_amount_per_fu'], 0.01)
        electricity = [x for x in rows if x['flow_name'] == 'electricity']
        self.assertEqual([x['amount_per_fu'] for x in electricity], [2, 1])
        waste = next(x for x in rows if x['flow_name'] == 'wastewater')
        self.assertEqual(waste['amount_per_fu'], 10); self.assertIsNone(waste['dataset_amount_per_fu'])
        self.assertTrue(any('unmapped' in x for x in report['warnings']))
        self.assertEqual(precursor['source'], 'synthetic synthesis recipe')
    def test_isolated_scaling_rejects_unknown_mapping_and_recovers(self):
        expected = self.run_case()
        self.assertEqual(expected.returncode, 0, expected.stderr)
        self.change_csv('inventory.csv', 0, 'dataset_mapping', 'absent')
        invalid = self.run_case('-I')
        self.assertEqual((invalid.returncode, invalid.stdout), (1, ''))
        self.assertIn('absent', invalid.stderr)
        shutil.copyfile(EXAMPLE / 'inventory.csv', self.case / 'inventory.csv')
        restored = self.run_case('-I')
        self.assertEqual(restored.returncode, 0, restored.stderr)
        self.assertEqual(restored.stdout, expected.stdout)

    def test_missing_source_rejected(self):
        self.change_csv('inventory.csv', 0, 'source', '')
        result = self.run_case(); self.assertNotEqual(result.returncode, 0); self.assertIn('source', result.stderr)
        self.assertEqual(result.stdout, '')
    def test_validator_and_workflow_agree_on_case_insensitive_fields(self):
        self.change_csv('inventory.csv', 0, 'direction', 'INPUT')
        self.change_csv('inventory.csv', 0, 'evidence_class', 'SCENARIO')
        validator = SKILL/'scripts/validate_inventory.py'
        checked = subprocess.run([sys.executable, str(validator), str(self.case/'inventory.csv')], capture_output=True, text=True)
        self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)
        result = self.run_case()
        self.assertEqual(result.returncode, 0, result.stderr)
        flow = next(x for x in json.loads(result.stdout)['flows'] if x['flow_name'] == 'precursor A')
        self.assertEqual((flow['direction'], flow['evidence_class']), ('input', 'scenario'))
    def test_unit_mismatch_and_wrong_factor_rejected(self):
        for key, value in [('foreground_unit', 'kg'), ('conversion_factor', '1000')]:
            with self.subTest(key=key):
                shutil.copy2(EXAMPLE/'dataset_mapping.csv', self.case/'dataset_mapping.csv')
                self.change_csv('dataset_mapping.csv', 0, key, value)
                result = self.run_case(); self.assertNotEqual(result.returncode, 0)
    def test_unknown_mapping_id_not_replaced_with_zero(self):
        self.change_csv('inventory.csv', 0, 'dataset_mapping', 'absent')
        result = self.run_case(); self.assertNotEqual(result.returncode, 0); self.assertIn('absent', result.stderr)
        self.assertEqual(result.stdout, '')
    def test_invalid_reuse_and_missing_parameter_source_rejected(self):
        path = self.case/'parameters.json'; params = json.loads(path.read_text())
        for value in (0, -1, float('nan'), '2', True):
            params['effective_uses']['value'] = value; path.write_text(json.dumps(params))
            result = self.run_case(); self.assertNotEqual(result.returncode, 0)
        params['effective_uses']['value'] = 2; params['effective_uses']['source'] = ''; path.write_text(json.dumps(params))
        self.assertNotEqual(self.run_case().returncode, 0)
    def test_missing_or_duplicate_reference_flow_rejected(self):
        self.change_csv('inventory.csv', 2, 'flow_name', 'other')
        self.assertNotEqual(self.run_case().returncode, 0)
        shutil.copy2(EXAMPLE/'inventory.csv', self.case/'inventory.csv')
        lines = (self.case/'inventory.csv').read_text().splitlines()
        with (self.case/'inventory.csv').open('a') as f: f.write(lines[3] + '\n')
        self.assertNotEqual(self.run_case().returncode, 0)
    def test_truncated_csv_reports_error_without_traceback(self):
        with (self.case/'inventory.csv').open('a') as f: f.write('short,row\n')
        result = self.run_case(); self.assertNotEqual(result.returncode, 0); self.assertNotIn('Traceback', result.stderr)
    def test_unclosed_note_does_not_absorb_following_inventory_rows(self):
        path = self.case / 'inventory.csv'
        raw = path.read_bytes()
        damaged = raw.replace(b',treatment electricity', b',"treatment electricity', 1)
        self.assertNotEqual(damaged, raw)
        path.write_bytes(damaged)
        validator = SKILL / 'scripts/validate_inventory.py'
        validation = subprocess.run([sys.executable, str(validator), str(path)], capture_output=True, text=True)
        for entry, result in [('validation', validation), ('scaling', self.run_case())]:
            with self.subTest(entry=entry):
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertEqual(result.stdout, '')
                self.assertIn('unexpected end of data', result.stderr)
                self.assertNotIn('Traceback', result.stderr)
        self.assertEqual(path.read_bytes(), damaged)
    def test_valid_multiline_note_is_preserved_by_both_entry_points(self):
        note = 'Treatment notes, line 1\nLine 2: "recorded"'
        self.change_csv('inventory.csv', 3, 'note', note)
        path = self.case / 'inventory.csv'
        validator = SKILL / 'scripts/validate_inventory.py'
        validation = subprocess.run([sys.executable, str(validator), str(path)], capture_output=True, text=True)
        self.assertEqual(validation.returncode, 0, validation.stdout + validation.stderr)
        result = self.run_case()
        self.assertEqual(result.returncode, 0, result.stderr)
        flows = json.loads(result.stdout)['flows']
        treatment = [flow for flow in flows if flow['stage'] == 'treatment']
        self.assertEqual([(flow['flow_name'], flow['amount_per_fu']) for flow in treatment],
                         [('electricity', 1), ('wastewater', 10)])
        self.assertEqual(treatment[0]['note'], note)
    def test_excluded_flows_are_documented_without_scaling(self):
        self.change_csv('inventory.csv', 0, 'included', 'false')
        result = self.run_case(); self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertFalse(any(x['flow_name'] == 'precursor A' for x in report['flows']))
        self.assertEqual(report['excluded_flows'][0]['flow_name'], 'precursor A')
    def test_duplicate_mapping_ids_are_rejected(self):
        self.change_csv('dataset_mapping.csv', 1, 'mapping_id', 'map-precursor')
        result = self.run_case(); self.assertNotEqual(result.returncode, 0)
        self.assertIn('duplicate mapping_id', result.stderr)
    def test_optional_process_uuid_is_validated(self):
        path = self.case/'dataset_mapping.csv'
        with path.open(newline='') as f:
            reader = csv.DictReader(f); rows = list(reader); fields = reader.fieldnames + ['process_uuid']
        rows[0]['process_uuid'] = 'invalid-id'
        with path.open('w', newline='') as f:
            writer = csv.DictWriter(f, fieldnames=fields); writer.writeheader(); writer.writerows(rows)
        result = self.run_case()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('process_uuid', result.stderr)
    def test_unsupported_units_and_wrong_parameter_units_rejected(self):
        self.change_csv('inventory.csv', 0, 'unit', 'lb')
        self.assertNotEqual(self.run_case().returncode, 0)
        shutil.copy2(EXAMPLE/'inventory.csv', self.case/'inventory.csv')
        path = self.case/'parameters.json'; params = json.loads(path.read_text())
        params['target_removed_mg']['unit'] = 'kg'; path.write_text(json.dumps(params))
        self.assertNotEqual(self.run_case().returncode, 0)
    def test_reproducible_and_inputs_unchanged(self):
        before = {p.name: p.read_bytes() for p in self.case.iterdir()}
        first = self.run_case(); second = self.run_case()
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(first.stdout, second.stdout)
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.case.iterdir()})

if __name__ == '__main__': unittest.main()
