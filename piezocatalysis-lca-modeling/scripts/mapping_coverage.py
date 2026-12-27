#!/usr/bin/env python3
"""Review one selected openLCA process and selected LCIA flow coverage, without editing data."""
import argparse
from contextlib import ExitStack
from functools import cache
import json
import math
from pathlib import Path
import sys
from typing import NamedTuple

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_and_scale_inventory import unit_factor
from openlca_ipc import Client, EntityNotFound, IPCError, valid_uuid
from validate_model_spec import parse_json


def ident(obj):
    return obj.get('@id') if isinstance(obj, dict) else None


def read_entity(client, kind, uid):
    try:
        value = client.call('data/get', {'@type': kind, '@id': uid})
    except EntityNotFound:
        return None
    if value is None:
        return None
    if not isinstance(value, dict) or ident(value) != uid or value.get('@type') != kind:
        raise IPCError(f'{kind} returned an invalid or mismatched entity')
    return value


def reference_exchange(process):
    exchanges = process.get('exchanges')
    if not isinstance(exchanges, list):
        return None
    references = []
    for exchange in exchanges:
        if not isinstance(exchange, dict):
            return None
        marker = exchange.get('isQuantitativeReference')
        if marker is not None and not isinstance(marker, bool):
            return None
        if marker is True:
            references.append(exchange)
    if len(references) != 1:
        return None
    reference = references[0]
    direction = reference.get('isInput')
    if direction is not None and not isinstance(direction, bool):
        return None
    for key in ('flow', 'flowProperty', 'unit'):
        value = reference.get(key)
        if value is not None and not isinstance(value, dict):
            return None
    return reference


def review_process(request, process):
    issues = []
    if process is None:
        return {'status': 'process_not_found', 'issues': ['process_not_found']}
    ref = reference_exchange(process)
    if ref is None or (ref.get('flow') or {}).get('@type', 'Flow') != 'Flow':
        return {'status': 'reference_exchange_invalid', 'issues': ['reference_exchange_invalid']}
    loc = process.get('location') or {}
    actual = {'process_uuid': ident(process), 'name': process.get('name'),
              'process_type': process.get('processType'), 'process_version': process.get('version'),
              'geography': loc.get('name') if isinstance(loc, dict) else loc,
              'reference_flow_uuid': ident(ref.get('flow')), 'reference_product': (ref.get('flow') or {}).get('name'),
              'flow_type': (ref.get('flow') or {}).get('flowType'),
              'flow_property_uuid': ident(ref.get('flowProperty')), 'unit_uuid': ident(ref.get('unit')),
              'unit': (ref.get('unit') or {}).get('name'), 'reference_is_input': ref.get('isInput')}
    for key in ('name', 'geography', 'process_version', 'reference_flow_uuid', 'reference_product',
                'flow_property_uuid', 'unit_uuid', 'reference_is_input'):
        expected = request.get(key)
        if expected in ('', None) or (key == 'reference_is_input' and not isinstance(expected, bool)):
            issues.append(key + '_unverified')
        elif expected != actual[key]:
            issues.append(key + '_mismatch')
    try:
        conversion = unit_factor(request['foreground_unit'], actual['unit'])
        declared = request['conversion_factor']
        if isinstance(declared, bool) or not isinstance(declared, (int, float)) or not math.isfinite(declared) or not math.isclose(conversion, declared, rel_tol=1e-9, abs_tol=0):
            issues.append('conversion_factor_mismatch')
    except (ValueError, KeyError, TypeError):
        conversion = None
        issues.append('unit_conversion_unverified')
    # A matching reference exchange does not prove a product-system link.
    return {'status': 'needs_review' if issues else 'metadata_matches_review_required',
            'issues': issues, 'actual_reference': actual, 'conversion_factor_calculated': conversion,
            'provider_link_status': 'not_checked', 'review_status': request.get('review_status', 'pending')}


