#!/usr/bin/env python3
"""Compare absolute LCIA for two routes with the same empirical draws."""

import argparse
from collections import Counter
import json
import math
from pathlib import Path
from statistics import NormalDist
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import read_json
from foreground_lcia import match_sample_ledger
from sensitivity_report import num, obj, text


POLICY = 'piezolca.paired-lcia-policy/1'
REPORT = 'piezolca.paired-lcia/1'
DIRECTIONS = ('lower_is_better', 'higher_is_better')
CONTEXT_KEYS = ('database', 'database_sha256', 'openlca_version', 'method_id', 'unit_id', 'flow_property_id')
Z95 = NormalDist().inv_cdf(0.975)


def route(report, ledger, ledger_hash, categories):
    matches = match_sample_ledger(report, ledger, ledger_hash)
    counts = Counter()
    samples = []
    context = report['context']
    for record, draw in matches:
        i = record['sample_id']
        status = record['status']
        is_valid = draw['status'] == 'valid'
        if is_valid:
            foreground = draw['foreground']
            if foreground['functional_unit'] != context['functional_unit']:
                raise ValueError(f'sample {i}: functional unit differs from the LCIA context')
            text(foreground.get('service'), 'foreground service')
        elif draw['status'] != 'invalid' or status != 'invalid_foreground':
            raise ValueError(f'sample {i}: foreground status differs')
        impacts, issue = {}, None
        if status == 'calculated':
            entries = record.get('impacts')
            if entries is None:
                entries = []
            if not isinstance(entries, list):
                raise ValueError(f'sample {i}: LCIA impact list is invalid')
            for row in entries:
                category = row['category_id']
                if category not in categories or category in impacts or row['unit'] != categories[category]:
                    raise ValueError(f'sample {i}: invalid LCIA category or unit')
                amount = row.get('amount')
                impacts[category] = None if amount is None else num(amount, f'sample {i} {category} absolute impact')
        elif status in ('invalid_foreground', 'failed') and 'impacts' not in record:
            reason = record.get('reason')
            text(reason, 'unavailable LCIA reason')
            if status == 'invalid_foreground':
                if is_valid or reason != draw['reason']:
                    raise ValueError(f'sample {i}: original invalid foreground reason differs')
                stage = 'foreground'
            else:
                stage = text(record.get('stage'), 'calculation failure stage')
            issue = {'stage': stage, 'reason': reason}
        else:
            raise ValueError(f'sample {i}: inconsistent LCIA status or result')
        counts[status] += 1
        samples.append((draw, is_valid, impacts, issue))
    expected = (report['calculated_samples'], report['invalid_foreground'], report['engine_or_binding_failures'])
    if (tuple(counts[key] for key in ('calculated', 'invalid_foreground', 'failed')) != expected
            or counts['invalid_foreground'] != ledger['invalid_samples']
            or counts['calculated'] + counts['failed'] != ledger['valid_samples']):
        raise ValueError('sample ledger status counts differ')
    return samples


def check_contexts(a, b, policy):
    if policy.get('schema_version') != POLICY:
        raise ValueError(f'comparison policy must use {POLICY}')
    for key in CONTEXT_KEYS:
        text(a.get(key), key)
        if a[key] != b.get(key):
            raise ValueError(f'incompatible calculation context: {key}')
    if num(a.get('amount'), 'route A functional-unit amount') != 1 or num(
            b.get('amount'), 'route B functional-unit amount') != 1:
        raise ValueError('one functional unit is required for each route')
    fu = obj(a.get('functional_unit'), 'functional unit')
    if fu != b.get('functional_unit') or num(fu.get('value'), 'functional-unit value') <= 0:
        raise ValueError('incompatible functional unit')
    text(fu.get('unit'), 'functional-unit unit')
    categories = obj(a.get('categories'), 'impact categories')
    if not categories or categories != b.get('categories'):
        raise ValueError('incompatible impact category IDs or units')
    definitions = obj(policy.get('categories'), 'category policies')
    if definitions.keys() != categories.keys():
        raise ValueError('a policy for every category is required')
    rules = {}
    for key, unit in categories.items():
        definition = obj(definitions[key], 'category policy')
        direction = definition.get('direction')
        if definition.get('unit') != unit or direction not in DIRECTIONS:
            raise ValueError(f'{key}: confirmed category direction and matching unit required')
        text(unit, 'impact category unit')
        tolerance = num(definition.get('tie_tolerance'), 'absolute tie tolerance')
        if tolerance < 0:
            raise ValueError(f'{key}: absolute tie tolerance cannot be negative')
        rules[key] = {'unit': unit, 'direction': direction, 'tie_tolerance': tolerance,
                      'basis': text(definition.get('basis'), 'category direction and tolerance basis')}
    return categories, rules


def event(count, complete, eligible):
    result = {'count': count, 'estimate': None, 'wilson_95': None,
              'worst_case_bounds_among_jointly_valid': None}
    if eligible:
        result['worst_case_bounds_among_jointly_valid'] = [count / eligible, (count + eligible - complete) / eligible]
    if complete:
        probability = count / complete
        adjust = Z95**2 / complete
        center = (probability + adjust / 2) / (1 + adjust)
        radius = Z95 * math.sqrt(probability * (1 - probability) / complete +
                                 adjust / (4 * complete)) / (1 + adjust)
        result['estimate'] = probability
        result['wilson_95'] = [0.0 if count == 0 else max(0.0, center - radius),
                               1.0 if count == complete else min(1.0, center + radius)]
    return result


