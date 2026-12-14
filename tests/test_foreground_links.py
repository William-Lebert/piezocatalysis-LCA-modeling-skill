"""Read-only connection checks must not equate a candidate or a missing binding with an actual link."""
from contextlib import redirect_stderr
import csv
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'))
from foreground_links import inspect, main


class StoredEntities(dict):
    def call(self, method, params):
        assert method == 'data/get'
        return self.get(params['@id'])


class ForegroundLinksTest(unittest.TestCase):
    def setUp(self):
        system, consumer, selected, other = [str(UUID(int=n)) for n in range(1, 5)]
        self.system = system
        self.row = dict(exchange_key='activity:out', foreground_sha256='a' * 64, consumer_uuid=consumer,
                        exchange_internal_id='4', provider_uuid=selected, direction='output', target_unit='L')
        unit = {'@id': 'litre', 'name': 'L'}
        flow = {'@id': 'water', 'flowType': 'WASTE_FLOW'}
        exchange = {'internalId': 4, 'isInput': False, 'flow': flow, 'unit': unit, 'flowProperty': {'@id': 'vol'}}
        self.entities = StoredEntities({
            system: {'@id': system, '@type': 'ProductSystem', 'processes': [{'@id': p} for p in (consumer, selected, other)],
                     'processLinks': [{'process': {'@id': consumer}, 'exchange': {'internalId': 4}, 'flow': flow,
                                      'provider': {'@id': other, 'name': 'Different provider'}}]},
            consumer: {'@id': consumer, '@type': 'Process', 'exchanges': [exchange]},
            selected: {'@id': selected, '@type': 'Process', 'name': 'Selected treatment',
                       'exchanges': [dict(exchange, isInput=True, isQuantitativeReference=True)]}
        })

    def test_different_provider_shown_and_waste_direction_checked(self):
        row = inspect(self.entities, self.system, [self.row])['exchanges'][0]
        self.assertEqual(row['status'], 'requires_review')
        self.assertEqual(row['actual_providers'], ['Different provider'])
        links = self.entities[self.system]['processLinks']
        links[0]['provider'] = {'@id': self.row['provider_uuid'], 'name': 'Selected treatment'}
        self.assertEqual(inspect(self.entities, self.system, [self.row])['exchanges'][0]['status'], 'linked')
        self.entities[self.row['provider_uuid']]['exchanges'][0]['isInput'] = False
        self.assertEqual(inspect(self.entities, self.system, [self.row])['exchanges'][0]['status'], 'requires_review')

    def test_incomplete_binding_and_reused_exchange(self):
        incomplete = dict(self.row, provider_uuid='')
        self.assertEqual(inspect(self.entities, self.system, [incomplete])['exchanges'][0]['status'], 'not_checked')
        with self.assertRaisesRegex(ValueError, 'same consuming exchange'):
            inspect(self.entities, self.system, [self.row, dict(self.row, exchange_key='another')])

    def run_mapping(self, fields, values, *, encoding='utf-8'):
        with TemporaryDirectory() as directory:
            mapping = Path(directory) / 'target-mapping.csv'
            report = Path(directory) / 'report.json'
            with mapping.open('w', encoding=encoding, newline='') as stream:
                csv.writer(stream).writerows([fields, values])
            argv = ['foreground_links.py', '--mapping', str(mapping), '--system-id', self.system,
                    '--port', '8080', '--output', str(report)]
            errors = io.StringIO()
            with patch.object(sys, 'argv', argv), redirect_stderr(errors), \
                    patch('foreground_links.Client', return_value=self.entities) as client:
                code = main()
            return code, errors.getvalue(), client, report.read_bytes() if report.exists() else None

    def test_duplicate_provider_columns_rejected_before_ipc_in_either_order(self):
        selected = self.row['provider_uuid']
        link = self.entities[self.system]['processLinks'][0]
        other = link['provider']['@id']
        link['provider'] = {'@id': selected}
        fields = [key for key in self.row if key != 'provider_uuid']
        for providers in ([other, selected], [selected, other]):
            with self.subTest(providers=providers):
                code, error, client, report = self.run_mapping(
                    fields + ['provider_uuid'] * 2, [self.row[k] for k in fields] + providers)
                self.assertEqual(code, 1)
                self.assertIn('duplicate column names', error)
                client.assert_not_called()
                self.assertIsNone(report)

    def test_wrong_mapping_width_rejected_before_ipc(self):
        values = list(self.row.values())
        for cells in (values[:-1], values + ['unexpected']):
            with self.subTest(width=len(cells)):
                code, error, client, report = self.run_mapping(self.row.keys(), cells)
                self.assertEqual(code, 1)
                self.assertIn('incorrect number of columns', error)
                client.assert_not_called()
                self.assertIsNone(report)

    def test_mapping_bom_preserves_report_and_unbound_exchange_key(self):
        for row in (self.row, dict(self.row, exchange_key='  水,出水  ', provider_uuid='')):
            expected = inspect(self.entities, self.system, [row])
            for encoding in ('utf-8', 'utf-8-sig'):
                with self.subTest(encoding=encoding, key=row['exchange_key']):
                    code, error, client, report = self.run_mapping(row.keys(), row.values(), encoding=encoding)
                    self.assertEqual((code, error), (0, ''))
                    client.assert_called_once()
                    self.assertEqual(json.loads(report), expected)
