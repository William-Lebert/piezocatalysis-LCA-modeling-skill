"""Validate parameter declarations linked to existing model quantities."""
from itertools import combinations
import math
import re

from audit_and_scale_inventory import scaled_product
from evidence_chain import conversion, finite, pointer
from validate_inventory import EVIDENCE


SCHEMA = 'piezolca.parameter-register/1'
KINDS = ('parameter_uncertainty', 'variability', 'structural_scenario',
         'database_uncertainty', 'measurement_error')
PROBABILISTIC = ('empirical', 'lognormal')
COVERAGE = ('system_boundary_complete', 'background_uncertainty_reviewed',
            'background_uncertainty_represented', 'impact_method_reviewed')
CENSORING = ('none', 'below_lod', 'below_loq', 'missing', 'unknown')
EPS = 1e-12
RATIOS = {'1': 1.0, 'fraction': 1.0, '%': 0.01}


def text(value, label):
    if not isinstance(value, str) or not value.strip() or 'replace-me' in value.lower():
        raise ValueError(f'{label}: nonempty source or declaration without placeholders required')
    return value.strip()


def evidence_text(value, label):
    value = text(value, label)
    if value.lower() in ('unknown', 'missing', 'none', 'n/a', 'tbd', '未知', '缺失', '待补'):
        raise ValueError(f'{label}: explicit source or basis required')
    return value


def unit_conversion(source, target):
    if source == target == 'uses':
        return 1.0
    if source in RATIOS and target in RATIOS:
        return RATIOS[source] / RATIOS[target]
    return conversion(source, target)


def number(value, label):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f'{label}: finite JSON number required')
    return finite(value, label)


def collection(data, key):
    value = data.get(key)
    if not isinstance(value, list):
        raise ValueError(f'{key}: array required')
    return value


def object_record(value, label):
    if not isinstance(value, dict):
        raise ValueError(f'{label}: object required')
    return value


def bounded(value, bounds, label, *, converted=False):
    low, high = bounds
    for violates, limit in ((low is not None and value < low, low),
                            (high is not None and value > high, high)):
        if violates and not (converted and math.isclose(value, limit, rel_tol=EPS)):
            raise ValueError(f'{label}: value outside support')
    return value


def support(parameter, label):
    raw = object_record(parameter.get('support'), f'{label}.support')
    if set(raw) != {'minimum', 'maximum'}:
        raise ValueError(f'{label}.support: specify minimum and maximum (null if unbounded)')
    low, high = (None if raw[k] is None else number(raw[k], f'{label}.support.{k}')
                 for k in ('minimum', 'maximum'))
    if low is not None and high is not None and low > high:
        raise ValueError(f'{label}: support minimum exceeds maximum')
    return low, high


def distribution(parameter, bounds, label):
    raw = object_record(parameter.get('distribution'), f'{label}.distribution')
    kind = raw.get('type')
    fields = {'fixed': {'value'}, 'scenario': set(), 'unknown': set(),
              'empirical': {'samples'}, 'lognormal': {'median', 'log_sd'}}
    if not isinstance(kind, str) or kind not in fields:
        raise ValueError(f'{label}: unsupported distribution type')
    extras = set(raw) - {'type', 'basis'}
    if extras != fields[kind]:
        raise ValueError(f'{label}: invalid fields for {kind} declaration')
    if kind != 'unknown' or 'basis' in raw:
        evidence_text(raw.get('basis'), f'{label}.distribution.basis')
    count = parameter.get('sample_count')
    evidence = parameter.get('evidence_class')
    if kind in PROBABILISTIC and (
        evidence not in ('measured', 'reported')
        or parameter.get('censoring') != 'none'
        or parameter.get('uncertainty_kind') == 'structural_scenario'
        or (evidence == 'measured' and (count is None or count < 2))
    ):
        raise ValueError(f'{label}: probability requires measured or reported uncensored evidence and a basis')
    if kind == 'fixed':
        bounded(number(raw['value'], f'{label}.distribution.value'), bounds, label)
    elif kind == 'empirical':
        samples = collection(raw, 'samples')
        values = [bounded(number(v, f'{label}.sample'), bounds, label) for v in samples]
        if len(set(values)) < 2 or count != len(values) or None in bounds:
            raise ValueError(f'{label}: empirical needs finite support, distinct observations and matching sample_count')
    elif kind == 'lognormal':
        positive = (number(raw[k], f'{label}.{k}') for k in ('median', 'log_sd'))
        if any(value <= 0 for value in positive) or bounds != (0, None):
            raise ValueError(f'{label}: lognormal requires positive median and log_sd, with support (0, unbounded)')
    return raw


