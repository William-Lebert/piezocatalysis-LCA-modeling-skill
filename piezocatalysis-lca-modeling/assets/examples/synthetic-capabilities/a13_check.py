"""Independent known answers for the public A13 examples, not a general process model."""
from decimal import Decimal, InvalidOperation
from fractions import Fraction as F
from hashlib import sha256
import json
import math


ENERGY = 'operating_electricity_kwh'
WATER = 'qualifying_water_m3'
INTENSITY = ENERGY + '_per_m3'
PREPARATION = 'preparation_electricity_kwh_per_m3'
DELTA = 'ppc_minus_pc_kwh_per_m3'
LOW, HIGH = 'delta_min_kwh_per_m3', 'delta_max_kwh_per_m3'
UNITS = {ENERGY: 'kWh', WATER: 'm3', INTENSITY: 'kWh/m3', PREPARATION: 'kWh/m3',
         'criterion_mg_per_l': 'mg/L', 'observation_window_min': 'min', 'functional_unit': 'm3',
         'criterion': 'as_reported', 'water_batches': 'min, m3', 'metering': 'kWh'}
CHECK_PATHS = {'input_sha256': 'cases[].input_sha256', 'water_batches': 'route.water_batches[]',
               'criterion': 'foreground-report.json#service.criterion',
               'metering': 'foreground-report.json#water_batches[].attempts[].metering'}
NATIVE_OK = 'operating_difference_evaluated'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(raw):
    return sha256(raw).hexdigest()


def document(raw, *, roundtrip=False):
    def unique(pairs):
        fields = dict(pairs)
        require(len(fields) == len(pairs), 'duplicate key')
        return fields

    def number(text):
        value = float(text)
        require(math.isfinite(value), 'non-finite number')
        if roundtrip:
            # Only the pinned A13 specs and their JSON reports use this display convention.
            try:
                require(Decimal(text) == Decimal(str(value)), 'lost A13 decimal precision')
            except InvalidOperation:
                raise ValueError('invalid A13 decimal exponent') from None
        return value

    value = json.loads(raw.decode('utf-8'), object_pairs_hook=unique, parse_float=number,
                       parse_constant=number)
    require(isinstance(value, dict), 'expected JSON object')
    return value


def same(actual, expected, field):
    # In particular False cannot stand in for 0, even in a nested record.
    require(json.dumps(actual, sort_keys=True, allow_nan=False) ==
            json.dumps(expected, sort_keys=True, allow_nan=False), field)


def close(actual, expected, field):
    require(type(actual) in (float, int) and
            math.isclose(actual, expected, abs_tol=1e-12, rel_tol=1e-9), field)


def direction(value):
    if abs(value) <= 1e-12:
        return 'numerical_tie'
    return 'ppc_higher' if value > 0 else 'ppc_lower'


def check_manifest(raw, response, rows):
    """Bind the preflight or verified case list to the selected manifest, in order."""
    cases = document(raw)['cases']
    same(response['manifest_sha256'], digest(raw), 'manifest digest')
    same(response['failure_count'], 0, 'failed cases')
    same(response['case_count'], len(cases), 'case count')
    require(isinstance(rows, list) and len(rows) == len(cases), 'case list length')
    for requested, observed in zip(cases, rows):
        require(observed['status'] == 'pass' and observed['id'] == requested['id'], 'case identity')
        require(observed['input_sha256'] == requested['sha256'], 'case digest')
    return cases


def verified_batch(manifest, batch, verification):
    """Pin the on-disk evidence to the independently selected input and verify-batch response."""
    raw = manifest.read_bytes()
    require((batch / 'batch-input.json').read_bytes() == raw, 'manifest copy')
    summary_bytes = (batch / 'summary.json').read_bytes()
    summary = document(summary_bytes)
    require(verification['status'] == 'complete' and summary['lcia_status'] == 'NOT_RUN', 'incomplete')
    cases = check_manifest(raw, verification, summary['cases'])
    same(summary['failure_count'], 0, 'failed cases')
    same(summary['manifest_sha256'], verification['manifest_sha256'], 'manifest digest')
    same(verification['summary'], summary, 'verification evidence')
    for requested in cases:
        name = requested['id']
        data = (manifest.parent / requested['input']).read_bytes()
        require(digest(data) == requested['sha256'], 'case digest')
        require((batch / name / 'input' / requested['input']).read_bytes() == data, 'input copy')
    return summary_bytes


