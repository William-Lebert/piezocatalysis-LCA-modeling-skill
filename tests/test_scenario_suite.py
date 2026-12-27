"""Exercise scenario changes independently of the openLCA integration."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'))
from scenario_binding import check_fixed_foreground, check_links
from scenario_suite import (
    FILES, HASH_KEYS, SCHEMA, _CloneEntityReads, activity_changes, captured_case,
    check_recalculation, digest, main, run, without_changes,
)


def activity():
    return {'activity_id': 'ultrasound', 'status': 'preflight_matches_review_still_required',
            'stage': 'treatment', 'cycle_id': None, 'flow_name': 'electricity', 'direction': 'input',
            'unit': 'kWh', 'amount_per_functional_unit': 2, 'dataset_amount_per_functional_unit': 2,
            'mapping_user_asserted': {'rationale': 'regional scenario'},
            'actual_reference': {'process_uuid': 'national', 'reference_product': 'low-voltage electricity',
                                 'unit_name': 'kWh', 'geography': 'CN', 'reference_is_input': False,
                                 'flow_property_uuid': 'energy', 'unit_uuid': 'kwh'}}


def case(row, **change):
    inputs = {'foreground': 'input', 'inventory': 'inventory', 'manifest': 'manifest', 'mapping': 'mapping'}
    change = {'variable': 'power', 'setting': '120%', 'source': 'synthetic', 'activities': ['ultrasound'], **change}
    return {'inputs': inputs, 'capture': {'plan': {'rows': [row]}}, 'change': change}


class ScenarioSuiteTests(unittest.TestCase):
    def test_archive_commands_reject_duplicate_settings_before_processing(self):
        self.check_duplicate_settings([])

    def test_isolated_archive_commands_reject_duplicate_settings(self):
        self.check_duplicate_settings(['-I'])

    def check_duplicate_settings(self, flags):
        script = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts/scenario_suite.py'
        with TemporaryDirectory() as folder:
            source = Path(folder) / 'archive.json'
            output = Path(folder) / 'result.json'
            source.write_text(
                '{"schema_version":"' + SCHEMA + '","cases":[],"configuration":'
                '{"wait_seconds":1,"wait_seconds":30}}', encoding='utf-8',
            )
            for action in ('capture', 'rerun', 'summarize'):
                with self.subTest(action=action):
                    command = [sys.executable, *flags, str(script), action, str(source), '--output', str(output)]
                    if action != 'summarize':
                        command.extend(('--port', '1'))
                    result = subprocess.run(command, cwd=folder, capture_output=True)
                    self.assertEqual(result.returncode, 1)
                    self.assertIn(b"duplicate JSON key 'wait_seconds'", result.stderr)
                    self.assertFalse(output.exists())

    def test_archived_foreground_rejects_duplicate_keys_even_with_matching_digest(self):
        for bom in ('', '\ufeff'):
            with self.subTest(bom=bool(bom)):
                inputs = dict.fromkeys(FILES, '')
                inputs['foreground'] = bom + '{"boundary":"first","boundary":"second"}'
                inputs['manifest'] = '{}'
                hashes = {HASH_KEYS[name]: sha256(text.encode('utf-8')).hexdigest()
                          for name, text in inputs.items()}
                record = {**hashes, 'schema_version': 'piezolca.bound-scenario/2',
                          'strict_exchange_basis': True, 'plan': hashes}
                with self.assertRaisesRegex(ValueError, "duplicate JSON key 'boundary'"):
                    captured_case({'id': 'baseline', 'capture': record, 'inputs': inputs})

    def test_archive_commands_reject_duplicate_inventory_manifest_before_ipc(self):
        inputs = dict.fromkeys(FILES, '')
        inputs['foreground'] = '{}'
        inputs['manifest'] = '\ufeff{"functional_unit": {"unit": "kg"}, "functional_unit": {"unit": "g"}}'
        hashes = {HASH_KEYS[name]: sha256(text.encode('utf-8')).hexdigest()
                  for name, text in inputs.items()}
        record = {**hashes, 'schema_version': 'piezolca.bound-scenario/2',
                  'strict_exchange_basis': True, 'plan': hashes}
        bundle = {'schema_version': SCHEMA, 'cases': [
            {'id': 'baseline', 'inputs': inputs, 'capture': record},
            {'id': 'alternative'},
        ]}
        with TemporaryDirectory() as folder:
            source = Path(folder) / 'archive.json'
            source.write_text(json.dumps(bundle), encoding='utf-8')
            for action, extra in (('summarize', []), ('rerun', ['--port', '1'])):
                with self.subTest(action=action):
                    output = Path(folder) / f'{action}.json'
                    argv = ['scenario_suite.py', action, str(source), '--output', str(output), *extra]
                    stderr, stdout = StringIO(), StringIO()
                    with (patch.object(sys, 'argv', argv), patch('scenario_suite.Client') as client,
                          redirect_stderr(stderr), redirect_stdout(stdout)):
                        self.assertEqual(main(), 1)
                    client.assert_not_called()
                    self.assertIn("duplicate JSON key 'functional_unit'", stderr.getvalue())
                    self.assertFalse(output.exists())
                    self.assertEqual(stdout.getvalue(), '')

    def archived_case(self):
        source = {'boundary': 'synthetic'}
        inputs = dict.fromkeys(FILES, '')
        inputs['foreground'] = '\ufeff' + json.dumps(source)
        inputs['manifest'] = '\ufeff{}'
        hashes = {HASH_KEYS[name]: sha256(text.encode('utf-8')).hexdigest()
                  for name, text in inputs.items()}
        binding = {'root_uuid': 'root', 'unit_uuid': 'unit', 'property_uuid': 'property'}
        basis = {'ref_process': 'root', 'target_unit': 'unit', 'target_flow_property': 'property',
                 'reference_flow': 'flow', 'reference_exchange_id': 1}
        scope = {'functional_unit': {'value': 1, 'unit': 'kg'}, 'boundary': source['boundary'],
                 'product_basis': None, 'product_definition': None, 'functional_unit_type': 'apparent_pollutant_removal'}
        plan = {**hashes, **scope, 'rows': [], 'database_name_user_asserted': 'synthetic'}
        calculation = {'setup': {}}
        coverage = {'calculation': calculation}
        record = {**hashes, 'schema_version': 'piezolca.bound-scenario/2', 'strict_exchange_basis': True,
                  'plan': plan, 'binding': binding, 'system_reference': basis, 'coverage': coverage,
                  'parameters_at_calculation': [], 'parameter_overrides': [], 'link_check': {}}
        for key, value in (('foreground_semantic', source), ('plan', plan), ('coverage', coverage),
                           ('calculation', calculation), ('binding', binding), ('parameters', [])):
            record[key + '_sha256'] = digest(value)
        archived = {'id': 'baseline', 'capture': record, 'inputs': inputs, 'binding': binding}
        return archived, source, calculation, scope

    def test_archive_checks_binding_types_and_reuses_verified_foreground(self):
        archived, source, calculation, scope = self.archived_case()
        record = archived['capture']
        record['binding']['activities'] = [{'is_input': True, 'amount': 1.0}]
        record['binding_sha256'] = digest(record['binding'])
        archived['binding'] = deepcopy(record['binding'])
        archived['binding']['activities'][0]['amount'] = 1
        model = {**scope, 'campaign': {}, 'functional_unit_flows': []}
        with patch('scenario_suite.check_links', return_value={}), patch('evidence_chain.build', return_value=model) as build:
            for field, value in [('is_input', 1), ('amount', True)]:
                with self.subTest(field=field):
                    altered = deepcopy(archived)
                    altered['binding']['activities'][0][field] = value
                    with self.assertRaisesRegex(ValueError, 'binding differs'):
                        captured_case(altered)
            with self.subTest(field='reference_exchange_id'):
                altered = deepcopy(archived)
                altered['capture']['system_reference']['reference_exchange_id'] = True
                with self.assertRaisesRegex(ValueError, 'reference differs'):
                    captured_case(altered)
            with self.subTest(field='functional_unit'):
                altered = deepcopy(archived)
                capture = altered['capture']
                capture['plan']['functional_unit']['value'] = True
                capture['plan_sha256'] = digest(capture['plan'])
                with self.assertRaisesRegex(ValueError, 'functional unit'):
                    captured_case(altered)
            build.reset_mock()
            self.assertEqual(captured_case(archived), (source, calculation, scope))
            build.assert_called_once_with(source)

    def test_archived_bom_is_parsed_and_included_in_the_raw_digest(self):
        archived, source, calculation, scope = self.archived_case()
        model = {**scope, 'campaign': {}, 'functional_unit_flows': []}
        with patch('scenario_suite.check_links', return_value={}), patch('evidence_chain.build', return_value=model):
            self.assertEqual(captured_case(archived), (source, calculation, scope))
        inputs = archived['inputs']
        inputs['foreground'] = inputs['foreground'].removeprefix('\ufeff')
        with self.assertRaisesRegex(ValueError, 'input hash changed: foreground'):
            captured_case(archived)

    def test_clone_reuses_only_successful_entity_reads_and_keeps_snapshots_live(self):
        client = Mock()
        client.call.side_effect = lambda method, params: {**params, 'items': []}
        cache = _CloneEntityReads(client)
        for kind in ('Process', 'ImpactMethod', 'ImpactCategory', 'Location'):
            params = {'@type': kind, '@id': 'shared'}
            cache.call('data/get', params)['items'].append('caller mutation')
            self.assertEqual(cache.call('data/get', params)['items'], [])
        for method in ('data/get', 'data/get/parameters'):
            params = {'@type': 'ProductSystem', '@id': 'system'}
            cache.call(method, params)
            cache.call(method, params)
        self.assertEqual(client.call.call_count, 8)
        client.call.side_effect = None
        client.call.return_value = {'@type': 'Process', '@id': 'mismatch'}
        for _ in range(2):
            cache.call('data/get', {'@type': 'Process', '@id': 'missing'})
        self.assertEqual(client.call.call_count, 10)

    def test_clone_cache_bounds_entries_and_external_runs_keep_fresh_reads(self):
        client = Mock()
        client.call.side_effect = lambda method, params: dict(params)
        cache = _CloneEntityReads(client)
        cache.MAX_ENTRIES = 1
        for uid in ('a', 'b', 'a'):
            cache.call('data/get', {'@type': 'Process', '@id': uid})
        self.assertEqual(client.call.call_count, 3)
        uid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        config = dict.fromkeys(('wait_seconds', 'software_version', 'database_label',
                                'database_version', 'system_model', 'functional_unit', 'unit_label',
                                'mapping_database'), 'synthetic')
        config.update(method_id=uid, category_id=uid, flow_ids=[uid])
        from scenario_suite import FILES
        spec = {'inputs': dict.fromkeys(FILES, ''), 'binding': dict.fromkeys(
            ('system_uuid', 'unit_uuid', 'property_uuid'), uid)}
        with patch('scenario_suite.capture') as capture, patch('scenario_suite.summarize'):
            run(client, config, [spec])
            self.assertIs(capture.call_args.args[0], client)
            run(client, config, [spec], reuse_clone_entities=True)
            self.assertIsInstance(capture.call_args.args[0], _CloneEntityReads)

    def test_cache_scope_does_not_share_entities_or_reuse_live_setup_requests(self):
        def client(ref_unit):
            rpc = Mock()
            rpc.call.side_effect = lambda method, params: {**params, 'referenceUnit': ref_unit}
            return rpc

        original, replacement = client('kg'), client('g')
        first, second = _CloneEntityReads(original), _CloneEntityReads(replacement)
        entity = {'@type': 'ImpactMethod', '@id': 'same-method-id'}
        self.assertEqual(first.call('data/get', entity)['referenceUnit'], 'kg')
        self.assertEqual(second.call('data/get', entity)['referenceUnit'], 'g')
        self.assertEqual(first.call('data/get', entity)['referenceUnit'], 'kg')
        self.assertEqual(original.call.call_count, 1)
        self.assertEqual(replacement.call.call_count, 1)

        target = {'@type': 'ProductSystem', '@id': 'system'}
        for unit, method, value in (('kg', 'method-a', 2), ('g', 'method-b', 3), ('kg', 'method-a', 2)):
            first.call('data/get/parameters', target)
            setup = {'target': target, 'unit': {'@id': unit}, 'impactMethod': {'@id': method},
                     'parameters': [{'name': 'power', 'value': value}]}
            first.call('result/calculate', setup)
        calls = original.call.call_args_list[1:]
        self.assertEqual([call.args[0] for call in calls],
                         ['data/get/parameters', 'result/calculate'] * 3)

    def test_energy_change_must_match_declared_scope(self):
        source = {'power': {'value': 10}, 'duration': 60}
        alt = {'power': {'value': 12}, 'duration': 60}
        baseline = case(activity())
        higher = case(dict(activity(), amount_per_functional_unit=2.4),
                      kind='foreground', source_pointers=['/power'])
        actual, = activity_changes(baseline, higher, source, alt)
        self.assertEqual((actual['baseline_amount'], actual['scenario_amount']), (2, 2.4))
        with self.assertRaisesRegex(ValueError, 'declared source'):
            activity_changes(baseline, higher, source, dict(alt, duration=30))

    def test_provider_change_requires_same_product_unit_and_amount(self):
        source = {'power': 10}
        base = case(activity())
        row = activity()
        row['actual_reference'].update(process_uuid='regional', geography='CN-SWG')
        alt = case(row, kind='background')
        actual, = activity_changes(base, alt, source, source)
        self.assertEqual((actual['baseline_provider'], actual['scenario_provider']), ('national', 'regional'))
        row['actual_reference']['unit_uuid'] = 'wrong'
        with self.assertRaisesRegex(ValueError, 'preserve reference product'):
            activity_changes(base, alt, source, source)

    def test_negative_or_overlapping_pointer_is_rejected(self):
        with self.assertRaises(ValueError):
            without_changes({'cycle': [10, 20]}, ['/cycle/-1'])
        with self.assertRaises(ValueError):
            without_changes({'cycle': [10, 20]}, ['/cycle/0', '/cycle/0'])

    def test_fixed_foreground_records_stage_basis_and_rejects_hidden_elementary_flows(self):
        def exchange(flow, input_, reference=False):
            return {'flow': {'@id': flow, 'flowType': 'PRODUCT_FLOW'}, 'amount': 1,
                    'isInput': input_, 'isQuantitativeReference': reference,
                    'unit': {'@id': 'service'}, 'flowProperty': {'@id': 'basis'}}
        processes = {'root': {'exchanges': [exchange('fu', False, True), exchange('stage-ref', True)]},
                     'stage': {'exchanges': [exchange('stage-ref', False, True)]}}
        binding = {'root_uuid': 'root', 'stages': ['stage'], 'unit_uuid': 'service', 'property_uuid': 'basis'}
        self.assertEqual(check_fixed_foreground(processes, binding), {
            'stage': {'flow_uuid': 'stage-ref', 'unit_uuid': 'service', 'flow_property_uuid': 'basis'},
        })
        changed = deepcopy(processes)
        changed['stage']['exchanges'].append({'flow': {'flowType': 'ELEMENTARY_FLOW'}})
        with self.assertRaisesRegex(ValueError, 'technical exchanges'):
            check_fixed_foreground(changed, binding)

    def test_root_exchanges_are_bound_to_each_reference_provider(self):
        binding = {'root_uuid': 'root', 'system_uuid': 'system', 'stages': ['stage-a', 'stage-b'],
                   'unit_uuid': 'service', 'property_uuid': 'basis', 'activities': []}
        refs = {stage: {'flow_uuid': stage+'-output', 'unit_uuid': 'service',
                        'flow_property_uuid': 'basis'} for stage in binding['stages']}
        rows = [{'process': {'@id': 'root'}, 'is_input': True, 'amount': 1, 'status': 'linked',
                 'flow': {'@id': ref['flow_uuid']}, 'unit': {'@id': 'service'}, 'flow_property': {'@id': 'basis'},
                 'links': [{'provider': {'@id': stage}, 'flow': {'@id': ref['flow_uuid']}}]}
                for stage, ref in refs.items()]
        coverage = {'calculation': {'target': {'@id': 'system'},
                                    'setup': {'target': {'@id': 'system'}, 'amount': 1,
                                              'unit': {'@id': 'service'}, 'flowProperty': {'@id': 'basis'}}},
                    'link_review': {'technical_exchanges': rows}}
        plan = {'rows': []}
        self.assertEqual(check_links(plan, coverage, binding, strict_basis=True,
                                     stage_references=refs)['checked_activities'], 0)
        rows[0]['unit']['@id'] = 'different'
        with self.assertRaisesRegex(ValueError, 'root stage link differs'):
            check_links(plan, coverage, binding, strict_basis=True, stage_references=refs)
        rows[0]['unit']['@id'] = 'service'
        rows[0]['links'][0]['provider'], rows[1]['links'][0]['provider'] = (
            rows[1]['links'][0]['provider'], rows[0]['links'][0]['provider'])
        with self.assertRaisesRegex(ValueError, 'root stage link differs'):
            check_links(plan, coverage, binding, strict_basis=True, stage_references=refs)

    def test_recalculation_rejects_renamed_or_missing_cases(self):
        baseline = {'id': 'baseline', 'change': None, 'inputs': {}, 'binding': {}}
        alternative = {**baseline, 'id': 'power'}
        reference = {'configuration': {}, 'cases': [baseline, alternative]}
        for cases in ([baseline, dict(alternative, id='another')], [baseline]):
            with self.assertRaisesRegex(ValueError, 'case declarations'):
                check_recalculation(reference, {'configuration': {}, 'cases': cases})

    def test_duplicate_selected_flow_is_rejected_before_calculation(self):
        flow = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        configuration = {'method_id': flow, 'category_id': flow, 'flow_ids': [flow, flow.upper()]}
        with self.assertRaisesRegex(ValueError, 'distinct flow UUIDs'):
            run(None, configuration, [])
