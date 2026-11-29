import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1]/'piezocatalysis-lca-modeling/scripts'
sys.path.insert(0, str(SCRIPTS))
from parameter_register import SCHEMA
from uncertainty_readiness import assess


def quantity(value=6, unit='kWh'):
    return {'value':value,'unit':unit,'source':'documented reference setting','evidence_class':'scenario'}


def entry(name='electricity', **overrides):
    return {
        'parameter_id':name,'bindings':['/'+name],'unit':'kWh','source':'meter record table A',
        'applicability':'per synthetic batch','evidence_class':'measured',
        'uncertainty_kind':'parameter_uncertainty','sample_count':3,'censoring':'none',
        'distribution':{'type':'empirical','basis':'three uncensored repetitions','samples':[4,6,8]},
        'support':{'minimum':4,'maximum':8},**overrides,
    }


def registry(*items):
    return {
        'schema_version':SCHEMA,'applicability':'synthetic preparation inventory per batch',
        'parameters':list(items),'dependencies_reviewed':True,'dependencies':[],
        'correlation_groups':[],'unrepresented_uncertainty':[],
        'coverage':dict.fromkeys(('system_boundary_complete','background_uncertainty_reviewed',
                                  'background_uncertainty_represented','impact_method_reviewed'),True),
    }


def scenario(**overrides):
    return {'id':'low-power','name':'electricity','context_id':None,'unit':'Wh','value':4200,
            'evidence_class':'scenario','source':'assumed equipment setting',**overrides}


def related_parameters(matrix):
    names=('power','time','yield')
    definitions=[entry(name) for name in names]
    model={name:quantity() for name in names}
    data=registry(*definitions)
    data['correlation_groups']=[{
        'id':'paired-repeats','parameters':list(names),'source':'synthetic paired table',
        'basis':'same batches with listed variables','applicability':'one synthetic production campaign',
        'matrix':matrix,
    }]
    return data,model


