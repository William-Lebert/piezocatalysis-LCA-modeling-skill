#!/usr/bin/env python3
"""Run traceable finite empirical sampling through the existing foreground builders."""
import argparse
from collections import defaultdict
from copy import deepcopy
from itertools import combinations
import json
from pathlib import Path
import platform
import random
import statistics
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_and_scale_inventory import scaled_product
from evidence_chain import build_foreground, pointer, read_json
from parameter_register import SCHEMA as REGISTER_SCHEMA, evidence_text, object_record, unit_conversion
from uncertainty_readiness import assess


PLAN_SCHEMA = 'piezolca.foreground-sampling/1'
REPORT_SCHEMA = 'piezolca.foreground-uncertainty/1'
RANDOM_ALGORITHM = 'Python random.Random (MT19937) with randrange over ordered empirical rows'


def paired_rows(plan, readiness, empirical):
    pairing = plan.get('paired_observations')
    if not empirical:
        if pairing is not None:
            raise ValueError('paired_observations requires empirical parameters')
        return [], None
    pairing = object_record(pairing, 'paired_observations')
    for field in ('source', 'basis'):
        evidence_text(pairing.get(field), f'paired_observations.{field}')
    ids = pairing.get('parameters')
    if (not isinstance(ids, list) or any(not isinstance(name, str) for name in ids)
            or len(ids) != len(empirical) or set(ids) != set(empirical)):
        raise ValueError('paired_observations.parameters must list each empirical parameter once')
    lengths = {len(empirical[name]) for name in ids}
    if len(lengths) != 1:
        raise ValueError('paired empirical columns must have equal lengths')
    if readiness['correlation_groups']:
        raise ValueError('paired empirical sampling requires explicit joint relationships without correlation groups')
    relations = {frozenset(dep['parameters']): dep['relation'] for dep in readiness['dependencies']}
    if any(relations.get(frozenset(pair)) != 'joint' for pair in combinations(ids, 2)):
        raise ValueError('pairs of empirical parameters must explicitly declare a joint relationship')
    if any(issue['field'] == 'dependencies_reviewed' for issue in readiness['issues']):
        raise ValueError('paired sampling requires reviewed dependencies')
    return [dict(zip(ids, values)) for values in zip(*(empirical[name] for name in ids))], pairing


def binding_updates(readiness):
    empirical, constants, updates = {}, {}, {}
    for record in readiness['parameters']:
        name = record['parameter_id']
        law = record['distribution']
        if law['type'] == 'scenario':
            continue
        if law['type'] == 'empirical':
            empirical[name] = law['samples']
        elif law['type'] == 'fixed':
            constants[name] = law['value']
        else:
            raise ValueError(f'{name}: foreground sampling supports fixed, scenario and paired empirical declarations')
        fields = []
        for binding in record['bindings']:
            path = binding['pointer']
            if path in ('/functional_unit', '/treatment_target'):
                raise ValueError(f'{name}: keep the functional unit fixed in the foreground model')
            fields.append((path, unit_conversion(record['unit'], binding['unit'])))
        updates[name] = (record['source'], record['evidence_class'], fields)
    return empirical, constants, updates


def build_sample(model, draws, updates):
    foreground = deepcopy(model)
    for name, value in draws.items():
        source, evidence, fields = updates[name]
        for path, factor in fields:
            quantity = pointer(foreground, path)
            if quantity.get('qualifier') == 'missing' and quantity['value'] is None:
                # An explicit registered replacement only changes this sample.
                quantity['qualifier'] = 'exact'
            quantity.update(value=scaled_product(value, factor, f'{name} {path}'),
                            source=source, evidence_class=evidence)
    result, service = build_foreground(foreground)
    flows = [row for row in result['functional_unit_flows'] if row['included']]
    unknown = [row['activity_id'] for row in flows if row['amount'] is None]
    if unknown or not flows:
        detail = ', '.join(unknown) if unknown else 'no included inventory flows'
        raise ValueError(f'incomplete functional-unit inventory: {detail}')
    return {'service': service, 'functional_unit': result['functional_unit'],
            'functional_unit_flows': result['functional_unit_flows'], 'warnings': result['warnings']}


