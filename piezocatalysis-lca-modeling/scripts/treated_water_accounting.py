"""Allocate preparation and resolve operating meter coverage for treated water."""

from collections import defaultdict
from itertools import combinations
import math

from audit_and_scale_inventory import finite, scaled_product, unit_factor
from cycle_service_review import present
from cyclic_foreground import activity, finite_sum
from experimental_foreground import quantity, units_for

MASS = units_for('mass')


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


def identifiers(values, label):
    if not isinstance(values, list) or not all(present(value) for value in values):
        raise ValueError(f'{label}: a list of identifiers is required')
    result = set(values)
    if len(result) != len(values):
        raise ValueError(f'{label}: duplicate identifiers')
    return result


def scaled_activity(item, unit, scale):
    if item['value'] is None or scale is None:
        return None
    canonical = scaled_product(item['value'], unit_factor(item['unit'], unit), item['activity_id'])
    return scaled_product(canonical, scale, item['activity_id'])


def electricity_parts(flows):
    return [scaled_activity(item, 'kWh', 1) for item in flows
            if item['included'] and item['kind'] == 'energy']


def known_subtotal(values, label):
    known = [value for value in values if value is not None]
    return finite_sum(known, label) if known else None


def meter_coverage(required_devices, declared, flows, attempt_id):
    """Choose disjoint maximal readings within one attempt's declared coverage."""
    required = identifiers(required_devices, f'{attempt_id}: required_metering_devices')
    if not required:
        raise ValueError(f'{attempt_id}: declare at least one required metering device')
    coverage = {}
    for entry, flow in zip(declared, flows):
        if 'covers' not in entry and (flow['kind'] != 'energy' or not flow['included']):
            continue
        ident = flow['activity_id']
        covered = identifiers(entry.get('covers'), f'{ident}: covers')
        if flow['kind'] != 'energy' or not covered or not covered <= required:
            raise ValueError(f'{ident}: covers must describe in-boundary electricity devices')
        flow['covers'] = sorted(covered)
        if flow['included']:
            coverage[ident] = covered

    known_ids = [row['activity_id'] for row in flows if row['activity_id'] in coverage
                 and row['value'] is not None]
    maximal = [ident for ident in known_ids
               if not any(coverage[ident] < coverage[other] for other in known_ids)]
    overlaps = [{'activity_ids': [left, right], 'devices': sorted(coverage[left] & coverage[right])}
                for left, right in combinations(maximal, 2) if coverage[left] & coverage[right]]
    conflicting = {ident for overlap in overlaps for ident in overlap['activity_ids']}
    counted = [ident for ident in maximal if ident not in conflicting]
    covered_devices = set().union(*(coverage[ident] for ident in counted))

    for flow in flows:
        ident = flow['activity_id']
        if ident not in coverage or ident in counted:
            continue
        covered_by = [other for other in maximal
                      if other != ident and coverage[ident] <= coverage[other]]
        if ident in conflicting:
            reason = 'overlap_requires_review'
        elif covered_by:
            flow['covered_by_meter_ids'] = covered_by
            reason = 'covered_by_other_meter'
        else:
            reason = 'reading_missing'
        flow['meter_accounting_status'] = reason
        if reason != 'reading_missing':
            flow['included'] = False
            flow['note'] = f"{flow['note']} {reason}".strip()

    missing = required - covered_devices
    return {
        'status': 'review_required' if overlaps else 'incomplete' if missing else 'complete',
        'required_devices': sorted(required), 'devices_without_counted_reading': sorted(missing),
        'overlaps': overlaps, 'counted_meter_ids': counted,
        'known_electricity_kwh': known_subtotal(electricity_parts(flows), attempt_id),
    }


