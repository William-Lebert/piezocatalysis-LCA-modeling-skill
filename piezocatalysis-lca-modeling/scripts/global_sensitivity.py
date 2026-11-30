#!/usr/bin/env python3
"""Decompose response variance over a finite independent or paired input law."""

import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import random
import statistics
import sys

from evidence_chain import read_json
from foreground_lcia import REPORT as LCIA_SCHEMA
from foreground_uncertainty import REPORT_SCHEMA as FOREGROUND_SCHEMA
from sensitivity_report import num, obj, text


DESIGN = 'piezolca.global-sensitivity-design/1'
REPORT = 'piezolca.global-sensitivity/1'
BOOTSTRAP_SEED = 17
BOOTSTRAP_REPEATS = 1000
MIN_VALID_REPEATS = 950


def support(rows, names, categories):
    """Aggregate repeated states after checking for one response at each state."""
    states = {}
    for parameters, impacts, weight in rows:
        if set(parameters) != set(names) or set(impacts) != set(categories):
            raise ValueError('each state must contain exactly the declared inputs and outputs')
        point = tuple(num(parameters[name], name) for name in names)
        values = tuple(num(impacts[category], category) for category in categories)
        if type(weight) is not int or weight <= 0:
            raise ValueError('each state requires a positive integer weight')
        prior, count = states.get(point, (values, 0))
        if prior != values:
            raise ValueError('the same input state has different absolute results')
        states[point] = values, count + weight
    if not states:
        raise ValueError('at least one evaluated state is required')
    return [(point, values, weight) for point, (values, weight) in states.items()]


def require_independence(states, dimensions):
    marginals = [Counter() for _ in range(dimensions)]
    for point, _, weight in states:
        for marginal, value in zip(marginals, point):
            marginal[value] += weight
    if len(states) != math.prod(map(len, marginals)):
        raise ValueError('independent analysis requires a complete Cartesian support')
    joint_scale = sum(marginals[0].values()) ** (dimensions - 1)
    for point, _, weight in states:
        if weight * joint_scale != math.prod(m[value] for m, value in zip(marginals, point)):
            raise ValueError('joint weights do not factor into independent marginals')


def variance_effects(points, responses, weights, subsets, method):
    # Center first to preserve small changes on top of a large common baseline.
    centered = [value - responses[0] for value in responses]
    total = sum(weights)
    mean = math.fsum(value * (weight / total) for value, weight in zip(centered, weights))
    variance = math.fsum((value - mean)**2 * (weight / total) for value, weight in zip(centered, weights))
    if variance == 0:
        if any(centered):
            raise ValueError('nonconstant output variance underflowed')
        return 0.0, None

    dimensions = len(points[0])
    full = (1 << dimensions) - 1
    costs = {0: 0.0, full: 1.0}
    for mask, selection in subsets.items():
        masses = Counter()
        sums = defaultdict(list)
        for row, response, weight in zip(points, centered, weights):
            key = tuple(row[i] for i in selection)
            masses[key] += weight
            sums[key].append(response * (weight / total))
        if len(masses) == 1:
            costs[mask] = 0.0
            continue
        if len(masses) == len(points):
            costs[mask] = 1.0
            continue
        probabilities = {key: weight / total for key, weight in masses.items()}
        costs[mask] = math.fsum(
            (math.fsum(sums[key]) / mass - mean)**2 * mass for key, mass in probabilities.items()
        ) / variance

    if method == 'sobol':
        return variance, [
            {'first_order': costs[1 << i], 'total_order': 1 - costs[full ^ (1 << i)]}
            for i in range(dimensions)
        ]
    return variance, [
        {'shapley_effect': math.fsum(
            (costs[mask | bit] - costs[mask]) / (dimensions * math.comb(dimensions - 1, bin(mask).count('1')))
            for mask in costs if not mask & bit
        )}
        for bit in (1 << i for i in range(dimensions))
    ]


