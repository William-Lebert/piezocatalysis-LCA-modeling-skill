"""Read-only, conditional PPC electricity screening against a verified PC service."""
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from hashlib import sha256
from itertools import product
from math import isclose
import re

from audit_and_scale_inventory import number
from cli_operations import CAPABILITIES
from cycle_service_review import present
from treated_water_accounting import index_records, required_text
from treated_water_delivery import INPUT_ARTIFACT
from treated_water_service import audit_pair
from workflow_plan import fields, load_json

OPERATION = next(op for op in CAPABILITIES['operations'] if op['id'] == 'screen-pair')
ENERGY = 'operating_electricity_kwh'
WATER = 'qualifying_water_m3'
INTENSITY = 'operating_electricity_kwh_per_m3'
DELTA = 'ppc_minus_pc_kwh_per_m3'
TOLERANCE = Fraction(1, 10**12)  # kWh/m³, for direction only


def _quantity(record, field, *, index=None):
    """Use the original decimal for decisions and JSON numbers for the report."""
    key = field if index is None else index
    value = record[key]
    if type(value) not in (float, int, Decimal):
        raise ValueError(f'{field}: expected a JSON number')
    if isinstance(value, Decimal):
        # Only the newly parsed domain needs a JSON-compatible display value.
        display = float(value)
        if value and not display:
            raise ValueError('screen input underflow')
        record[key] = display
    number(record[key], field, positive=field == WATER)
    if not value:
        return Fraction(0)
    # Verified batch totals are already JSON numbers. Retain their decimal convention.
    return Fraction(str(value)) if isinstance(value, float) else Fraction(value)


def _result_number(value):
    try:
        result = float(value)
    except OverflowError:
        raise ValueError('screen result exceeds numeric range') from None
    if result == 0 and value:
        raise ValueError('screen result underflow')
    return result


def _read_spec(raw):
    try:
        spec = load_json('screen specification', raw.decode('utf-8-sig'), parse_float=Decimal)
    except InvalidOperation:
        raise ValueError('invalid decimal exponent') from None
    if not isinstance(spec, dict):
        raise ValueError('expected a screen specification object')
    required = 'schema_version manifest_sha256 pair_id'
    fields(spec, required + (' domain' if 'domain' in spec else ''), 'screen specification')
    if spec['schema_version'] != OPERATION['input'][1]:
        raise ValueError('unsupported pair screen specification version')
    required_text(spec, 'pair_id', 'screen specification')
    if not re.fullmatch('[0-9a-f]{64}', required_text(spec, 'manifest_sha256', 'screen specification')):
        raise ValueError('invalid manifest_sha256')
    if 'domain' not in spec:
        return spec, []
    domain = spec['domain']
    if not isinstance(domain, dict):
        raise ValueError('domain must be an object')
    source = ' source' if 'source' in domain else ''
    if source and not isinstance(domain['source'], str):
        raise ValueError('domain source must be text')
    if domain.get('kind') == 'rectangle':
        fields(domain, f'kind {ENERGY} {WATER} all_combinations_allowed' + source, 'rectangle')
        if domain['all_combinations_allowed'] is not True:
            raise ValueError('rectangle requires explicit permission for all combinations')
        bounds = []
        for field in (ENERGY, WATER):
            limits = domain[field]
            if not isinstance(limits, list) or len(limits) != 2:
                raise ValueError(f'{field}: expected [lower, upper]')
            lo, hi = (_quantity(limits, field, index=i) for i in range(2))
            if lo > hi:
                raise ValueError(f'{field}: reversed interval')
            bounds.append((lo, hi) if lo != hi else (lo,))
        return spec, [(None, e, v) for e, v in product(*bounds)]
    if domain.get('kind') != 'paired_points':
        raise ValueError('unsupported domain kind')
    fields(domain, 'kind points' + source, 'paired_points')
    points = []
    for label, point in index_records(domain['points'], 'id').items():
        fields(point, f'id {ENERGY} {WATER}', 'paired point')
        points.append((label, _quantity(point, ENERGY), _quantity(point, WATER)))
    if not points:
        raise ValueError('expected at least one paired point')
    return spec, points


def _difference(energy, water, intensity):
    return energy / water - intensity


def _direction(delta):
    if abs(delta) <= TOLERANCE:
        return 'numerical_tie'
    return 'ppc_higher' if delta > 0 else 'ppc_lower'


