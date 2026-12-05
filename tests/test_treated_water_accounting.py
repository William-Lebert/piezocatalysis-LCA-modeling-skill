import unittest

from test_treated_water_foreground import activity, paired_input, quantity, read_fixture, rework_input
from treated_water_foreground import build


def preparation_case(mode):
    spec = rework_input(mode, read_fixture('rework-observations.json'))
    attempts = [attempt for batch in spec['water_batches'] for attempt in batch['attempts']]
    batch_id = spec['preparation_batch_id']
    for attempt in attempts:
        attempt['catalyst_charge_ids'] = ['shared-dose']
    spec['preparation'] = {
        'batches': [{
            'preparation_batch_id': batch_id, 'dry_yield': quantity(200, 'mg', 'synthetic dry yield'),
            'activities': [
                activity('prep-batch-electricity', 'preparation electricity', 8, 'synthetic batch table'),
                {'activity_id': 'prep-batch-precursor', 'flow_name': 'precursor', 'direction': 'input',
                 'kind': 'material', 'quantity': quantity(2, 'g', 'synthetic batch table')},
            ],
        }],
        'charges': [{
            'charge_id': 'shared-dose', 'preparation_batch_id': batch_id,
            'first_attempt_id': attempts[0]['attempt_id'], 'dry_mass': quantity(0.05, 'g', 'synthetic dry dose'),
        }],
    }
    return spec, attempts


def meter_case(mode, required=None):
    fixture = read_fixture('observations.json')
    run = next(row for row in fixture['runs'] if row['mode'] == mode)
    spec = paired_input(run, fixture['shared_conditions'], fixture['source'])
    spec['boundary'] = 'Synthetic meter check for the declared device scopes'
    attempt = spec['water_batches'][0]['attempts'][0]
    if required is None:
        required = ('lamp', 'ultrasound' if mode == 'PPC' else 'auxiliary-pump')
    attempt['required_metering_devices'] = list(required)
    attempt['activities'] = []
    return spec, attempt


def reading(identifier, value, *covers):
    return {**activity(identifier, identifier, value, 'synthetic meter register'), 'covers': list(covers)}