class ParameterRegisterTests(unittest.TestCase):
    def test_fixed_shared_bindings_and_unit_conversion(self):
        param=entry(bindings=['/electricity','/duplicates/0'],
                    distribution={'type':'fixed','basis':'declared frozen value','value':6})
        data=registry(param)
        result=assess(data,{'electricity':quantity(6),'duplicates':[quantity(6000,'Wh')]})
        self.assertEqual(result['status'],'declared_inputs_ready_for_method_review')
        record=result['parameters'][0]
        self.assertEqual([x['normalized_value'] for x in record['bindings']],[6,6])
        self.assertFalse(record['probability_declared'])
        self.assertFalse(result['uncertainty_propagated'])
        with self.assertRaisesRegex(ValueError,'shared bindings or fixed value disagree'):
            assess(data,{'electricity':quantity(6),'duplicates':[quantity(6100,'Wh')]})

    def test_missing_measurement_can_continue_with_deterministic_scenarios(self):
        param=entry(evidence_class='scenario',sample_count=None,censoring='missing',
                    uncertainty_kind='structural_scenario',source='declared substitute setting',
                    distribution={'type':'scenario','basis':'rated duty sensitivity'})
        data=registry(param)
        data['unrepresented_uncertainty']=[{'kind':'measurement_error','reason':'meter evidence absent'}]
        supply={'scenarios':[scenario()]}
        result=assess(data,{'electricity':quantity()},supply)
        self.assertEqual(result['status'],'evidence_gaps')
        self.assertEqual(result['issues'],[{'parameter_id':'electricity','field':'observation','status':'missing'}])
        self.assertEqual(result['unrepresented_uncertainty'],data['unrepresented_uncertainty'])
        self.assertFalse(result['parameters'][0]['probability_declared'])
        self.assertEqual(result['scenario_settings'][0]['analysis_mode'],'deterministic')
        self.assertEqual(result['scenario_settings'][0]['normalized_value'],4.2)
        self.assertEqual(result['scenario_settings'][0]['normalized_unit'],'kWh')
        self.assertFalse(result['uncertainty_propagated'])

    def test_probabilistic_types_need_evidence_and_uncensored_observations(self):
        for overrides in ({'evidence_class':'scenario'},{'censoring':'missing'},{'sample_count':None},
                          {'uncertainty_kind':'structural_scenario'}):
            with self.subTest(overrides=overrides), self.assertRaisesRegex(ValueError,'probability requires'):
                assess(registry(entry(**overrides)),{'electricity':quantity()})
        for source in ('replace-me', '', 'unknown'):
            with self.subTest(source=source), self.assertRaisesRegex(ValueError,'source'):
                assess(registry(entry(source=source)),{'electricity':quantity()})

    def test_units_are_checked_for_model_and_scenario(self):
        data=registry(entry())
        with self.assertRaisesRegex(ValueError,'unit conversion'):
            assess(data,{'electricity':quantity(6,'g')})
        with self.assertRaisesRegex(ValueError,'unit conversion'):
            assess(data,{'electricity':quantity()},{'scenarios':[scenario(unit='kg')]})
        with self.assertRaisesRegex(ValueError,'unit conversion'):
            assess(registry(entry(unit='not-a-unit')),{'electricity':quantity()})

    def test_fraction_and_uses_follow_explicit_units(self):
        for source,target,value,normalized in (('%','1',50,.5),('uses','uses',2,2)):
            with self.subTest(source=source):
                param=entry(unit=target,distribution={'type':'fixed','value':normalized,'basis':'fixed check'},
                            support={'minimum':0,'maximum':3})
                out=assess(registry(param),{'electricity':quantity(value,source)})
                self.assertEqual(out['parameters'][0]['bindings'][0]['normalized_value'],normalized)

    def test_invalid_support_and_nonfinite_model_values(self):
        bad = (
            (entry(support={'minimum':8,'maximum':4}),6,'minimum exceeds maximum'),
            (entry(),10,'outside support'),
            (entry(),True,'finite JSON number'),
            (entry(),float('inf'),'must be finite'),
            (entry(),10**400,'invalid'),
        )
        for param,value,message in bad:
            with self.subTest(message=message),self.assertRaisesRegex(ValueError,message):
                assess(registry(param),{'electricity':quantity(value)})

    def test_bindings_must_resolve_to_unique_quantity_fields(self):
        model={'electricity':quantity()}
        for overrides,match in (({'bindings':['/missing']},'missing model binding'),
                                ({'bindings':['/electricity/~2']},'JSON pointer'),
                                ({'bindings':['/electricity/value']},'object required')):
            with self.subTest(overrides=overrides),self.assertRaisesRegex(ValueError,match):
                assess(registry(entry(**overrides)),model)
        with self.assertRaisesRegex(ValueError,'duplicate binding'):
            assess(registry(entry(),entry('duplicate',bindings=['/electricity'])),model)

    def test_empirical_sample_support_and_counts(self):
        good=assess(registry(entry()),{'electricity':quantity()})
        self.assertTrue(good['parameters'][0]['probability_declared'])
        for samples,count,match in (([4,6,9],3,'outside support'),
                                    ([4,6,8],2,'matching sample_count'),
                                    ([6,6,6],3,'distinct observations'),
                                    ([4,'6',8],3,'finite JSON number')):
            with self.subTest(samples=samples,count=count),self.assertRaisesRegex(ValueError,match):
                d={'type':'empirical','basis':'declared replicate set','samples':samples}
                assess(registry(entry(distribution=d,sample_count=count)),{'electricity':quantity()})

    def test_lognormal_requires_positive_untruncated_support(self):
        law={'type':'lognormal','median':6,'log_sd':.2,'basis':'reported fitted law'}
        unbounded={'minimum':0,'maximum':None}
        param=entry(distribution=law,support=unbounded,evidence_class='reported',sample_count=None)
        result=assess(registry(param),{'electricity':quantity()})
        self.assertTrue(result['parameters'][0]['probability_declared'])
        for candidate in ({**param,'support':{'minimum':0,'maximum':10}},
                          {**param,'distribution':{**law,'log_sd':0}}):
            with self.assertRaisesRegex(ValueError,'lognormal requires'):
                assess(registry(candidate),{'electricity':quantity()})
        with self.assertRaisesRegex(ValueError,'must be positive'):
            assess(registry(param),{'electricity':quantity(0)})

    def test_censored_observations_preserve_missing_value(self):
        fixed={'type':'scenario','basis':'declared nominal for selected case'}
        param=entry(censoring='below_loq',detection_limit=4.2,censoring_treatment='keep inequality',
                    distribution=fixed)
        result=assess(registry(param),{'electricity':quantity(None)})
        self.assertIsNone(result['parameters'][0]['bindings'][0]['normalized_value'])
        self.assertEqual({x['status'] for x in result['issues']},{'below_loq','quantity_missing'})
        with self.assertRaisesRegex(ValueError,'censoring_treatment'):
            assess(registry({**param,'censoring_treatment':'unknown'}),{'electricity':quantity(None)})

    def test_scenario_constraints_and_source_are_validated(self):
        data=registry(entry())
        for extra,match in (({'value':9000},'outside support'),({'source':'replace-me'},'source'),
                            ({'probability':.5},'deterministic'),({'context_id':'wrong'},'context_id')):
            with self.subTest(extra=extra),self.assertRaisesRegex(ValueError,match):
                assess(data,{'electricity':quantity()},{'scenarios':[scenario(**extra)]})

    def test_singular_psd_matrix_and_missing_pairs(self):
        spec,model=related_parameters([[1,1,0],[1,1,0],[0,0,1]])
        self.assertEqual(assess(spec,model)['issues'],[])
        spec['correlation_groups']=[]
        result=assess(spec,model)
        self.assertEqual(len(result['issues']),3)
        self.assertTrue(all(row['status']=='not_represented' for row in result['issues']))

    def test_bad_correlation_matrices_and_conflicting_pairs(self):
        examples = (
            ([[1,.5],[.5,1]], 'dimensions'),
            ([[1,.2,0],[.3,1,0],[0,0,1]], 'symmetric'),
            ([[.9,0,0],[0,1,0],[0,0,1]], 'unit diagonal'),
            ([[1,.9,.9],[.9,1,-.9],[.9,-.9,1]], 'positive semidefinite'),
        )
        for matrix,match in examples:
            with self.subTest(match=match), self.assertRaisesRegex(ValueError,match):
                assess(*related_parameters(matrix))
        spec,model=related_parameters([[1,.4,0],[.4,1,0],[0,0,1]])
        spec['dependencies']=[{'parameters':['power','time'],'relation':'independent','basis':'incompatible assumption'}]
        with self.assertRaisesRegex(ValueError,'disagrees'):
            assess(spec,model)

    def test_cli_uses_existing_entry_and_records_input_digests(self):
        with tempfile.TemporaryDirectory() as folder:
            base=Path(folder)
            reg=base/'register.json'
            model=base/'model.json'
            data=registry(entry())
            model.write_text(json.dumps({'electricity':quantity()}))
            reg.write_text(json.dumps(data))
            cmd=[sys.executable,str(SCRIPTS/'uncertainty_readiness.py'),str(reg),'--model',str(model)]
            proc=subprocess.run(cmd,capture_output=True,text=True)
            self.assertEqual(proc.returncode,0,proc.stderr)
            digest=json.loads(proc.stdout)['input_sha256']
            self.assertEqual(digest['register'],hashlib.sha256(reg.read_bytes()).hexdigest())
            self.assertEqual(digest['model'],hashlib.sha256(model.read_bytes()).hexdigest())
            data['parameters'][0]['distribution']['samples'][0]=float('nan')
            reg.write_text(json.dumps(data))
            invalid=subprocess.run(cmd,capture_output=True,text=True)
            self.assertEqual((invalid.returncode,invalid.stdout),(1,''))
            self.assertIn('invalid number',invalid.stderr)


if __name__ == '__main__':
    unittest.main()
