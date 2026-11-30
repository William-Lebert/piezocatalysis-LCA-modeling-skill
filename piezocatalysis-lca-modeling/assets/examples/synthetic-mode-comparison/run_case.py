#!/usr/bin/env python3
"""Reproduce the fictional PZC, PC and PPC foreground comparison."""
import argparse
import copy
import json
from pathlib import Path
import sys

EXAMPLE = Path(__file__).resolve().parent
sys.path.insert(0, str(EXAMPLE.parents[2] / 'scripts'))

from evidence_chain import read_json
from experimental_foreground import build
from scenario_comparability import assess


def compare(path):
    scenarios, scenario_hash = read_json(path)
    baseline, baseline_hash = read_json(EXAMPLE.parent / 'synthetic-foreground/case-a.json')
    cases = scenarios['cases']
    context = scenarios['shared_context']
    declarations = [{**context, **case.get('context', {}), 'id': case['id']} for case in cases]
    gate = assess({'cases': declarations})
    target = baseline['treatment_target']
    functional_unit = f"{target['value']} {target['unit']} apparent aqueous removal"
    report = {
        'scope': f'fictional foreground comparison for {functional_unit}',
        'input_sha256': {'scenarios': scenario_hash, 'base_foreground': baseline_hash},
        'context_check': gate,
        'lcia': 'NOT_RUN',
        'independent_reproduction': 'NOT_EVALUATED',
        'cases': {},
    }
    if not gate['ranking_permitted_by_context_check']:
        return report, 2

    planned = declarations[0]
    if planned['functional_unit'] != functional_unit or planned['functional_unit_type'] != 'treatment_service':
        raise ValueError(f'this example requires the foreground functional unit {functional_unit}')

    for case in cases:
        name = case['id']
        model = copy.deepcopy(baseline)
        model.update(system=name, boundary=planned['system_boundary'])
        source = f'fictional scenario table for {name}'
        model['treatment']['effluent'].update(value=case['effluent_mg_per_l'], source=source)
        device = next(flow for flow in model['flows'] if flow['activity_id'] == 'ultrasound')
        # A zero rating in the fixture explicitly disables that device.
        model['flows'].remove(device)
        for activity, label, power in (('ultrasound', 'ultrasound electricity', case['ultrasound_w']),
                                       ('light', 'lamp electricity', case['light_w'])):
            if power == 0 and type(power) in (int, float):
                continue
            model['flows'].append({
                **device, 'activity_id': activity, 'flow_name': label,
                'power': {**device['power'], 'value': power, 'source': source},
            })

        foreground = build(model)
        electricity = {}
        for flow in foreground['treatment']['flows']:
            if flow['unit'] == 'kWh' and flow['direction'] == 'input':
                electricity[flow['activity_id']] = flow['amount']
        total = None if any(value is None for value in electricity.values()) else sum(electricity.values())
        report['cases'][name] = {'foreground': foreground,
                                 'electricity_kwh_per_fu': {'by_activity': electricity, 'total': total}}
    return report, 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scenarios', type=Path, nargs='?', default=EXAMPLE / 'scenarios.json')
    args = parser.parse_args()
    try:
        result, code = compare(args.scenarios)
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
        return code
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