def factor_status(matches, property_id, unit_id):
    if not matches:
        return 'no_characterization_factor'
    if len(matches) != 1:
        return 'multiple_factors_review_required'
    factor = matches[0]
    if (not property_id or not unit_id or ident(factor.get('flowProperty')) != property_id
            or ident(factor.get('unit')) != unit_id):
        return 'factor_unit_or_property_unverified'
    if factor.get('location'):
        return 'regional_factor_requires_review'
    if factor.get('formula'):
        return 'factor_formula_requires_evaluation'
    value = factor.get('value')
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        return 'factor_value_unavailable'
    return 'factor_present'


def selected_flows(flow_ids):
    """Index by UUID identity, keeping the requested spelling and order for reports."""
    selected = {}
    for original in flow_ids:
        key = valid_uuid(original)
        if key in selected:
            raise IPCError('select distinct flow UUIDs')
        selected[key] = original
    return selected


def canonical_uuid(value):
    try:
        return valid_uuid(value)
    except argparse.ArgumentTypeError:
        return None


def canonical_flow_id(flow):
    """Return the shared inventory/factor lookup key, or None for invalid references."""
    return canonical_uuid(ident(flow))


def factors_by_flow(factors):
    if not isinstance(factors, list):
        return None
    by_flow = {}
    for factor in factors:
        flow_id = canonical_flow_id(factor.get('flow')) if isinstance(factor, dict) else None
        if flow_id is None:
            # An unidentifiable factor could belong to any requested flow.
            return None
        by_flow.setdefault(flow_id, []).append(factor)
    return by_flow


def category_ref_id(reference):
    if not isinstance(reference, dict) or reference.get('@type', 'ImpactCategory') != 'ImpactCategory':
        raise IPCError('invalid impact category reference')
    try:
        return valid_uuid(ident(reference))
    except argparse.ArgumentTypeError as exc:
        raise IPCError('invalid impact category UUID') from exc


def require_method_categories(method):
    """Calculation and matrix checks require an unambiguous category list."""
    references = method.get('impactCategories')
    if not isinstance(references, list):
        raise IPCError('impact category membership unavailable: expected an impactCategories list')
    ids = set()
    for index, reference in enumerate(references):
        try:
            cid = category_ref_id(reference)
        except IPCError as exc:
            raise IPCError(f'impact category membership unavailable: impactCategories[{index}]: {exc}') from exc
        if cid in ids:
            raise IPCError(f'impact category membership unavailable: duplicate category {cid}')
        ids.add(cid)
    return ids


def method_category_ids(method):
    """A mapping audit can still report process and link evidence without membership."""
    try:
        return require_method_categories(method)
    except IPCError:
        return None


def review_method(request, method, categories):
    by_id = {}
    for key, category in categories.items():
        cid = valid_uuid(key)
        if cid in by_id and by_id[cid] != category:
            raise IPCError('conflicting details for the same impact category UUID')
        by_id[cid] = category
    return _review_method(request, method, by_id.get)


def _review_method(request, method, get_category):
    if method is None:
        return {'status': 'method_not_found', 'issues': ['method_not_found'], 'categories': []}

    @cache
    def category_details(cid):
        category = get_category(cid)
        if category is None:
            return None, None
        return category, factors_by_flow(category.get('impactFactors'))

    issues = []
    for key, field in (('method_name', 'name'), ('method_version', 'version')):
        if request.get(key) in ('', None): issues.append(key + '_unverified')
        elif request[key] != method.get(field): issues.append(key + '_mismatch')
    members = method_category_ids(method)
    if members is None:
        issues.append('category_membership_unavailable')
    rows = []
    for query in request['categories']:
        cid = query['category_uuid']
        if members is None:
            rows.append({'category_uuid': cid, 'status': 'category_membership_unavailable', 'flows': []}); continue
        key = valid_uuid(cid)
        if key not in members:
            rows.append({'category_uuid': cid, 'status': 'category_not_in_method', 'flows': []}); continue
        cat, by_flow = category_details(key)
        if cat is None:
            rows.append({'category_uuid': cid, 'status': 'category_not_found', 'flows': []}); continue
        if by_flow is None:
            rows.append({'category_uuid': cid, 'status': 'factor_data_unavailable', 'flows': []}); continue
        catissues = []
        for key, field in (('category_name', 'name'), ('category_version', 'version')):
            if query.get(key) in ('', None): catissues.append(key + '_unverified')
            elif query[key] != cat.get(field): catissues.append(key + '_mismatch')
        flows = []
        for flow in query['flows']:
            # Compare UUIDs by identity, retaining the original request in the report.
            matches = by_flow.get(valid_uuid(flow['flow_uuid']), [])
            status = factor_status(matches, flow.get('flow_property_uuid'), flow.get('unit_uuid'))
            flows.append({'flow_uuid': flow['flow_uuid'], 'status': status,
                          'matching_factor_count': len(matches),
                          'factor_value': matches[0].get('value') if status == 'factor_present' else None,
                          'factor_formula': matches[0].get('formula') if status == 'factor_formula_requires_evaluation' else None})
        rows.append({'category_uuid': cid, 'name': cat.get('name'), 'version': cat.get('version'),
                     'issues': catissues, 'flows': flows})
    return {'status': 'needs_review' if issues else 'metadata_matches_review_required',
            'method_uuid': ident(method), 'name': method.get('name'), 'version': method.get('version'),
            'issues': issues, 'categories': rows}


