"""Combine independent research checks without calculating or approving an LCA."""
import argparse
import csv
import hashlib
from collections import Counter

import experimental_quality
import foreground_links
import lcia_coverage_matrix
from impact_checks import valid_impact_unit
from mapping_coverage import category_ref_id, link_ref_id
from openlca_ipc import Client, IPCError
from openlca_readonly import numeric, reconcile_contributions
from validate_model_spec import parse_json


def _observations(data):
    quality = experimental_quality.audit(data)
    gaps = []
    for variable in quality['variables']:
        for obs in variable['observations']:
            if obs['qualifier'] != 'exact':
                gaps.append({'field': variable['field'], **obs})
    campaigns = [{'id': checked['id'], 'boundary': supplied['record'].get('boundary'),
                  'system': supplied['record'].get('system'), 'warnings': checked['warnings']}
                 for supplied, checked in zip(data['campaigns'], quality['campaigns'], strict=True)]
    counts = Counter(obs['qualifier'] for v in quality['variables'] for obs in v['observations'])
    return {'campaigns': campaigns, 'issues': quality['issues'], 'non_exact': gaps,
            'recorded_qualifiers': dict(counts),
            'action': 'Check the cited campaign and field against the raw record. Keep limits and missing values separate from zero.'}


def _calculation(data):
    setup = data['setup']
    for key, kind, field in [('target', 'ProductSystem', 'target'),
                             ('impact_method', 'ImpactMethod', 'impactMethod')]:
        uid = link_ref_id(data[key], kind)
        if not uid or uid != link_ref_id(setup[field], kind):
            raise ValueError(f'{key} does not match calculation setup')
    if numeric(setup['amount'], 'demand') <= 0:
        raise ValueError('calculation demand must be positive')
    if not isinstance(data.get('impacts'), list) or not data['impacts']:
        raise ValueError('no calculated categories')
    categories, issues = {}, []
    fu = data.get('functional_unit_user_asserted')
    if not isinstance(fu, str) or not fu.strip():
        issues.append({'field': 'functional_unit_user_asserted', 'status': 'missing'})
    for impact in data['impacts']:
        ref = impact['category']
        cid = category_ref_id(ref)
        if cid in categories:
            raise ValueError('duplicate calculated category: ' + cid)
        amount = numeric(impact['amount'], 'impact')
        match = reconcile_contributions(amount, impact.get('contributions', []))['within_tolerance']
        categories[cid] = {'amount': amount, 'unit': ref.get('refUnit'),
                           'contributions_reconcile': match}
        if not valid_impact_unit(ref.get('refUnit')):
            issues.append({'category_uuid': cid, 'status': 'unit_missing'})
        if not match:
            issues.append({'category_uuid': cid, 'status': 'contributions_unavailable' if match is None else 'sum_mismatch'})
    return {'target': data['target'], 'method': data['impact_method'], 'database': data.get('database'),
            'result_id': data.get('result_id'), 'calculated_at_utc': data.get('calculated_at_utc'),
            'demand': setup['amount'], 'unit': setup.get('unit'),
            'unit_label_user_asserted': data.get('unit_label_user_asserted'),
            'functional_unit_user_asserted': fu,
            'categories': categories, 'warnings': data.get('warnings', []),
            'issues': issues,
            'action': 'Check functional unit, category units and process contributions against the original calculation.'}


def _providers(client, calc, path, raw):
    rows = foreground_links.mapping_rows(path, raw=raw)
    expected = calc.get('foreground_links_sha256')
    if not isinstance(expected, str) or len(expected) != 64:
        raise ValueError('calculation has no foreground_links_sha256')
    report = foreground_links.inspect(client, link_ref_id(calc['target'], 'ProductSystem'), rows)
    if hashlib.sha256(foreground_links.encode_report(report)).hexdigest() != expected:
        raise ValueError('foreground link digest mismatch: check the selected model and mapping')
    issues = []
    for row, check in zip(rows, report['exchanges'], strict=True):
        status = check['status']
        if status == 'linked' and 'model_amount' in check:
            continue
        action = {
            'not_checked': 'Supply consumer_uuid, provider_uuid and exchange_internal_id.',
            'not_linked': 'Check the selected provider link in the product system.',
            'linked': 'Verify demand, reference exchange, scaling, units and formulas.',
        }.get(status, 'Check provider, direction, unit, reference flow and duplicate exchange IDs.')
        issues.append({'row': int(row['_row']), 'exchange_key': check['exchange_key'],
                       'status': status, 'amount_known': 'model_amount' in check, 'action': action})
    return {'foreground_links_sha256': expected, 'foreground_sha256': report['foreground_sha256'],
            'model_snapshot_sha256': report['model_snapshot_sha256'],
            'counts': dict(Counter(x['status'] for x in report['exchanges'])), 'issues': issues}


