import copy,csv,hashlib,io,json,subprocess,sys,tempfile,unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch
ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'piezocatalysis-lca-modeling/scripts'
sys.path.insert(0, str(SCRIPTS))
from mapping_review import DECISION_FIELDS,collect,decision_rows,finalize,main,MAPPING_FIELDS,read,write_csv
from inventory_handoff import load_handoff
from mapping_coverage import review_process
A='11111111-1111-4111-8111-111111111111';B='22222222-2222-4222-8222-222222222222';C='33333333-3333-4333-8333-333333333333'
class FakeClient:
 def __init__(self):self.calls=[]
 def call(self,method,p):
  self.calls.append((method,p))
  ds=[{'@id':A,'name':'fictional electricity','location':'CN'},{'@id':B,'name':'fictional electricity','location':'GLO'}]
  if method=='data/get/descriptors':return ds
  if method=='data/get':
   uid=p['@id'];geo='CN' if uid==A else 'GLO'
   return {'@type':'Process','@id':uid,'name':'fictional electricity','location':{'name':geo},'processType':'LCI_RESULT','version':'1',
           'exchanges':[{'isQuantitativeReference':True,'isInput':False,'flow':{'@id':C,'name':'electricity'},'flowProperty':{'@id':A},'unit':{'@id':B,'name':'kWh'}}]}
  raise AssertionError(method)

def handoff():
 return {'schema_version':'piezolca.handoff/1','inventory_sha256':'inv','manifest_sha256':'man','amount_basis':'per_functional_unit',
  'rows':[{'activity_id':'power','flow_name':'ultrasound electricity','unit':'kWh','included':True,'direction':'input','amount_per_functional_unit':1},
          {'activity_id':'waste','flow_name':'waste','unit':'kg','included':True,'direction':'output','amount_per_functional_unit':None}]}
def context():return {'database':'fictional','database_version':'1','system_model':'synthetic'}
def decisions(report):
 ds=list(decision_rows(report));ds[0].update(decision='selected',match_type='proxy',rationale='fictional proxy',expected_bias='unknown',geography_rationale='fictional CN',technology_rationale='fictional technology',reviewer='synthetic reviewer',review_date='2026-01-01')
 if len(ds)>1:ds[1].update(decision='rejected',rationale='fictional alternative',reviewer='synthetic reviewer',review_date='2026-01-01')
 return ds
