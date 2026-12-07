"""Check paired treated-water contexts and report operating electricity differences."""

from audit_and_scale_inventory import finite, number
from cycle_service_review import present
from treated_water_accounting import index_records
from treated_water_foreground import concentration

EVIDENCE_SCOPES = ('synthetic', 'scenario', 'observed', 'fitted')
ASSUMPTION_EVIDENCE = ('proxy', 'scenario')
OBSERVED_SAMPLE_EVIDENCE = ('measured', 'reported')


def validate_pairs(pairs, case_ids):
    for pair in index_records(pairs, 'id').values():
        if set(pair) != {'id', 'pc', 'ppc'}:
            raise ValueError(f"{pair['id']}: expected pc and ppc case IDs, or null for a missing route")
        pc, ppc = pair['pc'], pair['ppc']
        for case in (pc, ppc):
            if case is not None and (not isinstance(case, str) or case not in case_ids):
                raise ValueError(f"{pair['id']}: pair refers to an undeclared case")
        if pc is not None and pc == ppc:
            raise ValueError(f"{pair['id']}: a pair requires distinct case IDs")


def summarize_route(report):
    service = report['service']
    context = {
        key: service.get(key) for key in ('kind', 'pollutant', 'concentration_mass_basis', 'water_matrix',
                                         'terminal_sample_location', 'decision_rule', 'influent_conditions',
                                         'confirmation_rule', 'evidence_scope')
    }
    context.update({key: report[key] for key in ('boundary', 'preparation_batch_id', 'influent_stock_id')})
    context['criterion_mg_per_l'] = str(concentration(service['criterion'], 'value', 'service.criterion'))
    window = service.get('observation_window_min')
    if window is not None:
        if isinstance(window, bool) or not isinstance(window, (int, float)):
            raise ValueError('service.observation_window_min must be a positive number')
        window = number(window, 'service.observation_window_min', positive=True)
    context['observation_window_min'] = window
    scope = context['evidence_scope']
    if scope is not None and scope not in EVIDENCE_SCOPES:
        raise ValueError('unsupported service.evidence_scope')

    water_batches = []
    evidence_issues = []
    for batch in report['water_batches']:
        attempts = batch['attempts']
        terminal = batch['terminal']
        elapsed = evidence = None
        if terminal['qualifying_water_m3']:
            elapsed = terminal['sample']['time_min'] - attempts[0]['start_min']
            evidence = terminal['sample']['observation']['evidence_class']
        if scope == 'observed' and terminal['qualifying_water_m3'] is not None:
            delivery_class = terminal['net_delivery']['evidence_class']
            if delivery_class in ASSUMPTION_EVIDENCE:
                evidence_issues.append({'status': 'observed_delivery_evidence_unverified',
                                        'water_batch_id': batch['water_batch_id'], 'evidence_class': delivery_class})
            if terminal['reason'] == 'terminal_criterion_not_met':
                sample_class = terminal['sample']['observation']['evidence_class']
                if sample_class not in OBSERVED_SAMPLE_EVIDENCE:
                    evidence_issues.append({'status': 'terminal_observation_unverified',
                                            'water_batch_id': batch['water_batch_id'], 'evidence_class': sample_class})
        water_batches.append({
            'water_batch_id': batch['water_batch_id'],
            'qualifying_water_m3': terminal['qualifying_water_m3'], 'terminal_reason': terminal['reason'],
            'qualified_sample_elapsed_min': elapsed, 'qualified_sample_evidence_class': evidence,
            'actual_stops_min': [attempt['stop_min'] for attempt in attempts],
        })
    if scope == 'observed':
        for flow in report['functional_unit_flows']:
            if (flow['stage'] != 'treatment' or flow['kind'] != 'energy'
                    or not flow['included'] or flow['campaign_value'] is None):
                continue
            sources = flow['derivation'] or {'quantity': flow}
            for field, source in sources.items():
                if source['evidence_class'] in ASSUMPTION_EVIDENCE:
                    evidence_issues.append({'status': 'observed_meter_evidence_unverified',
                                            'activity_id': flow['activity_id'], 'input': field,
                                            'evidence_class': source['evidence_class']})
    return {
        'run_id': report['run_id'], 'mode': report['mode'], 'functional_unit': report['functional_unit'],
        'context': context, 'water_batches': water_batches,
        'qualifying_water_m3': report['qualifying_water_m3'],
        'normalization_unavailable_reason': report['normalization_unavailable_reason'],
        'operating_metering_status': report.get('operating_metering', {}).get('status', 'not_declared'),
        'operating_electricity_kwh': report['recorded_operating_electricity_kwh'],
        'operating_electricity_kwh_per_m3': report['recorded_operating_electricity_kwh_per_m3'],
        'preparation_electricity_kwh_per_m3': report.get('preparation', {}).get('electricity_kwh_per_m3'),
        **({'observed_evidence_issues': evidence_issues} if evidence_issues else {}),
    }