def check_binding(report, summary, summary_bytes, spec_bytes):
    spec = document(spec_bytes, roundtrip=True)
    require(spec['schema_version'] == 'piezolca.pair-screen-spec/1' and
            spec['manifest_sha256'] == summary['manifest_sha256'], 'spec binding')
    require(summary['schema_version'] == 'piezolca.foreground-batch-result/2' and
            summary['lcia_status'] == 'NOT_RUN', 'expected a /2 foreground batch')
    same(summary['failure_count'], 0, 'partial batch')
    pair, = summary['comparability']['pairs']
    require(spec['pair_id'] == pair['id'] == 'pair-1', 'pair')
    source = {key: summary[key] for key in ('schema_version', 'manifest_sha256', 'failure_count')}
    source.update(pair_id=pair['id'], summary_sha256=digest(summary_bytes), spec_sha256=digest(spec_bytes))
    for side, case in zip(('pc', 'ppc'), summary['cases'], strict=True):
        route = case['route']
        name = side.upper()
        require(pair[side] == case['id'] == route['mode'] == name and
                route['run_id'] == f'SYN-{name}-01' and case['status'] == 'pass' and
                case['delivery_status'] == 'review_required', 'A13 case')
        source[side] = dict(id=name, run_id=route['run_id'], input_sha256=case['input_sha256'],
                            foreground_report=f'{name}/foreground-report.json')
    same(report['source'], source, 'screen source')
    same(report['screen']['domain'], spec.get('domain'), 'requested domain')
    same(report['native_status'], pair['status'], 'native status')
    for key in ('measured_savings_claim_permitted', 'environmental_ranking_permitted'):
        same(pair[key], False, key)
    return pair


def check_quantities(report, cases):
    checks = report['checks']
    context_keys = cases[0]['route']['context']
    for key, row in checks.items():
        prefix = 'route.context.' if key in context_keys else 'route.'
        require(row['path'] == CHECK_PATHS.get(key, prefix + key), f'{key} source path')
        require(row['unit'] == UNITS.get(key), f'{key} unit')
    for side, case in zip(('pc', 'ppc'), cases, strict=True):
        route = case['route']
        context = route['context']
        values = {k: route[k] for k in (ENERGY, WATER, INTENSITY, PREPARATION, 'mode')}
        same(report['baseline'][side], dict(values, evidence_scope=context['evidence_scope']), side)
        for k in ('run_id', 'functional_unit', 'water_batches', 'operating_metering_status'):
            values[k] = route[k]
        for k, value in dict(values, **context, input_sha256=case['input_sha256']).items():
            same(checks[k][side], value, k)
        same(values['functional_unit'], {'kind': 'treated_water_to_threshold', 'value': 1, 'unit': 'm3'},
             'functional unit')
        require(context['evidence_scope'] == 'synthetic' and values[PREPARATION] is None, 'scope')


def check_foreground(report, batch):
    """Only follow the two fixed paths after check_binding has verified them."""
    for side in ('pc', 'ppc'):
        original = document((batch / report['source'][side]['foreground_report']).read_bytes())
        same(report['checks']['criterion'][side], original['service']['criterion'], 'criterion evidence')
        attempts = [dict(water_batch_id=water['water_batch_id'], attempt_id=attempt['attempt_id'],
                         metering=attempt.get('metering'))
                    for water in original['water_batches'] for attempt in water['attempts']]
        same(report['checks']['metering'][side], attempts, 'metering evidence')


