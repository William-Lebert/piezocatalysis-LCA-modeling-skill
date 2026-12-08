import hashlib
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
SCRIPTS = ROOT / 'scripts'
FIXTURES = ROOT / 'assets/examples/synthetic-paired-water-service'
sys.path.insert(0, str(SCRIPTS))

import cycle_service_review
from treated_water_foreground import build, sample_result, DOES_NOT_MEET, INDETERMINATE, MEETS


def read_fixture(name):
    return json.loads((FIXTURES / name).read_bytes())


def quantity(value, unit, source):
    return {'value': value, 'unit': unit, 'source': source, 'evidence_class': 'scenario'}


def sample(identifier, time, value):
    return {**quantity(value, 'mg/L', identifier), 'sample_id': identifier, 'time_min': time,
            'quality_control': 'valid', 'qualifier': 'exact'}


def activity(identifier, name, value, source):
    return {'activity_id': identifier, 'flow_name': name, 'direction': 'input', 'kind': 'energy',
            'quantity': quantity(value, 'kWh', source)}


def paired_input(run, shared, source):
    batch_id = run['water_batch_id']
    run_id = run['run_id']
    volume = run['water_quantities_ml']
    terminal = run['terminal_sample']
    return {
        'schema_version': 'piezolca.treated-water-foreground/1',
        'system': 'Synthetic PC/PPC water treatment', 'run_id': run_id, 'mode': run['mode'],
        'boundary': shared['electricity_boundary'],
        'preparation_batch_id': shared['preparation_batch_id'], 'influent_stock_id': shared['influent_stock_id'],
        'service': {'kind': 'treated_water_to_threshold', 'pollutant': shared['pollutant'],
                    'water_matrix': shared['water_matrix'], 'decision_rule': 'direct',
                    'concentration_mass_basis': shared['concentration_mass_basis'],
                    'terminal_sample_location': shared['terminal_sample_location'],
                    'criterion': quantity(shared['effluent_threshold_mg_per_l'], 'mg/L', source)},
        'water_batches': [{
            'water_batch_id': batch_id, 'initial_influent': quantity(volume['initial_influent'], 'mL', source),
            'attempts': [{
                'attempt_id': run_id, 'previous_attempt_id': None, 'start_min': run['reactor_start_min'],
                'stop_min': run['reactor_stop_min'], 'post_treatment_end_min': run['post_treatment_end_min'],
                'samples': [sample(s['sample_id'], s['time_min'], s['effluent_mg_per_l'])
                            for s in run['treatment_samples']],
                'activities': [activity(name, name, value, source)
                               for name, value in run['electricity_kwh'].items()],
            }],
        }],
        'terminal_deliveries': [{
            'delivery_id': run['terminal_delivery_id'], 'water_batch_id': batch_id, 'terminal_attempt_id': run_id,
            'time_min': terminal['time_min'], 'status': 'delivered',
            'net_delivery': quantity(volume['measured_net_delivery'], 'mL', source),
            'sample': sample(terminal['sample_id'], terminal['time_min'], terminal['effluent_mg_per_l']),
        }],
    }


