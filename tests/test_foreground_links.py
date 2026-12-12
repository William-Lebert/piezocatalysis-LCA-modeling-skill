"""Read-only connection checks must not equate a candidate or a missing binding with an actual link."""
from pathlib import Path
import sys
import unittest
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'))
from foreground_links import inspect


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
