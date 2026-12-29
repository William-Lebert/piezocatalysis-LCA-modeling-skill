"""Independent known answers for the public A13 examples, not a general process model."""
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
         'criterion_mg_per_l': 'mg/L', 'observation_window_min': 'min', 'functional_unit': 'm3'}
NATIVE_OK = 'operating_difference_evaluated'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(raw):
    return sha256(raw).hexdigest()


def document(raw):
    def unique(pairs):
        fields = dict(pairs)
        require(len(fields) == len(pairs), 'duplicate key')
        return fields

    def number(text):
        value = float(text)
        require(math.isfinite(value), 'non-finite number')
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


def verified_batch(manifest, batch, verification):
    """Pin the on-disk evidence to the independently selected input and verify-batch response."""
    raw = manifest.read_bytes()
    require((batch / 'batch-input.json').read_bytes() == raw, 'manifest copy')
    summary_bytes = (batch / 'summary.json').read_bytes()
    summary = document(summary_bytes)
    cases = document(raw)['cases']
    require(verification['status'] == 'complete' and summary['lcia_status'] == 'NOT_RUN', 'incomplete')
    for record in (verification, summary):
        same(record['failure_count'], 0, 'failed cases')
        same(record['manifest_sha256'], digest(raw), 'manifest digest')
    same(verification['summary'], summary, 'verification evidence')
    same(verification['case_count'], len(cases), 'case count')
    for requested, observed in zip(cases, summary['cases'], strict=True):
        name = requested['id']
        require(observed['status'] == 'pass' and observed['id'] == name, 'case identity')
        data = (manifest.parent / requested['input']).read_bytes()
        require(digest(data) == requested['sha256'] == observed['input_sha256'], 'case digest')
        require((batch / name / 'input' / requested['input']).read_bytes() == data, 'input copy')
    return summary_bytes


def check_binding(report, summary, summary_bytes, spec_bytes):
    spec = document(spec_bytes)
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
    for key, unit in UNITS.items():
        same(checks[key]['unit'], unit, key)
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


def check_domain(screen, energy, water):
    roots = screen['break_even']
    intensity = F(6, 5)
    close(roots['pc_intensity_kwh_per_m3'], intensity, 'PC intensity')
    close(roots['at_baseline_water'][ENERGY], intensity * water, 'tie electricity')
    close(roots['at_baseline_electricity'][WATER], energy / intensity, 'tie water')
    if screen['domain'] is None:
        require(screen['status'] == 'not_requested' and screen['reason'] == 'no_domain', 'domain')
        return
    require(screen['status'] == 'evaluated' and screen['reason'] is None, 'domain status')
    rectangle = screen['kind'] == 'rectangle'
    # The two discrete points are inseparable. Never cross their coordinates.
    same(screen['baseline_in_domain'], rectangle, 'baseline location')
    same(roots['at_baseline_electricity']['in_domain'], rectangle, 'tie water location')
    same(roots['at_baseline_water']['in_domain'], False, 'tie electricity location')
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
        close(screen[key], value, key)
        same(screen[label], extreme(screen['points'], key=lambda p: p[DELTA]), label)
    for key in ('break_even_reachable', 'both_signs_reachable', 'continuous_reversal'):
        same(screen[key], rectangle, key)
    if rectangle:
        witness = screen['break_even_witness']
        require(0.98 <= witness[ENERGY] <= 1.02 and 0.78 <= witness[WATER] <= 0.86 and
                witness['direction'] == 'numerical_tie', 'tie outside domain')
        close(witness[DELTA], 0, 'tie')
        close(witness[ENERGY] / witness[WATER], intensity, 'tie witness')
    else:
        require(screen['break_even_witness'] is None, 'discrete tie')


def check_screen(raw, summary_bytes, spec_bytes, *, status='evaluated', energy=F(1), water=F(4, 5)):
    """Consume only the known examples. The expected status and totals come from the test, not stdout."""
    report, summary = document(raw), document(summary_bytes)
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
        require(pair['status'] == status or (status == 'not_evaluated' and pair['status'] == NATIVE_OK
                and any(i['status'] == 'required_scope_unverified' for i in report['issues'])), 'restriction')
        require(screen['status'] == 'not_evaluated' and screen['reason'] == 'service_not_eligible'
                and screen['break_even'] is None, 'diagnostic domain')
        for key in (DELTA, 'native_' + DELTA, 'direction'):
            same(base[key], None, 'diagnostic comparison')
        for item in report['recommendations']:
            require(item['before'] is None and item['after'] is None, 'diagnostic recommendation')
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
        for item, (priority, key, low, high) in zip(report['recommendations'], answers, strict=True):
            same([item['priority'], item['field'], item['unit']], [priority, key, UNITS[key]], key)
            require(item['evidence_ref'] and item['limitations'], 'recommendation evidence')
            for field, value in [(LOW, low), (HIGH, high)]:
                close(item['before'][field], screen[field], 'original interval')
                close(item['after'][field], value, 'conditional interval')
    else:
        require(report['recommendation_status'] == 'NOT_EVALUATED' and
                report['recommendations'] == [], 'unsupported recommendation')
    return report