def analyze(states, names, categories, method, sampled=False):
    dimensions = len(names)
    if not 1 <= dimensions <= 6:
        raise ValueError('finite global sensitivity supports one to six parameters')
    if method == 'sobol':
        require_independence(states, dimensions)
    full = (1 << dimensions) - 1
    singletons = {1 << i for i in range(dimensions)}
    masks = sorted(singletons | {full ^ mask for mask in singletons}) if method == 'sobol' else range(1, full)
    subsets = {mask: tuple(i for i in range(dimensions) if mask & (1 << i))
               for mask in masks if mask not in (0, full)}
    points, values, weights = map(list, zip(*states))
    estimates = [variance_effects(points, responses, weights, subsets, method) for responses in zip(*values)]
    effects = ('first_order', 'total_order') if method == 'sobol' else ('shapley_effect',)

    bootstrap = [[[] for _ in names] for _ in categories]
    if sampled:
        rng = random.Random(BOOTSTRAP_SEED)
        for _ in range(BOOTSTRAP_REPEATS):
            counts = Counter(rng.choices(range(len(states)), weights=weights, k=sum(weights)))
            drawn = sorted(counts)
            for i, category_samples in enumerate(bootstrap):
                if estimates[i][1] is None:
                    continue
                _, replicate = variance_effects([points[j] for j in drawn],
                                                [values[j][i] for j in drawn],
                                                [counts[j] for j in drawn], subsets, method)
                if replicate:
                    for storage, result in zip(category_samples, replicate):
                        storage.append(result['shapley_effect'])

    columns = list(zip(*points))
    levels = [len(set(column)) for column in columns]
    aliases = [[names[i], names[j]] for i in range(dimensions) for j in range(i + 1, dimensions)
               if levels[i] == levels[j] > 1 and len(set(zip(columns[i], columns[j]))) == levels[i]]
    outputs = {}
    for (category, unit), (variance, estimates_by_input), replicates in zip(categories.items(), estimates, bootstrap):
        metrics = estimates_by_input or [dict.fromkeys(effects) for _ in names]
        valid = len(replicates[0])
        status = 'exact_declared_law'
        intervals = None
        if sampled:
            status = 'insufficient_nondegenerate_replicates'
            if valid >= MIN_VALID_REPEATS:
                status = 'conditional_percentile_bootstrap'
                quantiles = [statistics.quantiles(values, n=40, method='inclusive') for values in replicates]
                intervals = {name: [q[0], q[-1]] for name, q in zip(names, quantiles)}
        if estimates_by_input is None:
            status = 'constant_output'
        outputs[category] = {'unit': unit, 'variance': variance, 'effects': dict(zip(names, metrics)),
                             'interval_status': status, 'shapley_95_percent_intervals': intervals}
        if sampled:
            outputs[category]['bootstrap_valid_repeats'] = valid
    return {'outputs': outputs, 'support_points': len(states), 'weight_total': sum(weights),
            'constant_parameters': [name for name, count in zip(names, levels) if count == 1],
            'aliased_parameter_pairs': aliases}


def finite_design(data):
    methods = {'independent': 'sobol', 'paired': 'shapley'}
    input_law = data['input_law']
    if input_law not in methods:
        raise ValueError('input_law must be independent or paired')
    method = methods[input_law]
    if not isinstance(data['parameters'], list) or not isinstance(data['support'], list):
        raise ValueError('parameters and support must be lists')
    names = [text(name, 'parameter name') for name in data['parameters']]
    if not names or len(set(names)) != len(names):
        raise ValueError('parameters must be unique and nonempty')
    raw_categories = obj(data['categories'], 'categories')
    categories = {text(k, 'category ID'): text(v, 'category unit') for k, v in raw_categories.items()}
    if not categories or len(categories) != len(raw_categories):
        raise ValueError('categories must be unique and nonempty')
    rows = [(obj(row['parameters'], 'parameters'), obj(row['absolute_results'], 'absolute results'), row['weight'])
            for row in data['support']]
    return {'method': method, 'analysis_basis': 'exact_declared_finite_law',
            'source': text(data['source'], 'input law source'), 'response_scope': text(data['scope'], 'response scope'),
            **analyze(support(rows, names, categories), names, categories, method)}


