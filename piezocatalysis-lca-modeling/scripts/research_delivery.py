#!/usr/bin/env python3
"""Assemble and verify a local, traceable research delivery from existing artifacts."""
import argparse,copy,csv,hashlib,json,math,sys
import os
from pathlib import Path, PurePosixPath
from shutil import copyfile
from tempfile import TemporaryDirectory
from impact_checks import valid_impact_unit
from inventory_handoff import load_handoff
from mapping_review import finalize, parse_decisions
from openlca_ipc import IPCError
from plot_data import stage_contributions,cycles,scenarios,sensitivity
from result_coverage import contribution_summary
from validate_model_spec import parse_json

SCHEMA='piezolca.research-delivery/1'
ROLES={'foreground','evidence_spec','evidence_report','domain_protocol','domain_input','domain_report','inventory','inventory_manifest','mapping','assignments',
       'candidate_review','candidate_decisions','candidate_record','model_plan','calculation','coverage','binding','plot_data','plot_dir','cycle_plot_data','cycle_plot_dir','cycle_service_spec','cycle_service_report','scenario_baseline_bound','scenario_bound','scenario_source','scenario_contexts','scenario_comparison','scenario_plot_data','scenario_plot_dir','sensitivity_spec','sensitivity_report','sensitivity_plot_data','sensitivity_plot_dir','scenario_suite','suite_plot_data','suite_plot_dir'}
REQUIRED=('foreground','inventory','inventory_manifest')
PLOT_FOLDERS={'plot_dir':'figure','cycle_plot_dir':'figure-cycles',
              'scenario_plot_dir':'figure-scenarios','sensitivity_plot_dir':'figure-sensitivity',
              'suite_plot_dir':'figure-scenario-suite'}
PLOT_OUTPUTS=('plot-data.json','table.csv','chart.svg','chart.png')
GENERATED_FILES=('methods.md','README.md','source-spec.json','replay-spec.json')

def sha(raw):return hashlib.sha256(raw).hexdigest()
def decode_json(raw):
    def invalid_number(value):
        raise ValueError('invalid JSON number ' + value)

    return json.loads(raw, parse_constant=invalid_number)


def same_json_value(actual, expected, *, strict_numbers=True):
    """Compare decoded evidence without treating JSON booleans as numbers.

    Strict summaries preserve number types and signed zero. Legacy calculations
    allow equal integer and float values without rounding or coercing strings.
    """
    pending = [(actual, expected)]
    while pending:
        left, right = pending.pop()
        kind = type(right)
        if type(left) is not kind:
            if strict_numbers or kind not in (int, float) or type(left) not in (int, float):
                return False
        if kind is dict:
            if left.keys() != right.keys():
                return False
            pending.extend((left[key], value) for key, value in right.items())
        elif kind is list:
            if len(left) != len(right):
                return False
            pending.extend(zip(left, right))
        elif left != right:
            return False
        elif kind is float:
            if not math.isfinite(right):
                return False
            if strict_numbers and right == 0.0 and math.copysign(1.0, left) != math.copysign(1.0, right):
                return False
    return True


def _same_evidence(actual, expected):
    """The /1 delivery contract accepts equivalent numbers, never boolean substitutes."""
    return same_json_value(actual, expected, strict_numbers=False)


def _matches_rebuilt(report, rebuilt, fields=None):
    """Check recomputed fields only. Provenance and file hashes are checked separately."""
    keys = rebuilt if fields is None else fields
    return all(_same_evidence(report.get(key), rebuilt.get(key)) for key in keys)


def json_read(path):
    return decode_json(path.read_bytes())

def resolve(root,value):
 if not isinstance(value,str) or not value.strip():raise ValueError('artifact path must be a nonempty string')
 return (root/Path(value)).resolve()
def json_bytes(value):return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False).encode()
def valid_text(value,label):
 if not isinstance(value,str) or not value.strip() or 'replace-me' in value.lower():raise ValueError(label+' is required')
 return value.strip()

def declaration(value):
 if not isinstance(value,dict) or not value:return '未提供'
 labels={'value':'内容','source':'来源','status':'状态','energy_basis':'计量基准','mode':'模式','activity_ids':'活动编号','reason':'说明',
         'treatment_mapping':'处置映射','claim':'声明','measurement':'测量方式'}
 parts=[]
 for key,label in labels.items():
  item=value.get(key)
  if item is None or item=='' or item==[]:continue
  parts.append(label+'：'+('、'.join(map(str,item)) if isinstance(item,list) else str(item)))
 return '；'.join(parts) if parts else '未提供'

def file_sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def artifact_location(role, filename):
    if role in PLOT_FOLDERS:
        return 'artifacts/' + PLOT_FOLDERS[role]
    suffix = PurePosixPath(filename).suffix.lower() or '.dat'
    if suffix.endswith((' ', '.')) or any(ord(char) < 32 or char in '<>:"/\\|?*' for char in suffix):
        raise ValueError('artifact extension is not portable: ' + role)
    return 'artifacts/' + role + suffix


