#!/usr/bin/env python3
"""Recalculate foreground samples with a bound single-process openLCA model."""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import statistics
import sys
from types import SimpleNamespace

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import read_json
from foreground_uncertainty import RANDOM_ALGORITHM, REPORT_SCHEMA
from impact_checks import valid_impact_unit
from mapping_coverage import (
    category_ref_id, factor_status, factors_by_flow, ident, read_entity, require_method_categories,
)
from openlca_local_launch import digest, launch
from openlca_readonly import Client, IPCError, calculate, known_ref, numeric, positive, valid_uuid
from scenario_binding import check_parameter_overrides, check_system_reference


BINDING = 'piezolca.foreground-lcia-binding/1'
REPORT = 'piezolca.foreground-lcia/1'
UUID_FIELDS = ('system_id', 'process_id', 'method_id', 'unit_id', 'flow_property_id')


def match_sample_ledger(report, ledger, ledger_hash):
    """Check the linkage between an LCIA result ledger and its empirical draws."""
    if (report.get('schema_version') != REPORT or ledger.get('schema_version') != REPORT_SCHEMA
            or ledger.get('analysis_mode') != 'paired_empirical'
            or ledger.get('random_algorithm') != RANDOM_ALGORITHM):
        raise ValueError('expected T-1003 LCIA and T-1002 paired empirical random draws')
    if (report['context']['samples_sha256'] != ledger_hash or report['seed'] != ledger['seed']
            or report['source_inputs_sha256'] != ledger['input_sha256']):
        raise ValueError('LCIA and foreground sampling provenance differs')
    samples, originals = report['samples'], ledger['samples']
    if (not isinstance(samples, list) or not isinstance(originals, list) or not samples
            or len(samples) != len(originals) or len(samples) != report['attempted_samples']
            or len(samples) != ledger['attempted_samples']):
        raise ValueError('sample ledger count differs')
    matches = list(zip(samples, originals))
    result_samples = {}
    for i, (record, original) in enumerate(matches, start=1):
        if (type(record['sample_id']) is not int or record['sample_id'] != i
                or type(original['sample_id']) is not int or original['sample_id'] != i
                or any(record[key] != original[key] for key in ('paired_row', 'parameter_values'))):
            raise ValueError(f'sample {i} does not match the original joint draw')
        if record.get('status') == 'calculated' and 'result_id' in record:
            result_id = record['result_id']
            if not isinstance(result_id, str) or not result_id.strip():
                raise ValueError(f'sample {i}: invalid LCIA result ID')
            result_id = result_id.strip()
            if result_id in result_samples:
                first = result_samples[result_id]
                raise ValueError(f'sample {i}: repeated LCIA result ID already used by sample {first}')
            result_samples[result_id] = i
    return matches


def _category_keys(categories):
    """Keep the binding spelling for sample rows and downstream statistics."""
    keys = {valid_uuid(cid): cid for cid in categories}
    if len(keys) != len(categories):
        raise ValueError('bound impact category UUIDs must be unique')
    return keys