def rework_input(mode, data, control=None):
    control = control or {}
    base = read_fixture('treated-water-ppc.json')
    source = data['source']
    base['mode'] = mode
    base['run_id'] = data['fixture_id'] + '-' + mode
    base['service']['criterion'] = quantity(data['effluent_threshold_mg_per_l'], 'mg/L', source)
    attempts = [row | control.get('attempt_overrides', {}).get(row['attempt_id'], {})
                for row in data['attempts']]
    base['water_batches'] = []
    end_points = {}
    for batch in data['water_batches']:
        if batch['mode'] != mode:
            continue
        batch_id = batch['water_batch_id']
        campaign_attempts = []
        for attempt in attempts:
            if attempt['water_batch_id'] != batch_id:
                continue
            identifier = attempt['attempt_id']
            end_points[identifier] = sample(
                attempt['end_sample_id'], attempt['end_min'], attempt['end_effluent_mg_per_l'])
            campaign_attempts.append({
                'attempt_id': identifier, 'previous_attempt_id': attempt['previous_attempt_id'],
                'start_min': attempt['start_min'], 'stop_min': attempt['end_min'],
                'post_treatment_end_min': attempt['end_min'], 'samples': [],
                'activities': [activity(identifier + '-electricity', 'treatment electricity',
                                        attempt['operating_electricity_kwh'], source)],
            })
        base['water_batches'].append({
            'water_batch_id': batch_id, 'initial_influent': quantity(batch['initial_influent_m3'], 'm3', source),
            'attempts': campaign_attempts,
        })
    base['terminal_deliveries'] = []
    batch_ids = {row['water_batch_id'] for row in base['water_batches']}
    for original in data['terminal_deliveries'] + control.get('additional_deliveries', []):
        if original['water_batch_id'] not in batch_ids:
            continue
        row = original | control.get('delivery_overrides', {}).get(original['delivery_id'], {})
        base['terminal_deliveries'].append({
            'delivery_id': row['delivery_id'], 'water_batch_id': row['water_batch_id'], 'status': row['status'],
            'terminal_attempt_id': row['terminal_attempt_id'], 'time_min': row['time_min'],
            'net_delivery': quantity(row['measured_net_delivery_m3'], 'm3', source),
            'sample': end_points[row['terminal_attempt_id']],
        })
    return base