class MappingReviewTests(unittest.TestCase):
 def setUp(self):
  self.h=handoff();self.q={'queries':[{'activity_id':'power','name_contains':'fictional electricity'}]};self.c=FakeClient();self.report=collect(self.h,self.q,self.c,context())
 def test_review_json_rejects_duplicate_keys_and_hashes_original_bytes(self):
  with tempfile.TemporaryDirectory() as tmp:
   for name, data, key in (
       ('queries', self.q, 'activity_id'),
       ('review', self.report, 'database'),
   ):
    path = Path(tmp) / (name + '.json')
    raw = json.dumps(data, indent=2).replace('\n', '\r\n').encode('utf-8-sig')
    path.write_bytes(raw)
    self.assertEqual(read(path), (data, hashlib.sha256(raw).hexdigest()))
    with self.subTest(input=name):
     field = f'"{key}":'.encode()
     duplicate = raw.replace(field, field + b'"different", ' + field, 1)
     self.assertNotEqual(duplicate, raw)
     path.write_bytes(duplicate)
     with self.assertRaisesRegex(ValueError, f"duplicate JSON key '{key}'"):
      read(path)
 def test_collect_rejects_non_object_queries_before_reading_descriptors(self):
  cases = [
      ([], 'query document must be a JSON object'),
      ({'queries': [self.q['queries'][0], None]}, 'queries[1] must be a JSON object'),
  ]
  for queries, expected in cases:
   with self.subTest(queries=queries):
    client = FakeClient()
    with self.assertRaises(ValueError) as error:
     collect(self.h, queries, client, context())
    self.assertEqual(str(error.exception), expected)
    self.assertEqual(client.calls, [])

 def test_collect_cli_rejects_non_object_entry_before_launch(self):
  for invalid, expected in (
      ('invalid', 'queries[1] must be a JSON object'),
      ({'activity_id': 'unknown', 'name_contains': 'electricity'}, 'unknown or duplicate activity_id: unknown'),
      ({'activity_id': 'power', 'name_contains': 'electricity'}, 'unknown or duplicate activity_id: power'),
      ({'activity_id': 'waste', 'process_uuids': ['bad']}, 'invalid process UUID'),
      ({'activity_id': 'waste', 'process_uuids': [A, A]}, 'waste: duplicate process UUID'),
      ({'activity_id': 'waste', 'geography': False}, 'waste: invalid query'),
  ):
   with self.subTest(invalid=invalid):
    self.assert_invalid_query_stops_before_ipc(invalid, expected)

 def assert_invalid_query_stops_before_ipc(self, invalid, expected):
  queries = {'queries': [self.q['queries'][0], invalid]}
  fake = FakeClient()
  with self.assertRaises(ValueError) as error:
   collect(self.h, queries, fake, context())
  self.assertEqual(str(error.exception), expected)
  self.assertEqual(fake.calls, [])
  with tempfile.TemporaryDirectory() as directory:
   root = Path(directory)
   query = root / 'query.json'
   query.write_text(json.dumps(queries), encoding='utf-8')
   output = root / 'report'
   args = ['mapping_review.py', 'collect', '--inventory', str(root / 'inventory.csv'),
           '--manifest', str(root / 'manifest.json'), '--queries', str(query),
           '--database', 'fictional', '--database-version', '1', '--system-model', 'synthetic',
           '--start-local', '--workspace', str(root), '--output-dir', str(output)]
   stderr, stdout = io.StringIO(), io.StringIO()
   with patch.object(sys, 'argv', args), patch('mapping_review.load_handoff', return_value=self.h), \
        patch('openlca_local_launch.launch') as launch, patch('mapping_review.Client') as client, \
        redirect_stderr(stderr), redirect_stdout(stdout):
    self.assertEqual(main(), 1)
   launch.assert_not_called()
   client.assert_not_called()
   self.assertEqual(stderr.getvalue().strip(), 'ERROR: ' + expected)
   self.assertEqual(stdout.getvalue(), '')
   self.assertFalse(output.exists())

 def test_collect_and_explicit_pending_handoff(self):
  r=self.report;self.assertEqual(r['rows'][0]['matched_count'],2);self.assertEqual(r['unqueried_activity_ids'],['waste'])
  self.assertEqual(r['rows'][0]['candidates'][0]['actual_reference']['reference_product'],'electricity')
  out,mapping,assignments=finalize(r,decisions(r),self.h,'dec','review');self.assertEqual(out['selected_count'],1);self.assertEqual(out['activities_without_selection'],['waste'])
  self.assertEqual(mapping[0]['review_status'],'pending');self.assertEqual(mapping[0]['match_type'],'proxy');self.assertEqual(assignments[0]['activity_id'],'power');self.assertIn('GLO',mapping[0]['alternative_dataset']);self.assertIn('(rejected)',mapping[0]['alternative_dataset'])

 def test_collect_rejects_malformed_descriptor_fields_before_reading_processes(self):
  for field, value in (('@id', []), ('name', 1), ('location', False)):
   with self.subTest(field=field):
    client = FakeClient()
    original_call = client.call
    def malformed_descriptors(method, params):
     result = original_call(method, params)
     if method == 'data/get/descriptors':
      result[1][field] = value
     return result
    client.call = malformed_descriptors
    with self.assertRaisesRegex(ValueError, f"descriptor 2 field '{field}' must be a string or null"):
     collect(self.h, self.q, client, context())
    self.assertEqual(client.calls, [('data/get/descriptors', {'@type': 'Process'})])
 def test_existing_mapping_id_is_preserved_and_shared_ids_do_not_spill(self):
  h=handoff();h['rows'][0]['mapping_id']='existing-map';r=collect(h,self.q,FakeClient(),context())
  _,maps,assignments=finalize(r,decisions(r),h,'d','r');self.assertEqual(maps[0]['mapping_id'],'existing-map');self.assertEqual(assignments[0]['mapping_id'],'existing-map')
  h['rows'][1]['mapping_id']='existing-map';r=collect(h,self.q,FakeClient(),context())
  with self.assertRaisesRegex(ValueError,'shared or conflicts'):finalize(r,decisions(r),h,'d','r')
  h=handoff();h['rows'][1]['mapping_id']='review-power';r=collect(h,self.q,FakeClient(),context())
  with self.assertRaisesRegex(ValueError,'shared or conflicts'):finalize(r,decisions(r),h,'d','r')
 def test_existing_inventory_mapping_id_roundtrips(self):
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp);data=json.loads((ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/constant.json').read_text())
   data['cycles'][0]['activities'][0]['dataset_mapping']='existing-map';source=p/'source.json';source.write_text(json.dumps(data));inv=p/'inventory.csv'
   run=subprocess.run([sys.executable,str(ROOT/'piezocatalysis-lca-modeling/scripts/cyclic_foreground.py'),str(source),'--inventory-csv',str(inv)],capture_output=True,text=True);self.assertEqual(run.returncode,0,run.stderr)
   manifest=Path(str(inv)+'.manifest.json');h=load_handoff(inv,manifest);report=collect(h,{'queries':[{'activity_id':'ultrasound-1','process_uuids':[A]}]},FakeClient(),context())
   _,m,a=finalize(report,decisions(report),h,'d','r');write_csv(p/'mapping.csv',MAPPING_FIELDS,m);write_csv(p/'assignments.csv',['activity_id','mapping_id'],a)
   x=load_handoff(inv,manifest,p/'mapping.csv',p/'assignments.csv');row=next(v for v in x['rows'] if v['activity_id']=='ultrasound-1');self.assertEqual(row['mapping_id'],'existing-map');self.assertIn('pending_human_review',row['issues'])
 def test_no_automatic_selection(self):
  out,m,a=finalize(self.report,list(decision_rows(self.report)),self.h,'d','r');self.assertEqual(m,[]);self.assertEqual(a,[]);self.assertEqual(set(out['activities_without_selection']),{'power','waste'})
 def test_require_proxy_context_and_no_duplicate_selections(self):
  ds=decisions(self.report);ds[0]['rationale']=''
  with self.assertRaisesRegex(ValueError,'rationale'):finalize(self.report,ds,self.h,'d','r')
  ds=decisions(self.report);ds[1].update(decision='selected',match_type='proxy',rationale='alternative',expected_bias='unknown',geography_rationale='fictional',technology_rationale='fictional',reviewer='synthetic',review_date='2026-01-01')
  with self.assertRaisesRegex(ValueError,'more than one selected'):finalize(self.report,ds,self.h,'d','r')
 def test_review_date_requires_real_iso_date(self):
  ds=decisions(self.report);ds[0]['review_date']='2026-99-99'
  with self.assertRaisesRegex(ValueError,'ISO date'):finalize(self.report,ds,self.h,'d','r')
 def test_stale_or_tampered_metadata_rejected(self):
  ds=decisions(self.report);ds[0]['geography']='GLO'
  with self.assertRaisesRegex(ValueError,'metadata differs'):finalize(self.report,ds,self.h,'d','r')
  h=copy.deepcopy(self.h);h['inventory_sha256']='other'
  with self.assertRaisesRegex(ValueError,'inventory or manifest differs'):finalize(self.report,decisions(self.report),h,'d','r')
  r=copy.deepcopy(self.report);r['rows'][0]['foreground_unit']='kg'
  with self.assertRaisesRegex(ValueError,'foreground metadata differs'):finalize(r,decisions(r),self.h,'d','r')
 def test_geography_code_and_name_are_different_fields(self):
  class Geography(FakeClient):
   def call(self,m,p):
    if m=='data/get' and p['@type']=='Location':return {'@type':'Location','@id':p['@id'],'name':'China','code':'CN'}
    v=super().call(m,p)
    if m=='data/get' and p['@type']=='Process':v['location']={'@type':'Location','@id':C,'name':'China'}
    return v
  q={'queries':[{'activity_id':'power','process_uuids':[A]}]};r=collect(self.h,q,Geography(),context());a=r['rows'][0]['candidates'][0]
  self.assertEqual(a['actual_reference']['geography'],'CN');self.assertEqual(a['actual_reference']['geography_name'],'China');self.assertEqual(a['actual_reference']['location_verification'],'code_matches');self.assertNotIn('geography_descriptor_code_mismatch',a['issues'])
  class Wrong(Geography):
   def call(self,m,p):
    v=super().call(m,p)
    if m=='data/get' and p['@type']=='Location':v['code']='XX'
    return v
  r=collect(self.h,q,Wrong(),context());self.assertIn('geography_descriptor_code_mismatch',r['rows'][0]['candidates'][0]['issues'])
 def test_missing_and_truncated_candidates_visible(self):
  q={'queries':[{'activity_id':'power','process_uuids':[C]}]};r=collect(self.h,q,FakeClient(),context())
  self.assertEqual(r['rows'][0]['missing_requested_uuids'],[C]);self.assertEqual(r['rows'][0]['candidates'],[])
  class Many(FakeClient):
   def call(self,m,p):
    if m=='data/get/descriptors':return [{'@id':str(__import__('uuid').UUID(int=i+1)),'name':'fictional electricity','location':'CN'} for i in range(21)]
    uid=p['@id'];return {'@type':'Process','@id':uid,'name':'fictional electricity','location':{'name':'CN'},'exchanges':[]}
  self.assertTrue(collect(self.h,self.q,Many(),context())['rows'][0]['truncated'])
 def test_finalize_rejects_malformed_review_before_export(self):
  with tempfile.TemporaryDirectory() as tmp:
   root = Path(tmp)
   review = root / 'review.json'
   table = root / 'decisions.csv'
   output = root / 'export'
   write_csv(table, list(decisions(self.report)[0]), decisions(self.report))
   args = ['mapping_review.py', 'finalize', '--inventory', 'inventory.csv',
           '--manifest', 'manifest.json', '--review', str(review),
           '--decisions', str(table), '--output-dir', str(output)]
   for path, value, label in (
       ((), [], 'review'),
       (('rows',), {}, 'rows'),
       (('rows', 0), None, 'rows[0]'),
       (('rows', 0, 'candidates'), {}, 'rows[0].candidates'),
       (('rows', 0, 'candidates', 1), None, 'rows[0].candidates[1]'),
       (('rows', 0, 'candidates', 1, 'actual_reference'), [], 'rows[0].candidates[1].actual_reference'),
       (('rows', 0, 'candidates', 0, 'issues'), '', 'rows[0].candidates[0].issues'),
       (('code_sha256',), 'bad', 'code_sha256'),
       (('database_user_asserted',), None, 'database_user_asserted'),
   ):
    with self.subTest(label=label):
     data = copy.deepcopy(self.report)
     target = data
     for key in path[:-1]:
      target = target[key]
     if path:
      target[path[-1]] = value
     review.write_text(json.dumps(data if path else value), encoding='utf-8')
     errors = io.StringIO()
     with patch.object(sys, 'argv', args), patch('mapping_review.load_handoff', return_value=self.h), redirect_stderr(errors):
      self.assertEqual(main(), 1)
     self.assertIn(label, errors.getvalue())
     self.assertFalse(output.exists())

 def test_selected_candidate_needs_complete_reference_even_without_issues(self):
  for field, value, expected in (
      ('reference_flow_uuid', None, 'missing reference_flow_uuid'),
      ('unit_uuid', '', 'missing unit_uuid'),
      ('flow_property_uuid', 'not-a-uuid', 'flow_property_uuid is not a UUID'),
      ('geography', None, 'missing geography'),
      ('reference_is_input', None, 'reference direction is missing or differs'),
      ('reference_is_input', True, 'reference direction is missing or differs'),
  ):
   with self.subTest(field=field, value=value):
    report = copy.deepcopy(self.report)
    candidate = report['rows'][0]['candidates'][0]
    candidate['actual_reference'][field] = value
    candidate['issues'] = []
    table = decisions(report)
    with self.assertRaises(ValueError) as error:
     finalize(report, table, self.h, 'd', 'r')
    self.assertIn('power [' + A + ']', str(error.exception))
    self.assertIn(expected, str(error.exception))

 def test_unselected_candidate_may_keep_null_observations(self):
  report = copy.deepcopy(self.report)
  other = report['rows'][0]['candidates'][1]['actual_reference']
  other.update(reference_flow_uuid=None, unit_uuid=None, geography=None, process_version=None, reference_is_input=None)
  _, mapping, _ = finalize(report, decisions(report), self.h, 'd', 'r')
  self.assertEqual([m['process_uuid'] for m in mapping], [A])

 def test_absent_decision_field_is_reported_with_location(self):
  report = copy.deepcopy(self.report)
  del report['rows'][0]['candidates'][1]['actual_reference']['location_code']
  with self.assertRaisesRegex(ValueError, r'rows\[0\]\.candidates\[1\]\.actual_reference is missing location_code'):
   finalize(report, decisions(self.report), self.h, 'd', 'r')

 def test_cli_refuses_selected_reference_with_null_uuid(self):
  with tempfile.TemporaryDirectory() as tmp:
   root = Path(tmp)
   report = copy.deepcopy(self.report)
   report['rows'][0]['candidates'][0]['actual_reference']['reference_flow_uuid'] = None
   report['rows'][0]['candidates'][0]['issues'] = []
   review = root / 'review.json'
   review.write_text(json.dumps(report), encoding='utf-8')
   table = root / 'decisions.csv'
   write_csv(table, list(decisions(report)[0]), decisions(report))
   output = root / 'export'
   args = ['mapping_review.py', 'finalize', '--inventory', 'inventory.csv', '--manifest', 'manifest.json',
           '--review', str(review), '--decisions', str(table), '--output-dir', str(output)]
   errors = io.StringIO()
   with patch.object(sys, 'argv', args), patch('mapping_review.load_handoff', return_value=self.h), redirect_stderr(errors):
    self.assertEqual(main(), 1)
   self.assertIn('selected candidate reference is missing reference_flow_uuid', errors.getvalue())
   self.assertFalse(output.exists())

 def test_database_metadata_cannot_override_mapping_fields(self):
  self.report['database_user_asserted'].update(mapping_id='wrong', foreground_unit='kg', extra='note')
  _, mapping, assignments = finalize(self.report, decisions(self.report), self.h, 'd', 'r')
  self.assertEqual(mapping[0]['mapping_id'], assignments[0]['mapping_id'])
  self.assertEqual(mapping[0]['foreground_unit'], 'kWh')
  self.assertNotIn('extra', mapping[0])
  for key, value in context().items():
   self.assertEqual(mapping[0][key], value)

 def test_finalize_rejects_invalid_reference_observation_types(self):
  decisions_csv = list(decision_rows(self.report))
  for field, bad_value in (('location_code', False), ('geography_name', []),
                           ('process_version', 0), ('reference_is_input', 'false')):
   with self.subTest(field=field):
    report = copy.deepcopy(self.report)
    reference = report['rows'][0]['candidates'][1]['actual_reference']
    reference[field] = bad_value
    with self.assertRaisesRegex(ValueError, rf'rows\[0\]\.candidates\[1\]\.actual_reference\.{field} must be'):
     finalize(report, decisions_csv, self.h, 'd', 'r')

 def test_duplicate_activity_in_review_cannot_be_finalized(self):
  report=copy.deepcopy(self.report);extra=copy.deepcopy(report['rows'][0]);extra['candidates']=[];report['rows'].append(extra)
  with self.assertRaisesRegex(ValueError,'duplicate activity'):finalize(report,decisions(report),self.h,'d','r')
 def test_direction_mismatch_cannot_be_selected(self):
  h=handoff();h['rows'][0]['direction']='output';r=collect(h,self.q,FakeClient(),context())
  with self.assertRaisesRegex(ValueError,'reference_direction_mismatch'):finalize(r,decisions(r),h,'d','r')

 def test_invalid_exchange_payload_remains_an_unusable_candidate(self):
  request = {'queries': [{'activity_id': 'power', 'process_uuids': [A]}]}
  entity = FakeClient().call('data/get', {'@id': A})
  ref = entity['exchanges'][0]
  for exchanges in (None, {}, [ref, None], [ref, {'isQuantitativeReference': 'true'}],
                    [{**ref, 'unit': 'kWh'}], [{**ref, 'flow': []}],
                    [{**ref, 'flowProperty': 1}]):
   with self.subTest(exchanges=exchanges):
    process = {**entity, 'exchanges': exchanges}
    client = FakeClient()
    original_call = client.call
    with patch.object(client, 'call', side_effect=lambda method, params:
                      process if method == 'data/get' else original_call(method, params)):
     report = collect(self.h, request, client, context())
    candidate = report['rows'][0]['candidates'][0]
    self.assertIn('reference_exchange_invalid', candidate['issues'])
    self.assertIsNone(candidate['actual_reference']['reference_flow_uuid'])
    self.assertEqual(review_process({}, process)['status'], 'reference_exchange_invalid')

 def test_invalid_direction_does_not_block_another_candidate(self):
  client = FakeClient()
  original = client.call
  def malformed(method, params):
   result = original(method, params)
   if method == 'data/get' and params['@id'] == B:
    result['exchanges'][0]['isInput'] = 0
   return result
  with patch.object(client, 'call', side_effect=malformed):
   report = collect(self.h, self.q, client, context())
  valid, invalid = report['rows'][0]['candidates']
  self.assertEqual(valid, self.report['rows'][0]['candidates'][0])
  self.assertIn('reference_exchange_invalid', invalid['issues'])
  self.assertIsNone(invalid['actual_reference']['reference_is_input'])
  result, mappings, _ = finalize(report, decisions(report), self.h, 'd', 'r')
  self.assertEqual(result['selected_count'], 1)
  self.assertEqual(mappings[0]['process_uuid'], A)
  report['rows'][0]['candidates'].reverse()
  with self.assertRaisesRegex(ValueError, 'reference_exchange_invalid'):
   finalize(report, decisions(report), self.h, 'd', 'r')

 def test_density_requires_source_and_correct_dimensions(self):
  h=handoff();h['rows'][0]['unit']='L';c=FakeClient();original=c.call
  def call(m,p):
   v=original(m,p)
   if m=='data/get':v['exchanges'][0]['unit']['name']='kg'
   return v
  c.call=call;r=collect(h,self.q,c,context());ds=decisions(r);ds[0].update(conversion_type='density',density_kg_per_l='1',density_source='fictional',density_evidence_class='scenario')
  _,maps,_=finalize(r,ds,h,'d','r');self.assertEqual(maps[0]['conversion_factor'],1);self.assertEqual(maps[0]['review_status'],'pending')
  ds[0]['density_source']=''
  with self.assertRaisesRegex(ValueError,'density_source'):finalize(r,ds,h,'d','r')
  h['rows'][0]['unit'] = 'mL'
  r = collect(h, self.q, c, context())
  ds = decisions(r)
  ds[0].update(conversion_type='density', density_kg_per_l='5e-324',
               density_source='fictional', density_evidence_class='scenario')
  with self.assertRaisesRegex(ValueError, 'power: density conversion: numeric underflow'):
   finalize(r, ds, h, 'd', 'r')
 def cycle_review(self, p):
  inventory = p / 'inventory.csv'
  source = SCRIPTS.parent / 'assets/examples/synthetic-cycles/constant.json'
  subprocess.run([sys.executable, str(SCRIPTS / 'cyclic_foreground.py'), str(source),
                  '--inventory-csv', str(inventory)], check=True, capture_output=True)
  manifest = p / 'inventory.csv.manifest.json'
  query = {'queries': [{'activity_id': 'ultrasound-1', 'process_uuids': [A]}]}
  handoff = load_handoff(inventory, manifest)
  report = collect(handoff, query, FakeClient(), context())
  return inventory, manifest, handoff, report

 def test_isolated_mapping_finalize_rejects_duplicate_and_recovers(self):
  with tempfile.TemporaryDirectory() as tmp:
   p = Path(tmp)
   inventory, manifest, _, report = self.cycle_review(p)
   review = p / 'review.json'
   write_csv(p/'decisions.csv', DECISION_FIELDS, decisions(report))
   cmd = [sys.executable, '-I', str(SCRIPTS / 'mapping_review.py'), 'finalize',
          '--inventory', str(inventory), '--manifest', str(manifest), '--review', str(review),
          '--decisions', str(p/'decisions.csv'), '--output-dir', str(p/'result')]
   raw = json.dumps(report).encode()
   key = b'"database":'
   review.write_bytes(raw.replace(key, key + b'"other", ' + key, 1))
   bad = subprocess.run(cmd, cwd=p, capture_output=True)
   self.assertEqual(bad.returncode, 1)
   self.assertIn(b"duplicate JSON key 'database'", bad.stderr)
   self.assertFalse((p/'result').exists())
   review.write_bytes(raw)
   restored = subprocess.run(cmd, cwd=p, capture_output=True)
   self.assertEqual(restored.returncode, 0, restored.stderr)
   result = load_handoff(inventory, manifest, p/'result/mapping.csv', p/'result/assignments.csv')
   power = next(row for row in result['rows'] if row['activity_id']=='ultrasound-1')
   self.assertEqual(power['mapping_type'], 'proxy')
   self.assertIn('pending_human_review', power['issues'])

 def test_output_is_compatible_with_existing_handoff(self):
  with tempfile.TemporaryDirectory() as tmp:
   p = Path(tmp)
   inv, manifest, h, report = self.cycle_review(p)
   _, m, a = finalize(report, decisions(report), h, 'd', 'r')
   write_csv(p/'mapping.csv',MAPPING_FIELDS,m);write_csv(p/'assignments.csv',['activity_id','mapping_id'],a)
   new=load_handoff(inv,manifest,p/'mapping.csv',p/'assignments.csv');selected=next(x for x in new['rows'] if x['activity_id']=='ultrasound-1')
   self.assertIn('pending_human_review',selected['issues']);self.assertEqual(selected['mapping_type'],'proxy');self.assertTrue(any(x['mapping_type']=='unmapped' for x in new['rows']))
if __name__=='__main__':unittest.main()