def charges_by_batch(records, batches, attempts):
    """Validate first use and collect each fresh dry-mass charge once."""
    uses = defaultdict(list)
    missing = []
    for attempt in attempts:
        attempt_id = attempt['attempt_id']
        ids = attempt.get('catalyst_charge_ids')
        if ids is None:
            missing.append(attempt_id)
            continue
        for ident in sorted(identifiers(ids, f'{attempt_id}: catalyst_charge_ids')):
            if ident not in records:
                raise ValueError(f'{attempt_id}: unknown catalyst charge {ident}')
            uses[ident].append(attempt)

    grouped = defaultdict(list)
    for ident, record in records.items():
        batch_id = required_text(record, 'preparation_batch_id', ident)
        first = required_text(record, 'first_attempt_id', ident)
        if batch_id not in batches:
            raise ValueError(f'{ident}: unknown preparation batch {batch_id}')
        linked = sorted(uses[ident], key=lambda attempt: attempt['start_min'])
        if not linked or linked[0]['attempt_id'] != first:
            raise ValueError(f'{ident}: fresh charge must link to its first use')
        for left, right in zip(linked, linked[1:]):
            if left['post_treatment_end_min'] > right['start_min']:
                raise ValueError(f'{ident}: catalyst reuse overlaps a preceding use')
        mass = dry_mass(record.get('dry_mass'), f'{ident}: dry_mass')
        grouped[batch_id].append({**record, 'dry_mass_g': mass,
                                  'attempt_ids': [row['attempt_id'] for row in linked]})
    return grouped, missing


def dry_mass(record, label):
    return None if record is None else quantity(record, label, MASS, positive=True, allow_missing=True)


def preparation_allocation(spec, attempts, activity_ids, scale):
    if not isinstance(spec, dict):
        raise ValueError('preparation must be an object')
    batches = index_records(spec.get('batches'), 'preparation_batch_id')
    records = index_records(spec.get('charges'), 'charge_id')
    grouped, missing = charges_by_batch(records, batches, attempts)
    report, flows, totals, known_totals = [], [], [], []
    for batch_id, charges in grouped.items():
        batch = batches[batch_id]
        dry_yield = dry_mass(batch.get('dry_yield'), f'{batch_id}: dry_yield')
        masses = [row['dry_mass_g'] for row in charges]
        known_mass = known_subtotal(masses, batch_id)
        fresh_mass = finite_sum(masses, batch_id)
        if known_mass is not None and dry_yield is not None and known_mass > dry_yield:
            if not math.isclose(known_mass, dry_yield, rel_tol=1e-12):
                raise ValueError(f'{batch_id}: new catalyst dry mass exceeds batch dry yield')
        known_fraction = None if known_mass is None or dry_yield is None else finite(
            known_mass / dry_yield, f'{batch_id}: preparation allocation')
        if known_fraction == 0:
            raise ValueError(f'{batch_id}: preparation allocation underflow')
        fraction = known_fraction if fresh_mass is not None else None

        declared = batch.get('activities')
        if not isinstance(declared, list):
            raise ValueError(f'{batch_id}: preparation activities must be a list')
        groups = set()
        allocated, known_parts = [], []
        for entry in declared:
            row = activity(entry, 'preparation', None, activity_ids, groups)
            raw, unit = row['value'], row['unit']
            allocated.append({
                **row, 'preparation_batch_id': batch_id, 'batch_value': raw, 'batch_unit': unit,
                'value': scaled_activity(row, unit, fraction),
            })
            if row['included'] and row['kind'] == 'energy':
                known_parts.append(scaled_activity(row, 'kWh', known_fraction))
        electricity = finite_sum(known_parts, batch_id) if known_parts and fraction is not None else None
        known_electricity = known_subtotal(known_parts, batch_id)
        totals.append(electricity)
        known_totals.append(known_electricity)
        flows.extend(allocated)
        report.append({
            'preparation_batch_id': batch_id, 'dry_yield': batch.get('dry_yield'), 'dry_yield_g': dry_yield,
            'known_fresh_dry_mass_g': known_mass, 'fresh_dry_mass_g': fresh_mass, 'charges': charges,
            'missing_mass_fields': [field for field, value in
                                    (('dry_yield', dry_yield), ('fresh_dry_mass', fresh_mass)) if value is None],
            'allocation_fraction': fraction, 'electricity_kwh': electricity,
            'known_electricity_kwh': known_electricity,
        })

    # An absent use declaration prevents a complete route total. The recorded allocations remain available.
    total = None if missing else finite_sum(totals, 'preparation electricity')
    known = known_subtotal(known_totals, 'known preparation electricity')
    return {
        'batches': report, 'attempts_without_charge_declaration': missing,
        'known_electricity_kwh': known, 'electricity_kwh': total,
        'electricity_kwh_per_m3': None if total is None or scale is None else
        scaled_product(total, scale, 'preparation electricity intensity'),
    }, flows