class TreatedWaterForegroundTests(unittest.TestCase):
    def assert_quantity(self, actual, expected):
        if expected is None:
            self.assertIsNone(actual)
        else:
            self.assertAlmostEqual(actual, expected, delta=max(1e-12, abs(expected) * 1e-10))

    def test_a4_a5_threshold_units_censoring_interval_and_missing(self):
        cases = [
            ('equal', 'direct', {'value': 3000, 'qualifier': 'exact', 'unit': 'μg/L'}, MEETS),
            ('below', 'direct', {'value': 2999, 'qualifier': 'exact', 'unit': 'μg/L'}, MEETS),
            ('above', 'direct', {'value': 3001, 'qualifier': 'exact', 'unit': 'μg/L'}, DOES_NOT_MEET),
            ('lod', 'direct', {'limit': 2, 'qualifier': 'below_lod', 'limit_applies_to_original': True}, MEETS),
            ('loq-equal', 'direct', {'limit': 3, 'qualifier': 'below_loq', 'limit_applies_to_original': True}, MEETS),
            ('loq-above', 'direct', {'limit': 4, 'qualifier': 'below_loq', 'limit_applies_to_original': True}, INDETERMINATE),
            ('loq-unverified', 'direct', {'limit': 2, 'qualifier': 'below_loq'}, INDETERMINATE),
            ('interval-straddles', 'interval', {'lower': 2.9, 'upper': 3.1, 'qualifier': 'interval'}, INDETERMINATE),
            ('interval-meets', 'interval', {'lower': 2.9, 'upper': 3, 'qualifier': 'interval'}, MEETS),
            ('interval-fails', 'interval', {'lower': 3.1, 'upper': 3.2, 'qualifier': 'interval'}, DOES_NOT_MEET),
            ('point-with-required-interval', 'interval', {'value': 2.9, 'qualifier': 'exact'}, INDETERMINATE),
            ('missing', 'direct', {'qualifier': 'missing'}, INDETERMINATE),
            ('qc-failed', 'direct', {'value': 2.9, 'qualifier': 'exact', 'quality_control': 'failed'}, INDETERMINATE),
        ]
        for name, rule, observation, outcome in cases:
            with self.subTest(case=name):
                data = read_fixture('treated-water-ppc.json')
                data['service']['decision_rule'] = rule
                sample_in = data['terminal_deliveries'][0]['sample']
                del sample_in['value']
                sample_in.update(observation)
                result = build(data)
                terminal = result['water_batches'][0]['terminal']
                self.assertEqual(terminal['sample']['status'], outcome)
                amount = {MEETS: 0.000085, DOES_NOT_MEET: 0, INDETERMINATE: None}[outcome]
                self.assert_quantity(result['qualifying_water_m3'], amount)

    def test_threshold_converts_each_concentration_once(self):
        cases = (
            ({'value': 3000, 'qualifier': 'exact'}, MEETS, 1),
            ({'value': 3001, 'qualifier': 'exact'}, DOES_NOT_MEET, 1),
            ({'value': 0, 'qualifier': 'exact'}, MEETS, 1),
            ({'limit': 3000, 'qualifier': 'below_lod', 'limit_applies_to_original': True}, MEETS, 1),
            ({'limit': 3001, 'qualifier': 'below_loq', 'limit_applies_to_original': True}, INDETERMINATE, 1),
            ({'lower': 2999, 'upper': 3001, 'qualifier': 'interval'}, INDETERMINATE, 2),
            ({'qualifier': 'missing'}, INDETERMINATE, 0),
        )
        for fields, expected, conversions in cases:
            with self.subTest(fields=fields):
                observation = sample('terminal', 2, None) | {'unit': 'μg/L'} | fields
                rule = 'interval' if fields['qualifier'] == 'interval' else 'direct'
                with (
                    patch.object(cycle_service_review, '_scaled_concentration',
                                 wraps=cycle_service_review._scaled_concentration) as normalize,
                    patch('treated_water_foreground._scaled_concentration', normalize),
                    patch.object(cycle_service_review, 'conversion',
                                 wraps=cycle_service_review.conversion) as general_conversion,
                ):
                    result = sample_result(observation, (Fraction(3), rule), set(), 0, 3)
                self.assertEqual(result['status'], expected)
                self.assertEqual(result['observation'], observation)
                self.assertEqual(normalize.call_count, conversions)
                general_conversion.assert_not_called()

    def test_a6_a7_paired_hand_anchors_and_cli_input(self):
        observed = read_fixture('observations.json')
        expected = read_fixture('expected.json')
        for run in observed['runs']:
            with self.subTest(mode=run['mode']):
                data = paired_input(run, observed['shared_conditions'], observed['source'])
                result = build(data)
                target = expected['runs'][run['run_id']]
                attempt = result['water_batches'][0]['attempts'][0]
                for key, expected_key in (
                    ('observed_crossing_interval_min', 'observed_crossing_min'),
                    ('first_confirmed_sample_min', 'first_confirmed_min'),
                    ('stop_min', 'reactor_stop_min'),
                    ('post_treatment_end_min', 'post_treatment_end_min'),
                ):
                    self.assertEqual(attempt[key], target[expected_key])
                for key, expected_key in (
                    ('qualifying_water_m3', 'confirmed_net_delivery_m3'),
                    ('recorded_operating_electricity_kwh', 'operating_electricity_kwh'),
                    ('recorded_operating_electricity_kwh_per_m3', 'operating_electricity_kwh_per_m3'),
                    ('qualifying_yield_fraction', 'delivery_fraction'),
                ):
                    self.assert_quantity(result[key], target[expected_key])
                self.assertEqual(result['functional_unit']['unit'], 'm3')
                self.assertEqual(result['lcia_status'], 'NOT_RUN')
                self.assertEqual(result['preparation_batch_id'], observed['shared_conditions']['preparation_batch_id'])
                self.assert_quantity(sum(row['amount'] for row in result['functional_unit_flows']),
                                     target['operating_electricity_kwh_per_m3'])
                if run['mode'] == 'PPC':
                    self.assertEqual(data, read_fixture('treated-water-ppc.json'))

        fixture = FIXTURES / 'treated-water-ppc.json'
        run = subprocess.run([sys.executable, '-B', '-X', 'utf8', str(SCRIPTS / 'treated_water_foreground.py'),
                              str(fixture)], capture_output=True, check=True)
        self.assertFalse(run.stderr)
        result = json.loads(run.stdout)
        self.assertEqual(result['input_sha256'], hashlib.sha256(fixture.read_bytes()).hexdigest())
        self.assert_quantity(result['recorded_operating_electricity_kwh_per_m3'], 1000)

    def test_a7_first_influent_is_not_a_delivery_measurement(self):
        data = read_fixture('treated-water-ppc.json')
        data['terminal_deliveries'][0]['net_delivery']['value'] = None
        result = build(data)
        self.assert_quantity(result['first_influent_m3'], 0.0001)
        self.assert_quantity(result['recorded_operating_electricity_kwh'], 0.085)
        self.assertIsNone(result['qualifying_water_m3'])
        self.assertIsNone(result['recorded_operating_electricity_kwh_per_m3'])
        self.assertTrue(all(row['amount'] is None for row in result['functional_unit_flows']))
        self.assertEqual(result['water_batches'][0]['terminal']['reason'], 'net_delivery_unmeasured')

    def test_a8_a9_rework_and_terminal_delivery(self):
        data = read_fixture('rework-observations.json')
        expected = read_fixture('rework-expected.json')['cases']
        cases = {data['base_case_id']: {}} | {row['case_id']: row for row in data['controls']}
        reasons = {
            'duplicate_delivery_id': 'duplicate delivery_id',
            'multiple_terminal_records_for_water_batch': 'unique water batch',
            'cross_route_rework': 'preceding attempt',
            'cross_water_batch_rework': 'preceding attempt',
            'cyclic_rework_reference': 'preceding attempt',
        }
        self.assertEqual(cases.keys(), expected.keys())
        for name, control in cases.items():
            target = expected[name]
            if target['record_status'] == 'rejected':
                with self.subTest(case=name), self.assertRaisesRegex(ValueError, reasons[target['reason']]):
                    build(rework_input('PPC', data, control))
                continue
            for mode, anchors in target['routes'].items():
                with self.subTest(case=name, mode=mode):
                    result = build(rework_input(mode, data, control))
                    self.assertEqual(len(result['water_batches']), anchors['original_batches'])
                    self.assertEqual(sum(len(row['attempts']) for row in result['water_batches']), anchors['attempts'])
                    for key, expected_key in (
                        ('first_influent_m3', 'initial_influent_m3'),
                        ('known_qualifying_water_m3', 'confirmed_delivery_subtotal_m3'),
                        ('qualifying_water_m3', 'qualified_net_delivery_m3'),
                        ('qualifying_yield_fraction', 'delivery_fraction'),
                        ('recorded_operating_electricity_kwh', 'operating_electricity_kwh'),
                        ('recorded_operating_electricity_kwh_per_m3', 'operating_electricity_kwh_per_m3'),
                    ):
                        self.assert_quantity(result[key], anchors[expected_key])
                    if name.startswith('A9'):
                        reason = ('zero_qualifying_water' if name == 'A9-zero-delivery'
                                  else 'qualifying_water_unknown')
                        self.assertEqual(result['normalization_unavailable_reason'], reason)

    def test_terminal_link_time_and_volume_boundaries(self):
        cases = [
            ('terminal_attempt_id', 'other', 'final attempt'),
            ('sample', {**sample('too-early', 110, 2), 'unit': 'mg/L'}, 'recording window'),
            ('net_delivery', quantity(101, 'mL', 'bad volume'), 'exceeds initial water'),
            ('net_delivery', quantity(-1, 'mL', 'bad volume'), 'non-negative|must be finite'),
            ('net_delivery', quantity(float('inf'), 'mL', 'bad volume'), 'must be finite'),
            ('net_delivery', quantity(1, 'kg', 'bad unit'), 'supported unit'),
        ]
        for key, value, reason in cases:
            with self.subTest(value=value):
                data = read_fixture('treated-water-ppc.json')
                data['terminal_deliveries'][0][key] = value
                with self.assertRaisesRegex(ValueError, reason):
                    build(data)

    def test_unknown_energy_keeps_known_water_and_other_inventory_rows(self):
        data = read_fixture('treated-water-ppc.json')
        data['water_batches'][0]['attempts'][0]['activities'][0]['quantity']['value'] = None
        result = build(data)
        self.assert_quantity(result['qualifying_water_m3'], 0.000085)
        self.assertIsNone(result['recorded_operating_electricity_kwh_per_m3'])
        self.assertIsNone(result['functional_unit_flows'][0]['amount'])
        self.assert_quantity(result['functional_unit_flows'][1]['amount'], 0.014 / 0.000085)