def run(register, model, plan):
    if not isinstance(register, dict) or register.get('schema_version') != REGISTER_SCHEMA:
        raise ValueError(f'foreground sampling requires {REGISTER_SCHEMA}')
    if not isinstance(plan, dict) or plan.get('schema_version') != PLAN_SCHEMA:
        raise ValueError(f'sampling plan must use {PLAN_SCHEMA}')
    seed, count = plan.get('seed'), plan.get('iterations')
    if type(seed) is not int or type(count) is not int or count < 1:
        raise ValueError('seed must be an integer and iterations must be a positive integer')
    readiness = assess(register, model)
    empirical, constants, updates = binding_updates(readiness)
    rows, pairing = paired_rows(plan, readiness, empirical)
    addressed = [
        issue for issue in readiness['issues']
        if issue['field'] == 'dependency' and issue['status'] == 'not_represented'
        and set(issue['parameters']) <= empirical.keys()
    ]
    rng = random.Random(seed)
    samples, totals = [], defaultdict(list)
    case_key = None
    for number in range(1, count + 1):
        index = rng.randrange(len(rows)) if rows else None
        draws = constants | (rows[index] if index is not None else {})
        record = {'sample_id': number, 'paired_row': index+1 if index is not None else None,
                  'parameter_values': draws}
        try:
            foreground = build_sample(model, draws, updates)
            identity = foreground['service'], foreground['functional_unit']
            if case_key is not None and identity != case_key:
                raise ValueError('functional unit or service changed between samples')
        except ValueError as exc:
            record.update(status='invalid', reason=str(exc))
        else:
            case_key = identity
            for flow in foreground['functional_unit_flows']:
                if flow['included']:
                    totals[flow['activity_id'], flow['unit']].append(flow['amount'])
            record.update(status='valid', foreground=foreground)
        samples.append(record)
    valid = sum(row['status']=='valid' for row in samples)
    statistics_by_flow = [
        {'activity_id': activity, 'unit': unit, 'count': len(values),
         'mean': statistics.mean(values), 'population_stddev': statistics.pstdev(values),
         'minimum': min(values), 'maximum': max(values)}
        for (activity, unit), values in sorted(totals.items())
    ]
    return {'schema_version': REPORT_SCHEMA, 'analysis_mode': 'paired_empirical' if rows else 'deterministic',
            'seed': seed, 'random_algorithm': RANDOM_ALGORITHM,
            'python': {'implementation': platform.python_implementation(), 'version': platform.python_version()},
            'paired_observations': pairing, 'sample_statistics_basis': 'conditional_on_valid_foreground_only',
            'scope': readiness['applicability'], 'parameters': readiness['parameters'],
            'registration_issues': [issue for issue in readiness['issues'] if issue not in addressed],
            'dependencies_represented_by_paired_rows': [issue['parameters'] for issue in addressed],
            'unrepresented_uncertainty': readiness['unrepresented_uncertainty'],
            'attempted_samples': count, 'valid_samples': valid, 'invalid_samples': count-valid,
            'invalid_fraction': (count-valid)/count, 'foreground_statistics': statistics_by_flow,
            'lcia_calculated': False, 'samples': samples}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('register', type=Path)
    parser.add_argument('--model', required=True, type=Path)
    parser.add_argument('--plan', required=True, type=Path)
    args = parser.parse_args()
    try:
        inputs = {name: read_json(getattr(args, name)) for name in ('register', 'model', 'plan')}
        report = run(*(item[0] for item in inputs.values()))
        report['input_sha256'] = {name: value[1] for name, value in inputs.items()}
        print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))
        return 2 if report['invalid_samples'] else 0
    except (ValueError, TypeError, OSError, OverflowError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