def pair_outcomes(a, b, rules):
    draw_a, valid_a, impacts_a, issue_a = a
    draw_b, valid_b, impacts_b, issue_b = b
    i = draw_a['sample_id']
    if any(draw_a[key] != draw_b[key] for key in ('sample_id', 'paired_row', 'parameter_values')):
        raise ValueError(f'sample {i}: routes do not share the same joint draw')
    if valid_a and valid_b and draw_a['foreground']['service'] != draw_b['foreground']['service']:
        raise ValueError(f'sample {i}: incompatible service type')
    outcomes = {}
    for key, rule in rules.items():
        x, y = impacts_a.get(key), impacts_b.get(key)
        comparison = {'a': x, 'b': y, 'delta_a_minus_b': None, 'outcome': 'unavailable'}
        if x is None or y is None:
            category_issue = {'stage': 'category', 'reason': 'LCIA category or amount absent from calculated sample'}
            comparison['issues'] = {}
            if x is None:
                comparison['issues']['a'] = issue_a or category_issue
            if y is None:
                comparison['issues']['b'] = issue_b or category_issue
        else:
            delta = num(x - y, f'sample {i} {key} LCIA difference')
            if abs(delta) <= rule['tie_tolerance']:
                outcome = 'tie'
            elif (delta < 0) == (rule['direction'] == 'lower_is_better'):
                outcome = 'a_better'
            else:
                outcome = 'b_better'
            comparison.update(delta_a_minus_b=delta, outcome=outcome)
        outcomes[key] = comparison
    return {'sample_id': i, 'paired_row': draw_a['paired_row'], 'parameter_values': draw_a['parameter_values'],
            'jointly_valid_foreground': valid_a and valid_b, 'categories': outcomes}


def compare(lcia_a, ledger_a, hash_a, lcia_b, ledger_b, hash_b, policy):
    ca, cb = lcia_a['context'], lcia_b['context']
    categories, rules = check_contexts(ca, cb, policy)
    basis = text(policy.get('comparability_basis'), 'comparability basis')
    for key in ('register', 'plan'):
        evidence = text(ledger_a['input_sha256'].get(key), f'common sampling {key}')
        if evidence != ledger_b['input_sha256'].get(key):
            raise ValueError(f'routes do not share the same sampling {key}')
    if ledger_a['seed'] != ledger_b['seed'] or ledger_a['paired_observations'] != ledger_b['paired_observations']:
        raise ValueError('routes do not share the same seed and observation declaration')
    if any(report['background_uncertainty_represented'] is not False for report in (lcia_a, lcia_b)):
        raise ValueError('this comparison requires the fixed-background T-1003 workflow')
    a = route(lcia_a, ledger_a, hash_a, categories)
    b = route(lcia_b, ledger_b, hash_b, categories)
    if len(a) != len(b):
        raise ValueError('routes do not share the same number of draws')
    pairs = [pair_outcomes(ra, rb, rules) for ra, rb in zip(a, b)]
    eligible = sum(pair['jointly_valid_foreground'] for pair in pairs)
    results = {}
    for key, rule in rules.items():
        completed = [p['categories'][key] for p in pairs if p['categories'][key]['outcome'] != 'unavailable']
        counts = Counter(row['outcome'] for row in completed)
        complete = len(completed)
        deltas = [row['delta_a_minus_b'] for row in completed]
        counts['a_less_than_b'] = sum(d < 0 for d in deltas)
        counts['exact_equal'] = sum(d == 0 for d in deltas)
        results[key] = {**rule, 'complete_pairs': complete, 'unavailable_among_jointly_valid': eligible - complete,
                        'observed_rank_reversal': bool(counts['a_better'] and counts['b_better']) if complete else None,
                        'delta_range': [min(deltas), max(deltas)] if complete else None,
                        'events': {name: event(counts[name], complete, eligible)
                                   for name in ('a_better', 'b_better', 'tie', 'a_less_than_b', 'exact_equal')}}
    return {'schema_version': REPORT, 'contexts': {'a': ca, 'b': cb}, 'shared_sampling_seed': ledger_a['seed'],
            'shared_sampling_declaration': ledger_a['paired_observations'],
            'comparability_basis_user_declared': basis, 'background_uncertainty_represented': False,
            'structural_sensitivity_evaluated': False, 'attempted_pairs': len(pairs),
            'jointly_valid_foreground_pairs': eligible, 'excluded_foreground_pairs': len(pairs) - eligible,
            'interval_basis': '95% marginal Wilson score interval for each event conditional on complete IID pairs',
            'missing_outcome_bounds_basis': 'all unavailable jointly valid pairs may be events or non-events',
            'rank_scope': 'observed pairs by impact category; no aggregation across categories',
            'unrepresented_uncertainty': {'a': ledger_a['unrepresented_uncertainty'],
                                          'b': ledger_b['unrepresented_uncertainty']},
            'categories': results, 'pairs': pairs}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('lcia-a', 'lcia-b', 'samples-a', 'samples-b', 'policy'):
        parser.add_argument('--' + flag, type=Path, required=True)
    args = parser.parse_args()
    try:
        a, a_hash = read_json(args.lcia_a)
        b, b_hash = read_json(args.lcia_b)
        samples_a, samples_a_hash = read_json(args.samples_a)
        samples_b, samples_b_hash = read_json(args.samples_b)
        policy, policy_hash = read_json(args.policy)
        report = compare(a, samples_a, samples_a_hash, b, samples_b, samples_b_hash, policy)
        report['input_sha256'] = {'lcia_a': a_hash, 'lcia_b': b_hash, 'samples_a': samples_a_hash,
                                  'samples_b': samples_b_hash, 'policy': policy_hash}
        print(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False))
        return 2 if (not report['jointly_valid_foreground_pairs'] or any(
            c['unavailable_among_jointly_valid'] for c in report['categories'].values()
        )) else 0
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
