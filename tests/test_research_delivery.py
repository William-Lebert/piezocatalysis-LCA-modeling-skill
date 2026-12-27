import copy,csv,hashlib,importlib.util,json,subprocess,sys,tempfile,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1];SCRIPTS=ROOT/'piezocatalysis-lca-modeling/scripts';sys.path.insert(0,str(SCRIPTS))
import research_delivery
from research_delivery import assemble, verify, candidate_matches_plan, candidate_conversion_matches_plan
from result_coverage import contribution_summary
from inventory_handoff import load_handoff
from cycle_model_plan import preflight
from mapping_review import DECISION_FIELDS, MAPPING_FIELDS, collect, decision_rows, finalize, write_csv
class DeliveryTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.dir=Path(self.tmp.name);self.fg=ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-evidence/foreground.json';self.inv=self.dir/'inventory.csv';self.man=Path(str(self.inv)+'.manifest.json')
  proc=subprocess.run([sys.executable,str(SCRIPTS/'cyclic_foreground.py'),str(self.fg),'--inventory-csv',str(self.inv)],capture_output=True,text=True);self.assertEqual(proc.returncode,0,proc.stderr)
  self.spec={'schema_version':'piezolca.research-delivery/1','title':'Synthetic test','license_note':'fictional only','artifacts':{'foreground':str(self.fg),'inventory':str(self.inv),'inventory_manifest':str(self.man)},'evidence_sources':{}}
 def tearDown(self):self.tmp.cleanup()
 def test_partial_delivery_explicit_gaps_and_replay(self):
  out = self.dir / 'bundle'
  with patch('socket.socket.connect', side_effect=AssertionError('delivery must run offline')) as connect, \
       patch('subprocess.Popen', side_effect=AssertionError('delivery must not launch a calculation')) as spawn:
   r = assemble(self.spec, self.dir, out)
   self.assertEqual(r['status'], 'review_required')
   self.assertTrue(any('not supplied' in warning for warning in r['warnings']))
   self.assertFalse((out / 'lcia-results.csv').exists())
   self.assertEqual(verify(out)['status'], 'hashes_match')
   replay = json.loads((out / 'replay-spec.json').read_text())
   r2 = assemble(replay, out, self.dir / 'replayed')
   self.assertEqual(r2['warnings'], r['warnings'])
   connect.assert_not_called()
   spawn.assert_not_called()
  self.assertIn('不会重新运行 openLCA',(out/'README.md').read_text());self.assertIn('100 mg 水相表观污染物去除',(out/'methods.md').read_text())

 def test_delivery_with_missing_required_artifact_stays_blocked(self):
  del self.spec['artifacts']['inventory_manifest']
  out = self.dir / 'missing-required'
  with self.assertRaisesRegex(ValueError, 'required artifact missing: inventory_manifest'):
   assemble(self.spec, self.dir, out)
  self.assertFalse(out.exists())

 def test_assembly_validates_the_packaged_input_bytes(self):
  out = self.dir / 'bundle'
  def change_source_after_read(*args, **kwargs):
   checked = load_handoff(*args, **kwargs)
   self.inv.write_bytes(b'changed while assembling')
   return checked

  original = self.inv.read_bytes()
  with patch.object(research_delivery, 'load_handoff', side_effect=change_source_after_read):
   assemble(self.spec, self.dir, out)
  self.assertEqual((out / 'artifacts/inventory.csv').read_bytes(), original)
  self.assertEqual(verify(out)['status'], 'hashes_match')

 def test_write_failure_leaves_no_partial_delivery(self):
  out = self.dir / 'bundle'
  write_text = Path.write_text

  def fail_on_manifest(path, *args, **kwargs):
   if path.name == 'delivery-manifest.json':
    raise OSError('simulated write failure')
   return write_text(path, *args, **kwargs)

  with patch.object(Path, 'write_text', fail_on_manifest):
   with self.assertRaisesRegex(OSError, 'simulated write failure'):
    assemble(self.spec, self.dir, out)
  self.assertFalse(out.exists())
  assemble(self.spec, self.dir, out)
  with self.assertRaises(FileExistsError):
   assemble(self.spec, self.dir, out)
  self.assertEqual(verify(out)['status'], 'hashes_match')

 def test_evidence_sources_require_their_audit(self):
  spec = dict(self.spec, evidence_sources={'unverified': str(self.inv)})
  with self.assertRaisesRegex(ValueError, 'require an evidence spec and report'):
   assemble(spec, self.dir, self.dir / 'bundle')
  self.assertFalse((self.dir / 'bundle').exists())

 def test_verify_rejects_artifact_symlinks(self):
  out = self.dir / 'bundle'
  assemble(self.spec, self.dir, out)
  artifact = out / 'artifacts/inventory.csv'
  target = artifact.with_name('alias-target.csv')
  artifact.rename(target)
  try:
   artifact.symlink_to(target.name)
  except (OSError, NotImplementedError):
   self.skipTest('file symlink creation is unavailable')
  with self.assertRaisesRegex(ValueError, 'delivery file missing or changed'):
   verify(out)

 def test_verify_requires_the_artifact_name_assigned_to_its_role(self):
  out = self.dir / 'bundle'
  manifest = assemble(self.spec, self.dir, out)
  path = out / 'replay-spec.json'
  replay = json.loads(path.read_text())
  old_name = replay['artifacts']['inventory']
  new_name = 'artifacts/renamed.csv'
  (out / old_name).rename(out / new_name)
  replay['artifacts']['inventory'] = new_name
  raw = json.dumps(replay).encode()
  path.write_bytes(raw)
  for item in manifest['files']:
   if item['role'] == 'inventory':
    item['path'] = new_name
   if item['role'] == 'generated_replay-spec.json':
    item['sha256'] = hashlib.sha256(raw).hexdigest()
  (out / 'delivery-manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
  with self.assertRaisesRegex(ValueError, 'invalid replay artifact path: inventory'):
   verify(out)

 def test_tampered_bundle_is_detected(self):
  out=self.dir/'bundle';assemble(self.spec,self.dir,out);(out/'methods.md').write_text('modified')
  with self.assertRaisesRegex(ValueError,'changed'):verify(out)
 def test_archived_spec_and_replay_must_describe_the_same_study(self):
  out=self.dir/'bundle';manifest=assemble(self.spec,self.dir,out)
  source=dict(self.spec,title='A different study')
  raw=json.dumps(source).encode()
  (out/'source-spec.json').write_bytes(raw)
  for item in manifest['files']:
   if item['role']=='generated_source-spec.json':
    item['sha256']=hashlib.sha256(raw).hexdigest()
  (out/'delivery-manifest.json').write_text(json.dumps(manifest),encoding='utf-8')
  with self.assertRaisesRegex(ValueError,'source and replay'):verify(out)

 def test_source_and_replay_keep_boolean_metadata_distinct_from_numbers(self):
  self.spec['study'] = {'reviewed': False, 'replicates': 1}
  source = dict(self.spec, study={'reviewed': 0, 'replicates': 1})
  raw = json.dumps(source).encode()
  out = self.dir/'delivery'
  with self.subTest(entry='assemble'):
   with self.assertRaisesRegex(ValueError, 'original source specification'):
    assemble(self.spec, self.dir, self.dir/'mismatch', spec_raw=raw)
   self.assertFalse((self.dir/'mismatch').exists())
  equivalent = dict(self.spec, study={'replicates': 1.0, 'reviewed': False})
  manifest = assemble(self.spec, self.dir, out, spec_raw=json.dumps(equivalent).encode())
  self.assertEqual(verify(out)['status'], 'hashes_match')
  (out/'source-spec.json').write_bytes(raw)
  item = next(x for x in manifest['files'] if x['role']=='generated_source-spec.json')
  item['sha256'] = hashlib.sha256(raw).hexdigest()
  (out/'delivery-manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
  with self.subTest(entry='verify'), self.assertRaisesRegex(ValueError, 'source and replay'):
   verify(out)

 def test_assembly_spec_rejects_duplicate_artifact_paths(self):
  raw = json.dumps(self.spec).encode().replace(
      b'"inventory":', b'"inventory": "different.csv", "inventory":', 1)
  self.assertEqual(json.loads(raw), self.spec)
  output = self.dir / 'duplicate-spec-delivery'
  with self.assertRaisesRegex(ValueError, "duplicate JSON key 'inventory'"):
   assemble(self.spec, self.dir, output, spec_raw=raw)
  self.assertFalse(output.exists())

 def test_delivery_verification_rejects_duplicate_control_keys(self):
  for name, key in (('source-spec.json', 'inventory'), ('replay-spec.json', 'inventory'),
                    ('delivery-manifest.json', 'status')):
   with self.subTest(file=name):
    out = self.dir / name
    manifest = assemble(self.spec, self.dir, out)
    path = out / name
    raw = path.read_bytes()
    field = f'"{key}":'.encode()
    changed = raw.replace(field, field + b'"conflicting value", ' + field, 1)
    self.assertNotEqual(raw, changed)
    self.assertEqual(json.loads(raw), json.loads(changed))
    if name != 'delivery-manifest.json':
     entry = next(item for item in manifest['files'] if item['path'] == name)
     entry['sha256'] = hashlib.sha256(changed).hexdigest()
     (out / 'delivery-manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
    path.write_bytes(changed)
    with self.assertRaisesRegex(ValueError, f"duplicate JSON key '{key}'"):
     verify(out)
    cli = subprocess.run([sys.executable, str(SCRIPTS / 'piezolca.py'), 'verify-delivery', str(out)],
                         capture_output=True, text=True)
    self.assertEqual(cli.returncode, 1, cli.stdout)
    self.assertIn(f"duplicate JSON key '{key}'", cli.stderr)
 def test_case_only_evidence_source_ids_are_rejected_before_copying(self):
  spec=dict(self.spec,evidence_sources={'Data':str(self.inv),'data':str(self.inv)})
  out=self.dir/'bundle'
  with self.assertRaisesRegex(ValueError,'ignoring letter case'):assemble(spec,self.dir,out)
  self.assertFalse(out.exists())
 def test_empty_manifest_does_not_pass_verification(self):
  out=self.dir/'bundle';assemble(self.spec,self.dir,out);p=out/'delivery-manifest.json';m=json.loads(p.read_text());m['files']=[];p.write_text(json.dumps(m))
  with self.assertRaisesRegex(ValueError,'missing or duplicate artifact roles'):verify(out)
 def test_manifest_path_traversal_rejected(self):
  out=self.dir/'bundle';assemble(self.spec,self.dir,out);p=out/'delivery-manifest.json';m=json.loads(p.read_text());m['files'][0]['path']='../escape';p.write_text(json.dumps(m))
  with self.assertRaisesRegex(ValueError,'invalid or duplicate'):verify(out)
 def test_bad_inventory_and_mismatched_foreground_fail(self):
  self.inv.write_text(self.inv.read_text()+'changed')
  with self.assertRaisesRegex(ValueError,'inventory does not match'):assemble(self.spec,self.dir,self.dir/'bundle')
  self.assertFalse((self.dir/'bundle').exists())
 def test_rehashed_inventory_cannot_relabel_evidence_or_source(self):
  for field,value in (('evidence_class','measured'),('source','fabricated lab record')):
   with self.subTest(field=field):
    raw=self.inv.read_bytes();manifest=self.man.read_bytes()
    with self.inv.open(newline='') as f:
     reader=csv.DictReader(f);fields=reader.fieldnames;rows=list(reader)
    rows[0][field]=value
    with self.inv.open('w',newline='') as f:
     writer=csv.DictWriter(f,fieldnames=fields);writer.writeheader();writer.writerows(rows)
    m=json.loads(manifest);m['inventory_sha256']=hashlib.sha256(self.inv.read_bytes()).hexdigest();self.man.write_text(json.dumps(m))
    with self.assertRaisesRegex(ValueError,'evidence class or source differs'):assemble(self.spec,self.dir,self.dir/('bad-'+field))
    self.inv.write_bytes(raw);self.man.write_bytes(manifest)
 def test_source_outer_whitespace_matches_csv_normalization(self):
  fg=json.loads(self.fg.read_text());fg['preparation_activities'][0]['quantity']['source']='  synthetic scenario  '
  foreground=self.dir/'foreground-spaced.json';foreground.write_text(json.dumps(fg));inv=self.dir/'spaced.csv'
  p=subprocess.run([sys.executable,str(SCRIPTS/'cyclic_foreground.py'),str(foreground),'--inventory-csv',str(inv)],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr)
  spec=copy.deepcopy(self.spec);spec['artifacts'].update(foreground=str(foreground),inventory=str(inv),inventory_manifest=str(inv)+'.manifest.json')
  self.assertEqual(assemble(spec,self.dir,self.dir/'spaced-bundle')['status'],'review_required')
 def test_disposal_manifest_cannot_lend_evidence_to_legacy_foreground(self):
  manifest=json.loads(self.man.read_text())
  manifest['campaign']['final_recovered_fate']={'route':'invented','source':'invented','evidence_class':'scenario'}
  self.man.write_text(json.dumps(manifest))
  with self.assertRaisesRegex(ValueError,'disposal evidence'):
   assemble(self.spec,self.dir,self.dir/'bundle')
  self.assertFalse((self.dir/'bundle').exists())
 def test_incomplete_pairs_fail(self):
  for role in ('mapping','evidence_spec','domain_report','coverage','plot_data','cycle_plot_data','candidate_review'):
   with self.subTest(role=role):
    spec=copy.deepcopy(self.spec);spec['artifacts'][role]=str(self.fg)
    with self.assertRaises(ValueError):assemble(spec,self.dir,self.dir/('out-'+role))
 def test_real_evidence_and_domain_report_are_rebuilt(self):
  ex=ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-evidence';ev=self.dir/'evidence.json';dr=self.dir/'domain-report.json'
  run=subprocess.run([sys.executable,str(SCRIPTS/'evidence_chain.py'),str(ex/'evidence.json'),'--foreground',str(self.fg),'--inventory',str(self.inv),'--manifest',str(self.man)],capture_output=True,text=True);self.assertEqual(run.returncode,0,run.stderr);ev.write_text(run.stdout)
  run=subprocess.run([sys.executable,str(SCRIPTS/'piezocatalysis_checks.py'),str(ex/'protocol.json'),'--foreground',str(self.fg),'--evidence',str(ev),'--domain',str(ex/'domain.json')],capture_output=True,text=True);self.assertEqual(run.returncode,0,run.stderr);dr.write_text(run.stdout)
  self.spec['artifacts'].update(evidence_spec=str(ex/'evidence.json'),evidence_report=str(ev),domain_protocol=str(ex/'protocol.json'),domain_input=str(ex/'domain.json'),domain_report=str(dr))
  self.spec['evidence_sources']={'synthetic-lab':str(ex/'synthetic-observations.csv')}
  out=self.dir/'linked';r=assemble(self.spec,self.dir,out);self.assertTrue(any('rebuilt from supplied CSV' in c for c in r['checks']));self.assertTrue(any('ph_adjustment' in w for w in r['warnings']))
  self.assertEqual(verify(out)['verified_files'],len(r['files']))
  manifest=out/'delivery-manifest.json'
  for role in ('evidence_report','evidence_source:synthetic-lab'):
   with self.subTest(omitted=role):
    missing=dict(r,files=[item for item in r['files'] if item['role']!=role])
    manifest.write_text(json.dumps(missing),encoding='utf-8')
    with self.assertRaisesRegex(ValueError,role):verify(out)
  bad=json.loads(dr.read_text());bad['issues']=[];dr.write_text(json.dumps(bad))
  with self.assertRaisesRegex(ValueError,'domain report differs'):assemble(self.spec,self.dir,self.dir/'bad')
 def test_evidence_source_hash_mismatch_fails(self):
  ex=ROOT/'piezocatalysis-lca-modeling/assets/examples/synthetic-evidence';ev=self.dir/'evidence.json'
  run=subprocess.run([sys.executable,str(SCRIPTS/'evidence_chain.py'),str(ex/'evidence.json'),'--foreground',str(self.fg),'--inventory',str(self.inv),'--manifest',str(self.man)],capture_output=True,text=True);self.assertEqual(run.returncode,0,run.stderr);ev.write_text(run.stdout)
  original = ev.read_bytes()
  changed = json.loads(original)
  self.assertEqual(changed['coverage']['unlinked_count'], 0)
  changed['coverage']['unlinked_count'] = False
  ev.write_text(json.dumps(changed), encoding='utf-8')
  self.spec['artifacts'].update(evidence_spec=str(ex/'evidence.json'), evidence_report=str(ev))
  self.spec['evidence_sources'] = {'synthetic-lab':str(ex/'synthetic-observations.csv')}
  with self.subTest(field='unlinked_count'), self.assertRaisesRegex(ValueError, 'evidence audit differs'):
   assemble(self.spec, self.dir, self.dir/'boolean-count')
  ev.write_bytes(original)
  assemble(self.spec, self.dir, self.dir/'restored-evidence')
  bad=self.dir/'raw.csv';bad.write_text('different');self.spec['evidence_sources']={'synthetic-lab':str(bad)}
  with self.assertRaisesRegex(ValueError,'source hash mismatch'):assemble(self.spec,self.dir,self.dir/'bad')
 def test_calculation_cannot_silently_use_two_functional_units(self):
  calc={'setup':{'amount':2},'impacts':[{'category':{'@id':'c','name':'fictional','refUnit':'kg'},'amount':2}]}
  coverage={'schema_version':'piezolca.result-coverage/1','calculation':calc};(self.dir/'calc.json').write_text(json.dumps(calc));(self.dir/'coverage.json').write_text(json.dumps(coverage))
  self.spec['artifacts'].update(calculation=str(self.dir/'calc.json'),coverage=str(self.dir/'coverage.json'))
  with self.assertRaisesRegex(ValueError,'exactly one'):assemble(self.spec,self.dir,self.dir/'bundle')
 def test_selected_candidate_reference_must_match_plan_details(self):
  candidate={'process_uuid':'p','name':'process','process_version':'1','process_type':'LCI_RESULT','geography':'CN','reference_flow_uuid':'f','reference_product':'product','flow_property_uuid':'prop','unit_uuid':'u','reference_is_input':False,'dataset_unit':'kg'}
  plan={k:v for k,v in candidate.items() if k!='dataset_unit'};plan['unit_name']='kg'
  self.assertTrue(candidate_matches_plan(candidate,plan));plan['geography']='GLO';self.assertFalse(candidate_matches_plan(candidate,plan));plan['geography']='CN';plan['unit_name']='g';self.assertFalse(candidate_matches_plan(candidate,plan))

 def test_direct_unit_conversion_matches_legacy_mapping(self):
  reviewed = {'conversion_type': 'unit', 'conversion_factor': 0.001}
  self.assertTrue(candidate_conversion_matches_plan(reviewed, {'conversion_factor': '0.001000'}))
  self.assertFalse(candidate_conversion_matches_plan(reviewed, {'conversion_factor': '0.01'}))
  self.assertFalse(candidate_conversion_matches_plan(reviewed, {'conversion_type': 'density', 'conversion_factor': '0.001'}))

 def _reviewed_delivery_mapping(self, dataset_unit):
  activity_id = 'clean-water-1'
  process_id = '11111111-1111-4111-8111-111111111111'
  location_id = '22222222-2222-4222-8222-222222222222'
  reference = {'isQuantitativeReference': True, 'isInput': False,
               'flow': {'@id': process_id, 'name': 'cleaning liquid'},
               'flowProperty': {'@id': process_id}, 'unit': {'@id': process_id, 'name': dataset_unit}}
  entities = {
      process_id: {'@type': 'Process', '@id': process_id, 'name': 'synthetic supply',
                   'version': '1', 'processType': 'LCI_RESULT', 'location': {'@id': location_id},
                   'exchanges': [reference]},
      location_id: {'@type': 'Location', '@id': location_id, 'code': 'CN'},
  }

  def call(method, params):
   if method == 'data/get/descriptors':
    return [{'@id': process_id, 'name': 'synthetic supply', 'location': 'CN'}]
   self.assertEqual(method, 'data/get')
   return entities[params['@id']]

  client = SimpleNamespace(call=call)
  context = {'database': ' Fictional ', 'database_version': ' 1 ', 'system_model': ' synthetic '}
  bare = load_handoff(self.inv, self.man)
  review = collect(bare, {'queries': [{'activity_id': activity_id, 'process_uuids': [process_id]}]}, client, context)
  decisions = list(decision_rows(review))
  decisions[0].update(decision='selected', match_type='proxy', rationale='fictional proxy',
                      expected_bias='unknown', geography_rationale='fictional CN',
                      technology_rationale='fictional supplier', reviewer='synthetic reviewer',
                      review_date='2026-01-01')
  if dataset_unit in ('kg', 'g'):
   decisions[0].update(conversion_type='density', density_kg_per_l='1.25',
                       density_source='fictional source A', density_evidence_class='scenario')
  review_path = self.dir / 'review.json'
  review_path.write_text(json.dumps(review), encoding='utf-8')
  decisions_path = self.dir / 'decisions.csv'
  write_csv(decisions_path, DECISION_FIELDS, decisions)
  record, mappings, assignments = finalize(review, decisions, bare,
       hashlib.sha256(decisions_path.read_bytes()).hexdigest(), hashlib.sha256(review_path.read_bytes()).hexdigest())
  record_path = self.dir / 'record.json'
  record_path.write_text(json.dumps(record), encoding='utf-8')
  assignments_path = self.dir / 'assignments.csv'
  write_csv(assignments_path, ['activity_id', 'mapping_id'], assignments)
  self.spec['artifacts'].update(candidate_review=str(review_path), candidate_decisions=str(decisions_path),
                                candidate_record=str(record_path))
  return client, mappings[0], assignments_path

 def _delivery_plan(self, case, client, mapping, assignments_path):
  mapping_path = self.dir / (case + '.csv')
  write_csv(mapping_path, MAPPING_FIELDS, [{**mapping, 'review_status': 'reviewed'}])
  handoff = load_handoff(self.inv, self.man, mapping_path, assignments_path)
  plan = preflight(handoff, client, mapping['database'].strip())
  plan_path = self.dir / (case + '-plan.json')
  plan_path.write_text(json.dumps(plan), encoding='utf-8')
  self.spec['artifacts'].update(mapping=str(mapping_path), assignments=str(assignments_path),
                                model_plan=str(plan_path))
  selected, = (row for row in plan['rows'] if row['activity_id'] == 'clean-water-1')
  self.assertEqual(selected['status'], 'preflight_matches_review_still_required')
  return selected

 def test_mapping_decisions_and_plan_distinguish_flags_counts_and_amounts(self):
  client, mapping, assignments = self._reviewed_delivery_mapping('L')
  self._delivery_plan('water', client, mapping, assignments)
  plan_path = Path(self.spec['artifacts']['model_plan'])
  record_path = Path(self.spec['artifacts']['candidate_record'])
  plan = json.loads(plan_path.read_bytes())
  record = json.loads(record_path.read_bytes())
  row = next(r for r in plan['rows'] if r['activity_id']=='clean-water-1')
  for path, doc, target, key, value, error in (
      (record_path, record, record, 'selected_count', True, 'candidate record differs'),
      (plan_path, plan, row, 'amount_per_functional_unit', True, 'row differs from inventory'),
      (plan_path, plan, row, 'dataset_amount_per_functional_unit', True, 'incorrectly marks mapping'),
      (plan_path, plan, row['actual_reference'], 'reference_is_input', 0, 'reference details differ')):
   with self.subTest(field=key), patch.dict(target, {key:value}):
    path.write_text(json.dumps(doc), encoding='utf-8')
    with self.assertRaisesRegex(ValueError, error):
     assemble(self.spec, self.dir, self.dir/key)
    self.assertFalse((self.dir/key).exists())
   path.write_text(json.dumps(doc), encoding='utf-8')
  row.update(amount_per_functional_unit=1, dataset_amount_per_functional_unit=1)
  plan_path.write_text(json.dumps(plan), encoding='utf-8')
  assemble(self.spec, self.dir, self.dir/'restored')
  self.assertEqual(verify(self.dir/'restored')['status'], 'hashes_match')

 def test_delivered_model_plan_rejects_duplicate_database(self):
  client, mapping, assignments_path = self._reviewed_delivery_mapping('L')
  self._delivery_plan('reviewed', client, mapping, assignments_path)
  path = Path(self.spec['artifacts']['model_plan'])
  raw = b'\xef\xbb\xbf' + path.read_bytes() + b'\r\n'
  path.write_bytes(raw)
  valid = self.dir / 'reviewed-delivery'
  manifest = assemble(self.spec, self.dir, valid)
  entry = next(item for item in manifest['files'] if item['role'] == 'model_plan')
  self.assertEqual(entry['sha256'], hashlib.sha256(raw).hexdigest())
  self.assertEqual((valid / entry['path']).read_bytes(), raw)
  changed = raw.replace(b'"database":', b'"database": "different database", "database":', 1)
  self.assertNotEqual(changed, raw)
  self.assertEqual(json.loads(changed), json.loads(raw))
  path.write_bytes(changed)
  output = self.dir / 'duplicate-plan-delivery'
  with self.assertRaisesRegex(ValueError, "duplicate JSON key 'database'"):
   assemble(self.spec, self.dir, output)
  self.assertFalse(output.exists())

 def test_selected_density_and_provenance_must_match_the_delivered_plan(self):
  client, mapping, assignments_path = self._reviewed_delivery_mapping('kg')
  for case, changes in (
      ('same', {'conversion_factor': '1.2500', 'density_kg_per_l': '1.250'}),
      ('different-density', {'conversion_factor': '2.5', 'density_kg_per_l': '2.5'}),
      ('different-source', {'density_source': 'fictional source B'}),
      ('different-evidence', {'density_evidence_class': 'reported'}),
  ):
   with self.subTest(case=case):
    mapped = self._delivery_plan(case, client, {**mapping, **changes}, assignments_path)
    self.assertEqual(mapped['amount_per_functional_unit'], 1)
    self.assertEqual(mapped['dataset_amount_per_functional_unit'], 2.5 if case == 'different-density' else 1.25)
    output = self.dir / (case + '-delivery')
    if case == 'same':
     assemble(self.spec, self.dir, output)
     self.assertEqual(verify(output)['status'], 'hashes_match')
    else:
     with self.assertRaisesRegex(ValueError, 'candidate conversion differs from model plan: clean-water-1'):
      assemble(self.spec, self.dir, output)
     self.assertFalse(output.exists())

 def test_density_conversion_overflow_is_rejected_before_export_and_delivery(self):
  client, mapping, assignments = self._reviewed_delivery_mapping('g')
  self.assertEqual(mapping['conversion_factor'], 1250)
  mapped = self._delivery_plan('finite-density', client, mapping, assignments)
  self.assertEqual(mapped['dataset_amount_per_functional_unit'], 1250)
  valid_delivery = self.dir / 'finite-delivery'
  assemble(self.spec, self.dir, valid_delivery)
  self.assertEqual(verify(valid_delivery)['status'], 'hashes_match')
  for role in ('mapping', 'assignments', 'model_plan'):
   del self.spec['artifacts'][role]

  artifacts = self.spec['artifacts']
  decisions_path = Path(artifacts['candidate_decisions'])
  record_path = Path(artifacts['candidate_record'])
  with decisions_path.open(encoding='utf-8', newline='') as stream:
   choices = list(csv.DictReader(stream))
  choices[0]['density_kg_per_l'] = '1e308'
  with decisions_path.open('w', encoding='utf-8', newline='') as stream:
   writer = csv.DictWriter(stream, fieldnames=DECISION_FIELDS)
   writer.writeheader()
   writer.writerows(choices)
  record = json.loads(record_path.read_bytes())
  record['decisions_sha256'] = hashlib.sha256(decisions_path.read_bytes()).hexdigest()
  record['records'][0]['density_kg_per_l'] = '1e308'
  record_path.write_text(json.dumps(record), encoding='utf-8')
  spec_path = self.dir / 'delivery.json'
  spec_path.write_text(json.dumps(self.spec), encoding='utf-8')

  commands = (('finalize', [str(SCRIPTS/'mapping_review.py'), 'finalize',
                            '--inventory', str(self.inv), '--manifest', str(self.man),
                            '--review', artifacts['candidate_review'], '--decisions', str(decisions_path)]),
              ('assemble', [str(SCRIPTS/'research_delivery.py'), 'assemble', str(spec_path)]))
  for entry, command in commands:
   with self.subTest(entry=entry):
    output = self.dir / f'overflow-{entry}'
    result = subprocess.run([sys.executable, *command, '--output-dir', str(output)],
                            capture_output=True, text=True)
    self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
    self.assertIn('clean-water-1: density conversion: non-finite result', result.stderr)
    self.assertFalse(output.exists())

 def test_candidate_database_context_must_match_the_delivered_plan(self):
  client, mapping, assignments_path = self._reviewed_delivery_mapping('L')
  for case, changes in (
      ('same', {}),
      ('different-database', {'database': 'Other fictional database'}),
      ('different-version', {'database_version': '2'}),
      ('different-system-model', {'system_model': 'other allocation'}),
  ):
   with self.subTest(case=case):
    selected = self._delivery_plan(case, client, {**mapping, **changes}, assignments_path)
    self.assertEqual(selected['dataset_amount_per_functional_unit'], 1)
    output = self.dir / (case + '-delivery')
    if case == 'same':
     assemble(self.spec, self.dir, output)
     self.assertEqual(verify(output)['status'], 'hashes_match')
    else:
     with self.assertRaisesRegex(ValueError, 'candidate database context differs from model plan: clean-water-1'):
      assemble(self.spec, self.dir, output)
     self.assertFalse(output.exists())

 def test_candidate_review_and_record_reject_duplicate_json_keys(self):
  self._reviewed_delivery_mapping('L')
  artifacts = self.spec['artifacts']
  for role, key, first_value in (
      ('candidate_review', 'database', 'different database'),
      ('candidate_record', 'decision', 'rejected'),
  ):
   with self.subTest(role=role):
    spec = {**self.spec, 'artifacts': dict(artifacts)}
    raw = Path(artifacts[role]).read_bytes()
    field = f'"{key}":'.encode()
    duplicate = raw.replace(field, field + json.dumps(first_value).encode() + b', ' + field, 1)
    self.assertNotEqual(duplicate, raw)
    changed = self.dir / (role + '-duplicate.json')
    changed.write_bytes(duplicate)
    spec['artifacts'][role] = str(changed)
    if role == 'candidate_review':
     record = json.loads(Path(artifacts['candidate_record']).read_bytes())
     record['review_sha256'] = hashlib.sha256(duplicate).hexdigest()
     record_path = self.dir / 'record-with-matching-digest.json'
     record_path.write_text(json.dumps(record), encoding='utf-8')
     spec['artifacts']['candidate_record'] = str(record_path)
    output = self.dir / (role + '-delivery')
    with self.assertRaisesRegex(ValueError, f"duplicate JSON key '{key}'"):
     assemble(spec, self.dir, output)
    self.assertFalse(output.exists())

 def test_candidate_record_database_context_must_match_the_review(self):
  self._reviewed_delivery_mapping('L')
  output = self.dir / 'matched-review-without-plan'
  assemble(self.spec, self.dir, output)
  self.assertEqual(verify(output)['status'], 'hashes_match')

  record_path = Path(self.spec['artifacts']['candidate_record'])
  record = json.loads(record_path.read_bytes())
  record['database_user_asserted']['database_version'] = 'unrelated version'
  record_path.write_text(json.dumps(record), encoding='utf-8')
  output = self.dir / 'unmatched-review-without-plan'
  with self.assertRaisesRegex(ValueError, 'candidate record differs from reviewed inputs: database_user_asserted'):
   assemble(self.spec, self.dir, output)
  self.assertFalse(output.exists())

 def test_candidate_mapping_type_must_match_the_delivered_plan(self):
  client, mapping, assignments_path = self._reviewed_delivery_mapping('L')
  for planned_type in ('proxy', 'exact', 'constructed'):
   with self.subTest(planned_type=planned_type):
    planned = self._delivery_plan(planned_type, client, {**mapping, 'match_type': planned_type}, assignments_path)
    self.assertEqual(planned['mapping_type'], planned_type)
    self.assertEqual(planned['dataset_amount_per_functional_unit'], 1)
    output = self.dir / (planned_type + '-delivery')
    if planned_type == 'proxy':
     manifest = assemble(self.spec, self.dir, output)
     self.assertIn('Proxy or constructed mapping: clean-water-1', manifest['warnings'])
     self.assertEqual(verify(output)['status'], 'hashes_match')
    else:
     with self.assertRaisesRegex(ValueError, 'candidate mapping type differs from model plan: clean-water-1'):
      assemble(self.spec, self.dir, output)
     self.assertFalse(output.exists())

 def test_decision_csv_format_agrees_for_finalize_and_delivery(self):
  self._reviewed_delivery_mapping('L')
  review_path = self.spec['artifacts']['candidate_review']
  decisions_path = Path(self.spec['artifacts']['candidate_decisions'])
  record_path = Path(self.spec['artifacts']['candidate_record'])
  original = decisions_path.read_bytes().rstrip(b'\r\n')
  original_record = json.loads(record_path.read_bytes())
  self.assertTrue(original.endswith(b','))
  spec_path = self.dir / 'delivery.json'
  spec_path.write_text(json.dumps(self.spec), encoding='utf-8')

  def finalize_cli(output):
   return subprocess.run([sys.executable, str(SCRIPTS/'mapping_review.py'), 'finalize',
                          '--inventory', str(self.inv), '--manifest', str(self.man),
                          '--review', review_path, '--decisions', str(decisions_path),
                          '--output-dir', str(output)], capture_output=True, text=True)

  def assemble_cli(output):
   return subprocess.run([sys.executable, str(SCRIPTS/'research_delivery.py'), 'assemble',
                          str(spec_path), '--output-dir', str(output)], capture_output=True, text=True)

  with decisions_path.open(encoding='utf-8-sig', newline='') as stream:
   decisions = list(csv.DictReader(stream))
  rationale = 'First line, with comma\nSecond line, with "quoted text"'
  decisions[0]['rationale'] = rationale
  with decisions_path.open('w', encoding='utf-8-sig', newline='') as stream:
   writer = csv.DictWriter(stream, fieldnames=list(reversed(DECISION_FIELDS)))
   writer.writeheader()
   writer.writerows(decisions)
  finalized = self.dir / 'valid-finalized'
  result = finalize_cli(finalized)
  self.assertEqual(result.returncode, 0, result.stderr)
  record_path.write_bytes((finalized/'review-record.json').read_bytes())
  self.assertEqual(json.loads(record_path.read_bytes())['records'][0]['rationale'], rationale)
  delivery = self.dir / 'valid-delivery'
  result = assemble_cli(delivery)
  self.assertEqual(result.returncode, 0, result.stderr)
  self.assertEqual(verify(delivery)['status'], 'hashes_match')

  for case, raw in (('extra-cell', original + b',unexpected\r\n'),
                    ('missing-cell', original[:-1] + b'\r\n'),
                    ('unclosed-quote', original + b'"')):
   decisions_path.write_bytes(raw)
   # A matching digest cannot make a malformed table valid.
   record = {**original_record, 'decisions_sha256': hashlib.sha256(raw).hexdigest()}
   record_path.write_text(json.dumps(record), encoding='utf-8')
   for command in (finalize_cli, assemble_cli):
    with self.subTest(case=case, command=command.__name__):
     output = self.dir / f'{case}-{command.__name__}'
     result = command(output)
     self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
     self.assertIn('malformed decision CSV', result.stderr)
     self.assertIn('line 2', result.stderr)
     self.assertNotIn('Traceback', result.stderr)
     self.assertFalse(output.exists())

 def test_model_plan_cannot_change_mapping_without_changing_inputs(self):
  h=load_handoff(self.inv,self.man);rows=[]
  for x in h['rows']:
   rows.append({'activity_id':x['activity_id'],'flow_name':x['flow_name'],'unit':x['unit'],'direction':x['direction'],'amount_per_functional_unit':x['amount_per_functional_unit'],'mapping_id':x['mapping_id'],'mapping_type':x['mapping_type'],'mapping_user_asserted':x['mapping_user_asserted'],'status':'unresolved','issues':x['issues']})
  plan={'schema_version':'piezolca.cycle-model-plan/1','inventory_sha256':h['inventory_sha256'],'manifest_sha256':h['manifest_sha256'],'mapping_sha256':None,'assignments_sha256':None,'rows':rows,'summary':{'unresolved_rows':len(rows)}}
  plan['rows'][0]['mapping_type']='exact';path=self.dir/'plan.json';path.write_text(json.dumps(plan));self.spec['artifacts']['model_plan']=str(path)
  with self.assertRaisesRegex(ValueError,'mapping differs from handoff'):assemble(self.spec,self.dir,self.dir/'bundle')
 def test_calculation_and_coverage_from_different_runs_rejected(self):
  calc={'setup':{'amount':1},'impacts':[{'category':{'@id':'c','name':'fictional','refUnit':'kg'},'amount':2}],'warnings':[]}
  other=copy.deepcopy(calc);other['impacts'][0]['amount']=3
  coverage={'schema_version':'piezolca.result-coverage/1','calculation':other};(self.dir/'calc.json').write_text(json.dumps(calc));(self.dir/'coverage.json').write_text(json.dumps(coverage))
  self.spec['artifacts'].update(calculation=str(self.dir/'calc.json'),coverage=str(self.dir/'coverage.json'))
  with self.assertRaisesRegex(ValueError,'does not contain the supplied calculation'):assemble(self.spec,self.dir,self.dir/'bundle')
 @unittest.skipUnless(importlib.util.find_spec('matplotlib'),'optional matplotlib not installed')
 def test_cycle_figure_is_rebuilt_and_tampering_is_rejected(self):
  data=self.dir/'cycle-plot.json';fig=self.dir/'figure'
  p=subprocess.run([sys.executable,str(SCRIPTS/'plot_data.py'),'--kind','cycles','--report',str(self.fg),'--output',str(data),'--license-note','fictional'],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr)
  p=subprocess.run([sys.executable,str(SCRIPTS/'plot_report.py'),str(data),'--output-dir',str(fig),'--locale','en','--dpi','72'],capture_output=True,text=True);self.assertEqual(p.returncode,0,p.stderr)
  out=self.dir/'with-cycle'
  self.spec['artifacts'].update(cycle_plot_data=str(data),cycle_plot_dir=str(fig));r=assemble(self.spec,self.dir,out)
  self.assertTrue(any('Cyclic plot data recomputed' in x for x in r['checks']))
  self.assertEqual(verify(out)['verified_files'],len(r['files']))
  role='figure-cycles_chart.png'
  missing=dict(r,files=[item for item in r['files'] if item['role']!=role])
  (out/'delivery-manifest.json').write_text(json.dumps(missing),encoding='utf-8')
  with self.assertRaisesRegex(ValueError,role):verify(out)
  (fig/'chart.svg').write_text('changed')
  with self.assertRaisesRegex(ValueError,'plot output hash mismatch'):assemble(self.spec,self.dir,self.dir/'broken')
 def attach_calculation(self, *, name='fictional', unit='kg', selected_name=None, contributions=None):
  category = {'@id':'c', 'name':name, 'refUnit':unit}
  impact = {'category':category, 'amount':2, 'contributions':[] if contributions is None else contributions}
  target, method = {'@id':'sys'}, {'@id':'method'}
  calc = {'setup':{'amount':1, 'target':target, 'impactMethod':method},
          'target':target, 'impact_method':method, 'functional_unit_user_asserted':'synthetic service',
          'impacts':[impact], 'warnings':[]}
  coverage = {'schema_version':'piezolca.result-coverage/1', 'calculation':calc,
              'selected_category':dict(category, name=selected_name or name), 'hotspots':contribution_summary(impact)}
  for key, data in [('calculation',calc), ('coverage',coverage)]:
   path = self.dir/(key+'.json')
   path.write_text(json.dumps(data))
   self.spec['artifacts'][key] = str(path)
  return calc

 def test_coverage_rejects_boolean_number_substitutions(self):
  self.attach_calculation(contributions=[{'techFlow':{}, 'amount':1.0}, {'techFlow':{}, 'amount':1.0},
                                         {'techFlow':{}, 'amount':0}])
  path = Path(self.spec['artifacts']['coverage'])
  original = path.read_bytes()
  coverage = json.loads(original)
  calc = coverage['calculation']
  entries = calc['impacts'][0]['contributions']
  hotspots = coverage['hotspots']
  calc_error = 'does not contain the supplied calculation'
  hotspot_error = 'category or contributions differ'
  for name, row, key, replacement, error in (
      ('setup', calc['setup'], 'amount', True, calc_error),
      ('contribution', entries[0], 'amount', True, calc_error),
      ('zero', entries[2], 'amount', False, calc_error),
      ('hotspot', hotspots['contributions_by_absolute_amount'][0], 'amount', True, hotspot_error),
      ('matches', hotspots, 'contribution_sum_matches_total', 1, hotspot_error),
      ('offsets', hotspots, 'has_positive_and_negative', 0, hotspot_error)):
   with self.subTest(case=name), patch.dict(row, {key: replacement}):
    path.write_text(json.dumps(coverage))
    with self.assertRaisesRegex(ValueError, error):
     assemble(self.spec, self.dir, self.dir/name)
    self.assertFalse((self.dir/name).exists())
  path.write_bytes(original)
  assemble(self.spec, self.dir, self.dir/'bundle')
  self.assertEqual(verify(self.dir/'bundle')['status'], 'hashes_match')

 def test_coverage_accepts_equivalent_legacy_json_numbers(self):
  self.attach_calculation(contributions=[{'techFlow':{}, 'amount':2}, {'techFlow':{}, 'amount':0}])
  path = Path(self.spec['artifacts']['coverage'])
  coverage = json.loads(path.read_bytes())
  coverage['calculation']['setup']['amount'] = 1.0
  coverage['calculation']['impacts'][0]['contributions'][1]['amount'] = -0.0
  coverage['hotspots']['total'] = 2
  path.write_text(json.dumps(coverage, sort_keys=True))
  assemble(self.spec, self.dir, self.dir/'bundle')
  self.assertEqual(verify(self.dir/'bundle')['status'], 'hashes_match')

 def test_invalid_impact_unit_cannot_enter_a_delivery(self):
  self.attach_calculation(unit='   ')
  with self.assertRaisesRegex(ValueError,'category'):assemble(self.spec,self.dir,self.dir/'bundle')
  self.assertFalse((self.dir/'bundle').exists())

 def test_hotspot_invalid_entry_reports_a_delivery_input_error(self):
  self.attach_calculation()
  for key in ('calculation', 'coverage'):
   path = Path(self.spec['artifacts'][key])
   data = json.loads(path.read_bytes())
   calc = data.get('calculation', data)
   calc['impacts'][0]['contributions'] = [{'techFlow':None, 'amount':2}]
   path.write_text(json.dumps(data))
  with self.assertRaisesRegex(ValueError,'invalid contribution entry'):
   assemble(self.spec,self.dir,self.dir/'bundle')
  self.assertFalse((self.dir/'bundle').exists())

 def test_coverage_category_cannot_be_relabelled(self):
  self.attach_calculation(selected_name='different')
  with self.assertRaisesRegex(ValueError,'category or contributions differ'):assemble(self.spec,self.dir,self.dir/'bundle')
 def test_lcia_csv_formula_escaping_and_unbound_warning(self):
  calc = self.attach_calculation(name='=fictional')
  out = self.dir / 'bundle'
  with patch('socket.socket.connect', side_effect=AssertionError('delivery must run offline')) as connect, \
       patch('subprocess.Popen', side_effect=AssertionError('delivery must not launch a calculation')) as spawn:
   r = assemble(self.spec, self.dir, out)
   self.assertEqual(verify(out)['status'], 'hashes_match')
   for script in ('impact_checks.py', 'validate_model_spec.py', 'stage_exchanges.py'):
    self.assertEqual(r['generator_sha256'].get(script), hashlib.sha256((SCRIPTS/script).read_bytes()).hexdigest())
   connect.assert_not_called()
   spawn.assert_not_called()
  with (out/'lcia-results.csv').open(encoding='utf-8-sig',newline='') as f:row=next(csv.DictReader(f))
  self.assertEqual(float(row['amount']), calc['impacts'][0]['amount'])
  self.assertEqual(row['category_name'],"'=fictional");self.assertEqual(row['functional_unit_user_asserted'],'synthetic service');self.assertTrue(any('not been independently checked' in x for x in r['warnings']))
if __name__=='__main__':unittest.main()