def diagnostic_targets(issues, checks):
    """Bind A13 advice to verified gaps without trusting the order or labels in the advice."""
    for index, issue in enumerate(issues):
        side, reason = issue['field'], issue['status']
        refs = ['#/source', f'#/issues/{index}']
        if side not in ('pc', 'ppc'):
            key = side if side in ('boundary', 'preparation_batch_id', 'influent_stock_id') else 'service'
            inputs = [f'{route}/delivery/artifacts/foreground.json#/{key}' for route in ('PC', 'PPC')]
            yield 'pair', side, reason, [*refs, f'#/checks/{side}', *inputs]
            continue

        source = f'{side.upper()}/delivery/artifacts/foreground.json#/'
        if reason in ('qualifying_water_unknown', 'zero_qualifying_water'):
            for pos, batch in enumerate(checks['water_batches'][side]):
                # A confirmed zero cannot account for an unknown route total.
                if batch[WATER] != checks[WATER][side]:
                    continue
                cause = batch['terminal_reason']
                sample_gap = cause in ('terminal_quality_undetermined', 'terminal_criterion_not_met')
                field = 'terminal_sample' if sample_gap else WATER
                path = f'#/checks/water_batches/{side}/{pos}/terminal_reason'
                yield side, field, cause, [*refs, path, source + 'terminal_deliveries']
        elif reason in ('operating_electricity_incomplete', 'required_scope_unverified'):
            # A missing denominator can block intensity despite a complete electricity record.
            if (reason == 'operating_electricity_incomplete' and checks[ENERGY][side] is not None
                    and checks['operating_metering_status'][side] == 'complete'):
                continue
            yield side, ENERGY, reason, [*refs, f'#/checks/metering/{side}', source + 'water_batches']
        else:
            require(reason == 'qualification_outside_observation_window', 'unexpected A13 diagnostic')
            yield side, 'terminal_sample', reason, [*refs, f'#/checks/water_batches/{side}',
                                                    '#/checks/observation_window_min', source + 'terminal_deliveries']


def check_diagnostics(report, pair):
    # Keep native issues in order. A13 can additionally flag a meter declared
    # complete for only part of the required treatment and separation scope.
    expected = list(pair['issues'])
    for side in ('pc', 'ppc'):
        for attempt in report['checks']['metering'][side]:
            meter = attempt['metering']
            if meter is None or meter['status'] != 'complete':
                continue
            missing = sorted({'treatment', 'separation'}.difference(meter['required_devices']))
            if missing:
                expected.append(dict(field=side, status='required_scope_unverified', missing=missing,
                                     water_batch_id=attempt['water_batch_id'], attempt_id=attempt['attempt_id']))
    same(report['issues'], expected, 'diagnostic issues')
    status = 'not_evaluated' if pair['status'] == NATIVE_OK else pair['status']
    require(expected and report['status'] == status, 'restriction')
    items = report['recommendations']
    targets = list(diagnostic_targets(expected, report['checks']))
    require(isinstance(items, list) and len(items) == len(targets), 'diagnostic recommendation count')
    keys = ('priority', 'side', 'field', 'reason', 'evidence_ref', 'before', 'after')
    for pos, (item, target) in enumerate(zip(items, targets)):
        label = f'diagnostic recommendation {pos}'
        require(isinstance(item, dict) and all(key in item for key in keys), label)
        same([item[key] for key in keys], [1, *target, None, None], label)


