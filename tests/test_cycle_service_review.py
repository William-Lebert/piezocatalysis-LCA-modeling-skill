import copy,csv,hashlib,io,json,subprocess,sys,tempfile,unittest
from pathlib import Path
from fractions import Fraction
ROOT=Path(__file__).resolve().parents[1];S=ROOT/'piezocatalysis-lca-modeling/scripts';sys.path.insert(0,str(S))
from evidence_chain import audit,read_json
from cycle_service_review import review
from research_delivery import assemble,verify
EX=ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-cycle-service';FG=EX.parent/'synthetic-evidence/foreground.json'
class CycleServiceTests(unittest.TestCase):
 def setUp(self):
  self.fg,self.fh=read_json(FG);self.es,_=read_json(EX/'evidence.json');self.spec,_=read_json(EX/'service.json');self.ev=audit(self.es,EX,self.fg,self.fh)
 def test_sample_links_and_exact_threshold(self):
  r=review(self.spec,self.fg,self.fh,self.ev);self.assertEqual([x['criterion_status'] for x in r['cycles']],['meets_declared_criterion']*2);self.assertTrue(all(x['sample_links_complete_user_asserted'] for x in r['cycles']));self.assertEqual(r['observed_cycle_count'],2);self.assertFalse(r['ranking_permitted']);self.assertEqual(r['status'],'review_required')
 def test_cli_rejects_duplicate_threshold(self):
  with tempfile.TemporaryDirectory() as directory:
   spec = Path(directory) / 'service.json'
   raw = (EX / 'service.json').read_bytes()
   changed = raw.replace(b'"value": 10,', b'"value": 1, "value": 10,', 1)
   self.assertNotEqual(changed, raw)
   spec.write_bytes(changed)
   result = subprocess.run(
       [sys.executable, str(S / 'cycle_service_review.py'), str(spec), '--foreground', str(FG)],
       capture_output=True,
   )
  self.assertEqual(result.returncode, 1)
  self.assertIn(b"duplicate JSON key 'value'", result.stderr)
  self.assertEqual(result.stdout, b'')

 def test_foreground_cli_rejects_duplicate_dry_yield_without_writing_inventory(self):
  with tempfile.TemporaryDirectory() as directory:
   foreground = Path(directory) / 'foreground.json'
   inventory = Path(directory) / 'inventory.csv'
   raw = FG.read_bytes()
   changed = raw.replace(b'"value": 5,', b'"value": 1, "value": 5,', 1)
   self.assertNotEqual(changed, raw)
   foreground.write_bytes(changed)
   result = subprocess.run(
       [sys.executable, str(S / 'cyclic_foreground.py'), str(foreground), '--inventory-csv', str(inventory)],
       capture_output=True,
   )
   self.assertFalse(inventory.exists())
  self.assertEqual(result.returncode, 1)
  self.assertIn(b"duplicate JSON key 'value'", result.stderr)

 def test_equal_values_wrong_sample_or_cycle_rejected(self):
  for key,value in [('cycle_id','2'),('sample_id','wrong'),('sample_role','effluent')]:
   s=copy.deepcopy(self.es);link=next(x for x in s['links'] if x['target']=='/cycles/0/influent_concentration');link['sample'][key]=value
   with self.subTest(key=key),self.assertRaisesRegex(ValueError,'sample'):audit(s,EX,self.fg,self.fh)
 def test_missing_sample_declaration_stays_review_required(self):
  ev=copy.deepcopy(self.ev);ev['links'][0].pop('sample_user_asserted',None)
  entry=next(x for x in ev['links'] if x['target']=='/cycles/0/influent_concentration');entry.pop('sample_user_asserted')
  r=review(self.spec,self.fg,self.fh,ev);self.assertFalse(r['cycles'][0]['sample_links_complete_user_asserted']);self.assertFalse(r['ranking_permitted'])
 def test_inconsistent_sample_pair_does_not_claim_a_complete_link(self):
  ev=copy.deepcopy(self.ev);entry=next(x for x in ev['links'] if x['target']=='/cycles/0/influent_concentration');entry['sample_user_asserted']['sample_id']='different-sample'
  r=review(self.spec,self.fg,self.fh,ev);self.assertFalse(r['cycles'][0]['sample_links_complete_user_asserted']);self.assertIn('volume and concentration sample IDs differ',r['cycles'][0]['sample_issues'][0])
 def test_threshold_missing_censored_and_volume_changes(self):
  for kind,expected in [('above','does_not_meet_declared_criterion'),('missing','not_evaluated'),('below_ok','meets_declared_criterion'),('below_uncertain','not_evaluated')]:
   fg=copy.deepcopy(self.fg);q=fg['cycles'][0]['effluent_concentration']
   if kind=='above':q['value']=11
   if kind=='missing':q.update(value=None,qualifier='missing')
   if kind=='below_ok':q.update(value=None,qualifier='below_loq',limit=9)
   if kind=='below_uncertain':q.update(value=None,qualifier='below_loq',limit=11)
   fg['cycles'][0]['effluent_volume']['value']=0.8
   with self.subTest(kind=kind):
    r=review(self.spec,fg,self.fh,self.ev);self.assertEqual(r['cycles'][0]['criterion_status'],expected);self.assertIn('sampling_or_volume_change_requires_review',{x['status'] for x in r['issues']})

 def effluent_review(self, threshold, threshold_unit, **observation):
  spec = copy.deepcopy(self.spec)
  spec['service']['criterion'].update(value=threshold, unit=threshold_unit)
  fg = copy.deepcopy(self.fg)
  fg['cycles'][0]['effluent_concentration'].update(observation)
  return review(spec, fg, self.fh, self.ev)['cycles'][0]

 def test_exact_effluent_at_and_around_shared_unit_threshold(self):
  meets, exceeds = 'meets_declared_criterion', 'does_not_meet_declared_criterion'
  for unit, values in (('μg/L', (2999, 3000, 3001)), ('mg/L', (2.999, 3, 3.001))):
   for value, expected in zip(values, (meets, meets, exceeds)):
    with self.subTest(unit=unit, value=value):
     result = self.effluent_review(3, 'mg/L', value=value, unit=unit)
     self.assertEqual(result['criterion_status'], expected)

 def test_equivalent_decimal_concentrations_and_limits_compare_exactly(self):
  for qualifier, observation in (
      ('exact', {'value': 1001}),
      ('below_lod', {'value': None, 'limit': 1001}),
      ('below_loq', {'value': None, 'limit': 1001}),
  ):
   with self.subTest(qualifier=qualifier):
    result = self.effluent_review(1.001, 'mg/L', unit='μg/L', qualifier=qualifier, **observation)
    self.assertEqual(result['criterion_status'], 'meets_declared_criterion')
  result = self.effluent_review(1001, 'μg/L', unit='mg/L', value=1.0010000000000001)
  self.assertEqual(result['criterion_status'], 'does_not_meet_declared_criterion')

 def test_effluent_limits_and_missing_values_are_not_imputed(self):
  for qualifier in ('below_lod', 'below_loq'):
   for limit in (2, 3, 4):
    with self.subTest(qualifier=qualifier, limit=limit):
     row = self.effluent_review(3, 'mg/L', value=None, qualifier=qualifier, limit=limit)
     expected = 'meets_declared_criterion' if limit <= 3 else 'not_evaluated'
     self.assertEqual(row['criterion_status'], expected)
     self.assertIsNone(row['apparent_removal_mg'])
     self.assertEqual(row['apparent_removal_interval_mg'], [20 - limit, 20])
  for qualifier in ('missing', 'exact'):
   with self.subTest(qualifier=qualifier):
    row = self.effluent_review(3, 'mg/L', value=None, qualifier=qualifier)
    self.assertEqual(row['criterion_status'], 'not_evaluated')
    self.assertEqual(row['reason'], 'effluent concentration missing')
    self.assertIsNone(row['apparent_removal_mg'])
    self.assertIsNone(row['apparent_removal_interval_mg'])

 def test_upper_threshold_classifies_two_sided_bounds(self):
  from cycle_service_review import _upper_threshold_status

  for lower, upper, expected in (
      ('2.9', '3', 'meets_declared_criterion'),
      ('2.9', '3.1', 'not_evaluated'),
      ('3', '3.1', 'not_evaluated'),
      ('3.001', '3.1', 'does_not_meet_declared_criterion'),
  ):
   with self.subTest(lower=lower, upper=upper):
    self.assertEqual(_upper_threshold_status(Fraction(lower), Fraction(upper), 3), expected)

 def test_removal_service_and_assumed_lifetime_are_distinct(self):
  s=copy.deepcopy(self.spec);s['service'].update(kind='apparent_pollutant_removal',criterion={'value':10,'unit':'mg','source':'fictional','evidence_class':'scenario'});s['lifetime'].update(kind='assumed',cycles=100)
  r=review(s,self.fg,self.fh,self.ev);self.assertEqual(r['cycles'][0]['criterion_status'],'meets_declared_criterion');self.assertEqual(r['observed_cycle_count'],2);self.assertIn('not_observed_lifetime_requires_review',{i['status'] for i in r['issues']})
 def test_catalyst_loss_is_reported_without_assuming_destination(self):
  fg=copy.deepcopy(self.fg);fg['cycles'][0]['catalyst_recovered']['value']=0.8;fg['cycles'][1]['catalyst_added']['value']=0.2
  r=review(self.spec,fg,self.fh,self.ev);self.assertAlmostEqual(r['cycles'][0]['catalyst_unaccounted_g'],0.2);self.assertIn('unknown_or_unaccounted',{i['status'] for i in r['issues']})
 def test_delivery_rechecks_sample_and_service_files(self):
  with tempfile.TemporaryDirectory() as tmp:
   d=Path(tmp);inv=d/'inventory.csv';p=subprocess.run([sys.executable,str(S/'cyclic_foreground.py'),str(FG),'--inventory-csv',str(inv)],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr)
   ev=d/'evidence.json';p=subprocess.run([sys.executable,str(S/'evidence_chain.py'),str(EX/'evidence.json'),'--foreground',str(FG),'--inventory',str(inv),'--manifest',str(inv)+'.manifest.json'],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr);ev.write_text(p.stdout)
   sr=d/'service.json';p=subprocess.run([sys.executable,str(S/'cycle_service_review.py'),str(EX/'service.json'),'--foreground',str(FG),'--evidence',str(ev)],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr);sr.write_text(p.stdout)
   spec={'schema_version':'piezolca.research-delivery/1','title':'fictional','license_note':'fictional','artifacts':{'foreground':str(FG),'inventory':str(inv),'inventory_manifest':str(inv)+'.manifest.json','evidence_spec':str(EX/'evidence.json'),'evidence_report':str(ev),'cycle_service_spec':str(EX/'service.json'),'cycle_service_report':str(sr)},'evidence_sources':{'synthetic-lab':str(EX/'observations.csv')}}
   out=d/'delivery';r=assemble(spec,d,out);self.assertEqual(r['status'],'review_required');self.assertEqual(verify(out)['status'],'hashes_match');self.assertIn('不自动转换为处理水量功能单位',(out/'methods.md').read_text());replay=json.loads((out/'replay-spec.json').read_text());assemble(replay,out,d/'replay')
   bad=json.loads(sr.read_text());bad['cycles'][0]['criterion_status']='does_not_meet_declared_criterion';sr.write_text(json.dumps(bad))
   with self.assertRaisesRegex(ValueError,'differs from rebuilt'):assemble(spec,d,d/'bad')
if __name__=='__main__':unittest.main()
