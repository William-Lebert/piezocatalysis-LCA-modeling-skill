#!/usr/bin/env python3
"""Inventory declared uncertainty evidence and identify gaps before simulation."""
import argparse
import json
import math
from pathlib import Path
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import read_json
from parameter_register import SCHEMA, assess as assess_register

EVIDENCE = {'measured', 'reported', 'calculated', 'proxy', 'scenario'}
REGISTER_PREFIX = SCHEMA.rsplit('/',1)[0]+'/'
KINDS = {'unknown', 'fixed', 'uniform', 'normal', 'lognormal', 'triangular', 'empirical_joint'}


def text(value):
    return isinstance(value, str) and bool(value.strip()) and 'replace-me' not in value.lower()


def assess_legacy(data):
    if not isinstance(data, dict) or not isinstance(data.get('parameters'), list) or not data['parameters']:
        raise ValueError('parameters must be a nonempty list')
    issues, warnings, names, entries = [], [], set(), []
    for p in data['parameters']:
        if not isinstance(p, dict) or not text(p.get('id')) or p['id'] in names:
            raise ValueError('each parameter needs a unique nonempty id')
        name = p['id']; names.add(name)
        for field in ('unit', 'source', 'geography', 'time_scope'):
            if not text(p.get(field)): issues.append({'id':name, 'field':field, 'status':'missing'})
        if p.get('evidence_class') not in EVIDENCE:
            issues.append({'id':name, 'field':'evidence_class', 'status':'missing_or_invalid'})
        count = p.get('sample_count')
        if count is not None and (isinstance(count, bool) or not isinstance(count, int) or count < 0):
            raise ValueError(f'{name}: sample_count must be null or a nonnegative integer')
        if p.get('evidence_class') == 'measured' and (count is None or count < 2):
            warnings.append({'id':name, 'status':'limited_or_missing_replicate_information'})
        if p.get('evidence_class') in ('proxy','scenario'):
            warnings.append({'id':name, 'status':'proxy_or_scenario_not_measured_evidence'})
        dist = p.get('distribution')
        if not isinstance(dist, dict) or dist.get('type') not in KINDS:
            raise ValueError(f'{name}: distribution type invalid')
        kind = dist['type']
        if kind == 'unknown': issues.append({'id':name, 'field':'distribution', 'status':'unknown'})
        elif not text(dist.get('basis')): issues.append({'id':name, 'field':'distribution_basis', 'status':'missing'})
        if kind == 'fixed': warnings.append({'id':name, 'status':'fixed_conditionally_no_uncertainty_propagated'})
        if p.get('censoring') not in ('none','below_lod','below_loq','missing','unknown'):
            issues.append({'id':name, 'field':'censoring', 'status':'missing_or_invalid'})
        if p.get('censoring') in ('below_lod','below_loq'):
            limit=p.get('detection_limit')
            if isinstance(limit,bool) or not isinstance(limit,(int,float)) or not math.isfinite(limit) or limit<=0:
                issues.append({'id':name, 'field':'detection_limit', 'status':'missing_or_invalid'})
            if not text(p.get('censoring_treatment')):
                issues.append({'id':name, 'field':'censoring_treatment', 'status':'missing'})
            warnings.append({'id':name, 'status':'censored_observation_requires_explicit_treatment'})
        if p.get('censoring') in ('missing','unknown'):
            issues.append({'id':name, 'field':'observation', 'status':'missing_or_unknown'})
        entries.append({'id':name, 'evidence_class':p.get('evidence_class'), 'sample_count':count,
                        'distribution':kind, 'censoring':p.get('censoring')})
    if data.get('dependencies_reviewed') is not True:
        issues.append({'field':'dependencies_reviewed','status':'not_confirmed'})
    deps = data.get('dependencies')
    if not isinstance(deps, list): raise ValueError('dependencies must be a list')
    seen_pairs=set()
    for dep in deps:
        if not isinstance(dep,dict) or not isinstance(dep.get('parameters'),list) or len(dep['parameters'])!=2:
            raise ValueError('each dependency needs two distinct parameter IDs')
        a,b=dep['parameters']
        if a not in names or b not in names or a==b:
            raise ValueError('dependency refers to unknown or identical parameters')
        pair=tuple(sorted((a,b)))
        if pair in seen_pairs: raise ValueError('duplicate dependency pair')
        seen_pairs.add(pair)
        relation=dep.get('relation')
        if relation not in ('joint','independent','unknown'):
            raise ValueError('dependency relation must be joint, independent or unknown')
        if relation=='unknown' or not text(dep.get('basis')):
            issues.append({'parameters':list(pair),'field':'dependency','status':'unresolved'})
    coverage=data.get('coverage')
    if not isinstance(coverage,dict): raise ValueError('coverage object is required')
    for key in ('system_boundary_complete','background_uncertainty_reviewed','background_uncertainty_represented','impact_method_reviewed'):
        if coverage.get(key) is not True: issues.append({'field':key,'status':'not_confirmed'})
    return {'status':'evidence_gaps' if issues else 'declared_inputs_ready_for_method_review',
            'parameters':entries,'issues':issues,'warnings':warnings,
            'note':'This checks declarations only, not the adequacy or numerical validity of a probability distribution. Fixed parameters are excluded from uncertainty propagation. A model interval is not an experimental confidence interval.'}


def assess(data, model=None, scenarios=None):
    version = data.get('schema_version') if isinstance(data, dict) else None
    if isinstance(version, str) and version.startswith(REGISTER_PREFIX):
        if version != SCHEMA:
            raise ValueError(f'unsupported parameter register schema: {version}')
        if model is None:
            raise ValueError('--model is required for a parameter register')
        return assess_register(data, model, scenarios)
    if model is not None or scenarios is not None:
        raise ValueError('--model and --scenarios require a versioned parameter register')
    return assess_legacy(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    parser.add_argument('--model', type=Path, help='Existing JSON model with bound quantities (parameter register)')
    parser.add_argument('--scenarios', type=Path, help='Optional existing parameter scenario settings (parameter register)')
    args = parser.parse_args()
    try:
        data, register_hash = read_json(args.input)
        model, model_hash = read_json(args.model) if args.model else (None, None)
        scenarios, scenario_hash = read_json(args.scenarios) if args.scenarios else (None, None)
        if (args.model and not isinstance(model, dict)) or (args.scenarios and not isinstance(scenarios, dict)):
            raise ValueError('--model and --scenarios JSON documents must be objects')
        result = assess(data, model, scenarios)
        if result.get('schema_version') == SCHEMA:
            result['input_sha256'] = {'register': register_hash, 'model': model_hash, 'scenarios': scenario_hash}
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
        return 0 if not result['issues'] else 2
    except (ValueError, TypeError, OSError) as exc:
        print('ERROR: ' + str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