def prepare(client, binding, *, category_keys=None):
    system = read_entity(client, 'ProductSystem', binding['system_id'])
    process = read_entity(client, 'Process', binding['process_id'])
    method = read_entity(client, 'ImpactMethod', binding['method_id'])
    if not all((system, process, method)):
        raise IPCError('bound product system, process or method is missing')
    expected = {'root_uuid': binding['process_id'], 'unit_uuid': binding['unit_id'],
                'property_uuid': binding['flow_property_id']}
    check_system_reference(system, process, expected)
    if ({ident(ref) for ref in system['processes']} != {binding['process_id']}
            or system.get('processLinks') or process.get('allocationFactors')
            or system.get('targetAmount') != 1):
        raise IPCError('a single unallocated foreground process for exactly one functional unit is required')

    exchanges = {}
    for row in process['exchanges']:
        flow = row.get('flow') or {}
        if row.get('isQuantitativeReference') is True:
            if (row.get('amount') != 1 or row.get('amountFormula') or row.get('isInput') is not False
                    or flow.get('flowType') != 'PRODUCT_FLOW'):
                raise IPCError('reference exchange must define one fixed output functional unit')
            continue
        key = ident(flow)
        if key in exchanges or flow.get('flowType') != 'ELEMENTARY_FLOW' or row.get('isInput') is not False:
            raise IPCError('the fixture requires unique elementary output exchanges')
        exchanges[key] = row
    activities = binding['activities']
    if exchanges.keys() != {entry['flow_id'] for entry in activities.values()}:
        raise IPCError('bound activity flows do not cover the process exchanges')
    overrides = []
    for activity, row in activities.items():
        exchange = exchanges[row['flow_id']]
        if (exchange.get('amountFormula') != row['parameter']
                or (exchange.get('unit') or {}).get('name') != row['unit']):
            raise IPCError(f'{activity}: bound parameter formula or unit differs from the exchange')
        overrides.append({'name': row['parameter'], 'value': 1,
                          'context': {'@type': 'Process', '@id': binding['process_id']}})
    params = client.call('data/get/parameters', {'@type': 'ProductSystem', '@id': binding['system_id']})
    if not isinstance(params, list) or any(not isinstance(param, dict) for param in params):
        raise IPCError('parameter descriptors unavailable')
    check_parameter_overrides(overrides, params)

    categories = binding['categories']
    if category_keys is None:
        category_keys = _category_keys(categories)
    if require_method_categories(method) != category_keys.keys():
        raise IPCError('bound impact categories do not match the method')
    missing = []
    for key, cid in category_keys.items():
        unit = categories[cid]
        category = read_entity(client, 'ImpactCategory', key)
        if not category or category.get('refUnit') != unit or not isinstance(category.get('impactFactors'), list):
            raise IPCError(f'{cid}: characterization data or reference unit unavailable')
        by_flow = factors_by_flow(category['impactFactors'])
        if by_flow is None:
            missing.append(f'{cid}: factor_data_unavailable')
            continue
        for activity, row in activities.items():
            flow_id = row['flow_id']
            matches = by_flow.get(valid_uuid(flow_id), [])
            exchange = exchanges[flow_id]
            status = factor_status(matches, ident(exchange.get('flowProperty')), ident(exchange.get('unit')))
            if status != 'factor_present':
                missing.append(f'{cid}/{activity}: {status}')
    if missing:
        raise IPCError('characterization check failed: ' + ', '.join(missing))
    return overrides


def sample_amounts(sample, binding):
    foreground = sample['foreground']
    if (foreground['service'] != binding['service']
            or foreground['functional_unit'] != binding['functional_unit']):
        raise ValueError('foreground service or functional unit differs from binding')
    amounts = {}
    expected = binding['activities']
    for flow in foreground['functional_unit_flows']:
        if not flow['included']:
            continue
        activity = flow['activity_id']
        if activity not in expected or activity in amounts:
            raise ValueError(f'{activity}: missing or duplicate activity binding')
        row = expected[activity]
        if flow['unit'] != row['unit'] or flow['direction'] != row['direction']:
            raise ValueError(f'{activity}: foreground unit or direction differs')
        value = numeric(flow['amount'], f'{activity} foreground amount')
        if value < 0:
            raise ValueError(f'{activity}: negative amount outside the supported binding')
        amounts[activity] = value
    if amounts.keys() != expected.keys():
        raise ValueError('sample is missing bound foreground activities')
    return amounts


def bound_impacts(rows, categories, *, category_keys=None):
    # Each bound category must occur exactly once, even across equivalent UUID spellings.
    remaining = _category_keys(categories) if category_keys is None else category_keys.copy()
    impacts = []
    for row in rows:
        ref = row['category']
        cid = remaining.pop(category_ref_id(ref), None)
        if cid is None or ref.get('refUnit') != categories[cid]:
            raise IPCError('engine result categories or units differ from binding')
        impacts.append({'category_id': cid, 'unit': categories[cid], 'amount': row['amount']})
    if remaining:
        raise IPCError('engine result categories or units differ from binding')
    return impacts