def evidence_locations(sources):
    locations = {}
    seen = set()
    for source in sources:
        if (not isinstance(source, str) or not source or
                any(char not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-' for char in source)):
            raise ValueError('evidence source id must be safe for a filename')
        folded = source.lower()
        if folded in seen:
            raise ValueError('evidence source IDs must be distinct ignoring letter case')
        seen.add(folded)
        locations[source] = 'artifacts/evidence-source-' + source + '.csv'
    return locations


def _snapshot_artifacts(replay, paths, sources, directory):
    """Copy inputs to the delivery staging directory before checking their contents."""
    inputs = {**paths, **{'evidence_source:' + key: path for key, path in sources.items()}}
    for role, path in paths.items():
        if role not in PLOT_FOLDERS:
            continue
        folder = PLOT_FOLDERS[role]
        for name in ('manifest.json', *PLOT_OUTPUTS):
            inputs[folder + '_' + name] = path / name
    items = []
    for role, rel in replay_files(replay).items():
        if role not in inputs:
            continue
        target = directory / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(inputs[role], target)
        items.append({'role': role, 'path': rel, 'sha256': file_sha256(target)})
    return items


def verify_plot_files(directory,plot):
 valid_text(plot.get('license_note'),'plot license_note')
 manifest=json_read(directory/'manifest.json')
 if manifest.get('schema_version')!='piezolca.plot-manifest/1' or manifest.get('input_plot_data_sha256')!=sha(json_bytes(plot)) or manifest.get('license_note')!=plot['license_note']:raise ValueError('plot manifest input or license mismatch')
 if set(manifest.get('outputs',{}))!=set(PLOT_OUTPUTS):raise ValueError('plot manifest output list mismatch')
 for name,h in manifest['outputs'].items():
  if file_sha256(directory/name)!=h:raise ValueError('plot output hash mismatch: '+name)
 if not _same_evidence(json_read(directory/'plot-data.json'), plot):raise ValueError('rendered plot data differs')

def candidate_matches_plan(candidate,actual):
 fields=('process_uuid','name','process_version','process_type','geography','reference_flow_uuid','reference_product','flow_property_uuid','unit_uuid','reference_is_input')
 return _matches_rebuilt(candidate, actual, fields) and candidate.get('dataset_unit')==actual.get('unit_name')

def candidate_conversion_matches_plan(reviewed, planned):
    conversion = reviewed['conversion_type']
    if conversion != (planned.get('conversion_type') or 'unit'):
        return False
    if not math.isclose(reviewed['conversion_factor'], float(planned['conversion_factor']), rel_tol=1e-9):
        return False
    if conversion == 'unit':
        return True
    same_density = math.isclose(reviewed['density_kg_per_l'], float(planned['density_kg_per_l']), rel_tol=1e-9)
    return same_density and all(reviewed[key].strip() == planned[key]
                                for key in ('density_source', 'density_evidence_class'))

def assemble(spec, root, outdir, spec_raw=None):
    if not isinstance(spec, dict) or spec.get('schema_version') != SCHEMA:
        raise ValueError('unsupported delivery schema')
    if spec_raw is not None and not _same_evidence(parse_json(spec_raw), spec):
        raise ValueError('original source specification differs from the assembly input')
    title = valid_text(spec.get('title'), 'title')
    license_note = valid_text(spec.get('license_note'), 'license_note')
    files = spec.get('artifacts')
    if not isinstance(files, dict) or set(files) - ROLES:
        raise ValueError('unsupported or missing artifacts object')
    paths = {role: resolve(root, value) for role, value in files.items()}
    for role in REQUIRED:
        if role not in paths:
            raise ValueError('required artifact missing: ' + role)
    for role, path in paths.items():
        if role in PLOT_FOLDERS:
            if not path.is_dir():
                raise ValueError(role + ' must be a directory')
        elif not path.is_file():
            raise ValueError(role + ' must be a file')
    sources = spec.get('evidence_sources', {})
    if not isinstance(sources, dict):
        raise ValueError('evidence_sources must be an object')
    evidence_paths = evidence_locations(sources)
    if sources and not {'evidence_spec', 'evidence_report'} <= paths.keys():
        raise ValueError('evidence sources require an evidence spec and report')
    source_paths = {key: resolve(root, value) for key, value in sources.items()}
    for key, path in source_paths.items():
        if not path.is_file():
            raise ValueError('evidence source hash mismatch: ' + key)

    replay = {
        **spec,
        'artifacts': {role: artifact_location(role, path.name) for role, path in paths.items()},
        'evidence_sources': evidence_paths,
    }
    outdir.parent.mkdir(parents=True, exist_ok=True)
    if os.path.lexists(outdir):
        raise FileExistsError('output directory already exists: ' + str(outdir))
    with TemporaryDirectory(prefix='.delivery-', dir=outdir.parent.resolve()) as temp:
        stage = Path(temp)
        items = _snapshot_artifacts(replay, paths, source_paths, stage)
        manifest = _assemble_snapshot(spec, replay, stage, items, title, license_note, spec_raw)
        if os.path.lexists(outdir):
            raise FileExistsError('output directory already exists: ' + str(outdir))
        stage.rename(outdir)
    return manifest


def _assemble_snapshot(spec, replay, outdir, items, title, license_note, spec_raw):
 paths = {role: outdir / rel for role, rel in replay['artifacts'].items()}
 source_paths = {source: outdir / rel for source, rel in replay['evidence_sources'].items()}
 hashes = {entry['role']: entry['sha256'] for entry in items}
 if ('mapping' in paths)!=('assignments' in paths):raise ValueError('mapping and assignments must be supplied together')
 if any(k in paths for k in ('candidate_review','candidate_decisions','candidate_record')) and not all(k in paths for k in ('candidate_review','candidate_decisions','candidate_record')):
  raise ValueError('candidate review, decisions and record must be supplied together')
 if ('coverage' in paths)!=('calculation' in paths):raise ValueError('coverage and calculation must be supplied together')
 if any(k in paths for k in ('plot_data','plot_dir','binding')) and not all(k in paths for k in ('plot_data','plot_dir','binding','coverage','model_plan')):
  raise ValueError('stage plot requires plot_data, plot_dir, binding, coverage and model_plan')
 if ('cycle_plot_data' in paths)!=('cycle_plot_dir' in paths):raise ValueError('cycle plot data and directory must be supplied together')
 for group in (('scenario_baseline_bound','scenario_bound','scenario_source','scenario_contexts','scenario_comparison','scenario_plot_data','scenario_plot_dir'),('sensitivity_spec','sensitivity_report','sensitivity_plot_data','sensitivity_plot_dir')):
  if any(k in paths for k in group) and not all(k in paths for k in group):raise ValueError('analysis artifact group is incomplete: '+', '.join(group))
 if ('suite_plot_data' in paths)!=('suite_plot_dir' in paths) or ('suite_plot_dir' in paths and 'scenario_suite' not in paths):
  raise ValueError('suite plot requires scenario_suite, suite_plot_data and suite_plot_dir')
 if ('cycle_service_spec' in paths)!=('cycle_service_report' in paths) or ('cycle_service_report' in paths and 'evidence_report' not in paths):raise ValueError('cycle service review requires spec, report and evidence report')
 handoff=load_handoff(paths['inventory'],paths['inventory_manifest'],paths.get('mapping'),paths.get('assignments'))
 fg_raw=paths['foreground'].read_bytes();fg_hash=hashes['foreground']
 if handoff.get('input_sha256')!=fg_hash:raise ValueError('foreground differs from inventory manifest')
 from evidence_chain import build_foreground
 fg=decode_json(fg_raw);model,service=build_foreground(fg)
 if (not _same_evidence(handoff.get('functional_unit'), model['functional_unit'])
     or handoff.get('boundary')!=model['boundary'] or handoff.get('functional_unit_type')!=service):
  raise ValueError('manifest service or boundary differs from foreground')
 if service=='h2o2_product' and any(handoff.get(k)!=model[k] for k in ('product_basis','product_definition')):raise ValueError('manifest product basis or definition differs from foreground')
 if service=='apparent_pollutant_removal':
  from cyclic_foreground import check_disposal_evidence
  check_disposal_evidence(model['campaign'],handoff.get('campaign'))
 if service=='h2o2_product' and any(k in paths for k in ('domain_protocol','domain_input','domain_report','cycle_plot_data','cycle_plot_dir')):raise ValueError('cyclic domain review and cycle plots do not support H2O2 product foreground')
 invrows={x['activity_id']:x for x in handoff['rows']};flows={x['activity_id']:x for x in model['functional_unit_flows']}
 if invrows.keys()!=flows.keys():raise ValueError('inventory activities differ from rebuilt foreground')
 for aid,x in invrows.items():
  f=flows[aid];a=x['amount_per_functional_unit'];b=f['amount']
  if x['unit']!=f['unit'] or x['direction']!=f['direction'] or x['stage']!=f['stage'] or x['cycle_id']!=f['cycle'] or x['flow_name']!=f['flow_name'] or x['included']!=f['included'] or (a is None)!=(b is None) or (a is not None and not math.isclose(a,b,rel_tol=1e-10,abs_tol=0)):raise ValueError('inventory differs from rebuilt foreground: '+aid)
  if x['evidence_class']!=f['evidence_class'] or x['source']!=f['source'].strip():raise ValueError('inventory evidence class or source differs from rebuilt foreground: '+aid)
 warnings=[];checks=[]
 if handoff['summary']['included_needing_review']:warnings.append('Inventory mappings or exchanges require review: '+str(handoff['summary']['included_needing_review']))
 for row in handoff['rows']:
  if row['included'] and row['mapping_type'] in ('proxy','constructed'):warnings.append('Proxy or constructed mapping: '+row['activity_id'])
 warnings.extend(handoff.get('model_warnings',[]))
 checks.append('Foreground, functional unit, boundary and per-functional-unit inventory rebuilt and checked.')
 data={k:json_read(p) for k,p in paths.items() if k in ('evidence_spec','evidence_report','domain_protocol','domain_input','domain_report','calculation','coverage','binding','plot_data','cycle_plot_data','cycle_service_spec','cycle_service_report','scenario_baseline_bound','scenario_bound','scenario_source','scenario_contexts','scenario_comparison','scenario_plot_data','sensitivity_spec','sensitivity_report','sensitivity_plot_data','scenario_suite','suite_plot_data')}
 for role in ('candidate_review', 'candidate_record', 'model_plan'):
  if role in paths:
   data[role] = parse_json(paths[role].read_bytes())
 for role,value in data.items():
  if not isinstance(value,dict) or not value:raise ValueError(role+' must be a nonempty JSON object')
 if ('evidence_spec' in paths)!=('evidence_report' in paths):raise ValueError('evidence_spec and evidence_report must be supplied together')
 if 'evidence_report' in data:
  ev=data['evidence_report'];es=data['evidence_spec']
  if ev.get('schema_version')!='piezolca.evidence-audit/1' or ev.get('foreground_sha256')!=fg_hash or ev.get('spec_sha256')!=hashes['evidence_spec']:raise ValueError('evidence report does not match foreground or evidence spec')
  if service=='h2o2_product' and (ev.get('functional_unit_type')!=service or ev.get('product_basis')!=model['product_basis'] or ev.get('product_definition_user_asserted')!=model['product_definition']):raise ValueError('evidence product function differs from foreground')
  if (ev.get('inventory_rebuilt_and_verified') or {}).get('inventory_sha256')!=handoff['inventory_sha256'] or (ev.get('inventory_rebuilt_and_verified') or {}).get('manifest_sha256')!=handoff['manifest_sha256']:raise ValueError('evidence report is not bound to this inventory and manifest')
  declared={x['id']:x for x in es.get('sources',[])}
  if set(source_paths)-set(declared):raise ValueError('unknown evidence source id')
  for sid in source_paths:
   if hashes['evidence_source:'+sid]!=declared[sid]['sha256']:raise ValueError('evidence source hash mismatch: '+sid)
  missing=set(declared)-set(source_paths)
  if missing:warnings.append('Evidence source files omitted: '+', '.join(sorted(missing)))
  if es.get('originals'):warnings.append('Original files are not automatically included; declared original locations need independent verification.')
  if not missing and not es.get('originals'):
   from evidence_chain import audit as evidence_audit
   evidence_replay=copy.deepcopy(es)
   for entry in evidence_replay['sources']:entry['path']=str(source_paths[entry['id']])
   rebuilt=evidence_audit(evidence_replay,outdir,fg,fg_hash,paths['inventory'],paths['inventory_manifest'])
   for key in ('coverage','links','inventory_rebuilt_and_verified','campaign','functional_unit_flows','inventory_traces','issues','status'):
    if not _same_evidence(ev.get(key), rebuilt[key]):raise ValueError('evidence audit differs from rebuilt sources: '+key)
   if service=='h2o2_product' and any(rebuilt.get(k)!=ev.get(k) for k in ('functional_unit_type','product_basis','product_definition_user_asserted')):raise ValueError('evidence product function differs from rebuilt sources')
   checks.append('Evidence links and per-functional-unit provenance rebuilt from supplied CSV sources.')
  for issue in ev.get('issues',[]):warnings.append('Evidence '+str(issue.get('target','unknown'))+': '+str(issue.get('status','unknown')))
  checks.append('Evidence report hashes and supplied normalized sources checked; original measurement authenticity is not established.')
 else:warnings.append('Evidence audit not supplied.')
 if 'cycle_service_report' in data:
  if service!='apparent_pollutant_removal':raise ValueError('cycle service review requires a cyclic foreground')
  sr=data['cycle_service_report']
  if sr.get('spec_sha256')!=hashes['cycle_service_spec'] or sr.get('evidence_report_sha256')!=hashes['evidence_report']:raise ValueError('cycle service report input hash mismatch')
  from cycle_service_review import review as cycle_service_review
  rebuilt=cycle_service_review(data['cycle_service_spec'],fg,fg_hash,data['evidence_report'])
  if not _matches_rebuilt(sr, rebuilt):raise ValueError('cycle service report differs from rebuilt declarations')
  warnings.append('Cycle service thresholds and sample identities are user assertions; independently review service comparability, samples and catalyst fate.')
  for issue in sr['issues']:warnings.append('Cycle service '+str(issue.get('field'))+': '+str(issue.get('status')))
  checks.append('Cycle service declarations and sample links rebuilt; this does not convert the LCI to treated-water service.')
 if any(k in paths for k in ('domain_protocol','domain_input','domain_report')) and not all(k in paths for k in ('domain_protocol','domain_input','domain_report','evidence_report')):
  raise ValueError('domain report requires protocol, domain input and evidence report')
 if 'domain_report' in data:
  dr=data['domain_report']
  if dr.get('schema_version')!='piezolca.piezo-boundary-review/1' or dr.get('foreground_sha256')!=fg_hash:raise ValueError('domain report does not match foreground')
  if 'evidence_report' in paths and dr.get('evidence_report_sha256')!=hashes['evidence_report']:raise ValueError('domain report refers to a different evidence report')
  if dr.get('protocol_sha256')!=hashes['domain_protocol'] or dr.get('domain_sha256')!=hashes['domain_input']:raise ValueError('domain inputs do not match report')
  from piezocatalysis_checks import audit as domain_audit
  rebuilt=domain_audit(data['domain_protocol'],fg,fg_hash,data['evidence_report'],data['domain_input'])
  if not _matches_rebuilt(dr, rebuilt):raise ValueError('domain report differs from rebuilt declarations')
  for issue in dr.get('issues',[]):warnings.append('Domain '+str(issue.get('field','unknown'))+': '+str(issue.get('status','unknown')))
  warnings.extend(dr.get('warnings',[]))
 else:warnings.append('Piezocatalysis boundary review not supplied.' if service!='h2o2_product' else 'H2O2 product definition and experimental boundary require independent review; cyclic domain review is not applicable.')
 plan=data.get('model_plan')
 if plan:
  if plan.get('schema_version')!='piezolca.cycle-model-plan/1' or plan.get('inventory_sha256')!=handoff['inventory_sha256'] or plan.get('manifest_sha256')!=handoff['manifest_sha256'] or plan.get('mapping_sha256')!=handoff['mapping_sha256'] or plan.get('assignments_sha256')!=handoff['assignments_sha256']:raise ValueError('model plan differs from inventory or mapping handoff')
  if service=='h2o2_product' and not _matches_rebuilt(plan, handoff, (
      'functional_unit_type','product_basis','product_definition','functional_unit','boundary')):
   raise ValueError('model plan product function differs from handoff')
  planrows={r['activity_id']:r for r in plan['rows']}
  if len(planrows)!=len(plan['rows']) or planrows.keys()!=invrows.keys():raise ValueError('model plan activities differ from inventory')
  for aid,x in invrows.items():
   r=planrows[aid]
   if not x['included']:
    continue
   if not _matches_rebuilt(r, x, ('flow_name','unit','direction','amount_per_functional_unit')):
    raise ValueError('model plan row differs from inventory: '+aid)
   if r.get('mapping_id')!=x['mapping_id'] or r.get('mapping_type')!=x['mapping_type'] or r.get('mapping_user_asserted')!=x['mapping_user_asserted']:
    raise ValueError('model plan mapping differs from handoff: '+aid)
   if r.get('status')=='preflight_matches_review_still_required' and (
       x['issues'] or r.get('issues') or not _same_evidence(
           r.get('dataset_amount_per_functional_unit'), x['dataset_amount_per_functional_unit'])):
    raise ValueError('model plan incorrectly marks mapping as matched: '+aid)
  if plan.get('summary',{}).get('unresolved_rows',0):warnings.append('Model plan contains unresolved exchanges.')
  checks.append('Model plan tied to the supplied inventory, manifest and mapping hashes.')
 else:warnings.append('Read-only mapping preflight not supplied.')
 if 'candidate_record' in data:
  rev=data['candidate_review'];record=data['candidate_record'];raw=paths['candidate_decisions'].read_bytes()
  decisions=parse_decisions(raw);bare=load_handoff(paths['inventory'],paths['inventory_manifest'])
  rebuilt,mappings,assignments=finalize(rev,decisions,bare,sha(raw),hashes['candidate_review'])
  for key in ('schema_version','review_sha256','decisions_sha256','inventory_sha256','manifest_sha256',
              'database_user_asserted','records','selected_count','activities_without_selection'):
   if not _same_evidence(record.get(key), rebuilt[key]):raise ValueError('candidate record differs from reviewed inputs: '+key)
  if plan:
   reviewed_by_id = {mapping['mapping_id']: mapping for mapping in mappings}
   for assignment in assignments:
    activity_id = assignment['activity_id']
    reviewed = reviewed_by_id[assignment['mapping_id']]
    p = planrows[activity_id]
    actual = p.get('actual_reference') or {}
    if p.get('status') != 'preflight_matches_review_still_required' or actual.get('process_uuid') != reviewed['process_uuid']:
     raise ValueError('candidate selection does not match verified model plan: ' + activity_id)
    observed = next(c['actual_reference'] for row in rev['rows'] if row['activity_id'] == activity_id
                    for c in row['candidates'] if c['actual_reference']['process_uuid'] == reviewed['process_uuid'])
    if not candidate_matches_plan(observed, actual):
     raise ValueError('candidate reference details differ from model plan: ' + activity_id)
    planned = p['mapping_user_asserted']
    if any(not isinstance(reviewed.get(key), str) or reviewed[key].strip() != planned.get(key)
           for key in ('database', 'database_version', 'system_model')):
     raise ValueError('candidate database context differs from model plan: ' + activity_id)
    if reviewed['match_type'] != planned['match_type']:
     raise ValueError('candidate mapping type differs from model plan: ' + activity_id)
    if not candidate_conversion_matches_plan(reviewed, planned):
     raise ValueError('candidate conversion differs from model plan: ' + activity_id)
  warnings.append('Candidate selections are pending independent review; selection is not scientific approval.')
  if rebuilt['activities_without_selection']:warnings.append('Candidate review does not select every included activity: '+', '.join(rebuilt['activities_without_selection']))
  checks.append('Candidate decisions replayed against the original inventory and collected references.')
 else:warnings.append('Candidate review and decisions not supplied.')
 calc=data.get('calculation');coverage=data.get('coverage');plot=data.get('plot_data')
 if calc:
  if service=='h2o2_product' and model['campaign']['campaigns_per_functional_unit'] is None:raise ValueError('H2O2 product amount is unavailable; cannot attach a per-functional-unit calculation')
  if (coverage.get('schema_version') != 'piezolca.result-coverage/1'
      or not _same_evidence(coverage.get('calculation'), calc)):
   raise ValueError('coverage does not contain the supplied calculation')
  setup=calc.get('setup') or {};amount=setup.get('amount')
  if isinstance(amount,bool) or amount!=1:raise ValueError('calculation must use exactly one declared functional unit')
  target=(calc.get('target') or {}).get('@id');method=(calc.get('impact_method') or {}).get('@id')
  if not target or target!=(setup.get('target') or {}).get('@id') or not method or method!=(setup.get('impactMethod') or {}).get('@id'):
   raise ValueError('calculation target or impact method differs from its setup')
  if not isinstance(calc.get('impacts'),list) or not calc['impacts']:raise ValueError('calculation contains no impact categories')
  ids=set()
  for row in calc['impacts']:
   cat=row.get('category') or {};cid=cat.get('@id');value=row.get('amount')
   if (not cid or cid in ids or not cat.get('name') or not valid_impact_unit(cat.get('refUnit'))
       or isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value)):
    raise ValueError('invalid calculation category or amount')
   ids.add(cid)
  selected=coverage.get('selected_category') or {};matches=[x for x in calc['impacts'] if x['category']['@id']==selected.get('@id')]
  if len(matches)!=1 or any(selected.get(k)!=matches[0]['category'].get(k) for k in ('name','refUnit')):
   raise ValueError('coverage category or contributions differ from calculation')
  try:
   hotspots = contribution_summary(matches[0])
  except IPCError as exc:
   raise ValueError(f'invalid saved calculation: {exc}') from exc
  if not _same_evidence(coverage.get('hotspots'), hotspots):
   raise ValueError('coverage category or contributions differ from calculation')
  valid_text(calc.get('functional_unit_user_asserted'),'calculation functional unit declaration')
  if not all((calc.get('database') or {}).get(k) for k in ('name','version','system_model')):warnings.append('Database identity, version or system model declaration is incomplete.')
  if not plot:warnings.append('No stage binding supplied: calculation-to-inventory model exchanges have not been independently checked by this bundle.')
  warnings.extend(calc.get('warnings',[]));checks.append('Selected coverage embeds the supplied calculation; database and functional-unit labels remain user asserted.')
 else:warnings.append('openLCA calculation and coverage not supplied.')
 if plot:
  if plot.get('schema_version')!='piezolca.plot-data/1' or plot.get('kind')!='stages':raise ValueError('only versioned stage plot data supported')
  expected=stage_contributions(coverage,plan,data['binding'])
  if not _matches_rebuilt(plot, expected):raise ValueError('stage plot data differs from recomputed coverage and model plan')
  provenance=(plot.get('provenance') or {}).get('inputs') or {}
  for role,key in (('coverage','report'),('model_plan','plan'),('binding','binding')):
   if (provenance.get(key) or {}).get('sha256')!=hashes[role]:raise ValueError('stage plot source hash mismatch: '+role)
  verify_plot_files(paths['plot_dir'],plot)
  warnings.extend(plot.get('warnings',[]));checks.append('Stage plot data recomputed from supplied coverage, verified plan and binding; rendering files checked by hash.')
 else:warnings.append('Stage plot not supplied.')
 if 'cycle_plot_data' in data:
  cp=data['cycle_plot_data']
  if cp.get('schema_version')!='piezolca.plot-data/1' or cp.get('kind')!='cycles':raise ValueError('invalid cyclic plot data')
  expected=cycles(fg)
  if not _matches_rebuilt(cp, expected):raise ValueError('cyclic plot data differs from foreground')
  if ((cp.get('provenance') or {}).get('inputs',{}).get('report') or {}).get('sha256')!=fg_hash:raise ValueError('cyclic plot source hash mismatch')
  verify_plot_files(paths['cycle_plot_dir'],cp);warnings.extend(cp.get('warnings',[]))
  checks.append('Cyclic plot data recomputed from supplied foreground; rendering files checked by hash.')
 elif service!='h2o2_product':warnings.append('Cyclic plot not supplied.')
 if 'scenario_comparison' in data:
  if service!='apparent_pollutant_removal':raise ValueError('bound cyclic scenarios require a cyclic foreground')
  from scenario_binding import compare_bound
  base=data['scenario_baseline_bound'];alt=data['scenario_bound'];comparison=data['scenario_comparison'];sp=data['scenario_plot_data']
  if base.get('foreground_sha256')!=fg_hash or base.get('inventory_sha256')!=handoff['inventory_sha256'] or base.get('manifest_sha256')!=handoff['manifest_sha256']:raise ValueError('bound scenario baseline differs from delivery foreground or inventory')
  if handoff['mapping_sha256'] is not None and (base.get('mapping_sha256')!=handoff['mapping_sha256'] or base.get('assignments_sha256')!=handoff['assignments_sha256']):raise ValueError('bound scenario mapping differs from delivery')
  if calc and not _same_evidence(base['coverage']['calculation'], calc):raise ValueError('bound baseline calculation differs from delivery calculation')
  rebuilt=compare_bound(base,alt,fg,data['scenario_source'],data['scenario_contexts'])
  if not _matches_rebuilt(comparison, rebuilt):raise ValueError('bound scenario comparison differs from rebuilt records')
  refs={'baseline':'scenario_baseline_bound','scenario':'scenario_bound','baseline-input':'foreground','scenario-input':'scenario_source','contexts':'scenario_contexts'}
  if any((comparison.get('input_sha256') or {}).get(k)!=hashes[v] for k,v in refs.items()):raise ValueError('bound scenario comparison input hash mismatch')
  if sp.get('schema_version')!='piezolca.plot-data/1' or sp.get('kind')!='scenarios':raise ValueError('invalid scenario plot data')
  expected=scenarios(comparison,fg,data['scenario_source'],(sp.get('category') or {}).get('id'))
  if not _matches_rebuilt(sp, expected):raise ValueError('scenario plot differs from bound comparison')
  refs={'report':'scenario_comparison','baseline_input':'foreground','scenario_input':'scenario_source'}
  if any(((sp.get('provenance') or {}).get('inputs',{}).get(k) or {}).get('sha256')!=hashes[v] for k,v in refs.items()):raise ValueError('scenario plot input hash mismatch')
  verify_plot_files(paths['scenario_plot_dir'],sp);warnings.extend(sp.get('warnings',[]));warnings.append('Scenario comparisons use captured models; scientific comparability and omitted background remain subject to review.')
  checks.append('Bound scenario comparison and plot data recomputed; rendered files checked by hash. Neither openLCA nor rendering is rerun.')
 if 'sensitivity_report' in data:
  from sensitivity_report import build as sensitivity_build
  report=data['sensitivity_report'];rebuilt=sensitivity_build(data['sensitivity_spec'])
  if not _matches_rebuilt(report, rebuilt):raise ValueError('sensitivity report differs from source specification')
  scope=report['scope_user_asserted'];fu=scope['functional_unit']
  if scope['system_boundary']!=model['boundary'] or fu['amount']!=model['functional_unit']['value'] or fu['unit']!=model['functional_unit']['unit']:raise ValueError('sensitivity scope or functional unit differs from delivery')
  sp=data['sensitivity_plot_data']
  if sp.get('schema_version')!='piezolca.plot-data/1' or sp.get('kind')!='sensitivity':raise ValueError('invalid sensitivity plot data')
  expected=sensitivity(report,sp.get('route'),(sp.get('category') or {}).get('id'))
  if not _matches_rebuilt(sp, expected):raise ValueError('sensitivity plot differs from rebuilt report')
  if (((sp.get('provenance') or {}).get('inputs') or {}).get('report') or {}).get('sha256')!=hashes['sensitivity_report']:raise ValueError('sensitivity plot input hash mismatch')
  verify_plot_files(paths['sensitivity_plot_dir'],sp);warnings.extend(sp.get('warnings',[]));warnings.append('Sensitivity is a user-supplied additive approximation, not an openLCA recalculation or verified link to this calculation.')
  checks.append('Sensitivity report and plot data rebuilt from supplied additive inputs; rendered files checked by hash, not rerendered. Scientific assumptions remain user asserted.')
 suite_summary=None
 if 'scenario_suite' in data:
  from scenario_suite import summarize, suite_plot, write_csv as write_suite_csv
  suite=data['scenario_suite']
  suite_summary=summarize(suite)
  base=suite['cases'][0]['capture']
  expected_hashes={'foreground_sha256':fg_hash, **{key:handoff[key] for key in
                   ('inventory_sha256','manifest_sha256','mapping_sha256','assignments_sha256')}}
  if any(base[key]!=value for key,value in expected_hashes.items()):
   raise ValueError('scenario suite baseline differs from delivery inputs')
  if calc and not _same_evidence(base['coverage']['calculation'], calc):
   raise ValueError('provided main calculation differs from scenario suite baseline')
  if 'suite_plot_data' in data:
   sp=data['suite_plot_data']
   expected=suite_plot(suite_summary,(sp.get('category') or {}).get('id'))
   if sp.get('schema_version')!='piezolca.plot-data/1' or not _matches_rebuilt(sp, expected):
    raise ValueError('suite plot differs from recalculated comparison')
   if (((sp.get('provenance') or {}).get('inputs') or {}).get('report') or {}).get('sha256')!=hashes['scenario_suite']:
    raise ValueError('suite plot input hash mismatch')
   verify_plot_files(paths['suite_plot_dir'],sp)
  gaps=suite_summary['cases'][0]['unresolved_activity_ids']
  if gaps:
   warnings.append('Scenario suite unresolved activities: '+', '.join(gaps))
  checks.append('Scenario suite inputs and bound captures checked; absolute LCIA differences reproduced.')
 warnings=list(dict.fromkeys(str(x) for x in warnings))
 original=spec_raw if spec_raw is not None else json.dumps(spec,ensure_ascii=False,indent=2).encode()
 (outdir/'source-spec.json').write_bytes(original)
 (outdir/'replay-spec.json').write_text(json.dumps(replay,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
 if calc:
  with (outdir/'lcia-results.csv').open('x',encoding='utf-8-sig',newline='') as f:
   w=csv.DictWriter(f,fieldnames=['category_id','category_name','amount','unit','functional_unit_user_asserted','calculation_amount']);w.writeheader()
   for x in calc['impacts']:
    c=x['category'];row={'category_id':c['@id'],'category_name':c['name'],'amount':x['amount'],'unit':c['refUnit'],
                         'functional_unit_user_asserted':calc['functional_unit_user_asserted'],'calculation_amount':calc['setup']['amount']}
    w.writerow({k:("'"+v if isinstance(v,str) and v.lstrip().startswith(('=','+','-','@')) else v) for k,v in row.items()})
 if suite_summary is not None:
  with (outdir/'scenario-results.csv').open('x',encoding='utf-8-sig',newline='') as f:
   write_suite_csv(suite_summary,f)
 fu=model['functional_unit']
 if service=='h2o2_product':
  basis={'net_accumulated':'净积累','recovered_product':'回收产品','reported_production':'文献报告产量'}[model['product_basis']]
  service_text='H₂O₂ '+basis
  foreground_text='前景按声明的 H₂O₂ 产品量及催化剂分摊计算每功能单位清单；比较前应核对文献报告产量、净积累、回收量、原位消耗与总生成的具体口径。每功能单位清单不应重复缩放。'
 else:
  service_text='水相表观污染物去除'
  foreground_text='逐循环前景按输入记录计算水相表观去除及每功能单位清单；表观去除不证明矿化。每功能单位清单不应重复缩放。'
 methods=['# 研究方法与结果说明（待研究者审核）','', '## 研究范围','', '研究标题：'+title,'', '功能单位：'+str(fu.get('value','未提供'))+' '+str(fu.get('unit',''))+' '+service_text+'（来源：'+str(fu.get('source','未提供'))+'；证据类别：'+str(fu.get('evidence_class','未提供'))+'）','', '系统边界：'+model['boundary'], '',
  '## 前景与数据','', foreground_text,
  '证据、代理和未链接项以交付文件及审查记录为准。','']
 if service=='h2o2_product':
  methods+=['产品定义（用户声明）：'+model['product_definition'], '催化剂去向：'+model['campaign']['catalyst_destination']+'；产品测量、外加量修正及催化剂处置均须研究者核实。','']
 if 'cycle_service_report' in data:
  sr=data['cycle_service_report'];methods+=['## 逐循环服务条件（待复核）','', '服务类型：'+str(sr['service']['kind'])+'；阈值、样品和寿命为用户声明，数值检查不构成法规达标或服务等价证明。']
  methods+=['- 循环 '+str(row['cycle_id'])+'：'+row['criterion_status']+'；样品关联声明完整：'+str(row['sample_links_complete_user_asserted']) for row in sr['cycles']]
  methods+=['','清单仍按表观去除功能单位生成，不自动转换为处理水量功能单位。','']
 if data.get('evidence_report'):
  counts=data['evidence_report'].get('coverage') or {}
  methods+=['数值证据链接：'+str(counts.get('linked_count','未知'))+'/'+str(counts.get('quantity_count','未知'))+'；来源记录、计算依赖和缺口见 artifacts/evidence_report.json。','']
 if 'scenario_comparison' in data:methods+=['## 情景比较','','情景图与记录基于已捕获的 openLCA 计算及绑定；每个功能和背景声明、未连接项与代理需独立复核，不自动排名。','']
 if suite_summary is not None:
  methods+=['## 情景重算','','同一声明功能单位下的 openLCA 绝对结果及差值见 `scenario-results.csv`。']
  methods+=['- '+row['id']+' — '+row['change']['setting']+'（'+row['change']['source']+'）'
            for row in suite_summary['cases'][1:]]
  methods+=['','情景的清单、映射及计算记录见 `artifacts/scenario_suite.json`。可在对应数据库中用 `scenario_suite.py rerun` 重算。','']
 if 'sensitivity_report' in data:methods+=['## 单因素敏感性','','此图基于用户提供的加和近似，不是 openLCA 重新计算；输入、范围和适用性需复核。','']
 if data.get('domain_protocol'):
  protocol=data['domain_protocol']
  methods+=['## 实验边界声明','']
  for key,label in (('reactor_configuration','反应器'),('mechanical_coupling','机械耦合'),('pollutant_identity','污染物'),('ultrasound','超声能耗'),('auxiliary_energy','辅助能耗'),('illumination','光照'),('external_oxidant','外加氧化剂'),('ph_adjustment','pH 调节'),('catalyst_destination','催化剂去向'),('byproducts_and_toxicity','副产物与毒性'),('mineralization','矿化声明')):
   methods.append('- '+label+'：'+declaration(protocol.get(key)))
  methods+=['','以上是提供的实验边界声明，是否符合原始记录和实际实验需独立确认。','']
 if handoff.get('mapping_sha256'):
  methods+=['## 数据集映射','', '各活动的数据集、地域、参考产品、代理理由及未决项见 artifacts/mapping.csv 与相关候选审查记录；映射声明不等于实际供应方连接或工艺适用性证明。','']
 if calc:
  db=calc.get('database') or {};software=calc.get('software') or {};method=calc.get('impact_method') or {};target=calc.get('target') or {}
  methods+=['## 背景与计算','', '数据库声明：'+str(db.get('name','未提供'))+'；版本：'+str(db.get('version','未提供'))+'；系统模型：'+str(db.get('system_model','未提供')),
   '软件声明：'+str(software.get('name','未提供'))+' '+str(software.get('version_user_asserted','未提供')),
   '影响方法：'+str(method.get('name','未提供'))+'（ID：'+str(method.get('@id','未提供'))+'）',
   '产品系统：'+str(target.get('name','未提供'))+'（ID：'+str(target.get('@id','未提供'))+'）；计算量：一个声明功能单位。',
   '计算结果功能单位（用户声明）：'+calc['functional_unit_user_asserted']+'。',
   '数据库身份及模型与实验的等价性需要独立确认。','']
 elif suite_summary is not None:
  methods+=['## 背景与计算','','方法和数据库见情景计算记录。','']
 elif 'scenario_comparison' in data:methods+=['## 背景与计算','','未单独提供主模型计算表；已捕获的情景计算结果见相关记录，仍须独立核对。','']
 else:methods+=['## 背景与计算','','未提供可核对的计算结果；不报告影响结果。','']
 methods+=['## 缺口与解释','']+['- '+x for x in warnings]+['','不得由本报告自动推断方案排名、矿化程度或未提供的不确定性。','', '许可说明：'+license_note,'']
 (outdir/'methods.md').write_text('\n'.join(methods),encoding='utf-8')
 readme=['# '+title,'','本地科研交付：清单、审查、计算与图表按提供的文件整理。','',
  '查看 `methods.md`、`delivery-manifest.json` 和 `artifacts/`。图表存在时分别位于 `figure/`、`figure-cycles/`、`figure-scenarios/`、`figure-sensitivity/`、`figure-scenario-suite/`。',
  '原始 CSV 仅在明确提供时复制；原始 Excel/PDF 和数据库不会自动复制。source-spec.json 可能含原本机路径，分享前须检查。',
  'Agent 可用 `scripts/research_delivery.py verify <本目录>` 检查文件摘要，并使用 `replay-spec.json` 重新整理到新的目录；这不会重新运行 openLCA，验证不证明测量真实或结果科学适用。',
  '本交付可能包含商业数据库衍生信息，仅按许可使用；不要在未经审查时对外分享。','']
 (outdir/'README.md').write_text('\n'.join(readme),encoding='utf-8')
 for name in generated_files(paths):
  items.append({'role':'generated_'+name,'path':name,'sha256':file_sha256(outdir/name)})
 manifest={'schema_version':SCHEMA,'title':title,'status':'review_required' if warnings else 'checks_passed_review_still_required','license_note':license_note,
           'functional_unit':model['functional_unit'],'functional_unit_type':service,'product_basis':model.get('product_basis'),'product_definition':model.get('product_definition'),'calculation_functional_unit_user_asserted':calc.get('functional_unit_user_asserted') if calc else None,
           'boundary':model['boundary'],'checks':checks,'warnings':warnings,'files':items,'python_version':sys.version.split()[0],
           'generator_sha256':{n:sha(Path(__file__).with_name(n).read_bytes()) for n in ('research_delivery.py','cyclic_foreground.py','h2o2_foreground.py','experimental_foreground.py','audit_and_scale_inventory.py','inventory_handoff.py','mapping_review.py','mapping_coverage.py','openlca_readonly.py','openlca_ipc.py','impact_checks.py','result_coverage.py','plot_data.py','evidence_chain.py','piezocatalysis_checks.py','cycle_service_review.py','scenario_binding.py','sensitivity_report.py','scenario_suite.py')}}
 (outdir/'delivery-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
 return manifest

def generated_files(artifacts):
    names = list(GENERATED_FILES)
    if 'calculation' in artifacts:
        names.append('lcia-results.csv')
    if 'scenario_suite' in artifacts:
        names.append('scenario-results.csv')
    return names


def replay_files(replay):
    if not isinstance(replay, dict) or replay.get('schema_version') != SCHEMA:
        raise ValueError('unsupported delivery replay specification')
    artifacts = replay.get('artifacts')
    evidence_sources = replay.get('evidence_sources', {})
    if (not isinstance(artifacts, dict) or not set(REQUIRED) <= artifacts.keys() <= ROLES
            or not isinstance(evidence_sources, dict)):
        raise ValueError('replay specification has missing or unsupported artifacts')
    files = {}
    for role, path in artifacts.items():
        if not isinstance(path, str) or path != artifact_location(role, path):
            raise ValueError('invalid replay artifact path: ' + role)
        if role in PLOT_FOLDERS:
            folder = PLOT_FOLDERS[role]
            for name in ('manifest.json', *PLOT_OUTPUTS):
                files[folder + '_' + name] = path + '/' + name
        else:
            files[role] = path
    locations = evidence_locations(evidence_sources)
    if locations and not {'evidence_spec', 'evidence_report'} <= artifacts.keys():
        raise ValueError('evidence sources require an evidence spec and report')
    for source, path in locations.items():
        if evidence_sources[source] != path:
            raise ValueError('invalid replay evidence source path: ' + source)
        files['evidence_source:' + source] = path
    files.update(('generated_' + name, name) for name in generated_files(artifacts))
    return files


def study_declaration(spec):
    """Keep the declared inputs and study metadata when paths are rewritten for replay."""
    if not isinstance(spec, dict) or spec.get('schema_version') != SCHEMA:
        raise ValueError('unsupported source or replay specification')
    declaration = dict(spec)
    for field in ('artifacts', 'evidence_sources'):
        inputs = spec.get(field, {})
        if not isinstance(inputs, dict):
            raise ValueError('invalid declared inputs in source or replay specification')
        declaration[field] = sorted(inputs)
    return declaration


def packaged_file(directory, relative):
    path = directory / relative
    try:
        resolved = path.resolve()
    except (OSError, RuntimeError) as exc:
        raise ValueError('delivery file missing or changed: ' + relative) from exc
    if resolved != path or not path.is_file():
        raise ValueError('delivery file missing or changed: ' + relative)
    return path


def verify_delivery_files(directory, *, recorded=None):
    """Return verified paths and digests by role, plus the recorded delivery status."""
    directory = directory.resolve()
    manifest = recorded
    if manifest is None:
        raw = packaged_file(directory, 'delivery-manifest.json').read_bytes()
        manifest = parse_json(raw)
    if (not isinstance(manifest, dict) or manifest.get('schema_version') != SCHEMA
            or not isinstance(manifest.get('files'), list)):
        raise ValueError('unsupported delivery manifest')
    paths = {}
    seen = set()
    hashes = {}
    for item in manifest['files']:
        role = item.get('role') if isinstance(item, dict) else None
        if not isinstance(role, str) or role in paths:
            raise ValueError('delivery manifest has missing or duplicate artifact roles')
        rel = item.get('path')
        path = Path(rel) if isinstance(rel, str) else None
        if (not path or path.drive or path.is_absolute() or '\\' in rel or '..' in path.parts
                or path.as_posix() != rel or rel in seen):
            raise ValueError('invalid or duplicate delivery path')
        seen.add(rel)
        paths[role] = rel
        hashes[role] = item.get('sha256')
    specs = []
    for name in ('source-spec.json', 'replay-spec.json'):
        role = 'generated_' + name
        if paths.get(role) != name:
            raise ValueError('delivery manifest has missing or duplicate artifact roles')
        raw = packaged_file(directory, name).read_bytes()
        if sha(raw) != hashes[role]:
            raise ValueError('delivery file missing or changed: ' + name)
        specs.append(parse_json(raw))
    source, replay = specs
    expected = replay_files(replay)
    if paths != expected:
        roles = sorted(role for role in paths.keys() | expected.keys() if paths.get(role) != expected.get(role))
        raise ValueError('delivery manifest differs from replay specification: ' + ', '.join(roles))
    if not _same_evidence(study_declaration(source), study_declaration(replay)):
        raise ValueError('delivery source and replay specifications describe different inputs or study metadata')
    for role, rel in paths.items():
        if role in ('generated_source-spec.json', 'generated_replay-spec.json'):
            continue
        if file_sha256(packaged_file(directory, rel)) != hashes[role]:
            raise ValueError('delivery file missing or changed: ' + rel)
    return paths, hashes, manifest.get('status')


def verification_summary(verified_files):
    return {'verified_files': verified_files, 'status': 'hashes_match',
            'note': 'Hash consistency is not a digital signature or proof of scientific validity.'}


def verify(directory, *, recorded=None):
    paths, _, _ = verify_delivery_files(directory, recorded=recorded)
    return verification_summary(len(paths))

def main():
 p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
 a=sub.add_parser('assemble');a.add_argument('spec',type=Path);a.add_argument('--output-dir',type=Path,required=True)
 v=sub.add_parser('verify');v.add_argument('directory',type=Path);args=p.parse_args()
 try:
  if args.command=='assemble':
   raw=args.spec.read_bytes();spec=parse_json(raw)
   report=assemble(spec,args.spec.resolve().parent,args.output_dir,raw);print(json.dumps({'output':str(args.output_dir),'status':report['status'],'warnings':len(report['warnings'])},ensure_ascii=False))
  else:print(json.dumps(verify(args.directory),ensure_ascii=False))
  return 0
 except (OSError,UnicodeError,ValueError,KeyError,TypeError,OverflowError,csv.Error) as exc:print('ERROR:',exc,file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