def check_domain(screen, energy, water):
    roots = screen['break_even']
    intensity = F(6, 5)
    at_water, at_energy = roots['at_baseline_water'], roots['at_baseline_electricity']
    same(roots['equation'], 'E = I * V', 'equation')
    same(at_energy['solution'], 'unique', 'solution')
    # Compare the once-rounded analytic answers. Direction tolerance cannot certify a root.
    same(roots['pc_intensity_kwh_per_m3'], float(intensity), 'PC intensity')
    same(at_water[ENERGY], float(intensity * water), 'tie electricity')
    same(at_energy[WATER], float(energy / intensity), 'tie water')
    rectangle = screen['kind'] == 'rectangle'
    requested = screen['domain'] is not None
    same(at_energy['in_domain'], rectangle if requested else None, 'tie water location')
    same(at_water['in_domain'], False if requested else None, 'tie electricity location')
    if not requested:
        require(screen['status'] == 'not_requested' and screen['reason'] == 'no_domain', 'domain')
        return
    require(screen['status'] == 'evaluated' and screen['reason'] is None, 'domain status')
    # The two discrete points are inseparable. Never cross their coordinates.
    same(screen['baseline_in_domain'], rectangle, 'baseline location')
    if rectangle:
        same(screen['domain'][ENERGY], [0.98, 1.02], 'electricity bounds')
        same(screen['domain'][WATER], [0.78, 0.86], 'water bounds')
        same(screen['domain']['all_combinations_allowed'], True, 'independent bounds')
        expected = [(0.98, 0.78, F(11, 195)), (0.98, 0.86, F(-13, 215)),
                    (1.02, 0.78, F(7, 65)), (1.02, 0.86, F(-3, 215))]
    else:
        require(screen['kind'] == 'paired_points', 'unknown domain')
        same([{key: p[key] for key in ('id', ENERGY, WATER)} for p in screen['points']],
             screen['domain']['points'], 'paired points')
        expected = [(0.98, 0.78, F(11, 195)), (1.02, 0.84, F(1, 70))]
    for point, (e, v, delta) in zip(screen['points'], expected, strict=True):
        same([point[ENERGY], point[WATER]], [e, v], 'point coordinates')
        close(point[DELTA], delta, 'point delta')
        same(point['direction'], direction(delta), 'point direction')
    for key, extreme, label in [(LOW, min, 'minimum'), (HIGH, max, 'maximum')]:
        value = extreme(p[2] for p in expected)
        same(screen[key], float(value), key)
        same(screen[label][DELTA], screen[key], label)
        same(screen[label], extreme(screen['points'], key=lambda p: p[DELTA]), label)
    for key in ('break_even_reachable', 'both_signs_reachable', 'continuous_reversal'):
        same(screen[key], rectangle, key)
    if rectangle:
        witness = screen['break_even_witness']
        e, v = witness[ENERGY], witness[WATER]
        require(type(e) in (int, float) and type(v) in (int, float) and
                0.98 <= e <= 1.02 and 0.78 <= v <= 0.86 and
                witness['direction'] == 'numerical_tie', 'tie outside domain')
        require(type(witness[DELTA]) in (int, float) and witness[DELTA] == 0, 'tie delta')
        # One coordinate is given, the other is the rounded solution of E = I * V.
        require(v == float(F(str(e)) / intensity) or e == float(F(str(v)) * intensity), 'tie witness')
    else:
        require(screen['break_even_witness'] is None, 'discrete tie')


