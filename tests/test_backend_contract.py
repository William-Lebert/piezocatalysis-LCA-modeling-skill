"""Contract regressions for neutral planning and the read-only openLCA binding."""
import json
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
sys.path.insert(0, str(SKILL / 'scripts'))

from backend_contract import REQUEST, capability_report, plan_request
from evidence_chain import read_json
from openlca_adapter import BINDING, calculate_bound, validate_binding
from openlca_readonly import Client, IPCError


class BackendContractTests(unittest.TestCase):
    def setUp(self):
        self.template = SKILL / 'assets/templates/model_spec.template.json'
        self.model, self.model_hash = read_json(self.template)
        self.request = {'schema_version': REQUEST, 'backend': 'openlca', 'operation': 'absolute_lcia',
                        'model_spec_sha256': self.model_hash, 'system': self.model['systems'][0]['name']}

    def plan(self, **changes):
        return plan_request(self.model, self.model_hash, dict(self.request, **changes))

    def binding_plan(self):
        model = json.loads(self.template.read_text(encoding='utf-8').replace('replace-me', 'fictional declaration'))
        plan = plan_request(model, self.model_hash, self.request)
        identifier = '12345678-1234-1234-1234-123456789012'
        binding = {'schema_version': BINDING,
                   **{key: plan[key] for key in ('model_spec_sha256', 'system', 'functional_unit',
                                                  'system_boundary')},
                   **dict.fromkeys(('system_id', 'root_process_id', 'method_id', 'unit_id', 'flow_property_id'),
                                   identifier),
                   'categories': {identifier: 'kg fictional equivalent'}, 'amount': 1, 'unit_label': 'kg',
                   'amount_basis': 'Reviewed fixture reference basis', 'mapping_source': 'Synthetic fixture',
                   'database': {'label': 'fictional', 'version': 'fixture-v1', 'system_model': 'synthetic',
                                'software_version': '2.7.0'}}
        return plan, binding

    def test_capabilities_and_actual_scope(self):
        backends = capability_report()['backends']
        self.assertEqual(backends['openlca']['operations'], ['absolute_lcia'])
        self.assertEqual(backends['openlca']['engine_version_scope'], '2.7.0')
        self.assertIs(backends['openlca']['persistent_database_writes'], False)
        self.assertEqual(backends['brightway']['status'], 'experimental_standalone_example')
        self.assertEqual(backends['simapro']['status'], 'manual_guidance_only')
        for engine in ('brightway', 'simapro'):
            self.assertEqual(backends[engine]['operations'], [])
            self.assertIs(backends[engine]['native_adapter'], False)
            self.assertEqual(self.plan(backend=engine)['status'], 'backend_execution_unavailable')

    def test_existing_template_is_plannable_with_review_gaps(self):
        plan = self.plan()
        self.assertEqual(plan['status'], 'model_review_required')
        self.assertEqual(plan['model_spec_version'], '1.0')
        self.assertEqual(plan['functional_unit'], self.model['functional_unit'])
        self.assertEqual(plan['system_boundary'], self.model['system_boundary'])
        self.assertEqual(plan['foreground_inventory'], self.model['systems'][0]['foreground_inventory'])
        self.assertEqual(plan['data_policy'], self.model['data_policy'])
        self.assertIn('$.study.title', plan['placeholder_paths'])
        self.assertIs(plan['calculation_performed'], False)

    def test_unknown_request_fields_operation_schema_backend_and_system_are_rejected(self):
        for changes in ({'parameter_overrides': []}, {'operation': 'write_database'},
                        {'schema_version': 'piezolca.backend-request/2'}, {'backend': ['openlca']},
                        {'system': 'other system'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.plan(**changes)

    def test_request_must_match_original_model_bytes(self):
        with self.assertRaisesRegex(ValueError, 'model specification digest'):
            self.plan(model_spec_sha256='0' * 64)

    def test_nonfinite_or_nonpositive_wait_and_nonboolean_inventory_are_rejected(self):
        for wait in (0, -1, True, '1', float('inf'), float('nan')):
            with self.subTest(wait=wait), self.assertRaises(ValueError):
                self.plan(wait_seconds=wait)
        with self.assertRaisesRegex(ValueError, 'must be boolean'):
            self.plan(include_inventory=1)

    def test_ready_plan_and_binding_preserve_declared_scope(self):
        plan, binding = self.binding_plan()
        self.assertEqual(plan['status'], 'binding_required')
        validate_binding(plan, binding)
        for key in ('model_spec_sha256', 'system', 'functional_unit', 'system_boundary'):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, key):
                validate_binding(plan, dict(binding, **{key: 'different'}))

    def test_binding_rejects_invalid_native_declarations(self):
        plan, binding = self.binding_plan()
        for changes in ({'system_id': 'invalid'}, {'categories': {}}, {'amount': True}, {'amount': float('inf')},
                        {'amount_basis': ''}, {'mapping_source': None}, {'categories': {'not-a-uuid': 'kg'}},
                        {'schema_version': 'invalid'}, {'parameter_overrides': []}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                validate_binding(plan, dict(binding, **changes))
        for invalid in ({'software_version': '2.6.0'}, {'source_sha256': 'not-a-digest'}, {'put': True}):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validate_binding(plan, dict(binding, database=dict(binding['database'], **invalid)))

    def test_bound_backend_checks_method_references_before_calculation(self):
        plan, binding = self.binding_plan()
        cid, = binding['categories']
        alias = cid.replace('-', '')
        ref = {'@id': cid}
        exchange = dict(internalId=1, flow=ref, isQuantitativeReference=True)
        entities = {
            'ProductSystem': dict(refProcess=ref, targetUnit=ref, targetFlowProperty=ref, refExchange=exchange),
            'Process': dict(exchanges=[exchange]),
            'ImpactMethod': {},
        }
        client = Mock()
        client.call.side_effect = lambda op, p: {**p, **entities[p['@type']]}
        with patch('openlca_adapter.calculate') as calculate:
            for refs in (None, [dict(ref, **{'@type': 'Flow'})], [ref, {'@id': alias}]):
                entities['ImpactMethod']['impactCategories'] = refs
                with self.subTest(refs=refs), self.assertRaisesRegex(IPCError, 'unavailable'):
                    calculate_bound(client, plan, binding, 'hash', {})
            calculate.assert_not_called()
            entities['ImpactMethod']['impactCategories'] = [{'@id': alias}]
            category = {'@id': alias, 'refUnit': binding['categories'][cid]}
            calculate.return_value = dict(impacts=[dict(category=category, amount=3)], total_flows=[],
                                          database={}, software={}, setup={}, result_id='r',
                                          calculated_at_utc='synthetic', warnings=[])
            actual = calculate_bound(client, plan, binding, 'hash', {})
            self.assertEqual(actual['absolute_impacts'], [dict(category_id=cid, unit=category['refUnit'], amount=3)])

    def test_plan_cli_rejects_duplicate_model_and_request_keys(self):
        duplicate_model = json.dumps(self.model).replace(
            '"schema_version": "1.0"', '"schema_version": "0.9", "schema_version": "1.0"', 1
        ).encode("utf-8")
        valid_model = self.template.read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            model = Path(directory) / "model.json"
            request = Path(directory) / "request.json"
            for raw, duplicate_key in ((duplicate_model, "schema_version"), (valid_model, "backend")):
                with self.subTest(duplicate_key=duplicate_key):
                    model.write_bytes(raw)
                    payload = json.dumps(dict(self.request, model_spec_sha256=sha256(raw).hexdigest()))
                    if duplicate_key == "backend":
                        payload = payload.replace('"backend": "openlca"', '"backend": "brightway", "backend": "openlca"')
                    request.write_text(payload, encoding="utf-8")
                    result = subprocess.run(
                        [sys.executable, str(SKILL / "scripts/backend_contract.py"), "plan",
                         "--model", str(model), "--request", str(request)],
                        capture_output=True, text=True,
                    )
                    self.assertEqual(result.returncode, 1)
                    self.assertIn(f"duplicate JSON key {duplicate_key!r}", result.stderr)
                    self.assertEqual(result.stdout, "")

    def test_new_cli_parses_without_running_an_engine(self):
        command = [sys.executable, str(SKILL / 'scripts/backend_contract.py'), 'capabilities']
        output = subprocess.run(command, capture_output=True, check=True)
        self.assertIn(b'supported_for_declared_scope', output.stdout)
        self.assertFalse(output.stderr)

    def test_ipc_write_is_rejected_before_transport(self):
        with self.assertRaisesRegex(ValueError, 'read-only client'):
            Client(1).call('data/put', {})


if __name__ == '__main__':
    unittest.main()