def _factors(client, calc, flow_ids):
    matrix = lcia_coverage_matrix.audit(client, calc, flow_ids)
    checks, issues = [], []
    for row in matrix['checks']:
        item = {k: row[k] for k in ('flow_uuid', 'category_uuid', 'observed_in_inventory', 'status', 'factor_value')}
        item['match_count'] = len(row['matching_factors']) if row['status'] != 'factor_data_unavailable' else None
        checks.append(item)
        status = row['status']
        if status in ('factor_present', 'explicit_zero_factor') and row['observed_in_inventory']:
            continue
        action = {
            'factor_present': 'Check why this flow is absent from the saved inventory.',
            'explicit_zero_factor': 'Keep the explicit zero and check why the flow is absent from the saved inventory.',
            'no_characterization_factor': 'Check the selected elementary flow and method. Do not substitute zero.',
            'multiple_factors_review_required': 'Resolve competing factors within this category and check geography.',
            'not_applicable_technical_flow': 'Check the technical connection instead of assigning a factor.',
            'factor_data_unavailable': 'Check category data and malformed flow identifiers.',
        }.get(status, 'Check inventory presence, reference property, unit, formula and location.')
        issues.append({'check_index': len(checks) - 1, 'action': action})
    return {'counts': matrix['counts_by_status'], 'checks': checks, 'issues': issues,
            'scope': matrix['scope']}


def review_evidence(*, experiments=None, calculation=None, mapping=None, flow_ids=None, port=None):
    """One status per requested check. An unavailable input cannot erase independent findings."""
    if not (experiments or calculation):
        raise ValueError('supply --experiments or --calculation')
    if (mapping or flow_ids) and (not calculation or port is None):
        raise ValueError('live checks require --calculation and --port')
    if port is not None and not (mapping or flow_ids):
        raise ValueError('select --foreground-mapping or --flow-id for live checks')
    hashes, sections = {}, {}

    def source(role, path):
        raw = path.read_bytes()
        hashes[role] = hashlib.sha256(raw).hexdigest()
        return raw

    def check(name, requested, evaluate):
        if not requested:
            sections[name] = {'status': 'NOT_EVALUATED'}
            return
        try:
            result = evaluate()
        except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError,
                RecursionError, csv.Error, argparse.ArgumentTypeError, IPCError) as exc:
            sections[name] = {'status': 'BLOCKED', 'reason': str(exc), 'action': {
                'experiments': 'Check the campaign JSON and field types, then rerun this section.',
                'calculation': 'Restore the saved calculation and verify system, method and category identifiers.',
                'providers': 'Check the active system and restore the mapping used for this calculation.',
                'factors': 'Check method membership, selected flow UUIDs and the saved total inventory.',
            }[name]}
        else:
            sections[name] = {'status': 'REVIEW_REQUIRED' if result['issues'] else 'PASS', **result}

    def load(role, path):
        return parse_json(source(role, path).decode('utf-8-sig'))

    calc = None

    def load_calculation():
        nonlocal calc
        calc = load('calculation', calculation)
        return _calculation(calc)

    check('experiments', experiments, lambda: _observations(load('experiments', experiments)))
    check('calculation', calculation, load_calculation)
    if sections['calculation']['status'] == 'BLOCKED':
        for name, requested in [('providers', mapping), ('factors', flow_ids)]:
            sections[name] = ({'status': 'BLOCKED', 'reason': 'invalid calculation'}
                              if requested else {'status': 'NOT_EVALUATED'})
    else:
        client = Client(port, timeout=120) if port is not None else None
        check('providers', mapping, lambda: _providers(client, calc, mapping, source('mapping', mapping)))
        check('factors', flow_ids, lambda: _factors(client, calc, flow_ids))
    blocked = any(s['status'] == 'BLOCKED' for s in sections.values())
    return {'schema_version': 'piezolca.research-review/1', 'inputs_sha256': hashes,
            'status': 'BLOCKED' if blocked else 'REVIEW_REQUIRED', 'sections': sections,
            'scope': 'Separate evidence. No experiment-to-model binding, recalculation, database identity verification or scientific approval.'}, 2 if blocked else 0
