"""Candidate selection uses fictional openLCA process descriptors."""
import sys
import unittest
import csv
import json
import subprocess
import tempfile
from contextlib import redirect_stderr, redirect_stdout
from io import BytesIO, StringIO, TextIOWrapper
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'piezocatalysis-lca-modeling/scripts'))
from dataset_candidates import find_candidates, main, report


class DatasetCandidateTests(unittest.TestCase):
    def test_same_named_processes_require_review(self):
        processes = [
            {'@id': '00000000-0000-4000-8000-000000000001', 'name': 'electricity mix', 'location': 'CN'},
            {'@id': '00000000-0000-4000-8000-000000000002', 'name': 'electricity mix', 'location': 'GLO'},
        ]
        result = find_candidates({'dataset_name': 'electricity mix'}, processes)
        self.assertEqual(result['status'], 'ambiguous')
        self.assertEqual(len(result['candidates']), 2)
        self.assertIsNone(result['selected_process_uuid'])

    def test_geography_narrows_candidates_without_selecting(self):
        rows = [{'@id': '00000000-0000-4000-8000-000000000001', 'name': 'electricity mix', 'location': 'CN'},
                {'@id': '00000000-0000-4000-8000-000000000002', 'name': 'electricity mix', 'location': 'GLO'}]
        result = find_candidates({'dataset_name': 'electricity mix', 'geography': 'CN'}, rows)
        self.assertEqual(result['status'], 'needs_review')
        self.assertEqual(result['candidates'][0]['location'], 'CN')
        self.assertIsNone(result['selected_process_uuid'])

    def test_unknown_uuid_does_not_fall_back_to_name(self):
        rows = [{'@id': '00000000-0000-4000-8000-000000000001', 'name': 'electricity mix'}]
        result = find_candidates({'dataset_name': 'electricity mix', 'process_uuid': '00000000-0000-4000-8000-000000000099'}, rows)
        self.assertEqual(result['status'], 'not_found')
        self.assertEqual(result['candidates'], [])

    def test_descriptor_with_missing_location_does_not_crash(self):
        rows = [{'@id': '00000000-0000-4000-8000-000000000001', 'name': 'electricity mix', 'location': None}]
        result = find_candidates({'dataset_name': 'electricity mix', 'geography': 'CN'}, rows)
        self.assertEqual(result['status'], 'not_found')

    def test_present_uuid_with_changed_name_needs_explicit_resolution(self):
        rows = [{'@id': '00000000-0000-4000-8000-000000000001', 'name': 'different dataset', 'location': 'CN'}]
        result = find_candidates({'dataset_name': 'electricity mix', 'geography': 'CN',
                                  'process_uuid': rows[0]['@id']}, rows)
        self.assertEqual(result['status'], 'metadata_mismatch')
        self.assertIsNone(result['selected_process_uuid'])

    def test_invalid_inclusion_flag_does_not_silently_drop_flow(self):
        row = {'_row': '2', 'included': 'perhaps'}
        with self.assertRaisesRegex(ValueError, 'included'):
            report([row], [], [], {})

    def test_candidate_matching_checks_sourced_volume_to_mass_conversion(self):
        context = {'database': 'Synthetic DB', 'database_version': '1.0', 'system_model': 'synthetic'}
        inventory = {'_row': '2', 'included': 'true', 'system': 'Synthetic-A',
                     'stage': 'treatment', 'flow_name': 'cleaning water', 'unit': 'mL',
                     'dataset_mapping': 'map-water'}
        mapping = {**context, 'mapping_id': 'map-water', 'foreground_flow': 'cleaning water',
                   'foreground_unit': 'mL', 'dataset_name': 'water supply', 'dataset_unit': 'g',
                   'geography': 'CN', 'conversion_factor': '1.25', 'conversion_type': 'density',
                   'density_kg_per_l': '1.25', 'density_source': 'fictional density scenario',
                   'density_evidence_class': 'scenario'}
        processes = [{'@id': '00000000-0000-4000-8000-000000000001',
                      'name': 'water supply', 'location': 'CN'}]
        for changes, expected in (({}, 'needs_review'), ({'density_source': 'REPLACE-ME'}, 'unit_mismatch'),
                                  ({'conversion_factor': '1'}, 'unit_mismatch'),
                                  ({'conversion_type': ''}, 'unit_mismatch')):
            with self.subTest(changes=changes):
                row, = report([inventory], [{**mapping, **changes}], processes, context)['rows']
                self.assertEqual(row['status'], expected)
                self.assertEqual(row['candidate_count'], 1 if expected == 'needs_review' else 0)
                self.assertIsNone(row['selected_process_uuid'])

    def test_cli_flags_database_and_unit_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            example = ROOT / 'piezocatalysis-lca-modeling/assets/examples/synthetic-treatment'
            with (example / 'dataset_mapping.csv').open() as f:
                rows = list(csv.DictReader(f))
            rows[0]['database_version'] = 'old'
            rows[1]['dataset_unit'] = 'kg'
            with (tmp/'mapping.csv').open('w', newline='') as f:
                w = csv.DictWriter(f, fieldnames=rows[0].keys()); w.writeheader(); w.writerows(rows)
            (tmp/'descriptors.json').write_text(json.dumps({'type':'Process', 'descriptors':[]}))
            command = [sys.executable, str(ROOT/'piezocatalysis-lca-modeling/scripts/dataset_candidates.py'),
                       '--inventory', str(example/'inventory.csv'), '--mapping', str(tmp/'mapping.csv'),
                       '--descriptors', str(tmp/'descriptors.json'), '--database', 'Synthetic DB',
                       '--database-version', '1.0', '--system-model', 'synthetic']
            run = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            report = json.loads(run.stdout)
            by_flow = {r['foreground_flow']: r for r in report['rows']}
            self.assertEqual(by_flow['precursor A']['status'], 'database_mismatch')
            self.assertEqual(by_flow['electricity']['status'], 'unit_mismatch')
            self.assertEqual(by_flow['wastewater']['status'], 'not_found')
            self.assertIsNone(by_flow['wastewater']['selected_process_uuid'])

    def test_cli_descriptor_json_rejects_duplicate_fields_and_non_utf8_encodings(self):
        example = ROOT / 'piezocatalysis-lca-modeling/assets/examples/synthetic-mapping'
        raw = (example / 'processes.json').read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            descriptor_file = Path(directory) / 'descriptors.json'
            command = [sys.executable, str(ROOT / 'piezocatalysis-lca-modeling/scripts/dataset_candidates.py'),
                       '--inventory', str(example / 'inventory.csv'), '--mapping', str(example / 'mapping.csv'),
                       '--descriptors', str(descriptor_file), '--database', 'Synthetic DB',
                       '--database-version', '1.0', '--system-model', 'synthetic']
            for field in ('@id', 'name'):
                with self.subTest(field=field):
                    key = f'"{field}":'.encode('ascii')
                    ambiguous = raw.replace(key, key + b' "conflicting", ' + key, 1)
                    self.assertNotEqual(ambiguous, raw)
                    descriptor_file.write_bytes(ambiguous)
                    result = subprocess.run(command, capture_output=True)
                    self.assertEqual(result.returncode, 1)
                    self.assertIn(f"duplicate JSON key '{field}'".encode(), result.stderr)
                    self.assertEqual(result.stdout, b'')
            for encoding in ('utf-16', 'utf-32'):
                with self.subTest(encoding=encoding):
                    descriptor_file.write_bytes(raw.decode('utf-8').encode(encoding))
                    result = subprocess.run(command, capture_output=True)
                    self.assertEqual(result.returncode, 1)
                    self.assertIn(b'utf-8', result.stderr)
                    self.assertEqual(result.stdout, b'')
            descriptor_file.write_bytes(raw)
            with self.subTest(input='parser recursion failure'):
                stdout, stderr = StringIO(), StringIO()
                with patch.object(sys, 'argv', command[1:]), \
                     patch('dataset_candidates.parse_json', side_effect=RecursionError('recursion depth exceeded')), \
                     redirect_stdout(stdout), redirect_stderr(stderr):
                    self.assertEqual(main(), 1)
                self.assertEqual(stdout.getvalue(), '')
                self.assertEqual(stderr.getvalue(), 'ERROR: recursion depth exceeded\n')
            expected = subprocess.check_output(command)
            descriptor_file.write_bytes(b'\xef\xbb\xbf' + raw)
            self.assertEqual(subprocess.check_output(command), expected)

    def test_cli_reports_non_string_descriptor_fields_without_traceback(self):
        example = ROOT / 'piezocatalysis-lca-modeling/assets/examples/synthetic-mapping'
        raw = (example / 'processes.json').read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'processes.json'
            command = [sys.executable, str(ROOT / 'piezocatalysis-lca-modeling/scripts/dataset_candidates.py'),
                       '--inventory', str(example / 'inventory.csv'), '--mapping', str(example / 'mapping.csv'),
                       '--descriptors', str(path), '--database', 'Synthetic DB',
                       '--database-version', '1.0', '--system-model', 'synthetic']
            for field, invalid in (('@id', 123), ('name', {'label': 'electricity'}), ('location', False)):
                with self.subTest(field=field):
                    data = json.loads(raw)
                    data['descriptors'][0][field] = invalid
                    path.write_text(json.dumps(data), encoding='utf-8')
                    result = subprocess.run(command, capture_output=True)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, b'')
                    self.assertIn(f"descriptor 1 field '{field}' must be a string or null".encode(), result.stderr)
                    self.assertNotIn(b'Traceback', result.stderr)

            data = json.loads(raw)
            data['descriptors'][0]['location'] = None
            path.write_text(json.dumps(data), encoding='utf-8')
            result = subprocess.run(command, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIsNone(json.loads(result.stdout)['rows'][0]['selected_process_uuid'])

    @staticmethod
    def example_command():
        example = ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-mapping'
        return [sys.executable, str(ROOT/'piezocatalysis-lca-modeling/scripts/dataset_candidates.py'),
                '--inventory', str(example/'inventory.csv'), '--mapping', str(example/'mapping.csv'),
                '--descriptors', str(example/'processes.json'), '--database', 'Synthetic DB',
                '--database-version', '1.0', '--system-model', 'synthetic']

    def test_isolated_direct_script_matches_regular_cli(self):
        command = self.example_command()
        with tempfile.TemporaryDirectory() as cwd:
            for fmt in ('json', 'csv'):
                with self.subTest(fmt=fmt):
                    args = command[1:] + ['--format', fmt]
                    expected = subprocess.run([sys.executable, *args], cwd=cwd, capture_output=True, check=True)
                    actual = subprocess.run([sys.executable, '-I', *args], cwd=cwd, capture_output=True)
                    self.assertEqual(actual.returncode, 0, actual.stderr)
                    self.assertEqual(actual.stdout, expected.stdout)

    def test_csv_windows_stdout_preserves_records_and_quoted_newlines(self):
        command = self.example_command()[1:] + ['--format', 'csv']
        index = command.index('--descriptors') + 1
        data = json.loads(Path(command[index]).read_bytes())
        name = 'electricity mix A, "unit"\r\nsecond line'
        data['descriptors'][0]['name'] = name
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'processes.json'
            path.write_text(json.dumps(data), encoding='utf-8')
            command[index] = str(path)
            buffer = BytesIO()
            with TextIOWrapper(buffer, encoding='utf-8', newline='\r\n') as stream, \
                    patch.object(sys, 'argv', command), redirect_stdout(stream):
                self.assertEqual(main(), 0)
                stream.flush()
                raw = buffer.getvalue()
        self.assertNotIn(b'\r\r\n', raw)
        self.assertEqual(raw.count(b'\r\n'), 7)  # Header, five rows and one embedded newline.
        header, *rows = csv.reader(StringIO(raw.decode('utf-8'), newline=''))
        self.assertEqual(len(rows), 5)
        self.assertIn(name, [row[header.index('candidate_name')] for row in rows])

    def test_four_flow_synthetic_example(self):
        command = self.example_command()
        run = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        rows = {r['foreground_flow']: r for r in json.loads(run.stdout)['rows']}
        self.assertEqual({k: v['status'] for k, v in rows.items()},
                         {'electricity': 'ambiguous', 'water': 'needs_review',
                          'reagent': 'not_found', 'wastewater': 'not_found'})
        self.assertTrue(all(r['selected_process_uuid'] is None for r in rows.values()))
        csv_run = subprocess.run(command + ['--format', 'csv'], capture_output=True, text=True)
        self.assertEqual(csv_run.returncode, 0, csv_run.stderr)
        table = list(csv.DictReader(csv_run.stdout.splitlines()))
        self.assertEqual(len(table), 5)
        self.assertEqual(sum(r['foreground_flow'] == 'electricity' for r in table), 2)
        self.assertTrue(any(r['status'] == 'not_found' and not r['candidate_uuid'] for r in table))


if __name__ == '__main__':
    unittest.main()
