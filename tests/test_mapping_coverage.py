"""Independent synthetic reference exchange and characterization coverage cases."""
import copy
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import sys
from tempfile import TemporaryDirectory
import unittest
from pathlib import Path
from unittest.mock import Mock, patch
SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
REQUEST = SKILL / 'assets/examples/synthetic-coverage/request.json'
sys.path.insert(0, str(SKILL / 'scripts'))
from mapping_coverage import audit, factors_by_flow, main, review_process, review_method, review_link
from openlca_ipc import IPCError


class MappingCoverageTests(unittest.TestCase):
    def setUp(self):
        self.process = {'@id':'p', 'name':'electricity', 'version':'1', 'location':{'name':'CN'}, 'processType':'LCI_RESULT',
            'exchanges':[{'isQuantitativeReference':True,'isInput':False,'flow':{'@id':'f','name':'electricity','flowType':'PRODUCT_FLOW'},
                          'flowProperty':{'@id':'prop'},'unit':{'@id':'u','name':'kWh'}}]}
        self.request = {'name':'electricity','process_version':'1','geography':'CN','reference_flow_uuid':'f','reference_product':'electricity',
                        'flow_property_uuid':'prop','unit_uuid':'u','reference_is_input':False,'foreground_unit':'MJ','conversion_factor':1/3.6}
        self.cid = 'ab123456-89ab-4cde-8fab-0123456789ab'
        self.other_cid = 'cd123456-89ab-4cde-8fab-0123456789ab'
        self.method = {'@id':'m','name':'method','version':'2','impactCategories':[{'@id':self.cid}]}
        self.flow_id = 'a1234567-89ab-4cde-8fab-0123456789ab'
        self.category = {'@id':self.cid,'name':'climate','version':'1','impactFactors':[{'flow':{'@id':self.flow_id},'unit':{'@id':'kg'},'flowProperty':{'@id':'mass'},'value':1.0}]}
        self.mreq = {'method_name':'method','method_version':'2','categories':[{'category_uuid':self.cid,'category_name':'climate','category_version':'1',
            'flows':[{'flow_uuid':self.flow_id,'unit_uuid':'kg','flow_property_uuid':'mass'}, {'flow_uuid':'b1234567-89ab-4cde-8fab-0123456789ab','unit_uuid':'kg','flow_property_uuid':'mass'}]}]}

    def test_cli_rejects_duplicate_process_and_category_fields_before_ipc(self):
        request = {'process': {'process_uuid': 'selected'},
                   'method': {'categories': [{'category_uuid': 'selected'}]}}
        original = json.dumps(request).encode('utf-8')
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'mapping.json'
            args = ['mapping_coverage.py', '--request', str(path), '--port', '1']
            for field in ('process_uuid', 'category_uuid'):
                with self.subTest(field=field):
                    key = f'"{field}":'.encode('ascii')
                    path.write_bytes(original.replace(key, key + b' "conflicting", ' + key, 1))
                    errors, output = StringIO(), StringIO()
                    with patch.object(sys, 'argv', args), patch('mapping_coverage.Client') as client, \
                         patch('mapping_coverage.audit', return_value={}), \
                         redirect_stderr(errors), redirect_stdout(output):
                        status = main()
                    self.assertEqual(status, 1)
                    self.assertIn(f"duplicate JSON key '{field}'", errors.getvalue())
                    self.assertEqual(output.getvalue(), '')
                    client.assert_not_called()

    def test_cli_rejects_utf16_and_utf32_before_starting_ipc(self):
        request = REQUEST.read_text(encoding='utf-8')
        with TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / 'mapping.json'
            args = ['mapping_coverage.py', '--request', str(path), '--start-local',
                    '--workspace', str(root), '--database', 'synthetic']
            for encoding in ('utf-16', 'utf-32'):
                with self.subTest(encoding=encoding):
                    path.write_bytes(request.encode(encoding))
                    errors, output = StringIO(), StringIO()
                    with patch.object(sys, 'argv', args), \
                         patch('openlca_local_launch.launch') as launch, \
                         patch('mapping_coverage.Client') as client, \
                         redirect_stdout(output), redirect_stderr(errors):
                        status = main()
                    launch.assert_not_called()
                    client.assert_not_called()
                    self.assertEqual(status, 1)
                    self.assertIn('utf-8', errors.getvalue())
                    self.assertEqual(output.getvalue(), '')

    def coverage_entities(self, request):
        process, method, link = (request[key] for key in ('process', 'method', 'link'))
        category = method['categories'][0]
        factor = category['flows'][0]
        entities = {
            ('Process', process['process_uuid']): {
                'name': process['name'], 'version': process['process_version'],
                'location': {'name': process['geography']},
                'exchanges': [{
                    'isQuantitativeReference': True, 'isInput': process['reference_is_input'],
                    'flow': {'@id': process['reference_flow_uuid'], 'name': process['reference_product']},
                    'flowProperty': {'@id': process['flow_property_uuid']},
                    'unit': {'@id': process['unit_uuid'], 'name': 'kWh'},
                }],
            },
            ('ImpactMethod', method['method_uuid']): {
                'name': method['method_name'], 'version': method['method_version'],
                'impactCategories': [{'@id': category['category_uuid']}],
            },
            ('ImpactCategory', category['category_uuid']): {
                'name': category['category_name'], 'version': category['category_version'],
                'impactFactors': [{
                    'flow': {'@id': factor['flow_uuid']}, 'flowProperty': {'@id': factor['flow_property_uuid']},
                    'unit': {'@id': factor['unit_uuid']}, 'value': 1.6,
                }],
            },
            ('ProductSystem', link['system_uuid']): {'processLinks': [{
                'process': {'@id': link['consumer_uuid']}, 'provider': {'@id': process['process_uuid']},
                'flow': {'@id': link['flow_uuid']}, 'exchange': {'internalId': link['exchange_internal_id']},
            }]},
            ('Process', link['consumer_uuid']): {'exchanges': [{
                'internalId': link['exchange_internal_id'], 'flow': {'@id': link['flow_uuid']},
                'isInput': link['is_input'],
            }]},
        }
        return entities

    def entity_responder(self, entities):
        def respond(operation, params):
            self.assertEqual(operation, 'data/get')
            kind, uid = params['@type'], params['@id']
            if (kind, uid) in entities:
                return {'@type': kind, '@id': uid, **entities[kind, uid]}
        return respond

    def test_audit_distinguishes_unavailable_category_membership_from_empty_list(self):
        request = json.loads(REQUEST.read_bytes())
        key = ('ImpactMethod', request['method']['method_uuid'])
        category_id = request['method']['categories'][0]['category_uuid']
        for members, expected in (
            (None, 'category_membership_unavailable'),
            ({}, 'category_membership_unavailable'),
            ([{'@id': []}], 'category_membership_unavailable'),
            ([{'@id': category_id}, None], 'category_membership_unavailable'),
            ([{'@id': category_id}, {'@id': category_id.replace('-', '')}], 'category_membership_unavailable'),
            ([], 'category_not_in_method'),
        ):
            with self.subTest(members=members):
                entities = self.coverage_entities(request)
                entities[key]['impactCategories'] = members
                client = Mock()
                client.call.side_effect = self.entity_responder(entities)
                report = audit(client, request)
                self.assertEqual(report['method']['categories'][0], {
                    'category_uuid': category_id, 'status': expected, 'flows': [],
                })
                if expected == 'category_membership_unavailable':
                    self.assertEqual(report['method']['status'], 'needs_review')
                    self.assertIn(expected, report['method']['issues'])
                self.assertEqual(report['link']['status'], 'linked_to_selected_provider')
                self.assertFalse(any(call.args[1]['@type'] == 'ImpactCategory'
                                     for call in client.call.call_args_list))

    def test_equivalent_category_ids_keep_request_and_read_detail_once(self):
        request = json.loads(REQUEST.read_bytes())
        query = request['method']['categories'][0]
        query['category_uuid'] = self.cid
        entities = self.coverage_entities(request)
        method = entities['ImpactMethod', request['method']['method_uuid']]
        compact = self.cid.replace('-', '')
        request['method']['categories'].append(dict(query, category_uuid=compact))
        original = copy.deepcopy(request)
        for member in (self.cid.upper(), compact):
            with self.subTest(member=member):
                method['impactCategories'] = [{'@type': 'ImpactCategory', '@id': member}]
                client = Mock()
                client.call.side_effect = self.entity_responder(entities)
                with patch('mapping_coverage.factors_by_flow', wraps=factors_by_flow) as index:
                    report = audit(client, request)
                self.assertEqual(index.call_count, 1)
                rows = report['method']['categories']
                self.assertEqual([r['category_uuid'] for r in rows], [self.cid, compact])
                self.assertEqual([r['flows'][0]['factor_value'] for r in rows], [1.6, 1.6])
                reads = [c.args[1]['@id'] for c in client.call.call_args_list
                         if c.args[1]['@type'] == 'ImpactCategory']
                self.assertEqual(reads, [self.cid])
                self.assertEqual(request, original)

    def test_invalid_category_references_prevent_false_membership(self):
        request = json.loads(REQUEST.read_bytes())
        cid = request['method']['categories'][0]['category_uuid']
        entities = self.coverage_entities(request)
        method = entities['ImpactMethod', request['method']['method_uuid']]
        for bad in ({'@id': 'not-a-uuid'}, {'@id': cid + ' '}, {'@id': ' ' + cid},
                    {'@id': cid, '@type': 'Flow'}):
            for refs in ([bad], [{'@id': cid}, bad], [bad, {'@id': cid}]):
                with self.subTest(refs=refs):
                    method['impactCategories'] = refs
                    client = Mock()
                    client.call.side_effect = self.entity_responder(entities)
                    report = audit(client, request)
                    self.assertEqual(report['method']['status'], 'needs_review')
                    self.assertEqual(report['method']['categories'][0], {
                        'category_uuid': cid, 'status': 'category_membership_unavailable', 'flows': [],
                    })
                    self.assertEqual(report['link']['status'], 'linked_to_selected_provider')
                    self.assertFalse(any(c.args[1]['@type'] == 'ImpactCategory'
                                         for c in client.call.call_args_list))

    def test_direct_category_review_normalizes_lookup_without_changing_output(self):
        request = copy.deepcopy(self.mreq)
        compact = self.cid.replace('-', '')
        request['categories'][0]['category_uuid'] = compact
        result = review_method(request, self.method, {self.cid.upper(): self.category})
        row, = result['categories']
        self.assertEqual(row['category_uuid'], compact)
        self.assertEqual(row['flows'][0]['factor_value'], 1.0)

    def test_conflicting_category_aliases_cannot_overwrite_factor_data(self):
        conflicting = copy.deepcopy(self.category)
        conflicting['impactFactors'][0]['value'] = 0.0
        with self.assertRaisesRegex(IPCError, 'conflicting details'):
            review_method(self.mreq, self.method, {self.cid: self.category, self.cid.upper(): conflicting})

    def test_cli_reports_match_for_utf8_and_utf8_bom(self):
        raw = REQUEST.read_bytes()
        respond = self.entity_responder(self.coverage_entities(json.loads(raw)))
        reports = []
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'mapping.json'
            args = ['mapping_coverage.py', '--request', str(path), '--port', '1']
            for content in (raw, b'\xef\xbb\xbf' + raw):
                path.write_bytes(content)
                output, errors = StringIO(), StringIO()
                with patch.object(sys, 'argv', args), \
                     patch('mapping_coverage.Client.call', side_effect=respond), \
                     redirect_stdout(output), redirect_stderr(errors):
                    self.assertEqual(main(), 0, errors.getvalue())
                reports.append(output.getvalue().encode('utf-8'))
        self.assertEqual(reports[0], reports[1])
        report = json.loads(reports[0])
        self.assertEqual(report['link']['status'], 'linked_to_selected_provider')
        flow = report['method']['categories'][0]['flows'][0]
        self.assertEqual((flow['status'], flow['factor_value']), ('factor_present', 1.6))

    def test_conversion_and_metadata_with_no_inferred_provider(self):
        r=review_process(self.request,self.process)
        self.assertEqual(r['issues'],[])
        self.assertAlmostEqual(r['conversion_factor_calculated'],1/3.6)
        self.assertEqual(r['provider_link_status'],'not_checked')
        self.assertEqual(r['status'],'metadata_matches_review_required')

    def test_wrong_geography_reference_version_and_factor(self):
        q=dict(self.request,geography='GLO',reference_flow_uuid='old',process_version='0',conversion_factor=3.6)
        issues=review_process(q,self.process)['issues']
        self.assertTrue({'geography_mismatch','reference_flow_uuid_mismatch','process_version_mismatch','conversion_factor_mismatch'} <= set(issues))
        self.assertEqual(review_process(q,None)['status'],'process_not_found')

    def test_reference_exchange_rejects_non_boolean_direction(self):
        exchange = self.process['exchanges'][0]
        for value in (0, 1, 0.0, 1.0, 'false', 'true'):
            with self.subTest(value=value):
                exchange['isInput'] = value
                request = dict(self.request, reference_is_input=bool(value))
                self.assertEqual(review_process(request, self.process)['status'], 'reference_exchange_invalid')

    def test_declared_direction_requires_boolean_even_when_equal(self):
        for direction in (False, True):
            self.process['exchanges'][0]['isInput'] = direction
            for value in (int(direction), float(direction), None, ''):
                with self.subTest(direction=direction, value=value):
                    request = dict(self.request, reference_is_input=value)
                    result = review_process(request, self.process)
                    self.assertEqual(result['status'], 'needs_review')
                    self.assertIn('reference_is_input_unverified', result['issues'])
            valid = dict(self.request, reference_is_input=direction)
            self.assertEqual(review_process(valid, self.process)['status'], 'metadata_matches_review_required')

    def test_absent_and_null_reference_directions_still_require_review(self):
        exchange = self.process['exchanges'][0]
        del exchange['isInput']
        for ref in (exchange, dict(exchange, isInput=None)):
            result = review_process(self.request, dict(self.process, exchanges=[ref]))
            self.assertEqual(result['status'], 'needs_review')
            self.assertIn('reference_is_input_mismatch', result['issues'])

    def test_waste_reference_direction_and_missing_reference(self):
        p=copy.deepcopy(self.process); p['exchanges'][0]['isInput']=True; p['exchanges'][0]['flow']['flowType']='WASTE_FLOW'
        self.assertIn('reference_is_input_mismatch', review_process(self.request,p)['issues'])
        p['exchanges']=[]
        self.assertEqual(review_process(self.request,p)['status'],'reference_exchange_invalid')

    def test_factor_presence_missing_factor_and_unit_mismatch(self):
        r=review_method(self.mreq,self.method,{self.cid:self.category})
        self.assertEqual([f['status'] for f in r['categories'][0]['flows']],['factor_present','no_characterization_factor'])
        self.assertEqual(r['categories'][0]['flows'][0]['factor_value'],1.0)
        q=copy.deepcopy(self.mreq); q['categories'][0]['flows'][0]['unit_uuid']='wrong'
        self.assertEqual(review_method(q,self.method,{self.cid:self.category})['categories'][0]['flows'][0]['status'],'factor_unit_or_property_unverified')

    def test_method_version_and_category_membership(self):
        q=copy.deepcopy(self.mreq); q['method_version']='old'; q['categories'][0]['category_uuid']=self.other_cid
        r=review_method(q,self.method,{})
        self.assertIn('method_version_mismatch',r['issues'])
        self.assertEqual(r['categories'][0]['status'],'category_not_in_method')

    def test_malformed_factor_binding_isolates_its_category(self):
        request = copy.deepcopy(self.mreq)
        request['categories'].append({**request['categories'][0], 'category_uuid': self.other_cid})
        method = {**self.method, 'impactCategories': [{'@id': self.cid}, {'@id': self.other_cid}]}
        for bad_factor in (None, 'bad', {'flow': None}, {'flow': {'@id': []}}, {'flow': {'@id': ''}}):
            with self.subTest(factor=bad_factor):
                malformed = {**self.category, 'impactFactors': [*self.category['impactFactors'], bad_factor]}
                rows = review_method(request, method, {self.cid: malformed, self.other_cid: self.category})['categories']
                self.assertEqual(rows[0], {'category_uuid': self.cid, 'status': 'factor_data_unavailable', 'flows': []})
                self.assertEqual(rows[1]['flows'][0]['factor_value'], 1.0)

    def test_invalid_factor_uuid_blocks_only_its_category(self):
        request = copy.deepcopy(self.mreq)
        request['categories'].append(dict(request['categories'][0], category_uuid=self.other_cid))
        method = dict(self.method, impactCategories=[{'@id': self.cid}, {'@id': self.other_cid}])
        original = self.category['impactFactors'][0]
        for bad in ('bad', self.flow_id + ' ', ' ' + self.flow_id):
            extra = dict(original, flow={'@id': bad}, value=8.8)
            for factors in ([extra], [original, extra], [extra, original]):
                with self.subTest(bad=bad, factors=factors):
                    categories = {self.cid: dict(self.category, impactFactors=factors), self.other_cid: self.category}
                    first, second = review_method(request, method, categories)['categories']
                    self.assertEqual(first, {'category_uuid': self.cid, 'status': 'factor_data_unavailable', 'flows': []})
                    self.assertEqual(second['flows'][0]['factor_value'], 1.0)

    def test_equivalent_flow_uuids_match_and_detect_duplicate_factors(self):
        original = self.category['impactFactors'][0]
        for alias in (self.flow_id.upper(), self.flow_id.replace('-', '')):
            extra = dict(original, flow={'@id': alias}, value=8.8)
            for requested in (alias, self.flow_id):
                self.mreq['categories'][0]['flows'][0]['flow_uuid'] = requested
                for factors in ([original], [extra], [original, extra], [extra, original]):
                    with self.subTest(requested=requested, factors=factors):
                        category = dict(self.category, impactFactors=factors)
                        report = review_method(self.mreq, self.method, {self.cid: category})
                        row = report['categories'][0]['flows'][0]
                        self.assertEqual(row['flow_uuid'], requested)
                        self.assertEqual(row['matching_factor_count'], len(factors))
                        if len(factors) == 1:
                            self.assertEqual(row['status'], 'factor_present')
                            self.assertEqual(row['factor_value'], factors[0]['value'])
                        else:
                            self.assertEqual(row['status'], 'multiple_factors_review_required')
                            self.assertIsNone(row['factor_value'])

    def test_zero_factor_is_present_not_missing(self):
        self.category['impactFactors'][0]['value']=0
        f=review_method(self.mreq,self.method,{self.cid:self.category})['categories'][0]['flows'][0]
        self.assertEqual((f['status'],f['factor_value']),('factor_present',0))

    def test_missing_factor_unit_and_property_are_not_verified_by_matching_nulls(self):
        self.category['impactFactors'][0].pop('unit'); self.category['impactFactors'][0].pop('flowProperty')
        q=copy.deepcopy(self.mreq);q['categories'][0]['flows'][0].pop('unit_uuid');q['categories'][0]['flows'][0].pop('flow_property_uuid')
        f=review_method(q,self.method,{self.cid:self.category})['categories'][0]['flows'][0]
        self.assertEqual(f['status'],'factor_unit_or_property_unverified')

    def test_formula_and_missing_factor_values_require_review(self):
        factor=self.category['impactFactors'][0];factor.pop('value')
        f=review_method(self.mreq,self.method,{self.cid:self.category})['categories'][0]['flows'][0]
        self.assertEqual(f['status'],'factor_value_unavailable')
        factor['formula']='x*2';factor['value']=1.0
        f=review_method(self.mreq,self.method,{self.cid:self.category})['categories'][0]['flows'][0]
        self.assertEqual(f['status'],'factor_formula_requires_evaluation')

    def provider_fixture(self):
        request = json.loads(REQUEST.read_bytes())
        entities = self.coverage_entities(request)
        link = request['link']
        consumer = entities['Process', link['consumer_uuid']]
        consumer['@id'] = link['consumer_uuid']
        record, = entities['ProductSystem', link['system_uuid']]['processLinks']
        return link, consumer, record

    def test_link_uuid_aliases_cannot_hide_competing_providers(self):
        request, consumer, link = self.provider_fixture()
        provider = link['provider']['@id']
        for spelling in (consumer['@id'].upper(), consumer['@id'].replace('-', '')):
            alias = copy.deepcopy(link)
            alias['process']['@id'] = spelling
            alias['provider']['@id'] = provider.replace('-', '')
            alias['flow']['@id'] = request['flow_uuid'].replace('-', '')
            with self.subTest(spelling=spelling):
                self.assertEqual(review_link(request, {'processLinks': [alias]}, consumer, provider)['status'],
                                 'linked_to_selected_provider')
                for extra, count in ((alias, 2), (dict(alias, provider={'@id': self.other_cid}), 1)):
                    report = review_link(request, {'processLinks': [link, extra]}, consumer, provider)
                    self.assertEqual(report, {'status': 'different_or_multiple_provider_links',
                                              'matching_links': count, 'all_links_for_exchange': 2})

    def test_audit_matches_link_request_aliases_without_changing_inputs(self):
        request = json.loads(REQUEST.read_bytes())
        entities = self.coverage_entities(request)
        client = Mock()
        client.call.side_effect = self.entity_responder(entities)
        expected = audit(client, request)
        request['process']['process_uuid'] = request['process']['process_uuid'].replace('-', '')
        for key in ('consumer_uuid', 'system_uuid', 'flow_uuid'):
            request['link'][key] = request['link'][key].replace('-', '').upper()
        original = copy.deepcopy(request)
        self.assertEqual(audit(client, request), expected)
        self.assertEqual(request, original)

    def test_invalid_link_identity_or_type_prevents_confirmation(self):
        request, consumer, link = self.provider_fixture()
        for field in ('process', 'provider', 'flow', 'exchange'):
            changes = [{'@type': 'Unit'}]
            if field != 'exchange':
                changes.append({'@id': 'invalid'})
            for change in changes:
                with self.subTest(field=field, change=change):
                    bad = copy.deepcopy(link)
                    bad[field].update(change)
                    result = review_link(request, {'processLinks': [bad]}, consumer, link['provider']['@id'])
                    self.assertEqual(result, {'status': 'link_data_unavailable'})

    def test_consumer_exchange_ids_require_exact_integers(self):
        request, consumer, link = self.provider_fixture()
        for bad in (True, 1.0):
            with self.subTest(value=bad):
                link['exchange']['internalId'] = request['exchange_internal_id'] = 1
                consumer['exchanges'][0]['internalId'] = bad
                result = review_link(request, {'processLinks': [link]}, consumer, link['provider']['@id'])
                self.assertEqual(result, {'status': 'consumer_exchange_invalid'})

    def test_invalid_provider_reference_cannot_confirm_a_physical_link(self):
        request = json.loads(REQUEST.read_bytes())
        provider = ('Process', request['process']['process_uuid'])
        entities = self.coverage_entities(request)
        client = Mock()
        client.call.side_effect = self.entity_responder(entities)
        ref = entities[provider]['exchanges'][0]
        for exchanges in ([dict(ref, isInput=0)], [ref, None], [ref, ref], []):
            with self.subTest(exchanges=exchanges):
                entities[provider]['exchanges'] = exchanges
                report = audit(client, request)
                self.assertEqual(report['process']['status'], 'reference_exchange_invalid')
                self.assertEqual(report['link']['matching_links'], 1)
                self.assertEqual(report['link']['status'], 'provider_reference_invalid')
                self.assertEqual(report['process']['provider_link_status'], report['link']['status'])

    def test_missing_provider_cannot_confirm_a_physical_link(self):
        request = json.loads(REQUEST.read_bytes())
        entities = self.coverage_entities(request)
        del entities['Process', request['process']['process_uuid']]
        client = Mock()
        client.call.side_effect = self.entity_responder(entities)
        report = audit(client, request)
        self.assertEqual(report['process']['status'], 'process_not_found')
        self.assertEqual(report['link']['status'], 'provider_not_found')
        self.assertEqual(report['process']['provider_link_status'], 'provider_not_found')

    def test_malformed_consumer_list_is_distinct_from_absent_or_duplicate_exchange(self):
        request, consumer, link = self.provider_fixture()
        exchange = consumer['exchanges'][0]
        cases = {
            'consumer_exchange_invalid': (None, {}, [None], [exchange, None], [None, exchange]),
            'consumer_exchange_not_unique': ([], [exchange, exchange]),
        }
        for expected, variants in cases.items():
            for items in variants:
                with self.subTest(items=items):
                    consumer['exchanges'] = items
                    result = review_link(request, {'processLinks': [link]}, consumer, link['provider']['@id'])
                    self.assertEqual(result['status'], expected)

    def test_consumer_direction_number_cannot_prove_provider_link(self):
        request, consumer, link = self.provider_fixture()
        for value in (0, 1, 0.0, 1.0):
            with self.subTest(value=value):
                consumer['exchanges'][0]['isInput'] = value
                request['is_input'] = bool(value)
                result = review_link(request, {'processLinks': [link]}, consumer, link['provider']['@id'])
                self.assertEqual(result['status'], 'consumer_exchange_mismatch')

    def test_competing_links_prevent_confirmation_even_with_one_match(self):
        request, consumer, link = self.provider_fixture()
        competing = dict(link, provider={'@id': self.other_cid})
        unrelated = dict(link, exchange={'internalId': 3})
        for extra, count in ((competing, 1), (link, 2)):
            with self.subTest(matches=count):
                system = {'processLinks': [link, unrelated, extra]}
                result = review_link(request, system, consumer, link['provider']['@id'])
                self.assertEqual(result, {'status': 'different_or_multiple_provider_links',
                                          'matching_links': count, 'all_links_for_exchange': 2})

    def test_malformed_link_records_cannot_confirm_or_rule_out_a_provider(self):
        request, consumer, link = self.provider_fixture()
        for malformed in (None, {**link, 'process': {}}, {**link, 'exchange': '2'},
                          {**link, 'exchange': {'internalId': 2.0}},
                          {**link, 'exchange': {'internalId': True}}, {**link, 'provider': []},
                          {**link, 'flow': None}):
            with self.subTest(link=malformed):
                result = review_link(request, {'processLinks': [link, malformed]}, consumer, link['provider']['@id'])
                self.assertEqual(result, {'status': 'link_data_unavailable'})

    def test_provider_link_is_checked_for_specific_consumer_exchange(self):
        req, consumer, link = self.provider_fixture()
        self.assertEqual(review_link(req,{'processLinks':[link]},consumer,link['provider']['@id'])['status'],'linked_to_selected_provider')
        self.assertEqual(review_link(req,{'processLinks':[]},consumer,link['provider']['@id'])['status'],'not_linked')
        self.assertEqual(review_link(req,{'processLinks':[link]},consumer,self.other_cid)['status'],'different_or_multiple_provider_links')
        self.assertEqual(review_link(dict(req,is_input=False),{'processLinks':[link]},consumer,link['provider']['@id'])['status'],'consumer_exchange_mismatch')

if __name__ == '__main__': unittest.main()
