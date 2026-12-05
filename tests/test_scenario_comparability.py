import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts'
sys.path.insert(0, str(SCRIPTS))
from scenario_comparability import assess, FIELDS

class ComparabilityTests(unittest.TestCase):
    def make_case(self):
        result={k:'same' for k in FIELDS};result['lcia_method_uuid']='11111111-1111-4111-8111-111111111111';return result
    def test_matching_declarations(self):
        a=self.make_case(); b=copy.deepcopy(a);a['id']='baseline';b['id']='alternative'
        result = assess({'cases': [a, b]})
        self.assertEqual(result['status'], 'declared_contexts_match')
        self.assertEqual(result['checked_fields'], list(FIELDS))

    def test_declared_functional_unit_types_must_match(self):
        a = dict(self.make_case(), id='one', functional_unit='1 kg of declared service',
                 functional_unit_type='catalyst_production')
        b = dict(a, id='two', functional_unit_type='apparent_pollutant_removal')
        result = assess({'cases': [a, b]})
        self.assertFalse(result['ranking_permitted_by_context_check'])
        self.assertEqual(result['issues'], [{
            'field': 'functional_unit_type', 'status': 'mismatch',
            'values_by_case': {'one': 'catalyst_production', 'two': 'apparent_pollutant_removal'},
        }])

        b['functional_unit_type'] = a['functional_unit_type']
        result = assess({'cases': [a, b]})
        self.assertTrue(result['ranking_permitted_by_context_check'])
        self.assertIn('functional_unit_type', result['checked_fields'])

    def test_partially_declared_functional_unit_types_block_ranking(self):
        a = dict(self.make_case(), id='one', functional_unit_type='catalyst_production')
        b = dict(self.make_case(), id='two')
        result = assess({'cases': [a, b]})
        self.assertFalse(result['ranking_permitted_by_context_check'])
        self.assertEqual(result['issues'], [
            {'case': 'two', 'field': 'functional_unit_type', 'status': 'missing_or_placeholder'},
        ])

    def test_conflicting_pollutants_block_treatment_comparison(self):
        for service in ('apparent_pollutant_removal', 'treatment_service'):
            with self.subTest(service=service):
                a = dict(self.make_case(), id='A', functional_unit_type=service,
                         pollutant='tetracycline')
                b = dict(a, id='B', pollutant='methylene blue')
                result = assess({'cases': [a, b]})
                self.assertEqual(result['status'], 'not_comparable')
                self.assertFalse(result['ranking_permitted_by_context_check'])
                self.assertIn('pollutant', result['checked_fields'])
                self.assertEqual(result['issues'], [{
                    'field': 'pollutant', 'status': 'mismatch',
                    'values_by_case': {'A': 'tetracycline', 'B': 'methylene blue'},
                }])

    def test_declaring_a_pollutant_requires_one_from_every_treatment_case(self):
        a = dict(self.make_case(), id='A', functional_unit_type='apparent_pollutant_removal',
                 pollutant='tetracycline')
        for fields in ({}, {'pollutant': None}, {'pollutant': ' '}, {'pollutant': 'Replace-me'}):
            with self.subTest(fields=fields):
                b = dict(self.make_case(), id='B', functional_unit_type=a['functional_unit_type'],
                         **fields)
                result = assess({'cases': [b, a]})
                self.assertFalse(result['ranking_permitted_by_context_check'])
                self.assertEqual(result['issues'], [
                    {'case': 'B', 'field': 'pollutant', 'status': 'missing_or_placeholder'},
                ])

    def test_matching_pollutant_does_not_bypass_other_context_checks(self):
        a = dict(self.make_case(), id='A', functional_unit_type='apparent_pollutant_removal',
                 pollutant='tetracycline')
        b = dict(a, id='B', pollutant=' tetracycline ')
        result = assess({'cases': [a, b]})
        self.assertEqual(result['status'], 'declared_contexts_match')
        self.assertIn('pollutant', result['checked_fields'])
        self.assertIn('Declarations are user supplied', result['note'])

        b['database_version'] = 'different'
        result = assess({'cases': [a, b]})
        self.assertEqual(result['status'], 'not_comparable')
        self.assertEqual({issue['field'] for issue in result['issues']}, {'database_version'})

    def test_treatment_cli_exit_codes_and_legacy_pollutant_note(self):
        a = dict(self.make_case(), id='A', functional_unit_type='apparent_pollutant_removal')
        b = dict(a, id='B')
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / 'contexts.json'
            for left, right, code in ((a, b, 0),
                                      (dict(a, pollutant='tetracycline'),
                                       dict(b, pollutant='methylene blue'), 2)):
                with self.subTest(exit_code=code):
                    data = {'cases': [left, right]}
                    path.write_text(json.dumps(data), encoding='utf-8')
                    process = subprocess.run(
                        [sys.executable, '-B', str(SCRIPTS / 'scenario_comparability.py'), str(path)],
                        capture_output=True,
                    )
                    self.assertEqual(process.returncode, code, process.stderr)
                    result = json.loads(process.stdout)
                    if code == 0:
                        shared = assess(data)
                        self.assertNotIn('pollutant', shared['checked_fields'])
                        self.assertIn('Pollutant identity was not checked', result.pop('note'))
                        self.assertEqual(result, {k: v for k, v in shared.items() if k != 'note'})
                    else:
                        self.assertEqual(result['issues'][0]['field'], 'pollutant')

    def test_product_and_preparation_do_not_use_pollutant_declarations(self):
        a = dict(self.make_case(), id='A', pollutant='tetracycline')
        b = dict(a, id='B', pollutant='methylene blue')
        for service in ('catalyst_production', 'h2o2_product'):
            with self.subTest(service=service):
                fields = {'product_basis': 'net_accumulated'} if service == 'h2o2_product' else {}
                result = assess({'cases': [dict(case, functional_unit_type=service, **fields)
                                           for case in (a, b)]})
                self.assertEqual(result['status'], 'declared_contexts_match')
                self.assertNotIn('pollutant', result['checked_fields'])

    def test_boundary_method_and_fu_mismatch_block_ranking(self):
        a=self.make_case();b=copy.deepcopy(a);a['id']='one';b.update(id='two',functional_unit='different',system_boundary='different',lcia_method_uuid='22222222-2222-4222-8222-222222222222')
        r=assess({'cases':[a,b]});self.assertFalse(r['ranking_permitted_by_context_check'])
        self.assertEqual({x['field'] for x in r['issues']},{'functional_unit','system_boundary','lcia_method_uuid'})
    def test_missing_or_placeholder_is_not_a_match(self):
        a=self.make_case();b=copy.deepcopy(a);a['id']='one';b.update(id='two',geography='replace-me',database_version='')
        r=assess({'cases':[a,b]});self.assertFalse(r['ranking_permitted_by_context_check']);self.assertEqual(len(r['issues']),2)
    def test_h2o2_product_basis_mismatch_and_missing_are_blocked(self):
        a=self.make_case();b=copy.deepcopy(a);a.update(id='one',product_basis='net_accumulated');b.update(id='two',product_basis='recovered_product')
        self.assertFalse(assess({'cases':[a,b]})['ranking_permitted_by_context_check'])
        b.pop('product_basis');self.assertFalse(assess({'cases':[a,b]})['ranking_permitted_by_context_check'])

    def test_duplicate_ids_rejected(self):
        a=self.make_case();a['id']='same'
        with self.assertRaisesRegex(ValueError,'case IDs'):assess({'cases':[a,dict(a)]})
    def test_invalid_method_identifier_does_not_pass(self):
        a=self.make_case();b=copy.deepcopy(a);a['id']='one';b['id']='two';a['lcia_method_uuid']=b['lcia_method_uuid']='not-a-uuid'
        self.assertFalse(assess({'cases':[a,b]})['ranking_permitted_by_context_check'])

if __name__ == '__main__':unittest.main()