class TreatedWaterAccountingTests(unittest.TestCase):
    def test_a10_allocate_new_dry_charge_once_in_pc_and_ppc(self):
        for mode, operating in [('PC', 2), ('PPC', 2.5)]:
            with self.subTest(mode=mode):
                spec, attempts = preparation_case(mode)
                result = build(spec)
                prep = result['preparation']
                batch, = prep['batches']
                charge, = batch['charges']
                self.assertEqual(charge['attempt_ids'], [row['attempt_id'] for row in attempts])
                self.assertAlmostEqual(batch['allocation_fraction'], 0.25)
                self.assertEqual(result['qualifying_water_m3'], 2)
                self.assertAlmostEqual(prep['electricity_kwh'], 2)
                self.assertAlmostEqual(prep['electricity_kwh_per_m3'], 1)
                self.assertAlmostEqual(result['recorded_operating_electricity_kwh'], operating)
                flows = {row['activity_id']: row for row in result['functional_unit_flows']}
                electric = flows['prep-batch-electricity']
                self.assertEqual(electric['batch_value'], 8)
                self.assertEqual(electric['campaign_value'], 2)
                self.assertEqual(electric['amount'], 1)
                self.assertEqual(flows['prep-batch-precursor']['amount'], 0.25)

    def test_a10_separate_fresh_replenishment_and_shared_batch_limit(self):
        spec, attempts = preparation_case('PC')
        first, second = spec['preparation']['charges'][0], attempts[1]
        second['catalyst_charge_ids'] = ['shared-dose', 'fresh-addition']
        spec['preparation']['charges'].append({
            **first, 'charge_id': 'fresh-addition', 'first_attempt_id': second['attempt_id'],
            'dry_mass': quantity(25, 'mg', 'synthetic replenishment'),
        })
        result = build(spec)
        batch, = result['preparation']['batches']
        self.assertAlmostEqual(batch['fresh_dry_mass_g'], 0.075)
        self.assertAlmostEqual(result['preparation']['electricity_kwh'], 3)
        self.assertAlmostEqual(result['preparation']['electricity_kwh_per_m3'], 1.5)
        spec['preparation']['charges'][1]['dry_mass']['value'] = None
        partial = build(spec)['preparation']
        self.assertIsNone(partial['electricity_kwh'])
        self.assertEqual(partial['known_electricity_kwh'], 2)
        spec['preparation']['charges'][1]['dry_mass']['value'] = 175
        with self.assertRaisesRegex(ValueError, 'exceeds batch dry yield'):
            build(spec)

    def test_a10_missing_yield_or_dose_never_zero_fills_preparation(self):
        for missing in ('dry_yield', 'dry_mass'):
            with self.subTest(missing=missing):
                spec, _ = preparation_case('PPC')
                if missing == 'dry_yield':
                    spec['preparation']['batches'][0]['dry_yield']['value'] = None
                else:
                    del spec['preparation']['charges'][0]['dry_mass']
                result = build(spec)
                self.assertIsNone(result['preparation']['electricity_kwh'])
                self.assertIsNone(result['preparation']['electricity_kwh_per_m3'])
                missing_field = 'dry_yield' if missing == 'dry_yield' else 'fresh_dry_mass'
                self.assertEqual(result['preparation']['batches'][0]['missing_mass_fields'], [missing_field])
                self.assertEqual(result['recorded_operating_electricity_kwh'], 2.5)
                self.assertEqual(result['recorded_operating_electricity_kwh_per_m3'], 1.25)
                electric = next(row for row in result['functional_unit_flows']
                                if row['activity_id'] == 'prep-batch-electricity')
                self.assertEqual(electric['batch_value'], 8)
                self.assertIsNone(electric['campaign_value'])
                self.assertIsNone(electric['amount'])

    def test_a10_missing_other_batch_and_preparation_activity_keep_known_parts(self):
        spec, attempts = preparation_case('PC')
        other = 'SECOND-PREPARATION'
        spec['preparation']['batches'].append({
            'preparation_batch_id': other, 'dry_yield': None,
            'activities': [activity('other-electricity', 'preparation electricity', 4, 'second batch')],
        })
        spec['preparation']['charges'].append({
            'charge_id': 'other-dose', 'preparation_batch_id': other,
            'first_attempt_id': attempts[1]['attempt_id'], 'dry_mass': quantity(0.025, 'g', 'second dose'),
        })
        attempts[1]['catalyst_charge_ids'].append('other-dose')
        prep = build(spec)['preparation']
        self.assertIsNone(prep['electricity_kwh'])
        self.assertEqual(prep['known_electricity_kwh'], 2)
        # A measured balance and an unmeasured preparation activity also stay separate.
        prep_input = spec['preparation']['batches'][0]
        prep_input['activities'].append(activity('drying', 'drying', None, 'drying meter unavailable'))
        prep = build(spec)['preparation']
        self.assertIsNone(prep['batches'][0]['electricity_kwh'])
        self.assertEqual(prep['known_electricity_kwh'], 2)

    def test_a10_invalid_charge_links_and_missing_reuse_declaration(self):
        for case, explanation in [('repeat', 'duplicate charge_id'), ('use', 'first use'),
                                  ('unknown', 'unknown catalyst charge'), ('overlap', 'reuse overlaps')]:
            with self.subTest(case=case), self.assertRaisesRegex(ValueError, explanation):
                spec, attempts = preparation_case('PC')
                if case == 'repeat':
                    spec['preparation']['charges'] *= 2
                elif case == 'use':
                    spec['preparation']['charges'][0]['first_attempt_id'] = attempts[1]['attempt_id']
                elif case == 'unknown':
                    attempts[1]['catalyst_charge_ids'] = ['unregistered-charge']
                else:
                    attempts[0]['stop_min'] = attempts[0]['post_treatment_end_min'] = 80
                    spec['terminal_deliveries'][0]['time_min'] = 81
                    spec['terminal_deliveries'][0]['sample']['time_min'] = 80
                build(spec)
        spec, attempts = preparation_case('PC')
        del attempts[1]['catalyst_charge_ids']
        prep = build(spec)['preparation']
        self.assertIsNone(prep['electricity_kwh'])
        self.assertEqual(prep['known_electricity_kwh'], 2)
        self.assertEqual(prep['attempts_without_charge_declaration'], [attempts[1]['attempt_id']])

    def test_a11_known_total_and_components_count_once_in_pc_and_ppc(self):
        for mode in ('PC', 'PPC'):
            with self.subTest(mode=mode):
                spec, attempt = meter_case(mode)
                auxiliary = attempt['required_metering_devices'][1]
                attempt['activities'] = [reading('aggregate', 1.2, 'lamp', auxiliary),
                                         reading('lamp-meter', 0.8, 'lamp'),
                                         reading('auxiliary-meter', 0.4, auxiliary)]
                result = build(spec)
                report = result['water_batches'][0]['attempts'][0]['metering']
                self.assertEqual(report['counted_meter_ids'], ['aggregate'])
                self.assertEqual(result['operating_metering']['status'], 'complete')
                self.assertAlmostEqual(result['recorded_operating_electricity_kwh'], 1.2)
                self.assertAlmostEqual(result['recorded_operating_electricity_kwh_per_m3'], 1.2 / 0.000085)
                flows = {row['activity_id']: row for row in result['functional_unit_flows']}
                self.assertAlmostEqual(flows['lamp-meter']['campaign_value'], 0.8)
                self.assertEqual(flows['lamp-meter']['covered_by_meter_ids'], ['aggregate'])
                self.assertFalse(flows['auxiliary-meter']['included'])
                self.assertEqual(sum(row['included'] for row in flows.values()), 1)

                # A complete set of submeter readings can recover an unavailable total.
                attempt['activities'][0]['quantity']['value'] = None
                result = build(spec)
                self.assertAlmostEqual(result['recorded_operating_electricity_kwh'], 1.2)
                self.assertEqual(result['water_batches'][0]['attempts'][0]['metering']['counted_meter_ids'],
                                 ['lamp-meter', 'auxiliary-meter'])

    def test_a11_unexplained_overlap_preserves_independent_subtotal(self):
        for other, devices in [('partial', ('pump', 'ultrasound')), ('duplicate', ('lamp', 'pump'))]:
            with self.subTest(case=other):
                spec, attempt = meter_case('PPC', ('lamp', 'pump', 'ultrasound', 'separation'))
                attempt['activities'] = [reading('lamp-and-pump', 0.9, 'lamp', 'pump'),
                                         reading(other, 0.7, *devices),
                                         reading('separation-meter', 0.1, 'separation')]
                result = build(spec)
                report = result['water_batches'][0]['attempts'][0]['metering']
                self.assertEqual(result['operating_metering']['status'], 'review_required')
                self.assertEqual(report['overlaps'][0]['activity_ids'], ['lamp-and-pump', other])
                self.assertEqual(report['counted_meter_ids'], ['separation-meter'])
                self.assertEqual(result['operating_metering']['known_electricity_kwh'], 0.1)
                self.assertIsNone(result['recorded_operating_electricity_kwh'])
                self.assertIsNone(result['recorded_operating_electricity_kwh_per_m3'])
                self.assertEqual([r['included'] for r in result['functional_unit_flows']], [False, False, True])
                self.assertEqual([r['campaign_value'] for r in result['functional_unit_flows']], [0.9, 0.7, 0.1])

    def test_a11_missing_required_meter_keeps_known_parts(self):
        spec, attempt = meter_case('PPC')
        attempt['activities'] = [reading('lamp-meter', 0.8, 'lamp'), reading('ultrasound-meter', None, 'ultrasound')]
        for explicit_missing in (True, False):
            with self.subTest(explicit_missing=explicit_missing):
                if not explicit_missing:
                    attempt['activities'].pop()
                result = build(spec)
                report = result['water_batches'][0]['attempts'][0]['metering']
                self.assertEqual(report['devices_without_counted_reading'], ['ultrasound'])
                self.assertEqual(result['operating_metering']['status'], 'incomplete')
                self.assertEqual(result['operating_metering']['known_electricity_kwh'], 0.8)
                self.assertIsNone(result['recorded_operating_electricity_kwh'])
                self.assertIsNone(result['recorded_operating_electricity_kwh_per_m3'])
                self.assertEqual(result['functional_unit_flows'][0]['campaign_value'], 0.8)
                if explicit_missing:
                    self.assertIsNone(result['functional_unit_flows'][1]['amount'])

        attempt['activities'].append(reading('full', 1.2, 'lamp', 'ultrasound'))
        result = build(spec)
        self.assertEqual(result['recorded_operating_electricity_kwh'], 1.2)

    def test_a11_partial_attempt_declaration_keeps_scoped_subtotal(self):
        spec, attempts = preparation_case('PC')
        attempts[0]['required_metering_devices'] = ['lamp']
        attempts[0]['activities'] = [reading('lamp-meter', 0.8, 'lamp')]
        result = build(spec)
        self.assertIsNone(result['recorded_operating_electricity_kwh'])
        self.assertAlmostEqual(result['operating_metering']['known_electricity_kwh'], 0.8)
        self.assertEqual(result['operating_metering']['attempts_without_device_scope'], [attempts[1]['attempt_id']])
        self.assertEqual(result['preparation']['electricity_kwh'], 2)

    def test_a11_measured_zero_and_missing_meter_are_distinct(self):
        spec, attempt = meter_case('PC', ('lamp',))
        attempt['activities'] = [reading('lamp-meter', 0, 'lamp')]
        result = build(spec)
        self.assertEqual(result['operating_metering']['status'], 'complete')
        self.assertEqual(result['recorded_operating_electricity_kwh'], 0)
        attempt['activities'][0]['quantity']['value'] = None
        result = build(spec)
        self.assertEqual(result['operating_metering']['status'], 'incomplete')
        self.assertIsNone(result['operating_metering']['known_electricity_kwh'])
        self.assertIsNone(result['recorded_operating_electricity_kwh'])
