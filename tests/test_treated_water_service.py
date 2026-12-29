"""PL-S28 G13–G21: verify saved native batches before interpreting any operating difference."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from test_treated_water_accounting import reading
from test_treated_water_batch import case_entry, encode, example_routes, hashes
from test_treated_water_foreground import FIXTURES, read_fixture, rework_input
from foreground_batch import run_batch, verify_batch
import treated_water_delivery
from treated_water_service import audit_pair


class PairFixture(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.routes = example_routes()
        self.pair = {'id': 'pair-1', 'pc': 'PC', 'ppc': 'PPC'}

    def batch(self, name, *, code=0, missing=None, pairs=None):
        cases = []
        for key, data in self.routes.items():
            raw = encode(data)
            filename = key + '.json'
            cases.append(case_entry(key, filename, raw))
            if key != missing:
                (self.root / filename).write_bytes(raw)
        manifest = self.root / 'batch.json'
        manifest.write_bytes(encode({'schema_version': 'piezolca.foreground-batch/2', 'cases': cases,
                                     'pairs': [self.pair] if pairs is None else pairs}))
        output = self.root / name
        summary, rc = run_batch(manifest, output)
        self.assertEqual(rc, code, summary)
        return output


class ServiceTests(PairFixture):
    def check(self, name, status, *, delta=None, reason=None, field=None):
        output = self.batch(name)
        before = hashes(output)
        result = audit_pair(output, 'pair-1')
        self.assertEqual(hashes(output), before)
        native = json.loads((output / 'summary.json').read_bytes())['comparability']['pairs'][0]
        self.assertEqual(result['native_pair'], native)
        self.assertEqual(result['status'], status)
        self.assertIs(result['operating_difference_permitted'], delta is not None)
        value = result['ppc_minus_pc_kwh_per_m3']
        if delta is None:
            self.assertIsNone(value)
        else:
            self.assertAlmostEqual(value, delta, delta=1e-12)
        self.assertIs(result['measured_savings_claim_permitted'], False)
        self.assertIs(result['environmental_ranking_permitted'], False)
        self.assertEqual(result['lcia_status'], 'NOT_RUN')
        if reason:
            self.assertIn(reason, [i['status'] for i in result['issues']])
        if field:
            self.assertIn(field, [i['field'] for i in result['issues']])
            self.assertNotEqual(result['checks'][field]['status'], 'match')
        return result

    def test_g13_match_by_ids_with_original_bytes_and_no_second_build(self):
        self.routes = {'B': self.routes['PPC'], 'A': self.routes['PC']}
        self.pair.update(pc='A', ppc='B')
        directory = self.batch('shuffled', pairs=[dict(self.pair, id='other', pc=None), self.pair])
        with patch.object(treated_water_delivery, 'build', wraps=treated_water_delivery.build) as build:
            result = audit_pair(directory, 'pair-1')
        self.assertEqual(build.call_count, 2)
        self.assertEqual(result['status'], 'operating_difference_evaluated')
        self.assertEqual(result['source']['pair_id'], 'pair-1')
        self.assertEqual(result['source']['manifest_sha256'],
                         sha256((directory / 'batch-input.json').read_bytes()).hexdigest())
        self.assertEqual(result['source']['summary_sha256'],
                         sha256((directory / 'summary.json').read_bytes()).hexdigest())
        for side, key, mode in [('pc', 'A', 'PC'), ('ppc', 'B', 'PPC')]:
            src = result['source'][side]
            self.assertEqual(src['id'], key)
            self.assertEqual(src['run_id'], 'SYN-' + mode + '-01')
            self.assertEqual(src['input_sha256'], sha256(encode(self.routes[key])).hexdigest())
            self.assertEqual(result['checks']['input_sha256'][side], src['input_sha256'])
            self.assertEqual(result['checks']['kind'][side], 'treated_water_to_threshold')
            self.assertEqual(result['checks']['operating_electricity_kwh_per_m3'][side],
                             1.2 if side == 'pc' else 1.25)
        self.assertTrue(all({'path', 'pc', 'ppc', 'unit', 'status', 'basis'} <= row.keys()
                            for row in result['checks'].values()))
        self.assertAlmostEqual(result['ppc_minus_pc_kwh_per_m3'], .05, delta=1e-12)
        with self.assertRaisesRegex(ValueError, 'unknown pair'):
            audit_pair(directory, 'missing')

    def test_g14_pollutant_identity_and_kind_are_mandatory(self):
        self.routes['PPC']['service']['pollutant'] = 'TC'
        result = self.check('alias', 'not_comparable', field='pollutant')
        self.assertIn('pollutant', result['background']['checked_fields'])
        for key, sides in [('pollutant', ['PPC']), ('pollutant', ['PC', 'PPC']), ('kind', ['PPC'])]:
            with self.subTest(field=key, sides=sides):
                self.routes = example_routes()
                for side in sides:
                    service = self.routes[side]['service']
                    if key == 'kind':
                        service[key] = 'ordinary_product'
                    else:
                        del service[key]
                directory = self.batch(key + str(len(sides)), code=2)
                evidence, code = verify_batch(directory, include_summary=True)
                self.assertEqual((code, evidence['failure_count']), (2, len(sides)))
                self.assertIsNone(evidence['summary']['comparability']['pairs'][0]['ppc_minus_pc_kwh_per_m3'])
                with self.assertRaisesRegex(ValueError, key):
                    audit_pair(directory, 'pair-1')

    def test_g15_basis_exact_threshold_and_original_unit(self):
        right = self.routes['PPC']['service']
        original = right['concentration_mass_basis']
        right['concentration_mass_basis'] = 'tetracycline hydrochloride'
        self.check('salt', 'not_comparable', field='concentration_mass_basis')
        right['concentration_mass_basis'] = original
        right['criterion']['value'] = 2
        self.check('two', 'not_comparable', field='criterion_mg_per_l')
        for i, (value, unit) in enumerate([(3000, 'μg/L'), (3000, 'µg/L'), (3000, 'ug/L'), (.003, 'g/L')]):
            with self.subTest(unit=unit):
                right['criterion'].update(value=value, unit=unit)
                result = self.check('equal-' + str(i), 'operating_difference_evaluated', delta=.05)
                row = result['checks']['criterion_mg_per_l']
                self.assertEqual((row['pc'], row['ppc'], row['unit']), ('3', '3', 'mg/L'))
                self.assertEqual(result['checks']['criterion']['ppc'], right['criterion'])
        self.routes['PC']['service']['criterion']['value'] = 3.125
        right['criterion'].update(value=3125, unit='μg/L')
        self.assertEqual(self.check('fraction', 'operating_difference_evaluated', delta=.05)
                         ['checks']['criterion_mg_per_l']['ppc'], '25/8')

    def test_g16_service_conflicts_and_missing_conditions(self):
        for field, change in [('influent_stock_id', 'W2'), ('preparation_batch_id', 'CAT-2'),
                              ('terminal_sample_location', 'reactor exit'), ('confirmation_rule', 'two samples'),
                              ('decision_rule', 'interval'), ('observation_window_min', 131),
                              ('boundary', 'reactor only'), ('water_matrix', 'deionized'),
                              ('influent_conditions', 'other source'), ('evidence_scope', 'scenario')]:
            with self.subTest(field=field):
                self.routes = example_routes()
                right = self.routes['PPC']
                (right if field in right else right['service'])[field] = change
                self.check(field, 'not_comparable', field=field)
        self.routes = example_routes()
        for route in self.routes.values():
            del route['service']['influent_conditions']
        self.check('missing', 'not_comparable', field='influent_conditions', reason='missing_or_unverified')

    def test_g17_deadline_uses_terminal_sample_and_checks_evidence(self):
        result = self.check('deadline', 'operating_difference_evaluated', delta=.05)
        self.assertEqual(result['checks']['water_batches']['pc'][0]['qualified_sample_elapsed_min'], 130)
        terminal = self.routes['PC']['terminal_deliveries'][0]
        terminal['time_min'] = terminal['sample']['time_min'] = 130.01
        self.check('late', 'not_evaluated', reason='qualification_outside_observation_window')
        terminal['time_min'] = terminal['sample']['time_min'] = 130
        for scope, reason in [('fitted', 'fitted_endpoint_only'), ('observed', 'terminal_observation_unverified')]:
            for data in self.routes.values():
                data['service']['evidence_scope'] = scope
            result = self.check(scope, 'not_evaluated', reason=reason)
            if scope == 'observed':
                self.assertTrue({'observed_meter_evidence_unverified', 'observed_delivery_evidence_unverified'}
                                <= {i['status'] for i in result['issues']})
        for data in self.routes.values():
            data['service']['evidence_scope'] = 'scenario'
        self.check('scenario', 'operating_difference_evaluated', delta=.05)

    def test_g18_meter_coverage_overlap_zero_and_missing(self):
        attempt = self.routes['PPC']['water_batches'][0]['attempts'][0]
        meter, = attempt['activities']
        meter['covers'] = ['treatment']
        self.check('gap', 'not_evaluated', reason='operating_electricity_incomplete')
        attempt['required_metering_devices'] = ['treatment']
        self.check('unscoped', 'not_evaluated', reason='required_scope_unverified')
        attempt['required_metering_devices'].append('separation')
        meter['covers'].append('separation')
        attempt['activities'].append(reading('other', .4, 'treatment', 'separation'))
        overlap = self.check('overlap', 'not_evaluated', reason='operating_electricity_incomplete')
        self.assertTrue(overlap['checks']['metering']['ppc'][0]['metering']['overlaps'])
        attempt['activities'].pop()
        meter['quantity']['value'] = 0
        zero = self.check('zero', 'operating_difference_evaluated', delta=-1.2)
        self.assertEqual(zero['checks']['operating_electricity_kwh']['ppc'], 0)
        meter['quantity']['value'] = None
        unknown = self.check('no-reading', 'not_evaluated', reason='operating_electricity_incomplete')
        self.assertIsNone(unknown['checks']['operating_electricity_kwh']['ppc'])
        self.assertEqual(unknown['checks']['operating_electricity_kwh']['status'], 'not_evaluated')

    def test_g19_zero_unknown_and_rework(self):
        terminal = self.routes['PPC']['terminal_deliveries'][0]
        terminal.update(status='not_delivered')
        terminal['net_delivery']['value'] = 0
        zero = self.check('zero', 'not_evaluated', reason='zero_qualifying_water')
        self.assertEqual(zero['checks']['qualifying_water_m3']['ppc'], 0)
        terminal.update(status='delivered')
        terminal['net_delivery']['value'] = None
        missing = self.check('unknown', 'not_evaluated', reason='qualifying_water_unknown')
        self.assertIsNone(missing['checks']['qualifying_water_m3']['ppc'])
        self.assertEqual(missing['checks']['water_batches']['ppc'][0]['terminal_reason'], 'net_delivery_unmeasured')
        for side, route in self.routes.items():
            other = rework_input(side, read_fixture('rework-observations.json'))
            route.update(water_batches=other['water_batches'], terminal_deliveries=other['terminal_deliveries'])
            for batch in route['water_batches']:
                for attempt in batch['attempts']:
                    attempt['required_metering_devices'] = ['treatment', 'separation']
                    attempt['activities'][0]['covers'] = ['treatment', 'separation']
        checks = self.check('reworked', 'operating_difference_evaluated', delta=.25)['checks']
        self.assertEqual([a['attempt_id'] for a in checks['metering']['ppc']],
                         ['PPC-W1-A1', 'PPC-W2-A1', 'PPC-W2-A2'])
        self.assertEqual((checks['operating_electricity_kwh']['ppc'], checks['qualifying_water_m3']['ppc']), (2.5, 2))
        self.routes['PPC']['terminal_deliveries'][1]['net_delivery']['value'] = .5
        self.check('unequal-volumes', 'operating_difference_evaluated', delta=2.5 / 1.5 - 1)

    def test_g20_operating_only_and_background_context_separate(self):
        before = hashes(FIXTURES)
        self.assertEqual(run_batch(FIXTURES / 'paired-batch.json', self.root / 'native')[1], 0)
        result = audit_pair(self.root / 'native', 'pair-1')
        self.assertEqual(hashes(FIXTURES), before)
        self.assertTrue(result['operating_difference_permitted'])
        self.assertFalse(result['background']['ranking_permitted_by_context_check'])
        self.assertEqual(result['background']['status'], 'not_comparable')
        self.assertIn('database', {i['field'] for i in result['background']['issues']})
        for item in result['projected_contexts']:
            self.assertEqual(item['functional_unit_type'], 'treatment_service')
            self.assertEqual(item['pollutant'], 'tetracycline')
            self.assertNotIn('lcia_method_uuid', item)
        self.assertIsNone(result['checks']['preparation_electricity_kwh_per_m3']['pc'])
        self.assertEqual(result['checks']['preparation_electricity_kwh_per_m3']['status'], 'not_evaluated')
        self.assertEqual(result['lcia_status'], 'NOT_RUN')
        self.assertFalse(result['environmental_ranking_permitted'])

    def test_g21_wrong_roles_run_reuse_and_partial_batch(self):
        self.routes['PC']['mode'] = 'PPC'
        self.check('both-ppc', 'not_comparable', field='mode')
        self.routes = example_routes()
        self.routes['PC']['run_id'] = self.routes['PPC']['run_id']
        self.check('same-run', 'not_comparable', field='run_id')
        self.routes = example_routes()
        self.pair.update(pc='PPC', ppc='PC')
        self.check('swapped', 'not_comparable', field='mode')
        self.pair.update(pc='PC', ppc='PPC')
        self.routes['extra'] = deepcopy(self.routes['PC'])
        directory = self.batch('partial', code=2, missing='extra')
        evidence, code = verify_batch(directory, include_summary=True)
        self.assertEqual(code, 2)
        self.assertEqual(evidence['summary']['comparability']['pairs'][0]['status'], 'operating_difference_evaluated')
        with self.assertRaisesRegex(ValueError, 'extra'):
            audit_pair(directory, 'pair-1')

    def test_verify_all_cases_once_but_retain_only_pair_details(self):
        self.routes['extra'] = deepcopy(self.routes['PPC'])
        directory = self.batch('three')
        native, _ = verify_batch(directory, include_summary=True)
        self.assertNotIn('water_evidence', native)
        self.assertNotIn('summary_sha256', native)
        with patch.object(treated_water_delivery, 'build', wraps=treated_water_delivery.build) as build:
            verified, code = verify_batch(directory, include_summary=True, water_pair_id='pair-1')
        self.assertEqual((code, build.call_count), (0, 3))
        self.assertEqual(set(verified['water_evidence']), {'PC', 'PPC'})
        self.assertEqual(verified['summary'], native['summary'])
        (directory / 'extra/inventory.csv').write_bytes(b'unrelated damage')
        with self.assertRaisesRegex(ValueError, 'extra'):
            audit_pair(directory, 'pair-1')

    def test_reject_cyclic_batch_missing_member_and_reused_case(self):
        cyclic = self.root / 'cyclic'
        self.assertEqual(run_batch(FIXTURES.parent / 'synthetic-cycles/batch.json', cyclic)[1], 0)
        with self.assertRaisesRegex(ValueError, '/2'):
            audit_pair(cyclic, 'pair-1')
        self.pair['pc'] = None
        directory = self.batch('one-side')
        with self.assertRaisesRegex(ValueError, 'pc missing_pair_member'):
            audit_pair(directory, 'pair-1')
        self.pair['pc'] = 'PPC'
        with self.assertRaisesRegex(ValueError, 'distinct case IDs'):
            self.batch('one-case')
        self.assertFalse((self.root / 'one-case').exists())

    def test_reject_tampered_or_incomplete_evidence_before_comparison(self):
        output = self.batch('original')
        before = hashes(output)
        for name in ['summary.json', 'batch-input.json', 'PPC/foreground-report.json',
                     'PC/delivery/artifacts/foreground.json', 'PC/input/PC.json']:
            path = output / name
            original = path.read_bytes()
            path.write_bytes(original + b' ')
            if name == 'summary.json':
                # Whitespace changes byte identity but leaves verified meaning intact.
                result = audit_pair(output, 'pair-1')
                self.assertEqual(result['source']['summary_sha256'], sha256(original + b' ').hexdigest())
                data = json.loads(original)
                data['cases'][0]['route']['operating_electricity_kwh_per_m3'] = 2
                path.write_bytes(encode(data))
            with self.subTest(name=name), self.assertRaises(ValueError):
                audit_pair(output, 'pair-1')
            path.write_bytes(original)
        self.assertEqual(hashes(output), before)
        self.assertTrue(audit_pair(output, 'pair-1')['operating_difference_permitted'])