def _point(label, energy, water, delta):
    result = {ENERGY: _result_number(energy), WATER: _result_number(water),
              DELTA: _result_number(delta), 'direction': _direction(delta)}
    if label is not None:
        result['id'] = label
    return result


def _roots(intensity, energy, water):
    """Algebraic roots at the original PPC coordinates. No domain is assumed."""
    volume = energy / intensity if intensity else None
    return {
        'equation': 'E = I * V', 'pc_intensity_kwh_per_m3': _result_number(intensity),
        'at_baseline_water': {ENERGY: _result_number(intensity * water), 'in_domain': None},
        'at_baseline_electricity': {
            'solution': 'unique' if volume else ('none' if energy or intensity else 'all_positive_volumes'),
            WATER: _result_number(volume) if volume else None, 'in_domain': None,
        },
    }


def _interval(low, high):
    left, right = _direction(low), _direction(high)
    return {'delta_min_kwh_per_m3': _result_number(low), 'delta_max_kwh_per_m3': _result_number(high),
            'both_signs_reachable': left == 'ppc_lower' and right == 'ppc_higher',
            'direction': left if left == right else 'unresolved'}


def _measurement_checks(source, points, intensity, energy, water, before):
    """Condition an independent rectangle on one verified PPC total at a time."""
    _, e0, v0 = points[0]
    _, e1, v1 = points[-1]
    refs = ['#/source', '#/screen/domain', '#/screen/domain/source',
            '#/screen/direction_tolerance_kwh_per_m3', '#/screen/break_even/pc_intensity_kwh_per_m3',
            f'#/baseline/pc/{ENERGY}', f'#/baseline/pc/{WATER}']
    refs.extend(_input_ref(source, side, key) for side in ('pc', 'ppc')
                for key in ('water_batches', 'terminal_deliveries'))
    for field, value, start, end, unit, action in [
        (WATER, water, v0, v1, 'm3', 'Check net delivery records for separation, sampling and undelivered losses.'),
        (ENERGY, energy, e0, e1, 'kWh', 'Check the original meter totals for treatment, separation and rework.'),
    ]:
        if start == end or not start <= value <= end:
            continue
        if field == WATER:
            low, high = (e0, water), (e1, water)
        else:
            low, high = (energy, v1), (energy, v0)
        after = _interval(_difference(*low, intensity), _difference(*high, intensity))
        if after == before:
            continue
        resolves = before['both_signs_reachable'] and after['direction'] in ('ppc_lower', 'ppc_higher')
        yield {
            'priority': 2 if resolves else 3, 'field': field, 'side': 'ppc',
            'reason': 'resolves_direction' if resolves else 'narrows_interval',
            'evidence_ref': [*refs, f'#/baseline/ppc/{field}'], 'proposed_check': action,
            'formula': 'E/V - I (kWh/m3), E = PPC operating kWh, V = PPC qualifying m3, '
                       'I = PC operating kWh / PC qualifying m3',
            'fixed_value': _result_number(value), 'unit': unit, 'before': before, 'after': after,
            'limitations': 'Assumes the PPC total is confirmed exactly at baseline and the other interval '
                           'remains independent. Re-screen actual bounds. Costs and measurement error unknown.',
        }


def _evaluate_range(screen, points, intensity, energy, water):
    """Only a rectangle permits a continuous solution. A list admits exactly its own rows."""
    rectangle = screen['kind'] == 'rectangle'
    deltas = [_difference(e, v, intensity) for _, e, v in points]
    rows = [_point(*p, delta) for p, delta in zip(points, deltas, strict=True)]
    low, high = min(deltas), max(deltas)
    minimum, maximum = rows[deltas.index(low)], rows[deltas.index(high)]
    interval = _interval(low, high)
    both = interval['both_signs_reachable']
    roots = screen['break_even']
    if rectangle:
        _, e0, v0 = points[0]
        _, e1, v1 = points[-1]
        inside = e0 <= energy <= e1 and v0 <= water <= v1
        roots['at_baseline_water']['in_domain'] = v0 <= water <= v1 and e0 <= intensity * water <= e1
        roots['at_baseline_electricity']['in_domain'] = (e0 <= energy <= e1
                                                        and intensity * v0 <= energy <= intensity * v1)
        witness = None
        if low <= 0 <= high:
            # First allowed point on E = IV, including I = 0 and boundary-only contact.
            v = max(v0, e0 / intensity) if intensity else v0
            witness = _point(None, intensity * v, v, 0)
    else:
        inside = any(e == energy and v == water for _, e, v in points)
        ties = [(row, e, v) for row, (_, e, v), d in zip(rows, points, deltas, strict=True) if d == 0]
        witness = ties[0][0] if ties else None
        roots['at_baseline_water']['in_domain'] = any(v == water for _, _, v in ties)
        roots['at_baseline_electricity']['in_domain'] = any(e == energy for _, e, _ in ties)
    screen.update(status='evaluated', reason=None, baseline_in_domain=inside, points=rows,
                  minimum=minimum, maximum=maximum,
                  delta_min_kwh_per_m3=minimum[DELTA], delta_max_kwh_per_m3=maximum[DELTA],
                  both_signs_reachable=both, continuous_reversal=rectangle and both,
                  break_even_reachable=witness is not None, break_even_witness=witness)
    return interval


