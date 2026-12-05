#!/usr/bin/env python3
"""Build an operating foreground per cubic metre of qualifying delivered water."""

import argparse
import json
import math
from pathlib import Path
import sys

from audit_and_scale_inventory import UNITS, finite, number, scaled_product, unit_factor
from cycle_service_review import (
    _effluent_criterion,
    _scaled_concentration,
    _upper_threshold_status,
    present,
    read,
)
from cyclic_foreground import activity, finite_sum
from experimental_foreground import CANONICAL, CONCENTRATION, quantity, units_for

INPUT_SCHEMA = 'piezolca.treated-water-foreground/1'
FUNCTIONAL_UNIT_TYPE = 'treated_water_to_threshold'
MEETS = 'meets_declared_criterion'
DOES_NOT_MEET = 'does_not_meet_declared_criterion'
INDETERMINATE = 'not_evaluated'
VOLUME_M3 = {unit: unit_factor(unit, 'm3') for unit in units_for('volume')}
OBSERVATION_FIELDS = {
    'exact': {'value'}, 'below_lod': {'limit'}, 'below_loq': {'limit'},
    'interval': {'lower', 'upper'}, 'missing': set(),
}


def required_text(record, field, label):
    value = record.get(field)
    if not present(value):
        raise ValueError(f'{label}: {field} is required')
    return value


def index_records(records, key):
    if not isinstance(records, list):
        raise ValueError(f'expected a list of {key} records')
    indexed = {}
    for record in records:
        if not isinstance(record, dict):
            raise ValueError(f'{key}: expected an object')
        identifier = required_text(record, key, key)
        if identifier in indexed:
            raise ValueError(f'duplicate {key}: {identifier}')
        indexed[identifier] = record
    return indexed


def concentration(record, field, label, *, allow_missing=False):
    value = quantity({**record, 'value': record.get(field)}, label, CONCENTRATION,
                     allow_missing=allow_missing)
    if value is None:
        return None
    return _scaled_concentration(record[field], CONCENTRATION[record['unit']])


def sample_result(sample, criterion, sample_ids, start, end):
    if not isinstance(sample, dict):
        raise ValueError('sample must be an object')
    identifier = required_text(sample, 'sample_id', 'sample')
    if identifier in sample_ids:
        raise ValueError(f'duplicate sample_id: {identifier}')
    sample_ids.add(identifier)
    when = number(sample.get('time_min'), identifier)
    if not start <= when <= end:
        raise ValueError(f'{identifier}: sample is outside its declared recording window')
    qc = sample.get('quality_control')
    if qc not in ('valid', 'failed', 'unknown'):
        raise ValueError(f'{identifier}: quality_control must be valid, failed or unknown')

    qualifier = sample.get('qualifier')
    if qualifier not in OBSERVATION_FIELDS:
        raise ValueError(f'{identifier}: unsupported concentration qualifier')
    supplied = {field for field in ('value', 'limit', 'lower', 'upper') if sample.get(field) is not None}
    if supplied != OBSERVATION_FIELDS[qualifier]:
        raise ValueError(f'{identifier}: concentration fields disagree with qualifier {qualifier}')

    concentration(sample, 'value', identifier, allow_missing=qualifier != 'exact')
    threshold, rule = criterion
    if qualifier == 'interval':
        lower = concentration(sample, 'lower', identifier)
        upper = concentration(sample, 'upper', identifier)
        if lower > upper:
            raise ValueError(f'{identifier}: concentration interval is inverted')
        outcome, reason = _upper_threshold_status(lower, upper, threshold), 'reported interval'
        if rule != 'interval':
            outcome, reason = INDETERMINATE, 'declared rule requires a direct observation'
    elif qualifier in ('below_lod', 'below_loq'):
        if concentration(sample, 'limit', identifier) == 0:
            raise ValueError(f'{identifier}: censoring limit must be positive')
        outcome, reason = _effluent_criterion(sample, threshold)
        if sample.get('limit_applies_to_original') is not True:
            outcome, reason = INDETERMINATE, 'limit applicability to the original sample is unverified'
    else:
        outcome, reason = _effluent_criterion(sample, threshold)
        if qualifier == 'exact' and rule == 'interval':
            outcome, reason = INDETERMINATE, 'declared rule requires a measurement interval'
    if qc != 'valid':
        outcome, reason = INDETERMINATE, f'sample quality control {qc}'
    return {'observation': sample, 'time_min': when, 'status': outcome, 'reason': reason}