def lcia_samples(data, ledger, ledger_hash, condition_on_valid):
    context = obj(data['context'], 'LCIA context')
    if (data['schema_version'] != LCIA_SCHEMA or ledger.get('schema_version') != FOREGROUND_SCHEMA
            or ledger.get('analysis_mode') != 'paired_empirical'
            or ledger.get('random_algorithm') != 'Python random.Random (MT19937) with randrange over ordered empirical rows'):
        raise ValueError('expected T-1003 LCIA and T-1002 paired empirical random draws')
    if (context['samples_sha256'] != ledger_hash or data['seed'] != ledger['seed']
            or data['source_inputs_sha256'] != ledger['input_sha256']):
        raise ValueError('LCIA and foreground sampling provenance differs')
    if data['engine_or_binding_failures'] != 0:
        raise ValueError('resolve LCIA calculation failures before estimating sensitivity')
    for key in ('database', 'database_sha256', 'system_id', 'method_id', 'unit_id'):
        text(context.get(key), key)
    if (data['background_uncertainty_represented'] is not False
            or num(context['amount'], 'model amount') != 1):
        raise ValueError('expected one functional unit and a fixed foreground-only calculation context')
    categories = obj(context['categories'], 'impact categories')
    if not categories or any(not isinstance(unit, str) or not unit.strip() for unit in categories.values()):
        raise ValueError('expected nonempty impact categories and units')
    rows, excluded = [], []
    samples, originals = data['samples'], ledger['samples']
    if (not isinstance(samples, list) or not isinstance(originals, list)
            or len(samples) != len(originals) or len(samples) != data['attempted_samples']
            or len(samples) != ledger['attempted_samples']):
        raise ValueError('sample ledger count differs')
    names = None
    for i, (record, original) in enumerate(zip(samples, originals), start=1):
        if (type(record['sample_id']) is not int or record['sample_id'] != i
                or type(original['sample_id']) is not int or original['sample_id'] != i
                or any(record[key] != original[key] for key in ('paired_row', 'parameter_values'))):
            raise ValueError(f'sample {i} does not match the original joint draw')
        if original['status'] == 'invalid' and record['status'] == 'invalid_foreground':
            if 'impacts' in record or text(record.get('reason'), 'invalid sample reason') != original['reason']:
                raise ValueError(f'sample {i}: invalid foreground result or reason changed')
            excluded.append({'sample_id': i, 'paired_row': original['paired_row'], 'reason': original['reason']})
            continue
        if original['status'] != 'valid' or record['status'] != 'calculated':
            raise ValueError(f'sample {i} has an unresolved LCIA or foreground status')
        foreground = original['foreground']
        if foreground['functional_unit'] != context['functional_unit']:
            raise ValueError(f'sample {i}: functional unit differs')
        impacts = record['impacts']
        if (len(impacts) != len(categories)
                or {impact['category_id']: impact['unit'] for impact in impacts} != categories):
            raise ValueError(f'sample {i}: LCIA categories or units differ')
        parameters = obj(record['parameter_values'], 'sample parameters')
        if names is None:
            names = sorted(parameters)
        rows.append((parameters, {r['category_id']: r['amount'] for r in impacts}, 1))
    if (len(excluded) != data['invalid_foreground'] or len(excluded) != ledger['invalid_samples']
            or len(rows) != data['calculated_samples'] or len(rows) != ledger['valid_samples']):
        raise ValueError('sample ledger status counts differ')
    if excluded and not condition_on_valid:
        raise ValueError('foreground exclusions require explicit --condition-on-valid')
    if not names or len(rows) < 2:
        raise ValueError('at least two calculated paired draws with explicit parameters are required')
    result = analyze(support(rows, names, categories), names, categories, 'shapley', sampled=True)
    return {'method': 'shapley', 'analysis_basis': 'empirical_joint_law_conditional_on_valid_foreground',
            'context': context, 'sampling_seed': ledger['seed'], 'paired_observations': ledger['paired_observations'],
            'effect_interpretation': 'variance attribution under the joint law; effects may reflect input dependence',
            'unrepresented_uncertainty': ledger['unrepresented_uncertainty'],
            'background_uncertainty_represented': False, 'attempted_samples': len(samples),
            'calculated_samples': len(rows), 'invalid_foreground': len(excluded), 'excluded_foreground': excluded,
            'bootstrap': {'unit': 'complete paired draw', 'seed': BOOTSTRAP_SEED, 'repeats': BOOTSTRAP_REPEATS,
                          'minimum_valid_repeats': MIN_VALID_REPEATS, 'coverage': 0.95,
                          'scope': 'Monte Carlo sampling within observed support, conditional on valid foreground'},
            **result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='finite design or T-1003 LCIA report')
    parser.add_argument('--foreground-samples', type=Path, help='original T-1002 sample report for LCIA mode')
    parser.add_argument('--condition-on-valid', action='store_true', help='accept conditioning on valid foreground')
    args = parser.parse_args()
    try:
        data, digest = read_json(args.input)
        if isinstance(data, dict) and data.get('schema_version') == DESIGN:
            if args.foreground_samples or args.condition_on_valid:
                raise ValueError('foreground options apply only to T-1003 LCIA reports')
            result = finite_design(data)
        else:
            if args.foreground_samples is None:
                raise ValueError('T-1003 LCIA analysis requires --foreground-samples')
            ledger, ledger_hash = read_json(args.foreground_samples)
            result = lcia_samples(data, ledger, ledger_hash, args.condition_on_valid)
        print(json.dumps({'schema_version': REPORT, 'input_sha256': digest, **result},
                         indent=2, ensure_ascii=False, allow_nan=False))
        return 0
    except (OSError, ValueError, TypeError, KeyError, AttributeError, ArithmeticError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