def _input_ref(source, side, key):
    """The delivery retains the verified input bytes, even for renamed cases."""
    return f"{source[side]['id']}/delivery/{INPUT_ARTIFACT}#/{key}"


WATER_CHECKS = {
    'terminal_quality_undetermined': ('terminal_sample', 'Check the terminal sample record, time and QC after '
                                       'separation. If unavailable, repeat sampling under the same conditions.'),
    'terminal_criterion_not_met': ('terminal_sample', 'Verify the terminal result against the criterion. '
                                   'Retain the failed attempt.'),
    'terminal_record_missing': (WATER, 'Retrieve the final delivery record linked to the last attempt.'),
    'delivery_status_unknown': (WATER, 'Check whether the batch was delivered and confirm its final net volume.'),
    'net_delivery_unmeasured': (WATER, 'Retrieve or measure the final net volume after separation and sampling.'),
    'confirmed_not_delivered': (WATER, 'Verify the non-delivery record. Keep zero delivery and its operating burden.'),
}


def _eligibility_checks(audit):
    """Keep native issue indices. A missing denominator alone is not a broken meter."""
    checks, source = audit['checks'], audit['source']
    for index, issue in enumerate(audit['issues']):
        field, reason = issue['field'], issue['status']
        side = field if field in ('pc', 'ppc') else 'pair'
        refs = ['#/source', f'#/issues/{index}']

        def request(name, cause, action, *paths):
            return {'priority': 1, 'field': name, 'side': side, 'reason': cause,
                    'evidence_ref': [*refs, *paths], 'proposed_check': action,
                    'before': None, 'after': None,
                    'limitations': 'Service eligibility unresolved. No credible numerical counterfactual. '
                                   'Recheck the full pair before screening.'}

        if reason == 'missing_pair_member':
            yield request('pair_id', reason, 'Check the original pair assignment and supply the missing route.',
                          'batch-input.json#/pairs')
        elif reason in ('qualifying_water_unknown', 'zero_qualifying_water'):
            for i, batch in enumerate(checks['water_batches'][side]):
                # A confirmed zero in another batch cannot explain an unknown total.
                if batch[WATER] != checks[WATER][side]:
                    continue
                cause = batch['terminal_reason']
                path = f'#/checks/water_batches/{side}/{i}/terminal_reason'
                name, action = WATER_CHECKS[cause]
                yield request(name, cause, action, path, _input_ref(source, side, 'terminal_deliveries'))
        elif reason in ('operating_electricity_incomplete', 'required_scope_unverified',
                        'observed_meter_evidence_unverified'):
            if (reason == 'operating_electricity_incomplete'
                    and checks['operating_metering_status'][side] == 'complete'
                    and checks[ENERGY][side] is not None):
                continue
            yield request(ENERGY, reason, 'Check original treatment and separation meter records, coverage, '
                          'overlap and rework for each attempt.', f'#/checks/metering/{side}',
                          _input_ref(source, side, 'water_batches'))
        elif side != 'pair':
            delivery = reason == 'observed_delivery_evidence_unverified'
            action = ('Verify measured net volumes against the terminal delivery log.' if delivery else
                      'Check original terminal measurements and elapsed times against the observation window.')
            yield request(WATER if delivery else 'terminal_sample', reason, action,
                          f'#/checks/water_batches/{side}', '#/checks/observation_window_min',
                          _input_ref(source, side, 'terminal_deliveries'))
        else:
            top_level = ('mode', 'run_id', 'boundary', 'preparation_batch_id', 'influent_stock_id')
            key = field if field in top_level else 'service'
            action = ('Retrieve original terminal sample records. Fitted endpoints cannot establish delivery.'
                      if reason == 'fitted_endpoint_only' else
                      f'Check {field} in both original records. Require equivalent service and distinct runs.')
            yield request(field, reason, action, f'#/checks/{field}',
                          _input_ref(source, 'pc', key), _input_ref(source, 'ppc', key))