def verify_result(report, amounts, binding, *, category_keys=None):
    expected = {row['flow_id']: amounts[activity] for activity, row in binding['activities'].items()}
    actual = {}
    for row in report['total_flows']:
        flow = ident(row['enviFlow'].get('flow'))
        if flow not in expected or flow in actual:
            raise IPCError('unexpected or duplicate flow in the actual inventory')
        value = row['amount']
        if not math.isclose(value, expected[flow], abs_tol=1e-12, rel_tol=1e-10):
            raise IPCError(f'{flow}: engine inventory does not match the sample amount')
        actual[flow] = value
    if {flow for flow, amount in expected.items() if amount != 0} - actual.keys():
        raise IPCError('engine inventory omitted a nonzero sample flow')
    impacts = bound_impacts(report['impacts'], binding['categories'], category_keys=category_keys)
    return {'result_id': report['result_id'], 'inventory': actual, 'impacts': impacts}


def summarize(results, categories):
    samples = defaultdict(list)
    for result in results:
        if result['status'] == 'calculated':
            for row in result['impacts']:
                samples[row['category_id']].append(row['amount'])
    summary = []
    for cid, unit in categories.items():
        values = samples[cid]
        quantiles = None
        if values:
            ordered = sorted(values)
            quantiles = {}
            for q in (0.025, 0.5, 0.975):
                i = (len(ordered) - 1) * q
                low, high = math.floor(i), math.ceil(i)
                fraction = i - low
                quantiles[str(q)] = (1 - fraction) * ordered[low] + fraction * ordered[high]
        summary.append({'category_id': cid, 'unit': unit, 'count': len(values), 'quantiles': quantiles,
                        'mean': statistics.mean(values) if values else None,
                        'prefix_half_mean': statistics.mean(values[:max(1, len(values) // 2)]) if values else None})
    return summary


def validate_request(samples, binding):
    records, _ = _validate_request(samples, binding)
    return records


def _validate_request(samples, binding):
    if (not isinstance(samples, dict) or samples.get('schema_version') != REPORT_SCHEMA
            or not isinstance(binding, dict) or binding.get('schema_version') != BINDING):
        raise ValueError('expected T-1002 foreground report and versioned openLCA binding')
    for key in UUID_FIELDS:
        valid_uuid(binding[key])
    if not binding['categories'] or not binding['activities']:
        raise ValueError('categories and activity bindings must be nonempty')
    category_keys = _category_keys(binding['categories'])
    for unit in binding['categories'].values():
        if not valid_impact_unit(unit):
            raise ValueError('impact unit is required')
    flows, names = set(), set()
    for row in binding['activities'].values():
        flows.add(valid_uuid(row['flow_id']))
        names.add(row['parameter'])
    if len(flows) != len(binding['activities']) or len(names) != len(flows):
        raise ValueError('activity flows and parameters must be unique')
    records = samples['samples']
    if (not isinstance(records, list) or not records or samples['attempted_samples'] != len(records)
            or any(not isinstance(row, dict) for row in records)
            or any(type(r.get('sample_id')) is not int for r in records)
            or [r['sample_id'] for r in records] != list(range(1, len(records) + 1))
            or any(r['status'] not in ('valid', 'invalid') for r in records)):
        raise ValueError('inconsistent foreground sample ledger')
    count = sum(r['status'] == 'valid' for r in records)
    if (type(samples['seed']) is not int or count != samples['valid_samples']
            or len(records) - count != samples['invalid_samples']
            or any(not isinstance(r.get('reason'), str) or not r['reason'].strip()
                   for r in records if r['status'] == 'invalid')):
        raise ValueError('inconsistent seed, sample counts or invalid reasons')
    return records, category_keys


def run(client, samples, binding, context, wait_seconds):
    records, category_keys = _validate_request(samples, binding)
    error = None
    try:
        overrides = prepare(client, binding, category_keys=category_keys)
    except (IPCError, ValueError) as exc:
        error = str(exc)
    setup = SimpleNamespace(
        **{key: binding[key] for key in ('system_id', 'method_id', 'unit_id', 'flow_property_id')},
        amount=1, wait_seconds=wait_seconds, include_total_flows=True, software_version='2.7.0',
        database_label=context['database'], database_version=context['database_sha256'], system_model='bound single process',
        functional_unit=binding['functional_unit'], unit_label='one model functional unit',
    )
    references = None
    results = []
    for sample in records:
        item = {key: sample[key] for key in ('sample_id', 'paired_row', 'parameter_values')}
        if sample['status'] == 'invalid':
            item.update(status='invalid_foreground', reason=sample['reason'])
        elif error:
            item.update(status='failed', stage='preflight', reason=error)
        else:
            stage = 'binding'
            try:
                amounts = sample_amounts(sample, binding)
                setup.parameters = [{**over, 'value': amounts[activity]}
                                    for activity, over in zip(binding['activities'], overrides)]
                stage = 'calculation'
                if references is None:
                    references = (known_ref(client, 'ProductSystem', setup.system_id),
                                  known_ref(client, 'ImpactMethod', setup.method_id))
                calculated = calculate(client, setup, references=references, include_contributions=False)
                stage = 'result_check'
                item.update(verify_result(calculated, amounts, binding, category_keys=category_keys), status='calculated')
            except (IPCError, ValueError, KeyError, TypeError, OverflowError) as exc:
                item.update(status='failed', stage=stage, reason=str(exc))
        results.append(item)
    return {'schema_version': REPORT, 'backend': 'openlca_readonly_sample_recalculation',
            'context': {**context, **{key: binding[key] for key in UUID_FIELDS}, 'amount': 1,
                        'functional_unit': binding['functional_unit'], 'categories': binding['categories']},
            'seed': samples['seed'], 'source_inputs_sha256': samples.get('input_sha256'),
            'attempted_samples': len(results), 'invalid_foreground': sum(r['status'] == 'invalid_foreground' for r in results),
            'engine_or_binding_failures': sum(r['status'] == 'failed' for r in results),
            'calculated_samples': sum(r['status'] == 'calculated' for r in results),
            'statistics_basis': 'conditional_on_successful_calculations',
            'background_uncertainty_represented': False,
            'impact_statistics': summarize(results, binding['categories']), 'samples': results}


def database_digest(folder):
    files = sorted(p for p in folder.rglob('*') if p.is_file())
    if not files:
        raise ValueError('database directory is empty')
    manifest = {p.relative_to(folder).as_posix():digest(p) for p in files}
    return hashlib.sha256(json.dumps(manifest, sort_keys=True).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('samples', type=Path)
    parser.add_argument('--binding', required=True, type=Path)
    parser.add_argument('--workspace', required=True, type=Path)
    parser.add_argument('--database', required=True)
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    parser.add_argument('--wait-seconds', type=positive, default=60.0)
    args = parser.parse_args()
    try:
        samples, sample_hash = read_json(args.samples)
        binding, binding_hash = read_json(args.binding)
        if Path(args.database).name != args.database or args.database in ('', '.', '..'):
            raise ValueError('database must be a workspace database name')
        folder = args.workspace / 'databases' / args.database
        context = {'database': args.database, 'database_sha256': database_digest(folder),
                   'openlca_version': '2.7.0', 'samples_sha256': sample_hash, 'binding_sha256': binding_hash}
        with launch(args.openlca_app, args.workspace, args.database) as port:
            report = run(Client(port), samples, binding, context, args.wait_seconds)
        if database_digest(folder) != context['database_sha256']:
            raise ValueError('source database changed during recalculation')
        print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))
        return 2 if report['engine_or_binding_failures'] or report['invalid_foreground'] else 0
    except (IPCError, ValueError, TypeError, KeyError, OSError, OverflowError, argparse.ArgumentTypeError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