def attempt_result(entry, criterion, sample_ids, activity_ids):
    identifier = entry['attempt_id']
    start, stop, end = (number(entry.get(key), f'{identifier}: {key}') for key in
                        ('start_min', 'stop_min', 'post_treatment_end_min'))
    if not start < stop <= end:
        raise ValueError(f'{identifier}: require start < stop <= post-treatment end')
    samples = entry.get('samples')
    if not isinstance(samples, list):
        raise ValueError(f'{identifier}: samples must be a list')
    observations = [sample_result(sample, criterion, sample_ids, start, stop) for sample in samples]
    times = [sample['time_min'] for sample in observations]
    if times != sorted(set(times)):
        raise ValueError(f'{identifier}: treatment samples must have distinct, increasing times')

    last_unmet = first_met = cross = None
    for observation in observations:
        when = observation['time_min']
        if observation['status'] == MEETS:
            first_met = when
            if last_unmet is not None:
                cross = [last_unmet, first_met]
            break
        if observation['status'] == DOES_NOT_MEET:
            last_unmet = when

    declared = entry.get('activities')
    if not isinstance(declared, list):
        raise ValueError(f'{identifier}: activities must be a list')
    groups = set()
    flows = [activity(item, 'treatment', identifier, activity_ids, groups) for item in declared]
    energy = [scaled_activity(item, 'kWh', 1) for item in flows
              if item['included'] and item['kind'] == 'energy']
    result = {'attempt_id': identifier, 'previous_attempt_id': entry.get('previous_attempt_id'),
              'start_min': start, 'stop_min': stop, 'post_treatment_end_min': end,
              'samples': observations, 'first_confirmed_sample_min': first_met,
              'observed_crossing_interval_min': cross,
              'recorded_electricity_kwh': finite_sum(energy, identifier) if energy else None}
    return result, flows


def scaled_activity(item, unit, scale):
    if item['value'] is None or scale is None:
        return None
    canonical = scaled_product(item['value'], unit_factor(item['unit'], unit), item['activity_id'])
    return scaled_product(canonical, scale, item['activity_id'])


def terminal_result(delivery, attempts, initial_m3, criterion, sample_ids):
    if delivery is None:
        return {'qualifying_water_m3': None, 'reason': 'terminal_record_missing'}
    identifier = delivery['delivery_id']
    final = attempts[-1]
    if delivery.get('terminal_attempt_id') != final['attempt_id']:
        raise ValueError(f'{identifier}: terminal delivery must reference the final attempt of its water batch')
    when = number(delivery.get('time_min'), f'{identifier}: time_min')
    if when < final['post_treatment_end_min']:
        raise ValueError(f'{identifier}: terminal delivery precedes post-treatment end')
    amount = quantity(delivery.get('net_delivery'), f'{identifier}: net_delivery', VOLUME_M3,
                      allow_missing=True)
    if amount is not None and initial_m3 is not None and amount > initial_m3:
        if not math.isclose(amount, initial_m3, rel_tol=1e-12):
            raise ValueError(f'{identifier}: net delivery exceeds initial water in a single-batch boundary')
    sample = delivery.get('sample')
    observed = None if sample is None else sample_result(
        sample, criterion, sample_ids, final['post_treatment_end_min'], when)
    status = delivery.get('status')
    if status == 'not_delivered' and amount == 0:
        qualified, reason = 0, 'confirmed_not_delivered'
    elif status == 'unknown' and amount is None:
        qualified, reason = None, 'delivery_status_unknown'
    elif status == 'delivered' and (amount is None or amount > 0):
        if amount is None:
            qualified, reason = None, 'net_delivery_unmeasured'
        elif observed is None or observed['status'] == INDETERMINATE:
            qualified, reason = None, 'terminal_quality_undetermined'
        elif observed['status'] == DOES_NOT_MEET:
            qualified, reason = 0, 'terminal_criterion_not_met'
        else:
            qualified, reason = amount, 'qualified_delivery'
    else:
        raise ValueError(f'{identifier}: delivery status and net quantity disagree')
    return {'delivery_id': identifier, 'terminal_attempt_id': final['attempt_id'],
            'time_min': when, 'status': status, 'sample': observed, 'net_delivery': delivery['net_delivery'],
            'net_delivery_m3': amount, 'qualifying_water_m3': qualified, 'reason': reason}


