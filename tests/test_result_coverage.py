from copy import deepcopy
import sys
import unittest
from uuid import UUID
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'piezocatalysis-lca-modeling/scripts'))
from openlca_readonly import IPCError
from result_coverage import analyze, contribution_summary, factors_for_selected, link_review

class CoverageTests(unittest.TestCase):
    def test_explicit_zero_factor_is_not_missing(self):
        zero, missing, positive = (str(UUID(int=i)) for i in (1, 2, 3))
        cat={'impactFactors':[{'flow':{'@id':zero},'value':0.0},{'flow':{'@id':positive},'value':2.0}]}
        rows=factors_for_selected(cat,[zero, missing, positive])
        self.assertEqual([r['status'] for r in rows],['explicit_zero_factor','no_factor_for_flow_uuid','factor_value_present'])
        self.assertEqual(rows[0]['matching_factors'][0]['value'],0.0)
    def test_selected_flow_checks_do_not_choose_a_duplicate_factor(self):
        uid = 'aabbccdd-0000-4000-8000-000000000001'
        factor = {'flow': {'@id': uid}, 'value': 1.6}
        alias = {'flow': {'@id': uid.upper()}, 'value': 8.8}
        row, = factors_for_selected({'impactFactors': [factor, alias]}, [uid])
        self.assertEqual(row['status'], 'multiple_factors_review_required')
        self.assertEqual(row['matching_factors'], [factor, alias])
        with self.assertRaisesRegex(IPCError, 'factor data unavailable'):
            factors_for_selected({'impactFactors': [factor, None]}, [uid])

    def test_inventory_matches_aliases_without_rewriting_or_summing_rows(self):
        fid = 'aabbccdd-0000-4000-8000-000000000001'
        other = str(UUID(int=2))
        system = {'@id': 'system', 'processes': [], 'processLinks': []}
        category = {'@id': 'category', 'impactFactors': [{'flow': {'@id': UUID(fid).hex}, 'value': 0}]}
        rows = [{'enviFlow': {'flow': {'@id': key, 'flowType': 'ELEMENTARY_FLOW'}}, 'amount': amount}
                for key, amount in [(fid.upper(), 10), (fid + ' ', 99), (UUID(fid).hex, 0)]]
        report = {'target': system, 'total_flows': rows,
                  'impacts': [{'category': category, 'amount': 0, 'contributions': []}]}
        original = deepcopy(report)
        for requested in (fid, UUID(fid).hex, fid.upper()):
            with self.subTest(requested=requested):
                result = analyze(report, system, {}, category, [other, requested])
                missing, zero = result['selected_factor_checks']
                self.assertEqual(missing['status'], 'no_factor_for_flow_uuid')
                self.assertEqual(missing['inventory_occurrences'], [])
                self.assertEqual((zero['flow_uuid'], zero['status']), (requested, 'explicit_zero_factor'))
                self.assertEqual(zero['inventory_occurrences'], [rows[0], rows[2]])
                self.assertEqual(result['inventory']['counts_by_flow_type'], {'ELEMENTARY_FLOW': 3})
                self.assertEqual(report, original)
        self.assertEqual(analyze(report, system, {}, category, [])['selected_factor_checks'], [])

    def test_duplicate_selected_flow_aliases_are_rejected(self):
        fid = 'aabbccdd-0000-4000-8000-000000000001'
        for alias in (fid, fid.upper(), UUID(fid).hex):
            with self.subTest(alias=alias), self.assertRaisesRegex(IPCError, 'distinct flow UUID'):
                factors_for_selected({'impactFactors': []}, [fid, alias])

    def test_cancellation_does_not_produce_misleading_percentages(self):
        impact={'amount':0.0,'contributions':[{'amount':2,'techFlow':{'provider':{'@id':'p'}}},{'amount':-2,'techFlow':{'provider':{'@id':'q'}}}]}
        s=contribution_summary(impact);self.assertTrue(s['has_positive_and_negative']);self.assertFalse(s['shares_available'])
        self.assertTrue(all(x['share_percent'] is None for x in s['contributions_by_absolute_amount']))
    def test_true_zero_and_positive_shares(self):
        s=contribution_summary({'amount':0.0,'contributions':[{'amount':0,'techFlow':{}}]})
        self.assertEqual(s['total'],0);self.assertFalse(s['shares_available'])
        s=contribution_summary({'amount':4,'contributions':[{'amount':1,'techFlow':{}},{'amount':3,'techFlow':{}}]})
        self.assertEqual([r['share_percent'] for r in s['contributions_by_absolute_amount']],[75,25])
    def test_unlinked_waste_is_separate_from_elementary_and_reference(self):
        system={'processes':[{'@id':'p'}],'processLinks':[]}
        proc={'exchanges':[{'internalId':1,'isQuantitativeReference':True,'flow':{'flowType':'PRODUCT_FLOW'}},
                           {'internalId':2,'isInput':False,'flow':{'@id':'w','flowType':'WASTE_FLOW'}},
                           {'internalId':3,'flow':{'@id':'e','flowType':'ELEMENTARY_FLOW'}}]}
        rows=link_review(system,{'p':proc})['technical_exchanges'];self.assertEqual(len(rows),1)
        self.assertEqual(rows[0]['status'],'unlinked_candidate');self.assertEqual(rows[0]['flow']['@id'],'w')
    def test_missing_or_noninteger_native_ids_cannot_prove_a_link(self):
        process = {'@id': 'p'}
        flow = {'@id': 'w', 'flowType': 'WASTE_FLOW'}
        other = {**flow, '@id': 'other'}
        for left, right in ((None, None), ('', ''), ('0', '0'), ('0', 0), (0, '0'),
                            (False, 0), (0, False), (0.0, 0), (0, 0.0), (0, 0)):
            with self.subTest(consumer=left, link=right):
                exchange = {'flow': flow}
                link = {'process': process, 'exchange': {}, 'flow': flow}
                if left is not None:
                    exchange['internalId'] = left
                if right is not None:
                    link['exchange']['internalId'] = right
                proc = {'exchanges': [exchange, {'internalId': 2, 'flow': other}]}
                system = {'processes': [process], 'processLinks': [link]}
                first, second = link_review(system, {'p': proc})['technical_exchanges']
                self.assertEqual(second['status'], 'unlinked_candidate')
                if type(left) is int and type(right) is int:
                    self.assertEqual(first['status'], 'linked')
                    self.assertEqual(first['links'], [link])
                else:
                    self.assertEqual(first['status'], 'link_requires_review')
                    self.assertEqual(first['links'], [])

    def test_zero_exchange_id_needs_flow_identity_and_no_ambiguous_link(self):
        process = {'@id': 'p'}
        flow = {'flowType': 'PRODUCT_FLOW'}
        link = {'process': process, 'exchange': {'internalId': 0}, 'flow': flow}
        system = {'processes': [process], 'processLinks': [link]}
        proc = {'exchanges': [{'internalId': 0, 'flow': flow}]}
        for value in (None, '', [], {}):
            with self.subTest(flow=value):
                flow['@id'] = value
                row, = link_review(system, {'p': proc})['technical_exchanges']
                self.assertEqual(row['status'], 'link_requires_review')
        flow['@id'] = 'f'
        system['processLinks'].append(dict(link, exchange={}))
        row, = link_review(system, {'p': proc})['technical_exchanges']
        self.assertEqual(row['status'], 'link_requires_review')
        self.assertEqual(row['links'], [link])

    def test_link_uuid_aliases_preserve_single_match_and_raw_evidence(self):
        pid = 'aabbccdd-0000-4000-8000-000000000001'
        fid = 'aaeeffdd-0000-4000-8000-000000000002'
        flow = {'@id': fid, 'flowType': 'PRODUCT_FLOW'}
        proc = {'exchanges': [{'internalId': 0, 'flow': flow}]}
        link = {'process': {'@id': UUID(pid).hex}, 'exchange': {'internalId': 0},
                'flow': {'@id': fid.upper()}}
        system = {'processes': [{'@id': pid.upper()}], 'processLinks': [link]}
        original = deepcopy((system, proc))
        for key in (pid.upper(), pid, UUID(pid).hex):
            with self.subTest(process_key=key):
                row, = link_review(system, {key: proc})['technical_exchanges']
                self.assertEqual(row['status'], 'linked')
                self.assertEqual(row['links'], [link])
                self.assertEqual((system, proc), original)

    def test_conflicting_process_uuid_aliases_are_not_silently_selected(self):
        pid = str(UUID(int=1))
        system = {'processes': [{'@id': pid}], 'processLinks': []}
        with self.assertRaisesRegex(IPCError, 'ambiguous process'):
            link_review(system, {pid: {'exchanges': []}, UUID(pid).hex: {'exchanges': [{}]}})

    def test_link_uuid_aliases_reveal_competing_and_incomplete_records(self):
        pid = str(UUID(int=1))
        flow = {'@id': str(UUID(int=2)), 'flowType': 'PRODUCT_FLOW'}
        other = {**flow, '@id': str(UUID(int=3))}
        proc = {'exchanges': [{'internalId': 19, 'flow': flow}, {'internalId': 20, 'flow': other}]}
        link = {'process': {'@id': pid}, 'exchange': {'internalId': 19}, 'flow': flow}
        second = dict(link, exchange={'internalId': 20}, flow=other)
        system = {'processes': [link['process']], 'processLinks': [link, second]}
        original = link_review(system, {pid: proc})
        for key, exchange in [(UUID(pid).hex, {'internalId': 19}), (pid, {}), (UUID(pid).hex, {})]:
            with self.subTest(process_key=key, exchange=exchange):
                extra = {'process': {'@id': key}, 'exchange': exchange,
                         'flow': {'@id': UUID(flow['@id']).hex}}
                system['processLinks'].append(extra)
                row, unaffected = link_review(system, {pid: proc})['technical_exchanges']
                self.assertEqual(row['status'], 'link_requires_review')
                self.assertEqual(row['links'], [link, extra] if exchange else [link])
                self.assertEqual(unaffected, original['technical_exchanges'][1])
                system['processLinks'].pop()
                self.assertEqual(link_review(system, {pid: proc}), original)

    def test_legacy_link_identifiers_remain_exact(self):
        flow = {'@id': 'f', 'flowType': 'WASTE_FLOW'}
        proc = {'exchanges': [{'internalId': 1, 'flow': flow}]}
        for pid, fid, expected in [('p', 'f', 'linked'), ('P', 'f', 'unlinked_candidate'),
                                   ('p', 'F', 'link_requires_review'), ('p', 'f ', 'link_requires_review')]:
            with self.subTest(pid=pid, fid=fid):
                link = {'process': {'@id': pid}, 'flow': {'@id': fid}, 'exchange': {'internalId': 1}}
                system = {'processes': [{'@id': 'p'}], 'processLinks': [link]}
                row, = link_review(system, {'p': proc})['technical_exchanges']
                self.assertEqual(row['status'], expected)

    def test_ambiguous_multiple_links_marked_for_review(self):
        link={'process':{'@id':'p'},'exchange':{'internalId':2},'flow':{'@id':'w'}}
        system={'processes':[{'@id':'p'}],'processLinks':[link,link]}
        proc={'exchanges':[{'internalId':2,'flow':{'@id':'w','flowType':'WASTE_FLOW'}}]}
        self.assertEqual(link_review(system,{'p':proc})['technical_exchanges'][0]['status'],'link_requires_review')

if __name__=='__main__':unittest.main()