def consumer_exchange(consumer, internal_id):
    """A malformed entry could hide a second match for the requested ID."""
    exchanges = consumer.get('exchanges', [])
    if type(internal_id) is not int or not isinstance(exchanges, list):
        return None, 'consumer_exchange_invalid'
    matches = []
    for exchange in exchanges:
        if not isinstance(exchange, dict):
            return None, 'consumer_exchange_invalid'
        eid = exchange.get('internalId')
        if eid == internal_id:
            if type(eid) is not int or exchange.get('@type', 'Exchange') != 'Exchange':
                return None, 'consumer_exchange_invalid'
            matches.append(exchange)
    if len(matches) != 1:
        return None, 'consumer_exchange_not_unique'
    return matches[0], None


def review_link(request, system, consumer, provider_id):
    if system is None:
        return {'status': 'product_system_not_found'}
    if consumer is None:
        return {'status': 'consumer_not_found'}
    links = process_links_by_exchange(system)
    consumer_id = link_ref_id(consumer, 'Process')
    if links is None or consumer_id is None:
        return {'status': 'link_data_unavailable'}
    exchange, error = consumer_exchange(consumer, request['exchange_internal_id'])
    if error:
        return {'status': error}
    matches = links.get((consumer_id, request['exchange_internal_id']), [])
    return review_exchange_link(request, exchange, matches, provider_id)


def link_ref_id(ref, kind):
    """Allow omitted reference types in older exports, but never conflicting ones."""
    if not isinstance(ref, dict) or ref.get('@type', kind) != kind:
        return None
    return canonical_uuid(ident(ref))


class ProviderLink(NamedTuple):
    provider_id: str
    flow_id: str
    label: str


def process_links_by_exchange(system):
    """Group by UUID identity. Keep every match so duplicates remain visible."""
    links = system.get('processLinks')
    if not isinstance(links, list):
        return None
    indexed = {}
    for link in links:
        if not isinstance(link, dict):
            return None
        consumer = link_ref_id(link.get('process'), 'Process')
        provider = link_ref_id(link.get('provider'), 'Process')
        flow = link_ref_id(link.get('flow'), 'Flow')
        exchange = link.get('exchange')
        if None in (consumer, provider, flow) or not isinstance(exchange, dict):
            return None
        exchange_id = exchange.get('internalId')
        if type(exchange_id) is not int or exchange.get('@type', 'Exchange') != 'Exchange':
            return None
        label = link['provider'].get('name') or ident(link['provider'])
        indexed.setdefault((consumer, exchange_id), []).append(ProviderLink(provider, flow, label))
    return indexed


