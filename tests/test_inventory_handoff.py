"""Synthetic handoff checks preserve FU basis, provenance and mapping gaps."""
import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1];SKILL=ROOT/'piezocatalysis-lca-modeling';SCRIPTS=SKILL/'scripts';EXAMPLES=SKILL/'assets/examples'
sys.path.insert(0,str(SCRIPTS))
from inventory_handoff import load_handoff
from audit_and_scale_inventory import csv_rows


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.path=Path(self.tmp.name)
        self.mapping=self.path/'mapping.csv';shutil.copy2(EXAMPLES/'synthetic-handoff/mapping.csv',self.mapping)
    def generate(self,name):
        output=self.path/(name+'.csv');source=EXAMPLES/'synthetic-cycles'/(name+'.json')
        result=subprocess.run([sys.executable,str(SCRIPTS/'cyclic_foreground.py'),str(source),'--inventory-csv',str(output)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr);return output,json.loads(result.stdout)
    def assignments(self,name):
        return EXAMPLES/'synthetic-handoff'/('assignments-'+name+'.csv')
    def report(self,path,assign):
        return load_handoff(path,path.with_name(path.name+'.manifest.json'),self.mapping,assign)
    def change_mapping(self,id,key,value):
        with self.mapping.open(newline='') as f:r=csv.DictReader(f);fields=r.fieldnames;rows=list(r)
        next(x for x in rows if x['mapping_id']==id)[key]=value
        with self.mapping.open('w',newline='') as f:w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
    def check_isolated_recovery(self, script, args, source, damaged, error):
        command = [str(SCRIPTS / script), *map(str, args)]
        original = source.read_bytes()
        normal = subprocess.run([sys.executable, *command], cwd=self.path, capture_output=True)
        self.assertEqual(normal.returncode, 0, normal.stderr)
        isolated = [sys.executable, '-I', *command]
        source.write_bytes(damaged)
        bad = subprocess.run(isolated, cwd=self.path, capture_output=True)
        self.assertEqual((bad.returncode, bad.stdout), (1, b''))
        self.assertIn(error, bad.stderr)
        source.write_bytes(original)
        restored = subprocess.run(isolated, cwd=self.path, capture_output=True)
        self.assertEqual(restored.returncode, 0, restored.stderr)
        self.assertEqual(restored.stdout, normal.stdout)
        return json.loads(restored.stdout)

    def test_isolated_handoff_checks_digest_and_recovers(self):
        path, _ = self.generate('constant')
        assignments = self.assignments('constant')
        expected = self.report(path, assignments)
        args = ['--inventory', path, '--mapping', self.mapping, '--assignments', assignments]
        result = self.check_isolated_recovery(
            'inventory_handoff.py', args, path, path.read_bytes() + b' ',
            b'does not match manifest SHA-256')
        self.assertEqual(result, expected)

    def test_isolated_cycle_plan_rejects_changed_inventory_and_recovers(self):
        path, _ = self.generate('constant')
        # Public mappings are pending review, so the plan requires no live IPC.
        args = ['--inventory', path, '--mapping', self.mapping, '--assignments',
                self.assignments('constant'), '--port', '1', '--database', 'Fictional DB']
        result = self.check_isolated_recovery(
            'cycle_model_plan.py', args, path, path.read_bytes() + b' ',
            b'does not match manifest SHA-256')
        self.assertEqual(result['summary']['status'], 'partial')
        self.assertEqual(result['summary']['unresolved_rows'], 9)
        self.assertEqual(result['inventory_sha256'], hashlib.sha256(path.read_bytes()).hexdigest())

    def test_isolated_domain_review_rejects_unknown_service_and_recovers(self):
        path, _ = self.generate('constant')
        declaration = self.path / 'service.json'
        shutil.copyfile(EXAMPLES / 'synthetic-domain-review/apparent_pollutant_removal.json', declaration)
        invalid = json.loads(declaration.read_bytes())
        invalid['service']['kind'] = 'unknown'
        args = [declaration, '--inventory', path, '--manifest', str(path) + '.manifest.json',
                '--source-input', EXAMPLES / 'synthetic-cycles/constant.json']
        result = self.check_isolated_recovery(
            'domain_review.py', args, declaration, json.dumps(invalid).encode(),
            b'unsupported service kind')
        self.assertEqual(result['status'], 'needs_review')
        self.assertEqual(result['source_input_sha256_check'], 'matches_manifest')

    def test_constant_and_variable_keep_fu_amounts_and_mapping_states(self):
        for name,assign,precursor in [('constant','constant',10.0),('variable-exact','variable',5.2)]:
            with self.subTest(name=name):
                path,cycle=self.generate(name);r=self.report(path,self.assignments(assign));byid={x['activity_id']:x for x in r['rows']}
                self.assertEqual(r['amount_basis'],'per_functional_unit')
                self.assertEqual(byid['precursor']['amount_per_functional_unit'],precursor)
                self.assertAlmostEqual(byid['precursor']['dataset_amount_per_functional_unit'],precursor/1000)
                self.assertEqual(byid['precursor']['mapping_type'],'proxy')
                self.assertEqual(byid['prep-electricity']['mapping_type'],'exact')
                self.assertEqual(byid['ultrasound-1']['cycle_id'],'1')
                self.assertEqual(byid['clean-water-1']['mapping_type'],'unmapped')
                self.assertIsNone(byid['clean-water-1']['dataset_amount_per_functional_unit'])
                self.assertEqual(byid['final-recovered-catalyst']['mapping_type'],'awaiting_disposal_mapping')
                self.assertEqual(r['summary']['status'],'needs_review')
                self.assertEqual(r['input_sha256'],hashlib.sha256((EXAMPLES/'synthetic-cycles'/(name+'.json')).read_bytes()).hexdigest())
                self.assertEqual(r['inventory_sha256'],hashlib.sha256(path.read_bytes()).hexdigest())
                self.assertEqual(r['generator_version'],'1.0.0')
                self.assertEqual(r['code_sha256']['cyclic_foreground.py'],hashlib.sha256((SCRIPTS/'cyclic_foreground.py').read_bytes()).hexdigest())
                with path.open(newline='') as f:csvrows=list(csv.DictReader(f))
                self.assertTrue(all(x['amount_basis']=='per_functional_unit' and x['inventory_schema_version']=='piezolca.inventory/2' for x in csvrows))
                if name=='variable-exact':self.assertTrue(any('losses are unaccounted' in x for x in r['model_warnings']))
    def test_marked_functional_unit_inventory_cannot_be_rescaled_even_with_reference(self):
        for name in ('constant','variable-exact'):
            with self.subTest(name=name):
                path,cycle=self.generate(name)
                with path.open(newline='') as f:r=csv.DictReader(f);fields=r.fieldnames;rows=list(r)
                ref=dict.fromkeys(fields,'');ref.update(system=cycle['system'],stage='preparation',flow_name='dry catalyst',amount='5',unit='g',direction='output',evidence_class='scenario',source='fictional',included='true',activity_id='fake-ref',inventory_schema_version='piezolca.inventory/2',amount_basis='per_functional_unit');rows.append(ref)
                with path.open('w',newline='') as f:w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
                legacy=EXAMPLES/'synthetic-treatment'
                p=subprocess.run([sys.executable,str(SCRIPTS/'audit_and_scale_inventory.py'),'--inventory',str(path),'--mapping',str(legacy/'dataset_mapping.csv'),'--parameters',str(legacy/'parameters.json'),'--system',cycle['system'],'--reference-flow','dry catalyst'],capture_output=True,text=True)
                self.assertNotEqual(p.returncode,0);self.assertIn('already scaled per functional unit',p.stderr)
    def test_wrong_units_and_direction_block_mapped_amount(self):
        path,_=self.generate('constant');self.change_mapping('map-precursor','dataset_unit','L');self.change_mapping('map-waste','reference_is_input','false')
        rows={x['activity_id']:x for x in self.report(path,self.assignments('constant'))['rows']}
        self.assertIn('unit_conversion_unverified',rows['precursor']['issues']);self.assertIsNone(rows['precursor']['dataset_amount_per_functional_unit'])
        self.assertIn('reference_direction_mismatch',rows['clean-waste-1']['issues']);self.assertIsNone(rows['clean-waste-1']['dataset_amount_per_functional_unit'])
    def test_manifest_hash_detects_csv_change(self):
        path,_=self.generate('constant');path.write_bytes(path.read_bytes()+b'\n')
        with self.assertRaisesRegex(ValueError,'SHA-256'):self.report(path,self.assignments('constant'))

    def test_cli_rejects_duplicate_functional_units(self):
        path, _ = self.generate('constant')
        manifest = path.with_name(path.name + '.manifest.json')
        original = manifest.read_bytes()
        ambiguous = original.replace(b'"functional_unit":', b'"functional_unit": {}, "functional_unit":', 1)
        self.assertNotEqual(original, ambiguous)
        manifest.write_bytes(ambiguous)
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / 'inventory_handoff.py'), '--inventory', str(path)],
            capture_output=True,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn(b"duplicate JSON key 'functional_unit'", result.stderr)
        self.assertEqual(result.stdout, b'')

    def test_digest_uses_the_manifest_bytes_that_were_parsed(self):
        path, _ = self.generate('constant')
        manifest = path.with_name(path.name + '.manifest.json')
        original = manifest.read_bytes()

        def read_inventory_and_replace_manifest(*args, **kwargs):
            manifest.write_bytes(original + b'\n')
            return csv_rows(*args, **kwargs)

        with patch('inventory_handoff.csv_rows', side_effect=read_inventory_and_replace_manifest):
            result = load_handoff(path, manifest)
        self.assertEqual(result['manifest_sha256'], hashlib.sha256(original).hexdigest())
        self.assertNotEqual(result['manifest_sha256'], hashlib.sha256(manifest.read_bytes()).hexdigest())

    def test_bom_manifest_uses_the_original_byte_digest(self):
        path, _ = self.generate('constant')
        manifest = path.with_name(path.name + '.manifest.json')
        original = manifest.read_bytes()
        expected = load_handoff(path, manifest)
        raw = b'\xef\xbb\xbf' + original
        manifest.write_bytes(raw)
        actual = load_handoff(path, manifest)
        expected['manifest_sha256'] = hashlib.sha256(raw).hexdigest()
        self.assertEqual(actual, expected)

        duplicate = original.replace(b'"functional_unit":', b'"functional_unit": {}, "functional_unit":', 1)
        self.assertNotEqual(duplicate, original)
        manifest.write_bytes(b'\xef\xbb\xbf' + duplicate)
        with self.assertRaisesRegex(ValueError, "duplicate JSON key 'functional_unit'"):
            load_handoff(path, manifest)

        for encoding in ('utf-16', 'utf-32'):
            with self.subTest(encoding=encoding):
                manifest.write_bytes(original.decode('utf-8').encode(encoding))
                with self.assertRaises(UnicodeDecodeError):
                    load_handoff(path, manifest)

    def test_manifest_preserves_raw_digest_and_rejects_duplicate_functional_units(self):
        inventory, _ = self.generate('constant')
        path = inventory.with_name(inventory.name + '.manifest.json')
        manifest = json.loads(path.read_bytes())
        raw = json.dumps(manifest, ensure_ascii=False, indent=2).replace('\n', '\r\n').encode('utf-8') + b'\r\n'
        path.write_bytes(raw)
        report = self.report(inventory, self.assignments('constant'))
        self.assertEqual(report['functional_unit'], manifest['functional_unit'])
        self.assertEqual(report['manifest_sha256'], hashlib.sha256(raw).hexdigest())

        duplicates = [
            ('functional_unit', raw.replace(b'"functional_unit":', b'"functional_unit": {}, "functional_unit":', 1)),
            ('unit', raw.replace(b'"functional_unit": {', b'"functional_unit": {"unit": "kg",', 1)),
        ]
        for field, changed in duplicates:
            with self.subTest(field=field):
                self.assertNotEqual(changed, raw)
                path.write_bytes(changed)
                with self.assertRaisesRegex(ValueError, f"duplicate JSON key '{field}'"):
                    self.report(inventory, self.assignments('constant'))

    def test_csv_digests_describe_the_rows_parsed_during_replacement(self):
        inventory, _ = self.generate('constant')
        manifest = inventory.with_name(inventory.name + '.manifest.json')
        assignments = self.path / 'assignments.csv'
        shutil.copyfile(self.assignments('constant'), assignments)
        inputs = {'inventory_sha256': inventory, 'mapping_sha256': self.mapping,
                  'assignments_sha256': assignments}
        original = {path: path.read_bytes() for path in inputs.values()}
        expected = load_handoff(inventory, manifest, self.mapping, assignments)

        for field, target in inputs.items():
            with self.subTest(field=field):
                def replace_during_parse(path, required, **kwargs):
                    if path == target:
                        path.write_bytes(b'replacement\r\n')
                    return csv_rows(path, required, **kwargs)

                try:
                    with patch('inventory_handoff.csv_rows', side_effect=replace_during_parse):
                        actual = load_handoff(inventory, manifest, self.mapping, assignments)
                    self.assertEqual(actual, expected)
                    self.assertEqual(actual[field], hashlib.sha256(original[target]).hexdigest())
                    self.assertNotEqual(actual[field], hashlib.sha256(target.read_bytes()).hexdigest())
                finally:
                    target.write_bytes(original[target])

    def test_censored_and_missing_values_never_become_zero(self):
        path,_=self.generate('variable-censored');r=self.report(path,self.assignments('variable'))
        self.assertTrue(all(x['amount_per_functional_unit'] is None for x in r['rows']))
        self.assertTrue(all(x['dataset_amount_per_functional_unit'] is None for x in r['rows']))
        self.assertTrue(any('amount_unknown' in x['issues'] for x in r['rows']))
        self.assertTrue(any('Exact positive campaign removal unavailable' in x for x in r['model_warnings']))
    def test_missing_or_invalid_reference_is_not_approved(self):
        path,_=self.generate('constant');self.change_mapping('map-precursor','process_uuid','');self.change_mapping('map-precursor','review_status','reviewed')
        r=self.report(path,self.assignments('constant'));p=next(x for x in r['rows'] if x['activity_id']=='precursor')
        self.assertIn('process_uuid_unverified',p['issues']);self.assertEqual(r['summary']['status'],'needs_review')

    def test_unrecognized_mapping_id_is_visible_without_invented_amount(self):
        path,_=self.generate('constant');assign=self.path/'assignment.csv';assign.write_text('activity_id,mapping_id\nprecursor,absent\n')
        row=next(x for x in self.report(path,assign)['rows'] if x['activity_id']=='precursor')
        self.assertEqual(row['mapping_type'],'mapping_not_found');self.assertIsNone(row['dataset_amount_per_functional_unit'])
    def test_manifest_or_inventory_collision_does_not_overwrite(self):
        path=self.path/'output.csv';sidecar=path.with_name(path.name+'.manifest.json');sidecar.write_text('existing')
        p=subprocess.run([sys.executable,str(SCRIPTS/'cyclic_foreground.py'),str(EXAMPLES/'synthetic-cycles/constant.json'),'--inventory-csv',str(path)],capture_output=True,text=True)
        self.assertNotEqual(p.returncode,0);self.assertEqual(sidecar.read_text(),'existing');self.assertFalse(path.exists())
    def test_unknown_assignment_and_modified_basis_rejected(self):
        path,_=self.generate('constant');assign=self.path/'assignment.csv';assign.write_text('activity_id,mapping_id\nmissing,map-precursor\n')
        with self.assertRaisesRegex(ValueError,'unknown or duplicate'):self.report(path,assign)
        # A forged but internally paired manifest must still not authorize a non-FU row.
        text=path.read_text().replace('per_functional_unit','per_batch_or_run',1);path.write_text(text)
        sidecar=path.with_name(path.name+'.manifest.json');data=json.loads(sidecar.read_text());data['inventory_sha256']=hashlib.sha256(path.read_bytes()).hexdigest();sidecar.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError,'conflicting schema or basis'):self.report(path,None)

    def test_excluded_activity_retains_reason_and_does_not_require_mapping(self):
        source=json.loads((EXAMPLES/'synthetic-cycles/constant.json').read_text())
        source['cycles'][0]['activities'][1].update(included=False,note='outside synthetic boundary')
        inp=self.path/'excluded.json';inp.write_text(json.dumps(source));output=self.path/'excluded.csv'
        run=subprocess.run([sys.executable,str(SCRIPTS/'cyclic_foreground.py'),str(inp),'--inventory-csv',str(output)],capture_output=True,text=True)
        self.assertEqual(run.returncode,0,run.stderr)
        report=self.report(output,self.assignments('constant'))
        row=next(x for x in report['rows'] if x['activity_id']=='clean-water-1')
        self.assertEqual(row['mapping_type'],'excluded');self.assertFalse(row['included'])
        self.assertEqual(row['note'],'outside synthetic boundary');self.assertIsNone(row['dataset_amount_per_functional_unit'])

    def test_volume_to_mass_requires_explicit_sourced_density(self):
        path,_=self.generate('constant')
        with self.mapping.open(newline='') as f:r=csv.DictReader(f);fields=r.fieldnames;rows=list(r)
        fields += ['conversion_type','density_kg_per_l','density_source','density_evidence_class']
        m=dict(rows[0],mapping_id='map-water',foreground_flow='cleaning water',foreground_unit='L',dataset_unit='kg',conversion_factor='1',
               conversion_type='density',density_kg_per_l='1',density_source='fictional density',density_evidence_class='scenario')
        rows.append(m)
        with self.mapping.open('w',newline='') as f:w=csv.DictWriter(f,fieldnames=fields);w.writeheader();w.writerows(rows)
        assign=self.path/'density.csv';assign.write_text('activity_id,mapping_id\nclean-water-1,map-water\n')
        row=next(x for x in self.report(path,assign)['rows'] if x['activity_id']=='clean-water-1')
        self.assertEqual(row['dataset_amount_per_functional_unit'],1)
        for source in ('', '  ', 'REPLACE-ME: cite the density'):
            with self.subTest(source=source):
                self.change_mapping('map-water', 'density_source', source)
                row = next(x for x in self.report(path, assign)['rows'] if x['activity_id'] == 'clean-water-1')
                self.assertIn('unit_conversion_unverified', row['issues'])
                self.assertIsNone(row['dataset_amount_per_functional_unit'])

if __name__=='__main__':unittest.main()