def _comparison(audit, domain, points):
    baseline = {DELTA: None, 'direction': None, 'native_ppc_minus_pc_kwh_per_m3': audit[DELTA]}
    for side in ('pc', 'ppc'):
        baseline[side] = None if audit['source'][side] is None else {
            name: audit['checks'][name][side] for name in
            ('mode', 'evidence_scope', ENERGY, WATER, INTENSITY, 'preparation_electricity_kwh_per_m3')
        }
    screen = {
        'kind': domain['kind'] if domain else None, 'domain': domain,
        'status': 'not_evaluated', 'reason': 'service_not_eligible',
        'direction_tolerance_kwh_per_m3': float(TOLERANCE),
        'baseline_in_domain': None, 'break_even': None, 'break_even_reachable': None,
        'break_even_witness': None, 'points': [], 'minimum': None, 'maximum': None,
        'delta_min_kwh_per_m3': None, 'delta_max_kwh_per_m3': None,
        'both_signs_reachable': None, 'continuous_reversal': None,
        'scope': 'Conditional operating scenarios only. Physical feasibility is not verified.',
    }
    if not audit['operating_difference_permitted']:
        return baseline, screen, list(_eligibility_checks(audit))
    pc, ppc = baseline['pc'], baseline['ppc']
    intensity = _quantity(pc, ENERGY) / _quantity(pc, WATER)
    energy, water = _quantity(ppc, ENERGY), _quantity(ppc, WATER)
    # Use the same unrounded ratio for a baseline and the identical scenario point.
    delta = _difference(energy, water, intensity)
    baseline[DELTA] = _result_number(delta)
    if not isclose(baseline[DELTA], audit[DELTA], abs_tol=1e-12, rel_tol=1e-9):
        raise ValueError('paired difference conflicts with verified route totals')
    baseline['direction'] = _direction(delta)
    screen['break_even'] = _roots(intensity, energy, water)
    recommendations = []
    if domain is None:
        screen.update(status='not_requested', reason='no_domain')
    elif (not present(domain.get('source')) or
          domain['source'].strip().casefold() in {'unknown', 'n/a', 'unspecified', '未说明', '未知'}):
        screen['reason'] = 'domain_source_unverified'
    else:
        before = _evaluate_range(screen, points, intensity, energy, water)
        if screen['kind'] == 'rectangle':
            checks = _measurement_checks(audit['source'], points, intensity, energy, water, before)
            recommendations = sorted(checks, key=lambda row: row['priority'])
    return baseline, screen, recommendations


def screen_pair(directory, spec_path):
    """Bind the specification and verified batch to the same bytes used for the decision."""
    raw = spec_path.read_bytes()
    spec, points = _read_spec(raw)
    audit = audit_pair(directory, spec['pair_id'], expected_manifest_sha256=spec['manifest_sha256'],
                       allow_missing_member=True)
    source = {**audit['source'], 'spec_sha256': sha256(raw).hexdigest()}
    native = audit['native_pair']
    allowed = audit['operating_difference_permitted']
    baseline, screen, recommendations = _comparison(audit, spec.get('domain'), points)
    advice = 'NOT_EVALUATED'
    if recommendations:
        advice = 'CONDITIONAL' if allowed else 'QUALIFICATION_REQUIRED'
    return {
        'schema_version': OPERATION['output'],
        'producer': {'operation': OPERATION['id'], 'software_version': CAPABILITIES['software_version']},
        'status': 'evaluated' if allowed else audit['status'], 'source': source,
        'native_status': native['status'], 'checks': audit['checks'], 'issues': audit['issues'],
        'background': audit['background'], 'baseline': baseline, 'screen': screen,
        'recommendations': recommendations, 'recommendation_status': advice,
        'claims': {'operating_difference_permitted': allowed, 'evidence_scope': native['evidence_scope'],
                   'measured_savings_claim_permitted': False, 'environmental_ranking_permitted': False,
                   'lcia_status': audit['lcia_status']},
    }