def review_exchange_link(request, exchange, links, provider_id):
    """Check the selected exchange against its links, including competing providers."""
    # A numeric 0/1 compares equal to False/True but is not a direction flag.
    direction = exchange.get('isInput')
    flow_id = link_ref_id(exchange.get('flow'), 'Flow')
    if (flow_id is None or flow_id != valid_uuid(request['flow_uuid'])
            or not isinstance(direction, bool) or direction is not request['is_input']):
        return {'status': 'consumer_exchange_mismatch'}
    for key, field in (('unit_uuid', 'unit'), ('flow_property_uuid', 'flowProperty')):
        if key in request and request[key] != ident(exchange.get(field)):
            return {'status': 'consumer_exchange_mismatch', 'field': key}
    provider_id = valid_uuid(provider_id)
    total = len(links)
    matching = sum(link.provider_id == provider_id and link.flow_id == flow_id for link in links)
    if matching == total == 1:
        status = 'linked_to_selected_provider'
    elif not total:
        status = 'not_linked'
    else:
        status = 'different_or_multiple_provider_links'
    return {'status': status, 'matching_links': matching, 'all_links_for_exchange': total}


def audit(client, request):
    p = request['process']; m = request['method']
    provider_id = valid_uuid(p['process_uuid'])
    valid_uuid(m['method_uuid'])
    if not isinstance(m['categories'], list) or not m['categories']:
        raise ValueError('at least one impact category is required')
    for cat in m['categories']:
        valid_uuid(cat['category_uuid'])
        if not isinstance(cat['flows'], list) or not cat['flows']:
            raise ValueError('at least one selected elementary flow is required per category')
        for flow in cat['flows']: valid_uuid(flow['flow_uuid'])
    process = read_entity(client, 'Process', provider_id)
    method = read_entity(client, 'ImpactMethod', m['method_uuid'])

    def get_category(cid):
        return read_entity(client, 'ImpactCategory', cid)

    result = {'database_user_asserted': request.get('database'),
            'database_identity_verification': 'user_asserted_not_verified',
            'process': review_process(p, process), 'method': _review_method(m, method, get_category),
            'scope': 'Only requested flow UUIDs and selected categories were checked. Factor presence does not establish system connection or impact completeness; zero calculated impact alone does not establish coverage.'}
    if request.get('link'):
        link = request['link']
        system_id = valid_uuid(link['system_uuid'])
        consumer_id = valid_uuid(link['consumer_uuid'])
        flow_id = valid_uuid(link['flow_uuid'])
        for key in ('unit_uuid', 'flow_property_uuid'):
            if key in link:
                valid_uuid(link[key])
        if isinstance(link['exchange_internal_id'], bool) or not isinstance(link['exchange_internal_id'], int) or not isinstance(link['is_input'], bool):
            raise ValueError('link requires an integer exchange_internal_id and boolean is_input')
        system = read_entity(client, 'ProductSystem', system_id)
        consumer = read_entity(client, 'Process', consumer_id)
        result['link'] = review_link(link, system, consumer, provider_id)
        ref = result['process'].get('actual_reference')
        if result['link']['status'] == 'linked_to_selected_provider':
            if ref is None:
                result['link']['status'] = 'provider_not_found' if process is None else 'provider_reference_invalid'
            elif canonical_uuid(ref['reference_flow_uuid']) != flow_id:
                result['link']['status'] = 'provider_reference_flow_mismatch'
            elif not isinstance(ref['reference_is_input'], bool) or ref['reference_is_input'] == link['is_input']:
                result['link']['status'] = 'provider_reference_direction_mismatch'
        result['process']['provider_link_status'] = result['link']['status']
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request', required=True, type=Path)
    conn = parser.add_mutually_exclusive_group(required=True)
    conn.add_argument('--port', type=int); conn.add_argument('--start-local', action='store_true')
    parser.add_argument('--workspace', type=Path); parser.add_argument('--database')
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    args = parser.parse_args()
    if args.start_local != bool(args.workspace and args.database): parser.error('--start-local requires --workspace and --database')
    try:
        request = parse_json(args.request.read_bytes().decode('utf-8-sig'))
        with ExitStack() as stack:
            if args.start_local:
                from openlca_local_launch import launch
                port = stack.enter_context(launch(args.openlca_app, args.workspace, args.database))
            else: port = args.port
            report = audit(Client(port, timeout=120), request)
        print(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False))
        return 0
    except (OSError, ValueError, TypeError, KeyError, RecursionError, IPCError, argparse.ArgumentTypeError) as exc:
        print('ERROR:', exc, file=sys.stderr); return 1


if __name__ == '__main__': sys.exit(main())