def compare_pair(pair, results):
    pc, ppc = (results.get(pair[mode]) for mode in ('pc', 'ppc'))
    report = {
        **pair, 'status': 'not_evaluated', 'issues': [], 'evidence_scope': None,
        'ppc_minus_pc_kwh_per_m3': None, 'measured_savings_claim_permitted': False,
        'environmental_ranking_permitted': False,
    }
    issues = report['issues']
    for mode, result in (('pc', pc), ('ppc', ppc)):
        if result is None:
            reason = 'missing_pair_member' if pair[mode] is None else 'case_failed_or_unavailable'
            issues.append({'field': mode, 'status': reason})
    if issues:
        return report

    if pc['functional_unit'] != ppc['functional_unit']:
        issues.append({'field': 'functional_unit', 'status': 'mismatch',
                       'pc': pc['functional_unit'], 'ppc': ppc['functional_unit']})
    if (pc['mode'], ppc['mode']) != ('PC', 'PPC'):
        issues.append({'field': 'mode', 'status': 'expected_pc_and_ppc'})
    if pc['run_id'] == ppc['run_id']:
        issues.append({'field': 'run_id', 'status': 'pair_requires_distinct_runs'})
    for field, left in pc['context'].items():
        right = ppc['context'][field]
        if left is None or right is None or (
                field in ('influent_conditions', 'confirmation_rule')
                and not all(present(value) for value in (left, right))):
            issues.append({'field': field, 'status': 'missing_or_unverified', 'pc': left, 'ppc': right})
        elif left != right:
            issues.append({'field': field, 'status': 'mismatch', 'pc': left, 'ppc': right})
    if issues:
        report['status'] = 'not_comparable'
        return report

    report['evidence_scope'] = pc['context']['evidence_scope']
    if report['evidence_scope'] == 'fitted':
        issues.append({'field': 'evidence_scope', 'status': 'fitted_endpoint_only'})
    for mode, result in (('pc', pc), ('ppc', ppc)):
        water = result['qualifying_water_m3']
        if water is None or water <= 0:
            issues.append({'field': mode, 'status': result['normalization_unavailable_reason']})
        window = result['context']['observation_window_min']
        for batch in result['water_batches']:
            elapsed = batch['qualified_sample_elapsed_min']
            if elapsed is not None and elapsed > window:
                issues.append({'field': mode, 'status': 'qualification_outside_observation_window',
                               'water_batch_id': batch['water_batch_id']})
            if (elapsed is not None and report['evidence_scope'] == 'observed'
                    and batch['qualified_sample_evidence_class'] not in OBSERVED_SAMPLE_EVIDENCE):
                issues.append({'field': mode, 'status': 'terminal_observation_unverified',
                               'water_batch_id': batch['water_batch_id']})
        if (result['operating_metering_status'] != 'complete'
                or result['operating_electricity_kwh_per_m3'] is None):
            issues.append({'field': mode, 'status': 'operating_electricity_incomplete'})
        issues.extend({'field': mode, **issue} for issue in result.get('observed_evidence_issues', []))
    if not issues:
        report['status'] = 'operating_difference_evaluated'
        report['ppc_minus_pc_kwh_per_m3'] = finite(
            ppc['operating_electricity_kwh_per_m3'] - pc['operating_electricity_kwh_per_m3'],
            'paired operating electricity difference')
    return report


def summarize_pairs(pairs, successful):
    routes = {case['id']: result['route'] for case, result in successful}
    compared = [compare_pair(pair, routes) for pair in pairs]
    paired_ids = {pair[side] for pair in pairs for side in ('pc', 'ppc')}
    return {
        'pairs': compared,
        'unpaired_case_ids': [case_id for case_id in routes if case_id not in paired_ids],
        'scope': 'Declared operating electricity per cubic metre of qualifying delivery. Scientific '
                 'approval, measured savings claims and environmental rankings require separate evidence.',
    }