def check_screen(raw, summary_bytes, spec_bytes, *, status='evaluated', energy=F(1), water=F(4, 5)):
    """Consume only the known examples. The expected status and totals come from the test, not stdout."""
    report, summary = document(raw, roundtrip=True), document(summary_bytes)
    same(report['schema_version'], 'piezolca.pair-screen-result/1', 'result version')
    same(report['producer'], {'operation': 'screen-pair', 'software_version': '2.8.0'}, 'producer')
    pair = check_binding(report, summary, summary_bytes, spec_bytes)
    require(status in ('evaluated', 'not_comparable', 'not_evaluated') and
            report['status'] == status, 'screen status')
    ok = status == 'evaluated'
    same(report['claims'], dict(operating_difference_permitted=ok, evidence_scope=pair['evidence_scope'],
                               measured_savings_claim_permitted=False, environmental_ranking_permitted=False,
                               lcia_status='NOT_RUN'), 'claim upgrade')
    same(report['background']['ranking_permitted_by_context_check'], False, 'background')
    base, screen = report['baseline'], report['screen']
    check_quantities(report, summary['cases'])
    same(screen['kind'], (screen['domain'] or {}).get('kind'), 'domain kind')
    same(screen['direction_tolerance_kwh_per_m3'], 1e-12, 'tolerance')
    if not ok or screen['domain'] is None:
        same(screen['points'], [], 'unexpected points')
        for key in (LOW, HIGH, 'minimum', 'maximum', 'baseline_in_domain', 'break_even_witness',
                    'break_even_reachable', 'both_signs_reachable', 'continuous_reversal'):
            same(screen[key], None, key)
    if not ok:
        require(report['issues'] and report['recommendations'] and
                report['recommendation_status'] == 'QUALIFICATION_REQUIRED', 'missing diagnostic')
        check_diagnostics(report, pair)
        require(screen['status'] == 'not_evaluated' and screen['reason'] == 'service_not_eligible'
                and screen['break_even'] is None, 'diagnostic domain')
        for key in (DELTA, 'native_' + DELTA, 'direction'):
            same(base[key], None, 'diagnostic comparison')
        return report
    require(pair['status'] == NATIVE_OK and pair['evidence_scope'] == 'synthetic' and
            pair['issues'] == report['issues'] == [], 'ineligible')
    for key, check in report['checks'].items():
        require(check['status'] in ('verified', 'match', 'recorded', 'reconciled') or
                (key == PREPARATION and check['status'] == 'not_evaluated'), 'conflicting check')
    same(report['checks']['metering']['status'], 'recorded', 'metering evidence')
    for side, e, v in [('pc', F(6, 5), F(1)), ('ppc', energy, water)]:
        for key, value in ((ENERGY, e), (WATER, v), (INTENSITY, e / v)):
            close(base[side][key], value, key)
    delta = energy / water - F(6, 5)
    same(base['native_' + DELTA], pair[DELTA], 'native delta')
    close(pair[DELTA], delta, 'native delta')
    close(base[DELTA], delta, 'baseline delta')
    same(base['direction'], direction(delta), 'baseline direction')
    check_domain(screen, energy, water)
    if screen['kind'] == 'rectangle':
        same(report['recommendation_status'], 'CONDITIONAL', 'recommendation status')
        answers = [(2, WATER, F(1, 40), F(3, 40)), (3, ENERGY, F(-8, 215), F(16, 195))]
        refs = {'#/source', '#/screen/domain', '#/screen/domain/source',
                '#/screen/direction_tolerance_kwh_per_m3', '#/screen/break_even/pc_intensity_kwh_per_m3',
                f'#/baseline/pc/{ENERGY}', f'#/baseline/pc/{WATER}'}
        refs.update(f"{case['id']}/delivery/artifacts/foreground.json#/{section}"
                    for case in summary['cases'] for section in ('water_batches', 'terminal_deliveries'))
        for item, (priority, key, low, high) in zip(report['recommendations'], answers, strict=True):
            same([item['priority'], item['field'], item['unit']], [priority, key, UNITS[key]], key)
            same([item['side'], item['fixed_value']], ['ppc', base['ppc'][key]], 'fixed coordinate')
            resolves = key == WATER
            same(item['reason'], 'resolves_direction' if resolves else 'narrows_interval', 'reason')
            links = item['evidence_ref']
            expected = refs | {f'#/baseline/ppc/{key}'}
            require(isinstance(links, list) and all(isinstance(link, str) for link in links)
                    and len(links) == len(expected) and set(links) == expected and item['limitations'],
                    'recommendation evidence')
            for interval, bounds, both, sign, label in [
                    (item['before'], (screen[LOW], screen[HIGH]), True, 'unresolved', 'original interval'),
                    (item['after'], (float(low), float(high)), not resolves,
                     'ppc_higher' if resolves else 'unresolved', 'conditional interval')]:
                same([interval[LOW], interval[HIGH], interval['both_signs_reachable'], interval['direction']],
                     [*bounds, both, sign], label)
    else:
        require(report['recommendation_status'] == 'NOT_EVALUATED' and
                report['recommendations'] == [], 'unsupported recommendation')
    return report
