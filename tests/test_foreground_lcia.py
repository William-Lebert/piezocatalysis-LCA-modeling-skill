from copy import deepcopy
from pathlib import Path
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1]/'piezocatalysis-lca-modeling/scripts'
sys.path.insert(0, str(SCRIPTS))
from foreground_lcia import BINDING, sample_amounts, summarize, validate_request, verify_result
from foreground_uncertainty import REPORT_SCHEMA
from openlca_readonly import IPCError


def uuid(index):
    return f'00000000-0000-4000-a000-{index:012d}'


def fixture():
    binding = {'schema_version':BINDING, 'system_id':uuid(1), 'process_id':uuid(2),
               'method_id':uuid(3), 'unit_id':uuid(4), 'flow_property_id':uuid(5),
               'service':'apparent_pollutant_removal','functional_unit':{'value':100,'unit':'mg'},
               'categories':{uuid(6):'impact units'},
               'activities':{'power':{'flow_id':uuid(7),'parameter':'kwh','direction':'input','unit':'kWh'}}}
    sample = {'sample_id':1, 'status':'valid','paired_row':1,'parameter_values':{},
              'foreground':{'service':binding['service'],'functional_unit':dict(binding['functional_unit']),
                            'functional_unit_flows':[{'activity_id':'power','included':True,
                                                      'direction':'input','amount':2,'unit':'kWh'}]}}
    return binding,sample


def ledger(sample):
    return {'schema_version':REPORT_SCHEMA,'seed':37,'attempted_samples':1,
            'valid_samples':int(sample['status']=='valid'),'invalid_samples':int(sample['status']=='invalid'),
            'samples':[sample]}


def response(amount=2):
    return {'result_id':'actual-result','impacts':[{'category':{'@id':uuid(6),'refUnit':'impact units'},'amount':3}],
            'total_flows':[{'enviFlow':{'flow':{'@id':uuid(7)}},'amount':amount}]}


class ForegroundLciaTests(unittest.TestCase):
    def test_ledger_checks_sample_count_id_and_original_reason(self):
        binding,sample=fixture()
        self.assertEqual(validate_request(ledger(sample),binding),[sample])
        for bad in (dict(sample,sample_id=2),dict(sample,sample_id=True),
                    dict(sample,status='invalid',reason='')):
            with self.subTest(sample=bad), self.assertRaises(ValueError):
                validate_request(ledger(bad),binding)
        with self.assertRaisesRegex(ValueError,'unique'):
            other=deepcopy(binding)
            other['activities']['duplicate']=other['activities']['power']
            validate_request(ledger(sample),other)

    def test_binding_requires_fixed_fu_and_activity_units(self):
        binding,sample=fixture()
        self.assertEqual(sample_amounts(sample,binding),{'power':2})
        invalid=deepcopy(sample)
        invalid['foreground']['functional_unit']['value']=1
        with self.assertRaisesRegex(ValueError,'functional unit'):
            sample_amounts(invalid,binding)
        invalid=deepcopy(sample)
        invalid['foreground']['functional_unit_flows'][0]['unit']='g'
        with self.assertRaisesRegex(ValueError,'unit or direction'):
            sample_amounts(invalid,binding)

    def test_missing_nonzero_engine_inventory_can_never_be_accepted(self):
        binding,sample=fixture()
        actual=response()
        actual['total_flows']=[]
        with self.assertRaisesRegex(IPCError,'omitted a nonzero'):
            verify_result(actual,sample_amounts(sample,binding),binding)
        with self.assertRaisesRegex(IPCError,'does not match'):
            verify_result(response(1),sample_amounts(sample,binding),binding)

    def test_explicit_zero_input_and_missing_category_are_distinct(self):
        binding,_=fixture()
        actual=response()
        actual['total_flows']=[]
        self.assertEqual(verify_result(actual,{'power':0},binding)['inventory'],{})
        for impacts in ([], actual['impacts'] * 2):
            actual['impacts'] = impacts
            with self.assertRaisesRegex(IPCError, 'categories or units'):
                verify_result(actual, {'power': 0}, binding)

    def test_category_aliases_cannot_duplicate_bindings_or_mask_invalid_results(self):
        binding, sample = fixture()
        alias = uuid(6).replace('-', '').upper()
        binding['categories'][alias] = 'impact units'
        with self.assertRaisesRegex(ValueError, 'unique'):
            validate_request(ledger(sample), binding)
        del binding['categories'][alias]
        actual = response()
        ref = actual['impacts'][0]['category']
        ref['@id'] = alias
        self.assertEqual(verify_result(actual, {'power': 2}, binding)['impacts'][0]['category_id'], uuid(6))
        for change in ({'@id': 'bad'}, {'@type': 'Flow'}, {'refUnit': 'wrong'}):
            with self.subTest(change=change), self.assertRaises(IPCError):
                copy = deepcopy(actual)
                copy['impacts'][0]['category'].update(change)
                verify_result(copy, {'power': 2}, binding)
        binding['categories'][uuid(11)] = 'impact units'
        actual['impacts'].extend(response()['impacts'])
        with self.assertRaises(IPCError):
            verify_result(actual, {'power': 2}, binding)

    def test_only_successful_calculations_enter_statistics(self):
        binding,_=fixture()
        responses=[{'status':'failed','reason':'timeout'},{'status':'invalid_foreground','reason':'invalid mass'}]
        row,=summarize(responses,binding['categories'])
        self.assertEqual(row['count'],0)
        self.assertIsNone(row['mean'])
        self.assertIsNone(row['quantiles'])
        responses.extend({'status':'calculated','impacts':[
            {'category_id':uuid(6),'amount':amount}]} for amount in (10,16))
        row,=summarize(responses,binding['categories'])
        self.assertEqual((row['count'],row['mean'],row['prefix_half_mean']),(2,13,10))
        self.assertEqual(row['quantiles']['0.5'],13)


if __name__=='__main__':
    unittest.main()