def bound_model(model, parameter, unit, bounds, law, claimed, issues, label):
    paths = collection(parameter, 'bindings')
    if not paths:
        raise ValueError(f'{label}: at least one model binding is required')
    records, values = [], []
    for path in paths:
        if not isinstance(path, str) or path == '/' or not path.startswith('/') or re.search(r'~(?![01])', path):
            raise ValueError(f'{label}: binding must be a JSON pointer to a quantity')
        try:
            quantity = pointer(model, path)
        except (KeyError, IndexError, TypeError) as exc:
            raise ValueError(f'{label}: missing model binding {path}') from exc
        location = f'{label} {path}'
        quantity = object_record(quantity, location)
        if id(quantity) in claimed or 'value' not in quantity:
            raise ValueError(f'{location}: duplicate binding or missing quantity value field')
        claimed.add(id(quantity))
        bound_unit = text(quantity.get('unit'), f'{location}.unit')
        source = evidence_text(quantity.get('source'), f'{location}.source')
        evidence = quantity.get('evidence_class')
        if evidence not in EVIDENCE:
            raise ValueError(f'{location}: invalid bound evidence_class')
        factor = unit_conversion(bound_unit, unit)
        value = quantity['value']
        normalized = None
        if value is None:
            issues.append({'parameter_id': label, 'field': 'binding', 'binding': path, 'status': 'quantity_missing'})
        else:
            normalized = scaled_product(number(value, location), factor, location)
            bounded(normalized, bounds, location, converted=factor != 1)
            if law['type'] == 'lognormal' and normalized <= 0:
                raise ValueError(f'{location}: lognormal bound quantity must be positive')
            values.append(normalized)
        records.append({'pointer': path, 'value': value, 'unit': bound_unit, 'normalized_value': normalized,
                        'source': source, 'evidence_class': evidence})
    expected = law['value'] if law['type'] == 'fixed' else (values[0] if values else None)
    if values and any(not math.isclose(v, expected, rel_tol=EPS) for v in values):
        raise ValueError(f'{label}: shared bindings or fixed value disagree after unit conversion')
    return records


def validate_censoring(parameter, issues, label):
    state = parameter.get('censoring')
    if state not in CENSORING:
        raise ValueError(f'{label}: invalid censoring')
    censored = state in ('below_lod', 'below_loq')
    limit = parameter.get('detection_limit')
    if (censored or limit is not None) and number(limit, f'{label}.detection_limit') <= 0:
        raise ValueError(f'{label}: detection_limit must be positive')
    if censored:
        evidence_text(parameter.get('censoring_treatment'), f'{label}.censoring_treatment')
    if state != 'none':
        issues.append({'parameter_id': label, 'field': 'observation', 'status': state})
    return state


def correlation(matrix, count, label):
    if (not isinstance(matrix, list) or len(matrix) != count
            or any(not isinstance(row, list) or len(row) != count for row in matrix)):
        raise ValueError(f'{label}: correlation matrix dimensions differ from parameter order')
    values = [[number(v, f'{label}.matrix') for v in row] for row in matrix]
    for i,row in enumerate(values):
        if any(abs(v)>1 for v in row) or abs(row[i]-1)>EPS:
            raise ValueError(f'{label}: correlation matrix needs unit diagonal and coefficients in [-1, 1]')
        if any(abs(v-values[j][i])>EPS for j,v in enumerate(row)):
            raise ValueError(f'{label}: correlation matrix must be symmetric')

    # Cholesky with a small diagonal tolerance accepts singular PSD matrices.
    lower = [[0.0]*count for _ in values]
    for i,row in enumerate(values):
        for j in range(i+1):
            value = (row[j]+values[j][i])*0.5 - math.fsum(lower[i][k]*lower[j][k] for k in range(j))
            if i == j:
                if value+EPS <= 0:
                    raise ValueError(f'{label}: correlation matrix is not positive semidefinite')
                lower[i][i] = math.sqrt(value+EPS)
            else:
                lower[i][j] = value/lower[j][j]
    return values


