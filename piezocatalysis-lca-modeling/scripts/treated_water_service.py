"""Read-only service checks for a verified PC/PPC batch. No screening or LCIA calculation."""
from fractions import Fraction
from math import isclose

from foreground_batch import WATER_RESULT_SCHEMA, verify_batch
from scenario_comparability import assess
from treated_water_foreground import FUNCTIONAL_UNIT_TYPE


def _study_context(case_id, route):
    """Only project declared foreground information. Leave the background gaps visible."""
    unit, context = route['functional_unit'], route['context']
    if unit['kind'] != FUNCTIONAL_UNIT_TYPE or context['kind'] != FUNCTIONAL_UNIT_TYPE:
        raise ValueError(f'{case_id}: expected a treated-water service')
    return {'id': case_id, 'functional_unit_type': 'treatment_service',
            'functional_unit': f"{unit['value']} {unit['unit']}",
            'system_boundary': context['boundary'], 'pollutant': context['pollutant']}


def _check_totals(route):
    """Reconcile the native intensity against route totals, never an average of batch ratios."""
    energy = route['operating_electricity_kwh']
    volume = route['qualifying_water_m3']
    intensity = route['operating_electricity_kwh_per_m3']
    if volume is None or volume == 0 or energy is None:
        if intensity is not None:
            raise ValueError('intensity without declared totals or a positive qualifying volume')
        return
    if intensity is None or not isclose(intensity, energy / volume, rel_tol=1e-9, abs_tol=1e-12):
        raise ValueError('operating intensity differs from total electricity / qualifying water')


def _coverage_issues(side, attempts):
    # A13 explicitly requires both stages. A complete subset cannot prove coverage of the rest.
    for attempt in attempts:
        meter = attempt['metering']
        if meter is None or meter['status'] != 'complete':
            continue  # Native metering diagnostics already apply.
        missing = {'treatment', 'separation'} - set(meter['required_devices'])
        if missing:
            yield {'field': side, 'status': 'required_scope_unverified', 'missing': sorted(missing),
                   'water_batch_id': attempt['water_batch_id'], 'attempt_id': attempt['attempt_id']}


def _checks(pc, ppc, left, right, issues):
    rows = {}
    conflicts = {issue['field']: issue['status'] for issue in issues}
    reasons = {issue['status'] for issue in issues}

    def row(key, path, unit, basis, status='match', values=(pc, ppc)):
        a, b = (record.get(key) for record in values)
        if a is None or b is None:
            status = 'not_evaluated'
        rows[key] = {'path': path, 'pc': a, 'ppc': b, 'unit': unit,
                     'status': conflicts.get(key, status), 'basis': basis}

    row('input_sha256', 'cases[].input_sha256', None, 'Verified against the manifest and retained input bytes',
        'verified', (left, right))
    row('mode', 'route.mode', None, 'PC then PPC', 'verified')
    row('run_id', 'route.run_id', None, 'Distinct runs', 'verified')
    row('functional_unit', 'route.functional_unit', 'm3', 'Same native qualifying-water service')
    row('criterion', 'foreground-report.json#service.criterion', 'as_reported',
        'Original value, unit, source and evidence class', 'recorded', (left, right))
    units = {'criterion_mg_per_l': 'mg/L', 'observation_window_min': 'min'}
    contexts = pc.get('context', {}), ppc.get('context', {})
    for key in contexts[0] or contexts[1]:
        basis = 'Native service context comparison'
        if key == 'criterion_mg_per_l' and pc and ppc:
            # Native concentration() has converted both records to exact rational strings.
            basis = 'Exact concentration in mg/L on the declared mass basis'
            a, b = (Fraction(context[key]) for context in contexts)
            if (a == b) != (key not in conflicts):
                raise ValueError('inconsistent normalized concentration comparison')
        row(key, 'route.context.' + key, units.get(key), basis, values=contexts)

    terminal = {'qualification_outside_observation_window', 'terminal_observation_unverified',
                'observed_delivery_evidence_unverified', 'fitted_endpoint_only', 'qualifying_water_unknown',
                'zero_qualifying_water'}
    metering = {'operating_electricity_incomplete', 'observed_meter_evidence_unverified', 'required_scope_unverified'}
    row('water_batches', 'route.water_batches[]', 'min, m3',
        'Terminal reason and evidence, elapsed time from first attempt through final sample',
        'not_evaluated' if terminal & reasons else 'recorded')
    meter_status = 'not_evaluated' if metering & reasons else 'recorded'
    row('metering', 'foreground-report.json#water_batches[].attempts[].metering',
        'kWh', 'Required scopes, counted IDs, gaps and overlaps by attempt', meter_status, (left, right))
    for key, unit, basis, status in [
        ('operating_metering_status', None, 'Declared meter coverage across all attempts', meter_status),
        ('operating_electricity_kwh', 'kWh', 'Includes failed attempts and rework', 'recorded'),
        ('qualifying_water_m3', 'm3', 'Qualifying terminal net deliveries counted once', 'recorded'),
        ('operating_electricity_kwh_per_m3', 'kWh/m3', 'Total electricity / positive qualifying volume', 'reconciled'),
        ('preparation_electricity_kwh_per_m3', 'kWh/m3', 'Separate preparation burden, never imputed', 'recorded'),
    ]:
        row(key, 'route.' + key, unit, basis, status)
    return rows


