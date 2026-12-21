"""Read-only connection checks must not equate a candidate or a missing binding with an actual link."""
from contextlib import redirect_stderr
import csv
import hashlib
from types import SimpleNamespace
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'))
from foreground_links import calculate_with_mapping, inspect, main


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
        flow = {'@id': str(UUID(int=5)), 'flowType': 'WASTE_FLOW'}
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

    def test_link_review_reuses_selected_exchange_and_links(self):
        class CountedId(dict):
            reads = 0

            def get(self, key, default=None):
                if key == 'internalId':
                    self.reads += 1
                return super().get(key, default)

        exchanges = self.entities[self.row['consumer_uuid']]['exchanges']
        exchanges[0] = CountedId(exchanges[0])
        link = self.entities[self.system]['processLinks'][0]
        link['exchange'] = CountedId(link['exchange'])
        link['provider'] = {'@id': self.row['provider_uuid'], 'name': 'Selected treatment'}
        check = inspect(self.entities, self.system, [self.row])['exchanges'][0]
        self.assertEqual(check['status'], 'linked')
        self.assertEqual(check['actual_providers'], ['Selected treatment'])
        self.assertEqual(exchanges[0].reads, 1)
        self.assertEqual(link['exchange'].reads, 1)

    def test_invalid_exchange_data_keeps_foreground_link_under_review(self):
        self.entities[self.system]['processLinks'][0]['provider'] = {'@id': self.row['provider_uuid']}
        for role in ('consumer_uuid', 'provider_uuid'):
            process = self.entities[self.row[role]]
            original = process['exchanges']
            for items in (None, [*original, None]):
                with self.subTest(role=role, items=items):
                    process['exchanges'] = items
                    check = inspect(self.entities, self.system, [self.row])['exchanges'][0]
                    self.assertEqual(check['status'], 'requires_review')
                    self.assertNotIn('model_amount', check)
            process['exchanges'] = original

    def test_malformed_product_system_links_keep_binding_under_review(self):
        system = self.entities[self.system]
        link = system['processLinks'][0]
        link['provider'] = {'@id': self.row['provider_uuid']}
        for records in ([link, None], [link, {**link, 'exchange': {'internalId': 4.0}}]):
            with self.subTest(records=records):
                system['processLinks'] = records
                report = inspect(self.entities, self.system, [self.row])
                check = report['exchanges'][0]
                self.assertEqual(check['status'], 'requires_review')
                self.assertNotIn('model_amount', check)
                self.assertNotIn('model_reference', report)

    def test_alias_links_keep_scale_and_reject_conflicting_paths(self):
        system, rows = self.v21()
        link = system['processLinks'][0]
        for field in ('process', 'provider', 'flow'):
            link[field] = {'@id': link[field]['@id'].replace('-', '')}

        def checks():
            return inspect(self.entities, self.system, rows)['exchanges']

        normal = checks()
        # Another path to this preparation process prevents a unique scale.
        system['processLinks'].append(dict(link, provider={'@id': rows[0]['provider_uuid']},
                                          exchange={'internalId': 99}))
        self.assertNotIn('model_amount', checks()[1])
        system['processLinks'].pop()
        self.assertAlmostEqual(normal[0]['model_amount'], 0.2)
        self.assertAlmostEqual(normal[1]['model_amount'], 0.6)
        for provider in (rows[0]['provider_uuid'], rows[1]['provider_uuid']):
            with self.subTest(provider=provider):
                system['processLinks'].append(dict(link, process={'@id': rows[0]['consumer_uuid']},
                                                   provider={'@id': provider}))
                first, second = checks()
                self.assertEqual(first['status'], 'requires_review')
                self.assertNotIn('model_amount', first)
                self.assertNotIn('model_amount', second)
                system['processLinks'].pop()
        self.assertEqual(checks(), normal)

    def test_foreground_rejects_wrong_link_types_and_float_consumer_ids(self):
        system, rows = self.v21()
        link = system['processLinks'][0]
        for field in ('process', 'provider', 'flow', 'exchange'):
            with self.subTest(field=field), patch.dict(link[field], {'@type': 'Unit'}):
                report = inspect(self.entities, self.system, rows)
                self.assertNotIn('model_reference', report)
                for check in report['exchanges']:
                    self.assertEqual(check['status'], 'requires_review')
                    self.assertNotIn('model_amount', check)
        consumer = self.entities[rows[0]['consumer_uuid']]
        consumer['exchanges'][1]['internalId'] = 4.0
        first, second = inspect(self.entities, self.system, rows)['exchanges']
        self.assertEqual(first['status'], 'requires_review')
        self.assertNotIn('model_amount', first)
        self.assertNotIn('model_amount', second)

    def test_mapping_exchange_id_rejects_numeric_coercion(self):
        _, rows = self.v21()
        for value in (4.9, 4.0, True, False, float('inf')):
            with self.subTest(value=value), patch.dict(rows[0], exchange_internal_id=value):
                with self.assertRaisesRegex(ValueError, 'exchange_internal_id'):
                    inspect(self.entities, self.system, rows)

    def test_mapping_exchange_id_preserves_integer_text_and_missing_values(self):
        _, rows = self.v21()
        expected = inspect(self.entities, self.system, rows)
        self.assertEqual(expected['exchanges'][0]['status'], 'linked')
        for value in (4, '004', ' 4 '):
            with self.subTest(value=value), patch.dict(rows[0], exchange_internal_id=value):
                self.assertEqual(inspect(self.entities, self.system, rows), expected)
        for value in (None, ''):
            with self.subTest(value=value), patch.dict(rows[0], exchange_internal_id=value):
                check = inspect(self.entities, self.system, rows)['exchanges'][0]
                self.assertEqual(check['status'], 'not_checked')
                self.assertNotIn('model_amount', check)

    def test_zero_exchange_id_is_checked_like_integer_text(self):
        system, rows = self.v21()
        consumer = self.entities[rows[0]['consumer_uuid']]['exchanges'][1]
        for present in (False, True):
            if present:
                consumer['internalId'] = system['processLinks'][0]['exchange']['internalId'] = 0
            rows[0]['exchange_internal_id'] = '0'
            expected = inspect(self.entities, self.system, rows)
            first = expected['exchanges'][0]
            if present:
                self.assertEqual(first['status'], 'linked')
                self.assertAlmostEqual(first['model_amount'], 0.2)
            else:
                self.assertEqual(first['status'], 'requires_review')
                self.assertNotIn('model_amount', first)
            for value in (0, '000', ' 0 '):
                with self.subTest(present=present, value=value):
                    rows[0]['exchange_internal_id'] = value
                    self.assertEqual(inspect(self.entities, self.system, rows), expected)

    def test_zero_exchange_id_cannot_bypass_duplicate_binding_check(self):
        for a, b in ((0, '0'), ('00', 0)):
            rows = [dict(self.row, exchange_key=key, exchange_internal_id=value)
                    for key, value in [('first', a), ('second', b)]]
            with self.subTest(first=a), self.assertRaisesRegex(ValueError, 'same consuming exchange'):
                inspect(self.entities, self.system, rows)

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

    def v21(self):
        root, prep, source = [str(UUID(int=n)) for n in range(2, 5)]
        service = {'@id': 's', 'name': 'service'}
        kg = {'@id': 'kg', 'name': 'kg'}

        def product(flow, unit, amount):
            return dict(internalId=1, isQuantitativeReference=True, isInput=False, amount=amount,
                        flow={'@id': flow}, flowProperty={'@id': unit['name']}, unit=unit)
        target = product('removal', service, 1)
        catalyst = product(str(UUID(int=6)), kg, 0.004)
        precursor = product(str(UUID(int=7)), kg, 1)
        system = self.entities[self.system]
        system.update(refProcess={'@id': root}, refExchange=target, targetAmount=1, targetUnit=service,
                      targetFlowProperty=target['flowProperty'], processLinks=[])
        self.entities[source] = {'@type': 'Process', '@id': source, 'exchanges': [precursor]}
        rows = []
        for uid, ref, pid, flow, amount, key in (
                (root, target, prep, catalyst, 0.0002, 'internal:dry-catalyst'),
                (prep, catalyst, source, precursor, 0.012, 'activity:precursor')):
            exchange = dict(flow, internalId=4, isInput=True, isQuantitativeReference=False, amount=amount)
            self.entities[uid]['exchanges'] = [ref, exchange]
            system['processLinks'].append(dict(process={'@id': uid}, exchange={'internalId': 4},
                                               provider={'@id': pid}, flow=flow['flow']))
            rows.append(dict(self.row, consumer_uuid=uid, provider_uuid=pid, exchange_key=key, direction='input',
                             target_unit='g', target_amount='2.4', scale_factor='0.2'))
        return system, rows

    def test_calculation_binds_fresh_links_and_rejects_edits_during_solve(self):
        system, rows = self.v21()
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'selected.csv'
            args = SimpleNamespace(system_id=self.system, foreground_mapping=path)
            with path.open('w', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
                writer.writeheader()
                writer.writerows(rows)

            def solve(client, args):
                return {'impacts': []}

            original = calculate_with_mapping(self.entities, args, solve)
            report = inspect(self.entities, self.system, rows)
            raw = json.dumps(report, ensure_ascii=False, indent=2).encode()
            self.assertEqual(original['foreground_links_sha256'], hashlib.sha256(raw).hexdigest())
            root = self.entities[rows[0]['consumer_uuid']]
            root['exchanges'][1]['amount'] *= 1.5
            updated = calculate_with_mapping(self.entities, args, solve)
            self.assertNotEqual(original, updated)

            def changing(client, args):
                system['targetAmount'] *= 2
                return solve(client, args)

            with self.assertRaisesRegex(ValueError, 'changed during calculation'):
                calculate_with_mapping(self.entities, args, changing)

    def test_v21_scales_from_actual_internal_demand_independent_of_target_sheet(self):
        system, rows = self.v21()
        for demand in (1, 2):
            system['targetAmount'] = demand
            report = inspect(self.entities, self.system, rows[::-1])
            self.assertEqual(report['model_reference']['amount'], demand)
            precursor, catalyst = report['exchanges']
            self.assertEqual(precursor['model_unit'], 'g')
            self.assertAlmostEqual(precursor['model_amount'], 0.6 * demand)
            self.assertAlmostEqual(catalyst['model_amount'], 0.2 * demand)
        self.entities[rows[1]['consumer_uuid']]['exchanges'][1]['amount'] = 0
        self.assertEqual(inspect(self.entities, self.system, rows)['exchanges'][1]['model_amount'], 0)

    def test_invalid_root_reference_cannot_scale_verified_links(self):
        system, rows = self.v21()
        root = self.entities[rows[0]['consumer_uuid']]['exchanges'][0]
        selected = system['refExchange'] = dict(root)
        for obj, change in (
                (root, {'isQuantitativeReference': 'false'}),
                (root, {'isQuantitativeReference': 1}),
                (root, {'internalId': True}),
                (selected, {'internalId': True}),
                (system, {'refExchange': 'invalid'}),
                (system, {'targetUnit': dict(system['targetUnit'], name=1)})):
            with self.subTest(change=change, selected=obj is selected), patch.dict(obj, change):
                report = inspect(self.entities, self.system, rows)
                self.assertNotIn('model_reference', report)
                for item in report['exchanges']:
                    self.assertEqual(item['status'], 'linked')
                    self.assertNotIn('model_amount', item)

    def test_bad_exchange_metadata_preserves_independent_model_amount(self):
        _, rows = self.v21()
        consumer = self.entities[rows[1]['consumer_uuid']]['exchanges'][1]
        provider = self.entities[rows[1]['provider_uuid']]['exchanges'][0]
        valid = inspect(self.entities, self.system, rows)['exchanges'][0]
        self.assertAlmostEqual(valid['model_amount'], 0.2)
        for obj, change in ((consumer, {'flow': 'invalid'}), (consumer, {'unit': 'kg'}),
                            (consumer, {'unit': {'name': []}}), (provider, {'unit': {'name': []}})):
            with self.subTest(change=change, provider=obj is provider), patch.dict(obj, change):
                bad, following = inspect(self.entities, self.system, rows[::-1])['exchanges']
                self.assertEqual(bad['status'], 'requires_review')
                self.assertNotIn('model_amount', bad)
                self.assertEqual(following, valid)

    def test_unresolved_quantity_never_changes_verified_links(self):
        system, rows = self.v21()
        root = self.entities[rows[0]['consumer_uuid']]
        prep = self.entities[rows[1]['consumer_uuid']]
        for obj, change in [(root['exchanges'][1], {'amountFormula': 'dose'}),
                            (prep['exchanges'][0], {'amount': 0}),
                            (prep['exchanges'][1], {'amount': float('nan')}),
                            (system, {'targetUnit': {'@id': 'unknown'}}),
                            (system, {'processLinks': system['processLinks'] + [
                                {**system['processLinks'][0], 'exchange': {'internalId': 99}}]})]:
            with self.subTest(change=change), patch.dict(obj, change):
                report = inspect(self.entities, self.system, rows)
                self.assertEqual([x['status'] for x in report['exchanges']], ['linked', 'linked'])
                self.assertNotIn('model_amount', report['exchanges'][1])
