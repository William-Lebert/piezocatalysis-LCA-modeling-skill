"""PL-S28 G22–G36. Use sealed native batches and independent rational anchors."""
from fractions import Fraction as F
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from unittest.mock import patch

from test_treated_water_batch import encode, hashes
from test_treated_water_foreground import FIXTURES, SCRIPTS, read_fixture, rework_input
from test_treated_water_service import PairFixture
from foreground_batch import run_batch
from treated_water_screen import screen_pair

E = 'operating_electricity_kwh'
V = 'qualifying_water_m3'
I = 'operating_electricity_kwh_per_m3'
DELTA = 'ppc_minus_pc_kwh_per_m3'


def rectangle(energy=(0.98, 1.02), water=(0.78, 0.86)):
    return {'kind': 'rectangle', E: list(energy), V: list(water),
            'all_combinations_allowed': True, 'source': 'A13 illustrative bounds'}


def listed(*points):
    return {'kind': 'paired_points', 'source': 'Synthetic paired trials',
            'points': [{'id': label, E: e, V: v} for label, e, v in points]}


class ScreenTests(PairFixture):
    def setUp(self):
        super().setUp()
        self.directory = self.root / '合成 batch'
        self.assertEqual(run_batch(FIXTURES / 'paired-batch.json', self.directory)[1], 0)
        self.spec = self.root / '假设 screen.json'

    def write(self, domain=None, directory=None, **changes):
        folder = directory or self.directory
        raw = (folder / 'batch-input.json').read_bytes()
        spec = {'schema_version': 'piezolca.pair-screen-spec/1', 'manifest_sha256': sha256(raw).hexdigest(),
                'pair_id': 'pair-1', **changes}
        if domain is not None:
            spec['domain'] = domain
        self.spec.write_bytes(encode(spec))

    def screen(self, domain=None, directory=None):
        self.write(domain, directory)
        return screen_pair(directory or self.directory, self.spec)

    def close(self, value, target):
        self.assertNotIsInstance(value, bool)
        self.assertTrue(math.isfinite(value) and math.isclose(value, float(target), abs_tol=1e-12, rel_tol=1e-9),
                        (value, target))

    def cli(self, *args, rc=0):
        p = subprocess.run([sys.executable, '-I', '-S', '-B', str(SCRIPTS / 'piezolca.py'), 'screen-pair',
                            str(self.directory), *map(str, args)], cwd=self.root, capture_output=True)
        self.assertEqual(p.returncode, rc, p.stderr)
        if rc:
            self.assertEqual(p.stdout, b'')
            self.assertTrue(p.stderr)
            self.assertNotIn(b'Traceback', p.stderr)
            return p.stderr
        self.assertEqual(p.stderr, b'')
        self.assertNotIn(str(self.root), p.stdout.decode('utf-8'))
        return json.loads(p.stdout.decode('utf-8'))

    def test_g09_isolated_cli_success_failure_and_recovery(self):
        before = hashes(self.directory)
        path = FIXTURES / 'screen.json'
        result = self.cli('--spec', path)
        self.assertEqual(result['schema_version'], 'piezolca.pair-screen-result/1')
        self.assertEqual(result['producer']['operation'], 'screen-pair')
        self.assertEqual(result['producer']['software_version'], '2.8.0')
        self.assertEqual(result['status'], 'evaluated')
        self.cli(rc=2)
        self.write(manifest_sha256='0' * 64)
        self.assertIn(b'manifest', self.cli('--spec', self.spec, rc=1))
        self.write(pair_id='unknown')
        self.assertIn(b'unknown pair', self.cli('--spec', self.spec, rc=1))
        self.assertEqual(self.cli('--spec', path), result)
        self.assertEqual(hashes(self.directory), before)

    def test_g09_utf8_output_under_an_alternate_console_encoding(self):
        self.write({**rectangle(), 'source': '合成情景 · 水量'})
        result = subprocess.run([sys.executable, '-S', '-B', str(SCRIPTS / 'piezolca.py'), 'screen-pair',
                                 str(self.directory), '--spec', str(self.spec)], cwd=self.root, capture_output=True,
                                env={**os.environ, 'PYTHONIOENCODING': 'utf-16'})
        self.assertEqual((result.returncode, result.stderr), (0, b''))
        report = json.loads(result.stdout.decode('utf-8'))
        self.assertEqual(report['screen']['domain']['source'], '合成情景 · 水量')

    def test_g22_native_totals_binding_and_claims(self):
        result = self.screen()
        base = result['baseline']
        for side, quantities in [('pc', (1.2, 1, 1.2)), ('ppc', (1, 0.8, 1.25))]:
            self.assertEqual(tuple(base[side][k] for k in (E, V, I)), quantities)
            self.assertEqual(base[side]['evidence_scope'], 'synthetic')
            self.assertIsNone(base[side]['preparation_electricity_kwh_per_m3'])
            ref = result['source'][side]
            self.assertEqual(ref['run_id'], 'SYN-' + side.upper() + '-01')
            self.assertEqual(ref['input_sha256'], sha256((FIXTURES / f'paired-batch-{side}.json').read_bytes()).hexdigest())
        self.close(base[DELTA], F(1, 20))
        self.assertEqual(base['direction'], 'ppc_higher')
        self.assertEqual(result['claims']['lcia_status'], 'NOT_RUN')
        self.assertIs(result['claims']['operating_difference_permitted'], True)
        for claim in ('measured_savings_claim_permitted', 'environmental_ranking_permitted'):
            self.assertIs(result['claims'][claim], False)
        self.assertEqual(result['checks']['criterion_mg_per_l']['ppc'], '3')
        self.assertEqual(result['recommendations'], [])
        self.assertEqual(result['recommendation_status'], 'NOT_EVALUATED')
        self.assertEqual(base['native_ppc_minus_pc_kwh_per_m3'], 1 / 0.8 - 1.2)
        self.routes['PPC']['terminal_deliveries'][0]['net_delivery']['value'] = 0.84
        changed = self.screen(directory=self.batch('changed'))
        self.close(changed['baseline'][DELTA], F(25, 21) - F(6, 5))
        self.assertEqual(changed['baseline']['direction'], 'ppc_lower')

    def test_g23_roots_follow_fixed_coordinate_and_domain(self):
        screen = self.screen(rectangle())['screen']
        roots = screen['break_even']
        self.close(roots['at_baseline_electricity'][V], F(5, 6))
        self.close(roots['at_baseline_water'][E], F(24, 25))
        self.assertIs(roots['at_baseline_electricity']['in_domain'], True)
        self.assertIs(roots['at_baseline_water']['in_domain'], False)
        self.assertIs(screen['baseline_in_domain'], True)

    def test_g24_ties_and_close_signs_before_rounding(self):
        values = [('equal', 0.96), ('minus', 0.959999992), ('plus', 0.960000008),
                  ('near', 0.9600000000004), ('limit', 0.9600000000008)]
        screen = self.screen(listed(*[(key, e, 0.8) for key, e in values]))['screen']
        self.assertEqual(screen['direction_tolerance_kwh_per_m3'], 1e-12)
        self.assertEqual([p['direction'] for p in screen['points']],
                         ['numerical_tie', 'ppc_lower', 'ppc_higher', 'numerical_tie', 'numerical_tie'])
        for point, (key, e) in zip(screen['points'], values, strict=True):
            self.assertEqual(point['id'], key)
            self.close(point[DELTA], F(str(e)) / F(4, 5) - F(6, 5))
        self.assertIs(screen['break_even_reachable'], True)
        self.assertEqual(screen['break_even_witness']['id'], 'equal')
        near = self.screen(listed(('near', 0.9600000000004, 0.8)))['screen']
        self.assertIs(near['break_even_reachable'], False)

    def test_g24_decimal_point_near_contact_is_not_an_exact_witness(self):
        self.write(listed(('near', 0.96, 0.8)))
        raw = self.spec.read_bytes().replace(b'0.96', b'0.96000000000000001')
        self.spec.write_bytes(raw)
        result = self.cli('--spec', self.spec)
        self.assertEqual(result['source']['spec_sha256'], sha256(raw).hexdigest())
        screen = result['screen']
        self.assertIs(screen['break_even_reachable'], False)
        self.assertIsNone(screen['break_even_witness'])
        point, = screen['points']
        self.assertEqual(point[DELTA], 1.25e-17)
        self.assertEqual(point['direction'], 'numerical_tie')

    def test_g24_decimal_direction_just_outside_tolerance(self):
        self.write(listed(('above', 0.96, 0.8), ('below', 0.95, 0.8)))
        raw = self.spec.read_bytes().replace(b'0.96', b'96000000000080001e-17')
        self.spec.write_bytes(raw.replace(b'0.95', b'0.95999999999919999'))
        screen = self.cli('--spec', self.spec)['screen']
        self.assertEqual([(p[DELTA], p['direction']) for p in screen['points']],
                         [(1.0000125e-12, 'ppc_higher'), (-1.0000125e-12, 'ppc_lower')])
        self.assertIs(screen['both_signs_reachable'], True)
        self.assertIs(screen['continuous_reversal'], False)

    def test_g30_decimal_bounds_reject_reversal_and_recover(self):
        self.write(rectangle((0.96, 0.96), (0.8, 0.8)))
        original = self.spec.read_bytes()
        control = self.cli('--spec', self.spec)
        for field, token, higher in [(E, b'0.96', b'0.96000000000000001'),
                                     (V, b'0.8', b'0.80000000000000001')]:
            with self.subTest(field=field):
                self.spec.write_bytes(original.replace(token, higher, 1))
                self.assertIn(f'{field}: reversed interval'.encode(), self.cli('--spec', self.spec, rc=1))
                self.spec.write_bytes(original.replace(token, higher))
                screen = self.cli('--spec', self.spec)['screen']
                self.assertIs(screen['break_even_reachable'], False)
                self.assertIs(screen['break_even']['at_baseline_water']['in_domain'], False)
                self.spec.write_bytes(higher.join(original.rsplit(token, 1)))
                screen = self.cli('--spec', self.spec)['screen']
                self.assertEqual(len(screen['points']), 2)
                self.assertIs(screen['break_even_reachable'], True)
        self.spec.write_bytes(original)
        self.assertEqual(self.cli('--spec', self.spec), control)

    def test_g24_same_coordinate_on_tolerance_boundary_has_one_direction(self):
        meter = self.routes['PPC']['water_batches'][0]['attempts'][0]['activities'][0]
        for name, energy, direction in [('edge', 0.9600000000008, 'numerical_tie'),
                                        ('above', 0.96000000000081, 'ppc_higher'),
                                        ('below', 0.95999999999919, 'ppc_lower')]:
            meter['quantity']['value'] = energy
            result = self.screen(listed((name, energy, 0.8)), self.batch(name))
            point, = result['screen']['points']
            self.assertEqual(result['baseline']['direction'], direction)
            self.assertEqual(point['direction'], direction)
            self.assertEqual(result['baseline'][DELTA], point[DELTA])

    def test_g25_fixed_net_water_excludes_root(self):
        screen = self.screen(rectangle(water=(0.8, 0.8)))['screen']
        self.close(screen['delta_min_kwh_per_m3'], F(1, 40))
        self.close(screen['delta_max_kwh_per_m3'], F(3, 40))
        self.assertIs(screen['break_even_reachable'], False)
        self.assertIsNone(screen['break_even_witness'])
        self.assertIs(screen['both_signs_reachable'], False)
        self.assertIs(screen['break_even']['at_baseline_water']['in_domain'], False)

    def test_g26_fixed_electricity_continuous_crossing(self):
        screen = self.screen(rectangle(energy=(1, 1)))['screen']
        self.close(screen['delta_min_kwh_per_m3'], F(50, 43) - F(6, 5))
        self.close(screen['delta_max_kwh_per_m3'], F(50, 39) - F(6, 5))
        self.assertIs(screen['continuous_reversal'], True)
        self.close(screen['break_even_witness'][V], F(5, 6))
        self.assertEqual(screen['break_even_witness'][E], 1)

    def test_g27_four_corners_touch_and_outside_baseline(self):
        screen = self.screen(rectangle())['screen']
        corners = {(e, v): F(e, v) - F(6, 5) for e in (98, 102) for v in (78, 86)}
        self.assertEqual(len(screen['points']), 4)
        for p in screen['points']:
            self.close(p[DELTA], corners.pop((round(100*p[E]), round(100*p[V]))))
        self.assertFalse(corners)
        for side, e, v in [('min', 98, 86), ('max', 102, 78)]:
            p = screen[side + 'imum']
            self.assertEqual((p[E], p[V]), (e/100, v/100))
            self.close(screen[f'delta_{side}_kwh_per_m3'], F(e, v) - F(6, 5))
        self.assertIs(screen['both_signs_reachable'], True)
        self.assertIs(screen['continuous_reversal'], True)
        self.assertIs(screen['break_even_reachable'], True)
        touch = self.screen(rectangle((0.96, 0.99), (0.79, 0.8)))['screen']
        self.assertIs(touch['baseline_in_domain'], False)
        self.assertIs(touch['break_even_reachable'], True)
        self.assertIs(touch['continuous_reversal'], False)
        self.assertIs(touch['both_signs_reachable'], False)

    def test_g28_keep_discrete_id_and_never_interpolate(self):
        result = self.screen(listed(('p1', 0.98, 0.78), ('p2', 1.02, 0.84)))
        screen = result['screen']
        self.assertEqual([p['id'] for p in screen['points']], ['p1', 'p2'])
        self.close(screen['delta_min_kwh_per_m3'], F(102, 84) - F(6, 5))
        self.close(screen['delta_max_kwh_per_m3'], F(98, 78) - F(6, 5))
        self.assertIs(screen['both_signs_reachable'], False)
        self.assertIs(screen['baseline_in_domain'], False)
        self.close(result['baseline'][DELTA], F(1, 20))
        screen = self.screen(listed(('lo', 1, 0.84), ('hi', 1, 0.8)))['screen']
        self.assertIs(screen['baseline_in_domain'], True)
        self.assertIs(screen['both_signs_reachable'], True)
        self.assertIs(screen['continuous_reversal'], False)
        self.assertIs(screen['break_even_reachable'], False)
        self.assertIsNone(screen['break_even_witness'])
        self.assertIs(screen['break_even']['at_baseline_electricity']['in_domain'], False)
        self.assertEqual(len(screen['points']), 2)

    def test_g29_zero_reference_does_not_invent_unique_water_root(self):
        for mode in ['PC', 'PPC']:
            self.routes[mode]['water_batches'][0]['attempts'][0]['activities'][0]['quantity']['value'] = 0
            r = self.screen(rectangle((0, 1)), self.batch(mode))
            expected = 'none' if mode == 'PC' else 'all_positive_volumes'
            root = r['screen']['break_even']['at_baseline_electricity']
            self.assertEqual(root['solution'], expected)
            self.assertIsNone(root[V])
            self.assertIs(root['in_domain'], mode == 'PPC')
            self.assertEqual(r['screen']['break_even']['at_baseline_water'][E], 0)
            self.assertEqual(r['baseline']['direction'], 'ppc_higher' if mode == 'PC' else 'numerical_tie')
            self.assertIs(r['screen']['continuous_reversal'], False)
            json.dumps(r, allow_nan=False)

    def test_g29_zero_ppc_energy_has_no_positive_water_root_for_positive_pc(self):
        self.routes['PPC']['water_batches'][0]['attempts'][0]['activities'][0]['quantity']['value'] = 0
        result = self.screen(rectangle((0, 0)), self.batch('zero-ppc'))
        condition = result['screen']['break_even']['at_baseline_electricity']
        self.assertEqual(condition['solution'], 'none')
        self.assertIsNone(condition[V])
        self.assertIs(result['screen']['break_even_reachable'], False)
        self.assertEqual(result['baseline']['direction'], 'ppc_lower')

    def test_g30_illegal_numbers_fields_and_domains(self):
        bad = [rectangle((-1, 1)), rectangle(water=(0, 2)), rectangle(water=(-1, 2)), rectangle((2, 1)),
               rectangle(water=(2, 1)), rectangle((True, 1)), rectangle(water=(0.2, '1')),
               {**rectangle(), 'unit': 'Wh'}, {**rectangle(), 'all_combinations_allowed': 1},
               {**rectangle(), 'all_combinations_allowed': False}, {**rectangle(), 'points': []},
               {**rectangle(), 'kind': 'unknown'}, {**rectangle(), E: [1]}, listed(),
               listed(('p', 1, 1), ('p', 2, 1)), listed(('x', False, 1)), listed(('x', 1, 0)),
               listed((' ', 1, 1)), listed(('x', 1e300, 1e-120))]
        for domain in bad:
            with self.subTest(domain=domain), self.assertRaises(ValueError):
                self.screen(domain)
        for token in ['NaN', 'Infinity', '-Infinity', '1e999', '1e-400', '-1e-400', '1e-9999999999999999999999']:
            self.write(rectangle())
            self.spec.write_bytes(self.spec.read_bytes().replace(b'0.98', token.encode()))
            self.cli('--spec', self.spec, rc=1)

    def test_g31_no_domain_and_unsubstantiated_bounds(self):
        for domain, status in [(None, 'not_requested'), ({k: v for k, v in rectangle().items() if k != 'source'},
                                                       'not_evaluated'), ({**rectangle(), 'source': '  '}, 'not_evaluated'),
                               ({**rectangle(), 'source': 'unknown'}, 'not_evaluated')]:
            with self.subTest(domain=domain):
                report = self.screen(domain)
                self.assertEqual(report['status'], 'evaluated')
                screen = report['screen']
                self.assertEqual(screen['status'], status)
                self.assertTrue(screen['reason'])
                self.close(screen['break_even']['at_baseline_water'][E], F(24, 25))
                self.assertIsNone(screen['break_even']['at_baseline_water']['in_domain'])
                for key in ['delta_min_kwh_per_m3', 'delta_max_kwh_per_m3', 'break_even_reachable',
                            'baseline_in_domain', 'both_signs_reachable', 'continuous_reversal']:
                    self.assertIsNone(screen[key])

    def test_reports_missing_member_and_conflicts_without_scenario_override(self):
        self.pair['pc'] = None
        missing = self.screen(rectangle(), self.batch('missing'))
        self.assertEqual(missing['status'], 'not_evaluated')
        self.assertEqual(missing['issues'][0]['status'], 'missing_pair_member')
        self.assertIsNone(missing['source']['pc'])
        self.assertIsNone(missing['baseline']['pc'])
        self.assertEqual(missing['baseline']['ppc'][V], 0.8)
        self.pair['pc'] = 'PC'
        self.routes['PPC']['service']['pollutant'] = 'other'
        conflict = self.screen(rectangle(), self.batch('conflict'))
        self.assertEqual(conflict['status'], 'not_comparable')
        self.assertIn('pollutant', [x['field'] for x in conflict['issues']])
        self.routes['PPC']['service']['pollutant'] = self.routes['PC']['service']['pollutant']
        delivery = self.routes['PPC']['terminal_deliveries'][0]
        delivery['net_delivery']['value'] = 0
        delivery['status'] = 'not_delivered'
        zero = self.screen(rectangle(), self.batch('zero'))
        self.assertEqual(zero['status'], 'not_evaluated')
        self.assertEqual(zero['baseline']['ppc'][V], 0)
        for result in (missing, conflict, zero):
            self.assertIsNone(result['baseline'][DELTA])
            self.assertIsNone(result['baseline']['direction'])
            self.assertIsNone(result['screen']['break_even'])
            self.assertIsNone(result['screen']['delta_min_kwh_per_m3'])
            self.assertIs(result['claims']['operating_difference_permitted'], False)

    def test_sealed_files_raw_bytes_and_no_second_read(self):
        self.write(rectangle())
        first = screen_pair(self.directory, self.spec)
        summary = self.directory / 'summary.json'
        manifest = self.directory / 'batch-input.json'
        self.spec.write_bytes(b'\xef\xbb\xbf' + self.spec.read_bytes() + b' ')
        summary.write_bytes(summary.read_bytes() + b'\n')
        paths = {self.spec: 'spec_sha256', manifest: 'manifest_sha256', summary: 'summary_sha256'}
        raw = {p: p.read_bytes() for p in paths}
        reads = []
        read = Path.read_bytes

        def counting(path):
            if path in raw:
                reads.append(path)
            return read(path)

        with patch.object(Path, 'read_bytes', counting):
            second = screen_pair(self.directory, self.spec)
        self.assertCountEqual(reads, list(paths))
        self.assertEqual(first['screen'], second['screen'])
        for path, key in paths.items():
            self.assertEqual(second['source'][key], sha256(raw[path]).hexdigest())
            if path != manifest:
                self.assertNotEqual(first['source'][key], second['source'][key])

    def test_rejects_invalid_specification_and_partial_or_corrupt_batch(self):
        self.write(rectangle())
        raw = self.spec.read_bytes()
        for bad in [b'[]', raw[:-2], b'{"pair_id":"pair-1",' + raw[1:], raw.replace(b'/1"', b'/2"'),
                    b'{"verified":true,' + raw[1:], b'[' * 3000 + b']' * 3000]:
            self.spec.write_bytes(bad)
            self.cli('--spec', self.spec, rc=1)
        self.routes['extra'] = self.routes['PC']
        partial = self.batch('partial', code=2, missing='extra')
        with self.assertRaisesRegex(ValueError, 'incomplete batch'):
            self.screen(rectangle(), partial)
        cyclic = self.root / 'legacy'
        self.assertEqual(run_batch(FIXTURES.parent / 'synthetic-cycles/batch.json', cyclic)[1], 0)
        with self.assertRaisesRegex(ValueError, '/2'):
            self.screen(rectangle(), cyclic)
        self.write()
        path = self.directory / 'PC/inventory.csv'
        original = path.read_bytes()
        path.write_bytes(original + b'\n')
        self.cli('--spec', self.spec, rc=1)
        path.write_bytes(original)
        self.assertEqual(self.cli('--spec', self.spec)['status'], 'evaluated')

    def test_g32_endpoint_gap_precedes_scenarios_without_inventing_meter_gap(self):
        del self.routes['PPC']['terminal_deliveries'][0]['sample']
        batch = self.batch('missing-endpoint')
        original = hashes(batch)
        result = self.screen(rectangle(), batch)
        self.assertEqual(result['recommendation_status'], 'QUALIFICATION_REQUIRED')
        self.assertEqual(result['status'], 'not_evaluated')
        self.assertIsNone(result['baseline'][DELTA])
        self.assertIsNone(result['screen']['break_even'])
        self.assertEqual(result['checks']['operating_metering_status']['ppc'], 'complete')
        self.assertEqual(result['baseline']['ppc'][E], 1)
        item, = result['recommendations']
        self.assertEqual((item['priority'], item['field'], item['side']), (1, 'terminal_sample', 'ppc'))
        self.assertEqual(item['reason'], 'terminal_quality_undetermined')
        self.assertIn('record', item['proposed_check'])
        self.assertIsNone(item['before'])
        self.assertIsNone(item['after'])
        self.assertIn('#/checks/water_batches/ppc/0/terminal_reason', item['evidence_ref'])
        self.assertFalse(result['claims']['operating_difference_permitted'])
        self.assertEqual(hashes(batch), original)

    def test_g32_gap_actions_follow_water_and_meter_records(self):
        delivery = self.routes['PPC']['terminal_deliveries'][0]
        delivery['net_delivery']['value'] = None
        item, = self.screen(rectangle(), self.batch('volume'))['recommendations']
        self.assertEqual((item['field'], item['reason']), (V, 'net_delivery_unmeasured'))
        delivery.update(status='not_delivered')
        delivery['net_delivery']['value'] = 0
        item, = self.screen(rectangle(), self.batch('zero'))['recommendations']
        self.assertEqual(item['reason'], 'confirmed_not_delivered')
        delivery.update(status='delivered')
        delivery['net_delivery']['value'] = 0.8
        attempt = self.routes['PPC']['water_batches'][0]['attempts'][0]
        attempt['activities'][0]['quantity']['value'] = None
        item, = self.screen(rectangle(), self.batch('meter'))['recommendations']
        self.assertEqual((item['priority'], item['field']), (1, E))
        self.assertIn('#/checks/metering/ppc', item['evidence_ref'])
        self.assertIsNone(item['after'])

    def test_g32_missing_record_does_not_reclassify_another_confirmed_zero(self):
        sample = rework_input('PPC', read_fixture('rework-observations.json'))
        batches = sample['water_batches']
        for batch in batches:
            for attempt in batch['attempts']:
                attempt['required_metering_devices'] = ['treatment', 'separation']
                attempt['activities'][0]['covers'] = ['treatment', 'separation']
        first, second = sample['terminal_deliveries']
        first.update(status='not_delivered')
        first['net_delivery']['value'] = 0
        self.routes['PPC'].update(water_batches=batches, terminal_deliveries=[first])
        missing, = self.screen(rectangle(), self.batch('missing-terminal'))['recommendations']
        self.assertEqual(missing['reason'], 'terminal_record_missing')
        self.assertIn('#/checks/water_batches/ppc/1/terminal_reason', missing['evidence_ref'])
        second.update(status='unknown')
        second['net_delivery']['value'] = None
        self.routes['PPC']['terminal_deliveries'].append(second)
        unknown, = self.screen(rectangle(), self.batch('unknown-terminal'))['recommendations']
        self.assertEqual(unknown['reason'], 'delivery_status_unknown')

    def check_advice_ranges(self, domain, expected, before):
        result = self.screen(domain)
        self.assertEqual(result['recommendation_status'], 'CONDITIONAL')
        items = result['recommendations']
        self.assertEqual([(row['field'], row['priority']) for row in items],
                         [(expected, 2), (E if expected == V else V, 3)])
        for row in items:
            field = row['field']
            self.assertEqual(row['side'], 'ppc')
            self.assertEqual(row['fixed_value'], result['baseline']['ppc'][field])
            self.assertEqual(row['unit'], 'm3' if field == V else 'kWh')
            self.assertIn('#/baseline/ppc/' + field, row['evidence_ref'])
            self.assertIn('#/screen/domain/source', row['evidence_ref'])
            self.assertIn('E/V', row['formula'])
            self.assertTrue(row['before']['both_signs_reachable'])
            self.assertEqual(row['after']['both_signs_reachable'], field != expected)
            self.assertEqual(row['after']['direction'], 'ppc_higher' if field == expected else 'unresolved')
            fixed = {**domain, field: [row['fixed_value']] * 2}
            recalculated = self.screen(fixed)['screen']
            for bound, anchor in zip(('delta_min_kwh_per_m3', 'delta_max_kwh_per_m3'), before, strict=True):
                self.close(row['before'][bound], anchor)
                self.assertEqual(row['after'][bound], recalculated[bound])
        self.assertEqual(result['baseline'][DELTA], 0.05)
        return items

    def test_g33_net_water_resolves_only_under_a13_bounds(self):
        water, energy = self.check_advice_ranges(rectangle(), V, (F(-13, 215), F(7, 65)))
        self.close(water['after']['delta_min_kwh_per_m3'], F(1, 40))
        self.close(water['after']['delta_max_kwh_per_m3'], F(3, 40))
        self.close(energy['after']['delta_min_kwh_per_m3'], F(-8, 215))
        self.close(energy['after']['delta_max_kwh_per_m3'], F(16, 195))

    def test_g34_different_bounds_reverse_the_evidence_priority(self):
        domain = rectangle((0.94, 1.04), (0.79, 0.81))
        energy, water = self.check_advice_ranges(domain, E, (F(-16, 405), F(46, 395)))
        self.close(energy['after']['delta_min_kwh_per_m3'], F(14, 405))
        self.close(energy['after']['delta_max_kwh_per_m3'], F(26, 395))
        self.close(water['after']['delta_min_kwh_per_m3'], F(-1, 40))
        self.close(water['after']['delta_max_kwh_per_m3'], F(1, 10))

    def test_g35_no_unsupported_order_or_independent_discrete_interventions(self):
        for domain in [None, listed(('low', 1, 0.86), ('high', 1.02, 0.78)),
                       {**rectangle(), 'source': 'unknown'}, rectangle((1, 1), (0.8, 0.8)),
                       rectangle((1.1, 1.2), (0.9, 1))]:
            with self.subTest(domain=domain):
                r = self.screen(domain)
                self.assertEqual(r['recommendations'], [])
                self.assertEqual(r['recommendation_status'], 'NOT_EVALUATED')
        for domain, priority in [(rectangle((0.97, 1.03), (0.79, 0.82)), 2),
                                 (rectangle((0.94, 1.04)), 3), (rectangle(water=(0.79, 0.81)), 3)]:
            items = self.screen(domain)['recommendations']
            self.assertCountEqual([row['field'] for row in items], [E, V])
            self.assertEqual([row['priority'] for row in items], [priority, priority])

    def test_g35_touch_or_numerical_tie_cannot_resolve_direction(self):
        for limit in [0.96, 0.9600000000008, 0.96000000000081]:
            items = self.screen(rectangle((limit, 1.02)))['recommendations']
            water, = [x for x in items if x['field'] == V]
            self.assertEqual(water['priority'], 2 if limit > 0.9600000000008 else 3)
        only, = self.screen(rectangle(water=(0.8, 0.8)))['recommendations']
        self.assertEqual((only['field'], only['priority']), (E, 3))

    def test_g35_measured_interval_requires_strict_margin_at_the_upper_volume(self):
        for high, strict in [(0.816, True), (0.8166666666666, False), (0.817, False)]:
            result = self.screen(rectangle(water=(0.78, high)))
            self.assertEqual(result['screen']['minimum']['direction'] == 'ppc_higher', strict)
            self.close(result['screen']['delta_min_kwh_per_m3'], F(49, 50) / F(str(high)) - F(6, 5))
            self.assertEqual(result['screen']['domain'][V], [0.78, high])
            self.assertEqual(result['baseline']['ppc'][V], 0.8)

    def test_g36_open_references_and_withdraw_evidence_on_replay(self):
        self.write(rectangle())
        first = self.cli('--spec', self.spec)
        self.assertTrue(first['recommendations'])
        self.write({k: v for k, v in rectangle().items() if k != 'source'})
        withdrawn = self.cli('--spec', self.spec)
        self.assertNotEqual(first['source']['spec_sha256'], withdrawn['source']['spec_sha256'])
        self.assertEqual(withdrawn['recommendations'], [])
        self.assertEqual(withdrawn['screen']['reason'], 'domain_source_unverified')
        self.write(rectangle())
        self.assertEqual(self.cli('--spec', self.spec), first)
        self.routes['PPC']['service']['pollutant'] = 'another'
        conflict = self.batch('conflict')
        for directory, result in [(self.directory, first), (conflict, self.screen(rectangle(), conflict))]:
            self.assertTrue(result['recommendations'])
            for item in result['recommendations']:
                self.assertTrue(item['evidence_ref'])
                self.assertTrue(item['reason'] and item['proposed_check'] and item['limitations'])
                for ref in item['evidence_ref']:
                    path, pointer = ref.split('#/')
                    node = json.loads((directory / path).read_bytes()) if path else result
                    for key in pointer.split('/'):
                        node = node[int(key)] if isinstance(node, list) else node[key]
                if directory == conflict:
                    self.assertEqual((item['priority'], item['field']), (1, 'pollutant'))
                    self.assertIsNone(item['after'])

    def test_g36_replacing_or_removing_meter_evidence_changes_the_advice(self):
        prior = self.screen(rectangle())
        amount = self.routes['PPC']['water_batches'][0]['attempts'][0]['activities'][0]['quantity']
        amount['value'] = 0.99
        changed = self.screen(rectangle(), self.batch('revised-reading'))
        energy, = [x for x in changed['recommendations'] if x['field'] == E]
        self.assertEqual(energy['fixed_value'], 0.99)
        self.close(energy['after']['delta_min_kwh_per_m3'], F(99, 86) - F(6, 5))
        amount['value'] = None
        missing = self.screen(rectangle(), self.batch('no-reading'))
        item, = missing['recommendations']
        self.assertEqual((item['priority'], item['field'], item['after']), (1, E, None))
        self.assertIsNone(missing['baseline'][DELTA])
        self.assertEqual(len({r['source']['ppc']['input_sha256'] for r in [prior, changed, missing]}), 3)
        self.assertEqual(self.screen(rectangle()), prior)