def dependence(data, entries, issues):
    relations, groups, grouped, represented = {}, [], set(), set()
    probabilistic = {k for k,p in entries.items() if p['distribution']['type'] in PROBABILISTIC}
    for raw in collection(data, 'dependencies'):
        dep=object_record(raw,'dependency')
        pair=collection(dep,'parameters')
        if len(pair)!=2 or any(not isinstance(k,str) or k not in entries for k in pair) or pair[0]==pair[1]:
            raise ValueError('dependency needs two distinct registered parameters')
        key=tuple(sorted(pair))
        relation=dep.get('relation')
        if key in relations or relation not in ('joint','independent','unknown'):
            raise ValueError('duplicate dependency pair or invalid relation')
        if relation!='unknown':
            evidence_text(dep.get('basis'),'dependency.basis')
            if not set(pair)<=probabilistic:
                raise ValueError('probabilistic dependency requires two distributions')
        else:
            issues.append({'parameters':list(key),'field':'dependency','status':'unresolved'})
        relations[key]=dep
    for raw in collection(data, 'correlation_groups'):
        group=object_record(raw,'correlation group')
        label=text(group.get('id'),'correlation group id')
        members=collection(group,'parameters')
        if (len(members)<2 or any(not isinstance(m,str) or m not in probabilistic for m in members)
                or len(set(members))!=len(members) or grouped.intersection(members)
                or any(g['id']==label for g in groups)):
            raise ValueError(f'{label}: correlation group requires distinct ungrouped probabilistic parameters and a unique id')
        grouped.update(members)
        for field in ('source','basis'):
            evidence_text(group.get(field),f'{label}.{field}')
        text(group.get('applicability'),f'{label}.applicability')
        matrix=correlation(group.get('matrix'),len(members),label)
        for i,j in combinations(range(len(members)),2):
            key=tuple(sorted((members[i],members[j])))
            relation=relations.get(key,{}).get('relation')
            if relation=='unknown' or (relation=='independent' and abs(matrix[i][j])>EPS):
                raise ValueError(f'{label}: correlation disagrees with pair declaration {key}')
            represented.add(key)
        groups.append({**group,'matrix':matrix})
    for key in combinations(sorted(probabilistic),2):
        if key not in represented and relations.get(key,{}).get('relation') not in ('unknown','independent'):
            issues.append({'parameters':list(key),'field':'dependency','status':'not_represented'})
    if data.get('dependencies_reviewed') is not True:
        issues.append({'field':'dependencies_reviewed','status':'not_confirmed'})
    return list(relations.values()),groups


