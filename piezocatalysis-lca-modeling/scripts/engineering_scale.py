"""Apply explicit scale-up input bindings and compare a fixed openLCA model."""

from copy import deepcopy
import re

from audit_and_scale_inventory import scaled_product, unit_factor
from cycle_lifetime import build_cases, calculate_cases
from evidence_chain import pointer
from experimental_foreground import POWER, TIME
from foreground_lcia import UUID_FIELDS
from sensitivity_report import num, obj, text


INDEX = r'(?:0|[1-9][0-9]*)'
QUANTITY_PATH = re.compile(
    rf'/dry_yield|/preparation_activities/{INDEX}/quantity|'
    rf'/cycles/{INDEX}/activities/{INDEX}/(?:quantity|power|duration)'
)
DENSITY_UNITS = ('W/L', 'kW/m3')


def quantity_factor(source, target):
    for units in (POWER, TIME):
        if target in units:
            if source not in units:
                raise ValueError(f'incompatible units: {source} -> {target}')
            return units[source] / units[target]
    return unit_factor(source, target)


def apply_scale_up(model, specification, params):
    scale = obj(specification, 'scale_up')
    stage = scale.get('stage')
    if stage not in ('laboratory', 'pilot', 'engineering'):
        raise ValueError('scale-up stage must be laboratory, pilot or engineering')
    reactor = text(scale.get('reactor'), 'reactor declaration')
    source = text(scale.get('source'), 'scale-up source')
    bindings = scale.get('bindings')
    if not isinstance(bindings, list):
        raise ValueError('scale-up bindings must be a list')
    effective = deepcopy(model) if bindings else model
    by_name = {}
    for parameter in params:
        parameter['evidence_class'] = (
            'measured' if parameter['basis'] == 'experimental_measurement'
            and parameter['outside_measured_range'] is not True else 'scenario'
        )
        parameter['binding_targets'] = []
        by_name[parameter['name'].strip()] = parameter
    traces = []
    targets = set()
    for binding in bindings:
        target_path = text(binding.get('target'), 'binding target')
        operation = binding.get('operation')
        if not QUANTITY_PATH.fullmatch(target_path):
            raise ValueError(f'{target_path}: target must be an existing supported foreground quantity path')
        if target_path in targets:
            raise ValueError(f'{target_path}: duplicate binding target')
        targets.add(target_path)
        rationale = text(binding.get('source'), 'binding source')
        target = obj(pointer(effective, target_path), 'bound foreground quantity')
        if not {'value', 'unit', 'source', 'evidence_class'} <= target.keys():
            raise ValueError(f'{target_path}: target is not an existing quantity')
        unit = target['unit']
        operand_keys = {'quantity': ('parameter',), 'power_from_density': ('density', 'working_volume')}
        keys = operand_keys.get(operation)
        if keys is None:
            raise ValueError(f'{target_path}: unsupported binding operation')
        names = [text(binding.get(key), 'binding ' + key) for key in keys]
        if any(name not in by_name for name in names):
            raise ValueError(f'{target_path}: unknown parameter in binding')
        operands = [by_name[name] for name in names]
        if any(operand.get('input_pointer') for operand in operands):
            raise ValueError('a parameter applied by scale_up cannot also use a legacy input_pointer')
        if operation == 'quantity':
            operand, = operands
            value = scaled_product(operand['value'], quantity_factor(operand['unit'], unit), target_path)
        else:
            density, volume = operands
            if not target_path.endswith('/power') or density['unit'] not in DENSITY_UNITS:
                raise ValueError('power density must use W/L or kW/m3 and target a cycle power quantity')
            if density['value'] < 0 or volume['value'] <= 0:
                raise ValueError('power density must be nonnegative and working volume positive')
            litres = scaled_product(volume['value'], unit_factor(volume['unit'], 'L'), target_path)
            # A kW per cubic metre equals one W per litre.
            watts = scaled_product(density['value'], litres, target_path)
            value = scaled_product(watts, quantity_factor('W', unit), target_path)
        if value < 0:
            raise ValueError(f'{target_path}: bound quantity must be nonnegative')
        if any(operand['evidence_class'] == 'scenario' for operand in operands):
            evidence = 'scenario'
        else:
            evidence = 'measured' if operation == 'quantity' else 'calculated'
        before = dict(target)
        for operand in operands:
            operand['bound_to_input'] = True
            operand['binding_targets'].append(target_path)
        sources = [rationale, *(operand['source'] for operand in operands)]
        target.update(value=value, source=' | '.join(sources), evidence_class=evidence)
        traces.append({'target': target_path, 'operation': operation, 'source': rationale,
                       'parameters': [operand['name'] for operand in operands],
                       'before': before, 'after': dict(target)})
    return effective, {'stage': stage, 'reactor': reactor, 'source': source, 'bindings': traces}


def prepare_recalculation(report, models, lifetime_spec, binding):
    stops = lifetime_spec.get('stops')
    if not isinstance(stops, list) or len(stops) != 1:
        raise ValueError('engineering live recalculation requires one fixed stopping point')
    if len(models) != len(report['scenarios']) + 1:
        raise ValueError('engineering report candidates and models differ')
    rows = []
    metadata = [{'id': 'baseline', 'input_sha256': report['baseline']['sha256'],
                 'functional_unit_and_boundary_match': True, 'electricity_grid_changed': False},
                *report['scenarios']]
    for index, (case, model) in enumerate(zip(metadata, models)):
        role = 'baseline' if index == 0 else 'scenario'
        if not case['functional_unit_and_boundary_match'] or case['electricity_grid_changed']:
            result = {'status': 'unavailable', 'stage': 'comparability',
                      'reason': 'functional unit, boundary or electricity dataset differs from the fixed reference'}
        elif len(model['cycles']) != stops[0]['cycles']:
            result = {'status': 'unavailable', 'stage': 'comparability',
                      'reason': 'the fixed stopping point must cover the complete supplied foreground'}
        elif (model['final_recovered_destination'] != stops[0]['terminal']['destination']
              or (model.get('final_recovered_fate') is not None and
                  model['final_recovered_fate']['route'] != stops[0]['terminal']['route'])):
            result = {'status': 'unavailable', 'stage': 'comparability',
                      'reason': 'foreground terminal fate differs from the fixed live calculation'}
        else:
            try:
                result, = build_cases(lifetime_spec, model, binding)
            except (ValueError, KeyError, TypeError, AttributeError, OverflowError) as exc:
                result = {'status': 'unavailable', 'stage': 'foreground', 'reason': str(exc)}
        result.update(role=role, id=case['id'], effective_input_sha256=case['input_sha256'])
        rows.append(result)
    return rows


def recalculate(client, rows, binding, context, wait_seconds):
    calculate_cases(client, rows, binding, context, wait_seconds)
    baseline, *scenarios = rows
    if baseline['status'] == 'calculated':
        reference = {row['category_id']: row['amount'] for row in baseline['impacts']}
        for case in scenarios:
            if case['status'] == 'calculated':
                case['impact_differences'] = [
                    {**row, 'baseline': reference[row['category_id']],
                     'delta': num(row['amount'] - reference[row['category_id']], 'absolute impact difference')}
                    for row in case['impacts']
                ]
    return {'context': {**context, **{key: binding[key] for key in
                                      (*UUID_FIELDS, 'functional_unit', 'categories', 'service')}, 'amount': 1},
            'baseline': baseline, 'scenarios': scenarios, 'ranking_permitted': False,
            'background_uncertainty_represented': False}