def audit_pair(directory, pair_id, *, expected_manifest_sha256=None, allow_missing_member=False):
    """Return a field-by-field audit, accepting only a complete native /2 batch on disk."""
    verified, code = verify_batch(directory, include_summary=True, water_pair_id=pair_id)
    summary = verified['summary']
    if summary['schema_version'] != WATER_RESULT_SCHEMA:
        raise ValueError('expected a treated-water /2 batch')
    if expected_manifest_sha256 is not None and verified['manifest_sha256'] != expected_manifest_sha256:
        raise ValueError('screen specification manifest_sha256 differs from verified batch-input.json')
    cases = {case['id']: case for case in summary['cases']}
    if code:
        failures = [f"{c['id']}: {c['reason']}" for c in cases.values() if c['status'] == 'failed']
        raise ValueError('incomplete batch: ' + ' | '.join(failures))

    pair = next((p for p in summary['comparability']['pairs'] if p['id'] == pair_id), None)
    if pair is None:
        raise ValueError(f'unknown pair: {pair_id}')
    source = {'manifest_sha256': verified['manifest_sha256'], 'summary_sha256': verified['summary_sha256'],
              'schema_version': summary['schema_version'], 'failure_count': verified['failure_count'],
              'pair_id': pair_id}
    issues = list(pair['issues'])
    records = {}
    projected = []
    for side in ('pc', 'ppc'):
        key = pair[side]
        if key is None:
            if not allow_missing_member:
                raise ValueError(f'{pair_id}: {side} missing_pair_member')
            source[side] = None
            records[side] = {}, {}
            continue
        case = cases[key]
        route = case['route']
        source[side] = {'id': key, 'run_id': route['run_id'], 'input_sha256': case['input_sha256'],
                        'foreground_report': key + '/foreground-report.json'}
        detail = verified['water_evidence'][key]
        records[side] = route, detail
        projected.append(_study_context(key, route))
        _check_totals(route)
        issues.extend(_coverage_issues(side, detail['metering']))

    (pc, left), (ppc, right) = records['pc'], records['ppc']
    status = pair['status']
    if issues and status == 'operating_difference_evaluated':
        status = 'not_evaluated'
    allowed = status == 'operating_difference_evaluated'
    background = (assess({'cases': projected}) if len(projected) == 2 else
                  {'status': 'NOT_EVALUATED', 'ranking_permitted_by_context_check': False,
                   'reason': 'missing_pair_member'})
    return {
        'source': source, 'native_pair': pair, 'status': status, 'issues': issues,
        'checks': _checks(pc, ppc, left, right, issues),
        'projected_contexts': projected, 'background': background,
        'operating_difference_permitted': allowed,
        'ppc_minus_pc_kwh_per_m3': pair['ppc_minus_pc_kwh_per_m3'] if allowed else None,
        'lcia_status': summary['lcia_status'], 'measured_savings_claim_permitted': False,
        'environmental_ranking_permitted': False,
    }