def scenario_settings(document, entries):
    if document is None:
        return []
    document=object_record(document,'scenario input')
    results, seen = [], set()
    for raw in collection(document,'scenarios'):
        item=object_record(raw,'scenario')
        sid=text(item.get('id'),'scenario.id')
        name=text(item.get('name'),f'{sid}.name')
        if sid in seen or name not in entries:
            raise ValueError(f'{sid}: duplicate scenario or unregistered parameter {name}')
        seen.add(sid)
        parameter=entries[name]
        if 'context_id' not in item or item['context_id']!=parameter['context_id']:
            raise ValueError(f'{sid}: scenario context_id differs from registration')
        unit=text(item.get('unit'),f'{sid}.unit')
        factor=unit_conversion(unit,parameter['unit'])
        source=evidence_text(item.get('source'),f'{sid}.source')
        if item.get('evidence_class') not in EVIDENCE:
            raise ValueError(f'{sid}: invalid scenario evidence_class')
        if {'probability','probabilities','weight','weights','distribution'}.intersection(item):
            raise ValueError(f'{sid}: scenario settings must be deterministic')
        value=number(item.get('value'),f'{sid}.value')
        own_bounds=tuple(number(item[k],f'{sid}.{k}') if k in item else None for k in ('minimum','maximum'))
        bounded(value,own_bounds,sid)
        normalized=scaled_product(value,factor,sid)
        bounds=tuple(parameter['support'][k] for k in ('minimum','maximum'))
        bounded(normalized,bounds,sid,converted=factor != 1)
        if parameter['distribution']['type']=='lognormal' and normalized<=0:
            raise ValueError(f'{sid}: lognormal settings must be positive')
        results.append({**item,'source':source,'normalized_value':normalized,
                        'normalized_unit':parameter['unit'],'analysis_mode':'deterministic'})
    return results


def assess(data, model, scenarios=None):
    model=object_record(model,'bound model')
    issues, entries, claimed = [],{},set()
    scope=text(data.get('applicability'),'applicability')
    for raw in collection(data,'parameters'):
        parameter=object_record(raw,'parameter')
        label=text(parameter.get('parameter_id'),'parameter_id')
        if label in entries:
            raise ValueError(f'{label}: duplicate parameter_id')
        if parameter.get('uncertainty_kind') not in KINDS or parameter.get('evidence_class') not in EVIDENCE:
            raise ValueError(f'{label}: invalid uncertainty_kind or evidence_class')
        provenance={k:text(parameter.get(k),f'{label}.{k}') for k in ('unit','applicability')}
        provenance['source'] = evidence_text(parameter.get('source'), f'{label}.source')
        unit=provenance['unit']
        count=parameter.get('sample_count')
        if count is not None and (type(count) is not int or count<0):
            raise ValueError(f'{label}: sample_count must be null or a nonnegative integer')
        bounds=support(parameter,label)
        state=validate_censoring(parameter,issues,label)
        law=distribution(parameter,bounds,label)
        kind=law['type']
        if kind=='unknown':
            issues.append({'parameter_id':label,'field':'distribution','status':'not_represented'})
        model_fields=bound_model(model,parameter,unit,bounds,law,claimed,issues,label)
        context_id=parameter.get('context_id')
        if context_id is not None:
            context_id=text(context_id,f'{label}.context_id')
        entries[label]={'parameter_id':label,**provenance,'context_id':context_id,
                        'uncertainty_kind':parameter['uncertainty_kind'],'evidence_class':parameter['evidence_class'],
                        'sample_count':count,'censoring':state,'detection_limit':parameter.get('detection_limit'),
                        'censoring_treatment':parameter.get('censoring_treatment'),
                        'distribution':law,'support':dict(zip(('minimum','maximum'),bounds)),
                        'bindings':model_fields,'probability_declared':kind in PROBABILISTIC}
    if not entries:
        raise ValueError('parameters must be a nonempty array')
    relations,groups=dependence(data,entries,issues)
    coverage=object_record(data.get('coverage'),'coverage')
    for field in COVERAGE:
        if coverage.get(field) is not True:
            issues.append({'field':field,'status':'not_confirmed'})
    omitted=collection(data,'unrepresented_uncertainty')
    for item in omitted:
        object_record(item,'unrepresented uncertainty')
        if item.get('kind') not in KINDS:
            raise ValueError('invalid unrepresented uncertainty kind')
        text(item.get('reason'),'unrepresented uncertainty reason')
    return {'schema_version':SCHEMA,'status':'evidence_gaps' if issues else 'declared_inputs_ready_for_method_review',
            'applicability':scope,'parameters':list(entries.values()),'dependencies':relations,'correlation_groups':groups,
            'scenario_settings':scenario_settings(scenarios,entries),'unrepresented_uncertainty':omitted,'issues':issues,
            'uncertainty_propagated':False,
            'note':'Declarations only. Scenario settings are deterministic. Probability and source adequacy require review.'}
