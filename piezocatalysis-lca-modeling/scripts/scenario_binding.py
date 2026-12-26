#!/usr/bin/env python3
"""Capture a cyclic scenario's preflight, actual exchanges and calculation from one read-only session."""
import argparse
from collections import defaultdict
from contextlib import ExitStack
import hashlib
import json
import math
from pathlib import Path
import sys
from types import SimpleNamespace
from cyclic_foreground import TERMINAL_CATALYST_ACTIVITY, check_disposal_evidence
from evidence_chain import build_foreground
from inventory_handoff import load_handoff
from cycle_model_plan import preflight
from openlca_readonly import Client,IPCError,calculate,numeric
from mapping_coverage import ident,read_entity
from result_coverage import analyze
from cycle_scenario_compare import compare
from validate_model_spec import parse_json, same_json_value


def digest(obj):
    return hashlib.sha256(json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()).hexdigest()


def same(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return False
    return math.isclose(float(a), float(b), rel_tol=1e-10, abs_tol=1e-14)


def check_plan_source(plan, source):
    """Validate once and return the exact foreground used for the scope check."""
    model, service = build_foreground(source)
    _check_plan_model(plan, model, service)
    return model, service


def _check_plan_model(plan, model, service):
    if service == 'apparent_pollutant_removal':
        check_disposal_evidence(model['campaign'], plan.get('campaign'))
    expected={x['activity_id']:x for x in model['functional_unit_flows']};rows=plan.get('rows')
    if (not isinstance(rows, list) or plan.get('boundary') != model['boundary']
            or not same_json_value(plan.get('functional_unit'), model['functional_unit'], strict_numbers=False)):
        raise ValueError('plan functional unit or boundary differs from foreground')
    actual={x['activity_id']:x for x in rows}
    if len(actual)!=len(rows) or actual.keys()!=expected.keys():raise ValueError('plan activities differ from foreground')
    for aid,x in expected.items():
        r=actual[aid]
        if not x['included']:
            if r.get('status')!='excluded':raise ValueError(aid+': excluded activity differs')
            continue
        amount=x['amount'];planned=r.get('amount_per_functional_unit')
        if r.get('status')=='excluded' or any(x[k]!=r.get(t) for k,t in [('unit','unit'),('stage','stage'),('cycle','cycle_id'),('direction','direction'),('flow_name','flow_name')]) or (amount is None)!=(planned is None) or (amount is not None and not same(amount,planned)):raise ValueError(aid+': plan differs from scenario foreground')


def check_parameter_overrides(overrides,available):
    if not isinstance(overrides,list):raise ValueError('parameter overrides must be a list')
    seen=set()
    for override in overrides:
        if not isinstance(override,dict) or not isinstance(override.get('name'),str) or not override['name'].strip():raise ValueError('parameter override requires a name')
        ctx=override.get('context') or {};key=(override['name'],ctx.get('@id'))
        if key in seen:raise ValueError('duplicate parameter override')
        seen.add(key)
        try:numeric(override.get('value'),'parameter override')
        except IPCError as exc:raise ValueError(str(exc)) from exc
        matches=[x for x in available if x.get('name')==key[0] and (x.get('context') or {}).get('@id')==key[1]]
        if len(matches)!=1 or matches[0].get('isProtected') is True:raise ValueError('parameter override is missing, ambiguous or protected: '+key[0])
        if key[1] is not None and ctx.get('@type')!=(matches[0].get('context') or {}).get('@type'):raise ValueError('parameter override context type differs')


def check_system_reference(system,root_process,binding):
    if ident(system.get('refProcess'))!=binding.get('root_uuid'):raise ValueError('binding root is not the product-system reference process')
    if ident(system.get('targetUnit'))!=binding.get('unit_uuid') or ident(system.get('targetFlowProperty'))!=binding.get('property_uuid'):raise ValueError('binding unit or flow property differs from product system')
    ref=system.get('refExchange') or {};rid=ref.get('internalId');flow=ident(ref.get('flow'))
    if (not isinstance(root_process, dict) or ident(root_process) != binding.get('root_uuid')
            or rid is None or isinstance(rid, bool) or not flow):
        raise ValueError('product-system reference exchange is unavailable')
    matches = [x for x in root_process.get('exchanges', [])
               if not isinstance(x.get('internalId'), bool) and x.get('internalId') == rid
               and x.get('isQuantitativeReference') is True and ident(x.get('flow')) == flow]
    if len(matches)!=1:raise ValueError('product-system reference exchange differs from root process')
    return {'ref_process':binding['root_uuid'],'reference_exchange_id':rid,'reference_flow':flow,'target_unit':binding['unit_uuid'],'target_flow_property':binding['property_uuid']}


def check_captured_reference(basis, binding):
    reference_id = basis.get('reference_exchange_id')
    if (basis.get('ref_process') != binding.get('root_uuid')
            or basis.get('target_unit') != binding.get('unit_uuid')
            or basis.get('target_flow_property') != binding.get('property_uuid')
            or not basis.get('reference_flow') or reference_id is None or isinstance(reference_id, bool)):
        raise ValueError('captured product-system reference differs from binding')


def check_links(plan, coverage, binding, *, strict_basis=False, stage_references=None):
    calc = coverage['calculation']
    setup = calc['setup']
    target = ident(calc.get('target'))
    if not target or target != binding.get('system_uuid') or target != ident(setup.get('target')):
        raise ValueError('calculation system differs from binding')
    if isinstance(setup.get('amount'), bool) or setup.get('amount') != 1:
        raise ValueError('exactly one declared functional unit required')
    for field, key in (('unit', 'unit_uuid'), ('flowProperty', 'property_uuid')):
        if not binding.get(key) or binding[key] != ident(setup.get(field)):
            raise ValueError('calculation unit or flow property differs from binding')
    ids = binding.get('stages')
    if not isinstance(ids, list) or not ids or len(ids) != len(set(ids)):
        raise ValueError('invalid foreground stage list')
    stage_ids = set(ids)
    if strict_basis and (not isinstance(stage_references, dict) or set(stage_references) != stage_ids):
        raise ValueError('stage reference checks are unavailable; recapture the scenario')

    root = binding.get('root_uuid')
    root_rows = []
    exchanges = {}
    by_flow = defaultdict(list)
    for exchange in coverage['link_review']['technical_exchanges']:
        process_id = ident(exchange.get('process'))
        if process_id == root:
            root_rows.append(exchange)
        if process_id in stage_ids:
            internal_id = exchange.get('exchange_internal_id')
            if isinstance(internal_id, bool):
                raise ValueError('invalid foreground exchange ID')
            key = (process_id, internal_id)
            if key in exchanges:
                raise ValueError('actual foreground exchange ID is ambiguous: ' + str(key))
            exchanges[key] = exchange
            by_flow[process_id, ident(exchange.get('flow'))].append(key)

    if len(root_rows) != len(stage_ids):
        raise ValueError('root stage exchanges do not match declared stages')
    providers = []
    for exchange in root_rows:
        links = exchange.get('links') or []
        if (exchange.get('is_input') is not True or not same(exchange.get('amount'), 1)
                or exchange.get('status') != 'linked' or len(links) != 1):
            raise ValueError('root stage link is invalid')
        provider = ident(links[0].get('provider'))
        if strict_basis:
            actual = {'flow_uuid': ident(exchange.get('flow')), 'unit_uuid': ident(exchange.get('unit')),
                      'flow_property_uuid': ident(exchange.get('flow_property'))}
            if stage_references.get(provider) != actual or ident(links[0].get('flow')) != actual['flow_uuid']:
                raise ValueError('root stage link differs from provider reference exchange')
        providers.append(provider)
    if len(set(providers)) != len(providers) or set(providers) != stage_ids:
        raise ValueError('root stage providers differ')

    activities = binding.get('activities', [])
    activity_index = {item.get('activity_id'): item for item in activities}
    if len(activity_index) != len(activities):
        raise ValueError('binding contains unused or duplicate activities')
    used = set()
    stage_map = {}
    unresolved = []
    for row in plan['rows']:
        if row['status'] == 'excluded':
            continue
        activity_id = row['activity_id']
        rec = activity_index.get(activity_id)
        if rec is None:
            raise ValueError(activity_id + ': missing or duplicate binding')
        process_id = rec.get('process_uuid')
        exchange_id = rec.get('exchange_internal_id')
        if (strict_basis or 'exchange_internal_id' in rec) and (type(exchange_id) is not int or exchange_id <= 0):
            raise ValueError(activity_id + ': invalid openLCA internal exchange ID')
        if process_id not in stage_ids or rec.get('is_input') is not (row['direction'] == 'input'):
            raise ValueError(activity_id + ': stage or direction differs')
        if stage_map.setdefault(process_id, row['stage']) != row['stage']:
            raise ValueError('foreground process mixes declared stages')
        if row['status'] == 'unresolved':
            unresolved.append(activity_id)
            if rec.get('provider_uuid') is not None:
                raise ValueError(activity_id + ': unresolved activity must not have provider')
            from audit_and_scale_inventory import unit_factor
            amount = row['amount_per_functional_unit']
            if isinstance(amount, bool):
                raise ValueError(activity_id + ': invalid unresolved amount')
            expected = amount * unit_factor(row['unit'], rec['unit'])
            state = 'unlinked_candidate'
        elif row['status'] == 'preflight_matches_review_still_required' and not row['issues']:
            expected = row['dataset_amount_per_functional_unit']
            actual = row['actual_reference']
            provider_input = not rec['is_input']
            if (rec.get('provider_uuid') != actual['process_uuid'] or rec.get('flow_uuid') != actual['reference_flow_uuid']
                    or rec.get('unit') != actual['unit_name'] or actual.get('reference_is_input') is not provider_input):
                raise ValueError(activity_id + ': provider reference differs')
            state = 'linked'
        else:
            raise ValueError(activity_id + ': invalid preflight status')
        if expected is None or not same(rec['amount'], expected):
            raise ValueError(activity_id + ': amount differs from plan')

        # Older bindings omit the exchange ID. Preserve the unique-match rule for those captures.
        keys = ([(process_id, exchange_id)] if exchange_id is not None
                else by_flow.get((process_id, rec['flow_uuid']), []))
        matches = []
        for key in keys:
            exchange = exchanges.get(key)
            if key in used or exchange is None:
                continue
            if (ident(exchange.get('flow')) != rec['flow_uuid'] or exchange.get('is_input') is not rec['is_input']
                    or (exchange.get('unit') or {}).get('name') != rec['unit']
                    or not same(exchange.get('amount'), expected) or exchange.get('status') != state):
                continue
            if state == 'linked' and (strict_basis or activity_id == TERMINAL_CATALYST_ACTIVITY):
                if (ident(exchange.get('unit')) != actual['unit_uuid']
                        or ident(exchange.get('flow_property')) != actual['flow_property_uuid']
                        or (activity_id == TERMINAL_CATALYST_ACTIVITY
                            and (exchange.get('flow') or {}).get('flowType') != 'WASTE_FLOW')):
                    continue
            links = exchange.get('links') or []
            if state == 'linked' and (len(links) != 1 or ident(links[0].get('provider')) != rec['provider_uuid']):
                continue
            matches.append(key)
        if len(matches) != 1:
            raise ValueError(activity_id + ': actual exchange or provider is missing/ambiguous')
        used.add(matches[0])
    if exchanges.keys() - used:
        raise ValueError('unaccounted foreground technical exchanges')
    if len(activities) != len(used):
        raise ValueError('binding contains unused or duplicate activities')
    return {'checked_activities': len(used), 'unresolved_activity_ids': unresolved}


def check_fixed_foreground(processes, binding):
    """Verify the one-unit basis and explicitly modelled technical exchanges."""
    stage_references = {}
    for pid in [binding['root_uuid'], *binding['stages']]:
        process = processes[pid]
        if process.get('parameters') or process.get('allocationFactors'):
            raise ValueError('fixed foreground has parameters or allocation factors')
        exchanges = process['exchanges']
        if any(row.get('formula') or row.get('amountFormula') or row.get('isAvoidedProduct')
               or (row.get('flow') or {}).get('flowType') not in ('PRODUCT_FLOW', 'WASTE_FLOW')
               for row in exchanges):
            raise ValueError('fixed foreground requires explicit technical exchanges')
        refs = [row for row in exchanges if row.get('isQuantitativeReference') is True]
        if (len(refs) != 1 or refs[0].get('isInput') is not False
                or numeric(refs[0]['amount'], 'reference exchange') != 1
                or (refs[0]['flow'] or {}).get('flowType') != 'PRODUCT_FLOW'):
            raise ValueError('fixed foreground requires exactly one unit of reference product')
        ref = refs[0]
        basis = (ident(ref.get('unit')), ident(ref.get('flowProperty')))
        if None in basis:
            raise ValueError('fixed foreground reference basis is unavailable')
        if pid == binding['root_uuid']:
            if basis != (binding['unit_uuid'], binding['property_uuid']):
                raise ValueError('root reference exchange basis differs from calculation')
        else:
            stage_references[pid] = {'flow_uuid': ident(ref['flow']), 'unit_uuid': basis[0],
                                     'flow_property_uuid': basis[1]}
    return stage_references


def capture(client,source_path,inventory,manifest,mapping,assignments,binding,args,category_id,flow_ids,*,strict_basis=False):
    raw=source_path.read_bytes();source=parse_json(raw);model,service=build_foreground(source)
    h=load_handoff(inventory,manifest,mapping,assignments)
    foreground_sha256 = hashlib.sha256(raw).hexdigest()
    if (h['input_sha256'] != foreground_sha256 or h['boundary'] != model['boundary']
            or h['functional_unit_type'] != service
            or not same_json_value(h['functional_unit'], model['functional_unit'], strict_numbers=False)):
        raise ValueError('inventory manifest differs from foreground')
    if service == 'h2o2_product' and any(h.get(key) != model[key] for key in ('product_basis', 'product_definition')):
        raise ValueError('inventory product definition differs from foreground')
    expected={x['activity_id']:x for x in model['functional_unit_flows']};actual={x['activity_id']:x for x in h['rows']}
    if expected.keys()!=actual.keys():raise ValueError('inventory activities differ from foreground')
    for aid,x in expected.items():
        y=actual[aid];a=x['amount'];b=y['amount_per_functional_unit']
        if any(x[k]!=y[t] for k,t in [('unit','unit'),('stage','stage'),('cycle','cycle_id'),('direction','direction'),('flow_name','flow_name'),('included','included'),('evidence_class','evidence_class')]) or x['source'].strip()!=y['source'] or (a is None)!=(b is None) or (a is not None and not same(a,b)):raise ValueError(aid+': inventory differs from rebuilt foreground')
    if isinstance(args.amount,bool) or args.amount!=1:raise ValueError('calculation amount must equal one functional unit')
    def snapshot():
        system=read_entity(client,'ProductSystem',args.system_id)
        if not system or not isinstance(system.get('processes'),list):raise ValueError('product system or process list unavailable')
        processes={ident(ref):read_entity(client,'Process',ident(ref)) for ref in system['processes']}
        if any(not v for v in processes.values()):raise ValueError('system process unavailable')
        method=read_entity(client,'ImpactMethod',args.method_id);category=read_entity(client,'ImpactCategory',category_id)
        params=client.call('data/get/parameters',{'@type':'ProductSystem','@id':args.system_id})
        if not isinstance(params,list) or not isinstance(method,dict) or not isinstance(category,dict):raise ValueError('method, category or parameter snapshot unavailable')
        return {'system':system,'processes':processes,'method':method,'category':category,'parameters':params}
    before=snapshot()
    plan=preflight(h,client,args.mapping_database,system_processes=before['processes'])
    _check_plan_model(plan, model, service)
    reference=check_system_reference(before['system'],before['processes'].get(binding.get('root_uuid')),binding)
    check_parameter_overrides(getattr(args,'parameters',[]),before['parameters'])
    stage_references = None
    if strict_basis:
        if getattr(args, 'parameters', []):
            raise ValueError('scenario suite requires fixed exchanges without parameter overrides')
        stage_references = check_fixed_foreground(before['processes'], binding)
    args.include_total_flows=True
    calc=calculate(client,args)
    after=snapshot()
    snapshot_sha256 = digest(before)
    if snapshot_sha256!=digest(after):raise ValueError('system, processes, method, selected category or parameters changed during calculation')
    if preflight(h,client,args.mapping_database,system_processes=after['processes'])!=plan:
        raise ValueError('mapping preflight changed during calculation')
    coverage=analyze(calc,before['system'],before['processes'],before['category'],flow_ids)
    links=check_links(plan,coverage,binding,strict_basis=strict_basis,stage_references=stage_references)
    provider_ids={r['actual_reference']['process_uuid'] for r in plan['rows'] if r.get('actual_reference')}
    providers={pid:before['processes'].get(pid) for pid in provider_ids}
    if any(v is None for v in providers.values()):raise ValueError('mapped provider missing from system snapshot')
    return {'schema_version':'piezolca.bound-scenario/2','foreground_sha256':foreground_sha256,'foreground_semantic_sha256':digest(source),'inventory_sha256':h['inventory_sha256'],'manifest_sha256':h['manifest_sha256'],'mapping_sha256':h['mapping_sha256'],'assignments_sha256':h['assignments_sha256'],'binding':binding,'binding_sha256':digest(binding),'system_reference':reference,'snapshot_sha256':snapshot_sha256,'provider_snapshots_sha256':digest(providers),'provider_snapshot_hashes':{pid:digest(p) for pid,p in providers.items()},'method_snapshot_sha256':digest(before['method']),'category_snapshot_sha256':digest(before['category']),'strict_exchange_basis':strict_basis,'stage_references':stage_references,'parameters_at_calculation':before['parameters'],'parameters_sha256':digest(before['parameters']),'parameter_overrides':calc['setup'].get('parameters',[]),'plan':plan,'plan_sha256':digest(plan),'coverage':coverage,'coverage_sha256':digest(coverage),'calculation_sha256':digest(calc),'link_check':links,'status':'observed_in_session_review_required','note':'Snapshot comparison covers the listed system/processes, method, selected category and parameters, not every LCIA category or licensed database file. Database and functional-unit labels are user assertions; human scientific review remains required.'}


def compare_bound(left,right,left_source,right_source,contexts):
    if any(x.get('schema_version')!='piezolca.bound-scenario/2' or x.get('status')!='observed_in_session_review_required' for x in (left,right)):raise ValueError('two version 2 captured scenario records are required; recapture older records')
    if any('product_basis' in source for source in (left_source, right_source)):
        raise ValueError('use scenario_suite.py to compare H2O2 product scenarios')
    if not isinstance(contexts.get('cases'),list) or len(contexts['cases'])!=2:raise ValueError('exactly two ordered scenario contexts are required')
    for record,source in ((left,left_source),(right,right_source)):
        if digest(record['binding'])!=record['binding_sha256'] or any(record['plan'].get(k)!=record.get(k) for k in ('inventory_sha256','manifest_sha256','mapping_sha256','assignments_sha256')):raise ValueError('captured binding or plan hashes differ')
        check_captured_reference(record.get('system_reference') or {}, record['binding'])
        if digest(record['plan'])!=record.get('plan_sha256') or digest(record['coverage'])!=record.get('coverage_sha256') or digest(record['coverage']['calculation'])!=record.get('calculation_sha256') or digest(record['parameters_at_calculation'])!=record.get('parameters_sha256'):raise ValueError('captured plan, result, coverage or parameters have changed')
        check_plan_source(record['plan'],source)
        if check_links(record['plan'],record['coverage'],record['binding'])!=record['link_check']:raise ValueError('captured exchange checks differ')
    if digest(left_source)!=left.get('foreground_semantic_sha256') or digest(right_source)!=right.get('foreground_semantic_sha256'):raise ValueError('scenario foreground does not match captured record')
    if left.get('mapping_sha256')!=right.get('mapping_sha256') or left.get('assignments_sha256')!=right.get('assignments_sha256'):raise ValueError('scenario mappings or assignments differ; compare only after independent review')
    if left.get('provider_snapshots_sha256')!=right.get('provider_snapshots_sha256'):raise ValueError('background provider snapshots differ')
    a=left['coverage']['calculation'];b=right['coverage']['calculation']
    if (a.get('setup') or {}).get('parameters',[])!=left['parameter_overrides'] or (b.get('setup') or {}).get('parameters',[])!=right['parameter_overrides']:raise ValueError('calculation parameter overrides differ from capture')
    result=compare(left_source,right_source,left['plan'],a,b,contexts)
    if result['context_check']['issues']:raise ValueError('declared or calculated scenario contexts are not comparable')
    if any(c.get('lcia_method_uuid')!=(calc.get('impact_method') or {}).get('@id') or c.get('system_boundary')!=src.get('boundary') for c,calc,src in zip(contexts['cases'],(a,b),(left_source,right_source))):raise ValueError('declared method or boundary differs from captured model')
    unavailable=[]
    if left['link_check']['unresolved_activity_ids'] or right['link_check']['unresolved_activity_ids']:unavailable.append('unresolved_foreground_exchanges')
    if left['parameters_at_calculation'] or right['parameters_at_calculation'] or left['parameter_overrides'] or right['parameter_overrides']:unavailable.append('parameters_require_independent_linearity_review')
    base_providers=set(result['baseline_provider_demands'])
    for impact in a['impacts']:
        values=[x['amount'] for x in impact['contributions']]
        if any(v<0 for v in values) and any(v>0 for v in values):unavailable.append('offsetting_contributions')
        if any(x['amount']!=0 and ((x.get('techFlow') or {}).get('provider') or {}).get('@id') not in base_providers for x in impact['contributions']):unavailable.append('unaccounted_contribution')
        if impact['amount']==0:unavailable.append('zero_baseline_requires_review')
    unavailable=list(dict.fromkeys(unavailable))
    if unavailable:
        for row in result['impacts']:row['linear_delta_estimate']=None;row['actual_minus_linear']=None
    result['bound_scenario_comparison']={'baseline_capture_sha256':digest(left),'scenario_capture_sha256':digest(right),'linear_estimate_unavailable_reasons':unavailable,'note':'Bound snapshots support a scoped exchange check, not proof of complete background or scientific equivalence.'}
    return result


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
    c=sub.add_parser('capture');c.add_argument('spec',type=Path);c.add_argument('--output',type=Path,required=True)
    a=sub.add_parser('compare');a.add_argument('--baseline',type=Path,required=True);a.add_argument('--scenario',type=Path,required=True);a.add_argument('--baseline-input',type=Path,required=True);a.add_argument('--scenario-input',type=Path,required=True);a.add_argument('--contexts',type=Path,required=True);a.add_argument('--output',type=Path,required=True)
    opt=p.parse_args()
    try:
        def read(path):return parse_json(path.read_text(encoding='utf-8'))
        if opt.command=='capture':
            spec=read(opt.spec);base=opt.spec.resolve().parent
            def path(key):return (base/Path(spec[key])).resolve()
            config=spec['calculation'];args=SimpleNamespace(**config);args.mapping_database=spec['mapping_database'];args.parameters=config.get('parameters',[])
            if isinstance(args.amount,bool) or args.amount!=1:raise ValueError('calculation amount must equal one functional unit')
            with ExitStack() as stack:
                if 'start_local' in spec:
                    from openlca_local_launch import launch
                    lc=spec['start_local'];port=stack.enter_context(launch(Path(lc['app']),Path(lc['workspace']),lc['database']))
                else:port=spec['port']
                result=capture(Client(port,120),path('foreground'),path('inventory'),path('manifest'),path('mapping'),path('assignments'),read(path('binding')),args,spec['category_id'],spec.get('flow_ids',[]))
        else:
            paths={'baseline':opt.baseline,'scenario':opt.scenario,'baseline-input':opt.baseline_input,
                   'scenario-input':opt.scenario_input,'contexts':opt.contexts}
            raw={key:path.read_bytes() for key,path in paths.items()}
            data={key:parse_json(value.decode('utf-8')) for key,value in raw.items()}
            result=compare_bound(data['baseline'],data['scenario'],data['baseline-input'],data['scenario-input'],data['contexts'])
            result['input_sha256']={key:hashlib.sha256(value).hexdigest() for key,value in raw.items()}
        with opt.output.open('x',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2,allow_nan=False);f.write('\n')
        print(json.dumps({'output':str(opt.output),'status':result.get('status',result.get('context_check',{}).get('status'))},ensure_ascii=False));return 0
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,RecursionError,IPCError) as exc:print('ERROR:',exc,file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
