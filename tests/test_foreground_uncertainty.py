from collections import Counter
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

SKILL = Path(__file__).resolve().parents[1]/'piezocatalysis-lca-modeling'
EXAMPLES = SKILL/'assets/examples'
HERE = EXAMPLES/'synthetic-uncertainty'
SCRIPT = SKILL/'scripts/foreground_uncertainty.py'
sys.path.insert(0, str(SCRIPT.parent))
from evidence_chain import build_foreground, pointer
from foreground_uncertainty import run


def demo():
    return [json.loads(path.read_text()) for path in (
        HERE/'foreground-register.json', EXAMPLES/'synthetic-cycles/constant.json',
        HERE/'foreground-sampling-plan.json')]


def make_fixed(register, model, plan):
    for entry in register['parameters'][:3]:
        entry['distribution'] = {'type':'fixed', 'basis':'declared baseline setting',
                                 'value':pointer(model,entry['bindings'][0])['value']}
        entry['sample_count'] = None
        entry['evidence_class'] = 'scenario'
    register['dependencies'] = []
    plan.pop('paired_observations')


def flow(case, activity):
    return next(row for row in case['foreground']['functional_unit_flows'] if row['activity_id']==activity)


class ForegroundSamplingTests(unittest.TestCase):
    def test_paired_rows_match_hand_calculated_inventory_and_invalid_mass(self):
        result = run(*demo())
        counts = Counter(sample['paired_row'] for sample in result['samples'])
        self.assertEqual(set(counts), {1,2,3})
        self.assertEqual(result['invalid_samples'], counts[3])
        self.assertEqual(result['invalid_fraction'], counts[3]/120)
        self.assertEqual([row['sample_id'] for row in result['samples']], list(range(1,121)))
        for sample in result['samples']:
            row = sample['paired_row']
            if row == 3:
                self.assertEqual(sample['status'], 'invalid')
                self.assertIn('recovered catalyst exceeds loaded mass', sample['reason'])
                self.assertEqual(sample['parameter_values']['terminal_recovery'], 2.5)
                self.assertNotIn('foreground', sample)
            else:
                self.assertEqual(sample['status'], 'valid')
                expected = [(10, 2, 3.75), (16, 3.2, 6)][row-1]
                actual = [flow(sample,name)['amount'] for name in ('precursor','prep-electricity','final-recovered-catalyst')]
                for actual_amount, expected_amount in zip(actual,expected):
                    self.assertAlmostEqual(actual_amount, expected_amount)
        precursor=next(row for row in result['foreground_statistics'] if row['activity_id']=='precursor')
        self.assertEqual(precursor['count'], counts[1]+counts[2])
        self.assertAlmostEqual(precursor['mean'], (10*counts[1]+16*counts[2])/(counts[1]+counts[2]))
        self.assertEqual(len(result['dependencies_represented_by_paired_rows']), 3)
        self.assertFalse(result['lcia_calculated'])

    def test_shared_draw_converts_binding_units_and_preserves_model(self):
        spec,model,plan = demo()
        model['cycles'][0]['catalyst_loaded'].update(value=1000,unit='mg')
        model['cycles'][0]['effluent_volume'].update(value=1000,unit='mL')
        snapshot=deepcopy(model)
        result=run(spec,model,plan)
        self.assertEqual(model,snapshot)
        self.assertTrue(all(row['status']=='valid' for row in result['samples'] if row['paired_row']==2))
        chosen=next(row for row in result['samples'] if row['paired_row']==2)
        self.assertAlmostEqual(flow(chosen,'precursor')['amount'],16)
        self.assertEqual(chosen['parameter_values']['fresh_charge'],2)
        self.assertEqual(chosen['parameter_values']['water_volume'],1.25)

    def test_missing_synthetic_duration_uses_documented_fixed_assumption(self):
        spec,model,plan=demo()
        model['cycles'][1]['activities'][0]['duration']['value']=None
        result=run(spec,model,plan)
        self.assertTrue(any(row.get('status')=='quantity_missing' for row in result['registration_issues']))
        row=next(s for s in result['samples'] if s['paired_row']==1)
        duration=flow(row,'ultrasound-2')['derivation']['duration']
        self.assertEqual((duration['value'],duration['unit'],duration['evidence_class']),(60,'min','scenario'))
        self.assertIn('sixty-minute',duration['source'])
        self.assertAlmostEqual(flow(row,'ultrasound-2')['amount'],.5)
        self.assertIsNone(model['cycles'][1]['activities'][0]['duration']['value'])

    def test_seed_replays_and_changes_draw_order(self):
        spec,model,plan=demo()
        baseline=run(spec,model,plan)
        self.assertEqual(baseline,run(spec,model,plan))
        second=run(spec,model,{**plan,'seed':38})
        self.assertNotEqual([r['paired_row'] for r in baseline['samples']],
                            [r['paired_row'] for r in second['samples']])

    def test_deterministic_limit_matches_existing_builder(self):
        spec,model,plan=demo()
        make_fixed(spec,model,plan)
        plan['iterations']=3
        result=run(spec,model,plan)
        self.assertEqual(result['analysis_mode'],'deterministic')
        self.assertEqual(result['invalid_samples'],0)
        expected,_=build_foreground(model)
        expected_amounts=[r['amount'] for r in expected['functional_unit_flows']]
        for sample in result['samples']:
            self.assertIsNone(sample['paired_row'])
            self.assertEqual([r['amount'] for r in sample['foreground']['functional_unit_flows']],expected_amounts)
        self.assertTrue(all(row['population_stddev']==0 for row in result['foreground_statistics']))

    def test_missing_included_flows_are_recorded_as_invalid(self):
        spec,model,plan=demo()
        model['dry_yield']['value']=None
        result=run(spec,model,plan)
        self.assertEqual(result['valid_samples'],0)
        self.assertEqual(result['invalid_samples'],120)
        self.assertEqual(result['foreground_statistics'],[])
        self.assertTrue(any('incomplete functional-unit inventory' in r['reason'] for r in result['samples']))

    def test_unclear_pairing_and_unequal_rows_are_rejected(self):
        spec,model,plan=demo()
        alt=deepcopy(spec)
        alt['dependencies'].pop()
        with self.assertRaisesRegex(ValueError,'explicitly declare a joint'):
            run(alt,model,plan)
        alt=deepcopy(spec)
        alt['parameters'][0]['distribution']['samples']=[1,2]
        alt['parameters'][0]['sample_count']=2
        with self.assertRaisesRegex(ValueError,'equal lengths'):
            run(alt,model,plan)
        with self.assertRaisesRegex(ValueError,'list each empirical parameter'):
            run(spec,model,{**plan,'paired_observations':{
                **plan['paired_observations'],'parameters':['fresh_charge','fresh_charge','water_volume']}})

    def test_correlation_matrix_does_not_select_a_joint_sampling_method(self):
        spec,model,plan=demo()
        spec['correlation_groups']=[{'id':'hypothetical','parameters':plan['paired_observations']['parameters'],
                                      'source':'synthetic example','basis':'illustrative only','applicability':'three settings',
                                      'matrix':[[1,0,0],[0,1,0],[0,0,1]]}]
        with self.assertRaisesRegex(ValueError,'without correlation groups'):
            run(spec,model,plan)

    def test_cli_records_digests_and_preserves_failed_attempts_in_output(self):
        paths={'register':HERE/'foreground-register.json','model':EXAMPLES/'synthetic-cycles/constant.json',
               'plan':HERE/'foreground-sampling-plan.json'}
        args = [str(SCRIPT), str(paths['register']), '--model', str(paths['model']),
                '--plan', str(paths['plan'])]
        a = subprocess.run([sys.executable, *args], capture_output=True)
        b = subprocess.run([sys.executable, '-I', *args], capture_output=True)
        for result in (a, b):
            self.assertEqual((result.returncode, result.stderr), (2, b''))
        self.assertEqual(a.stdout,b.stdout)
        result=json.loads(a.stdout)
        self.assertEqual(result['input_sha256'],{name:hashlib.sha256(p.read_bytes()).hexdigest() for name,p in paths.items()})
        self.assertEqual(result['attempted_samples'],len(result['samples']))

    def test_scenario_settings_remain_deterministic(self):
        spec,model,plan=demo()
        make_fixed(spec,model,plan)
        spec['parameters'][0]['distribution']={'type':'scenario','basis':'deterministic assumed charge'}
        plan['iterations']=2
        result=run(spec,model,plan)
        self.assertEqual(result['analysis_mode'],'deterministic')
        self.assertTrue(all('fresh_charge' not in row['parameter_values'] for row in result['samples']))
        self.assertEqual(result['valid_samples'],2)


if __name__ == '__main__':
    unittest.main()