def build(data):
    if not isinstance(data, dict) or data.get('schema_version') != INPUT_SCHEMA:
        raise ValueError('unsupported treated-water foreground schema')
    context = {field: required_text(data, field, 'foreground') for field in
               ('system', 'run_id', 'mode', 'boundary', 'preparation_batch_id', 'influent_stock_id')}
    service = data.get('service')
    if not isinstance(service, dict) or service.get('kind') != FUNCTIONAL_UNIT_TYPE:
        raise ValueError('service.kind must be treated_water_to_threshold')
    for field in ('pollutant', 'concentration_mass_basis', 'water_matrix', 'terminal_sample_location'):
        required_text(service, field, 'service')
    rule = service.get('decision_rule')
    if rule not in ('direct', 'interval'):
        raise ValueError('service.decision_rule must be direct or interval')
    threshold = service.get('criterion')
    if not isinstance(threshold, dict):
        raise ValueError('service.criterion must be a concentration quantity')
    criterion = concentration(threshold, 'value', 'service.criterion'), rule

    batches = index_records(data.get('water_batches'), 'water_batch_id')
    if not batches:
        raise ValueError('at least one water batch is required')
    deliveries = {}
    for row in index_records(data.get('terminal_deliveries'), 'delivery_id').values():
        batch_id = required_text(row, 'water_batch_id', row['delivery_id'])
        if batch_id not in batches or batch_id in deliveries:
            raise ValueError(f'{batch_id}: terminal deliveries must refer to a unique water batch')
        deliveries[batch_id] = row

    sample_ids, activity_ids, attempt_ids = set(), set(), set()
    rows, flows = [], []
    for batch_id, batch in batches.items():
        initial = quantity(batch.get('initial_influent'), f'{batch_id}: initial_influent', VOLUME_M3,
                           positive=True, allow_missing=True)
        attempts = []
        for identifier, attempt in index_records(batch.get('attempts'), 'attempt_id').items():
            if identifier in attempt_ids:
                raise ValueError(f'duplicate attempt_id: {identifier}')
            attempt_ids.add(identifier)
            prev_id = attempts[-1]['attempt_id'] if attempts else None
            if attempt.get('previous_attempt_id') != prev_id:
                raise ValueError(f'{identifier}: rework must reference the preceding attempt of the same water batch')
            result, activities = attempt_result(attempt, criterion, sample_ids, activity_ids)
            if attempts and result['start_min'] < attempts[-1]['post_treatment_end_min']:
                raise ValueError(f'{identifier}: rework overlaps the preceding attempt')
            attempts.append(result)
            flows.extend(activities)
        if not attempts:
            raise ValueError(f'{batch_id}: at least one attempt is required')
        terminal = terminal_result(deliveries.get(batch_id), attempts, initial, criterion, sample_ids)
        rows.append({'water_batch_id': batch_id, 'initial_influent': batch['initial_influent'],
                     'initial_influent_m3': initial, 'attempts': attempts, 'terminal': terminal})

    quantities = [row['terminal']['qualifying_water_m3'] for row in rows]
    known = finite_sum([value for value in quantities if value is not None], 'known delivery subtotal')
    net = finite_sum(quantities, 'qualifying delivery')
    scale, reason = None, None
    if net is None:
        reason = 'qualifying_water_unknown'
    elif net == 0:
        reason = 'zero_qualifying_water'
    else:
        scale = finite(1 / net, 'campaigns per cubic metre')
    initial_total = finite_sum([row['initial_influent_m3'] for row in rows], 'first influent')
    yield_fraction = net / initial_total if net is not None and initial_total is not None else None
    electricity = finite_sum([a['recorded_electricity_kwh'] for row in rows for a in row['attempts']],
                             'recorded operating electricity')
    intensity = None if electricity is None or scale is None else scaled_product(
        electricity, scale, 'recorded operating electricity intensity')
    inventory = []
    for item in flows:
        unit = CANONICAL[UNITS[item['unit']][0]]
        inventory.append({**item, 'campaign_value': item['value'], 'campaign_unit': item['unit'],
                          'unit': unit, 'amount': scaled_activity(item, unit, scale)})
    return {
        'schema_version': 'piezolca.treated-water-foreground-result/1',
        **context,
        'service': service,
        'functional_unit': {'kind': FUNCTIONAL_UNIT_TYPE, 'value': 1, 'unit': 'm3'},
        'first_influent_m3': initial_total, 'known_qualifying_water_m3': known,
        'qualifying_water_m3': net, 'qualifying_yield_fraction': yield_fraction,
        'normalization_unavailable_reason': reason,
        'recorded_operating_electricity_kwh': electricity,
        'recorded_operating_electricity_kwh_per_m3': intensity,
        'water_batches': rows, 'functional_unit_flows': inventory, 'lcia_status': 'NOT_RUN',
        'scope': 'Declared operating activities and sample-based service only. Metering coverage and '
                 'scientific approval require review. Preparation and disposal allocation are separate.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path)
    args = parser.parse_args()
    try:
        spec, digest = read(args.input)
        result = build(spec)
        result['input_sha256'] = digest
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    except (OSError, ValueError, TypeError, KeyError, OverflowError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
