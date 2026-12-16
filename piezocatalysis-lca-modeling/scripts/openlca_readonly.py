#!/usr/bin/env python3
"""Read descriptors and calculate existing openLCA systems over local JSON-RPC.

No database entity creation, editing, import or deletion is implemented.
Calculations allocate transient result resources which are disposed afterwards.
"""
from __future__ import annotations

import argparse
from contextlib import ExitStack
from contextvars import ContextVar
from datetime import datetime, timezone
import http.client
import json
import math
import socket
import sys
import time
import uuid
from pathlib import Path


ALLOWED_METHODS = frozenset({'data/get', 'data/get/descriptors', 'data/get/parameters',
                             'result/calculate', 'result/state',
                             'result/total-impacts', 'result/impact-contributions-of', 'result/total-flows', 'result/dispose'})
KINDS = ('ProductSystem', 'ImpactMethod', 'Process', 'Flow', 'FlowProperty')
MAX_RESPONSE = 32 * 1024 * 1024
DEFAULT_CANDIDATE_PORTS = (8080, 18808)
RESULT_WAIT_TIMEOUT = 'calculation timed out while waiting for result'
RESULT_CLEANUP_WAIT_SECONDS = 30


class IPCError(Exception):
    pass


class _IPCTransportError(IPCError):
    """The HTTP request could not complete."""


class _UnconfirmedResultState(IPCError):
    """Settlement could not be confirmed, but disposal was acknowledged."""


class EntityNotFound(IPCError):
    """openLCA reported that this explicitly requested entity does not exist."""


class Client:
    def __init__(self, port: int, timeout: float = 10):
        if not 1 <= port <= 65535 or not math.isfinite(timeout) or timeout <= 0:
            raise ValueError('invalid port or timeout')
        self.port, self.timeout, self.next_id = port, timeout, 1
        self._deadline = ContextVar('openlca_call_deadline', default=None)

    def call_before(self, method: str, params: dict, deadline: float):
        """Apply a calculation's polling deadline to this request only."""
        token = self._deadline.set(deadline)
        try:
            return self.call(method, params)
        finally:
            self._deadline.reset(token)

    def call(self, method: str, params: dict):
        if method not in ALLOWED_METHODS:
            raise ValueError(f'method is not allowed by read-only client: {method}')
        request_id = self.next_id
        self.next_id += 1
        data = json.dumps({'jsonrpc': '2.0', 'id': request_id, 'method': method, 'params': params}, allow_nan=False).encode()
        deadline = self._deadline.get()
        timeout = self.timeout if deadline is None else min(self.timeout, deadline - time.monotonic())
        if timeout <= 0:
            raise IPCError(RESULT_WAIT_TIMEOUT)
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=timeout)
        try:
            connection.request('POST', '/', body=data, headers={'Content-Type': 'application/json'})
            response = connection.getresponse()
            if response.status != 200:
                raise IPCError(f'{method}: HTTP {response.status}; redirects are not followed')
            raw = response.read(MAX_RESPONSE + 1)
            if len(raw) > MAX_RESPONSE:
                raise IPCError(f'{method}: response exceeds size limit')
            def bad_constant(value):
                raise ValueError(f'invalid JSON number {value}')
            payload = json.loads(raw, parse_constant=bad_constant)
        except (OSError, http.client.HTTPException, ValueError, UnicodeError) as exc:
            if timeout < self.timeout and isinstance(exc, (TimeoutError, socket.timeout)):
                raise IPCError(RESULT_WAIT_TIMEOUT) from exc
            error_type = _IPCTransportError if isinstance(exc, (OSError, http.client.HTTPException)) else IPCError
            raise error_type(f'{method}: connection or JSON error: {exc}') from exc
        finally:
            connection.close()
        if (not isinstance(payload, dict) or type(payload.get('id')) is not int
                or payload['id'] != request_id or payload.get('jsonrpc') != '2.0'):
            raise IPCError(f'{method}: invalid JSON-RPC response or mismatched request ID')
        error = payload.get('error')
        if error is not None:
            if method == 'data/get' and isinstance(error, dict) and error.get('code') == 404:
                raise EntityNotFound(f'{method}: server error: {error}')
            raise IPCError(f'{method}: server error: {error}')
        if 'result' not in payload:
            raise IPCError(f'{method}: missing result')
        return payload['result']


def descriptors(client: Client, kind: str) -> list:
    if kind not in KINDS:
        raise ValueError('unsupported descriptor type')
    result = client.call('data/get/descriptors', {'@type': kind})
    if not isinstance(result, list) or any(not isinstance(item, dict) for item in result):
        raise IPCError(f'{kind}: invalid descriptor list')
    return result


def validate_process_descriptors(processes):
    if not isinstance(processes, list):
        raise ValueError('invalid process descriptors')
    for index, process in enumerate(processes, 1):
        if not isinstance(process, dict):
            raise ValueError(f'process descriptor {index} must be an object')
        for field in ('@id', 'name', 'location'):
            value = process.get(field)
            if value is not None and not isinstance(value, str):
                raise ValueError(f"process descriptor {index} field '{field}' must be a string or null")


def candidate_ports(value: str) -> tuple:
    try:
        parts = value.split(',')
        ports = tuple(int(part.strip()) for part in parts)
    except ValueError as exc:
        raise argparse.ArgumentTypeError('use comma-separated port numbers') from exc
    if not 1 <= len(ports) <= 16 or len(set(ports)) != len(ports) or any(not 1 <= p <= 65535 for p in ports):
        raise argparse.ArgumentTypeError('provide 1–16 distinct ports from 1 to 65535')
    return ports


def discover_local(ports: tuple) -> Client:
    matches = []
    for port in ports:
        try:
            descriptors(Client(port, timeout=1.0), 'FlowProperty')
        except IPCError:
            continue
        matches.append(port)
    if not matches:
        raise IPCError('no compatible local IPC service found on candidate ports; start openLCA or supply --port')
    if len(matches) > 1:
        raise IPCError('multiple compatible local IPC services found; select one explicitly with --port: ' + ', '.join(map(str, matches)))
    return Client(matches[0])


def known_ref(client: Client, kind: str, identifier: str) -> dict:
    matches = [r for r in descriptors(client, kind) if r.get('@id') == identifier]
    if len(matches) != 1:
        raise IPCError(f'{kind} UUID not uniquely found in active database: {identifier}')
    return matches[0]


def numeric(value, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (float, int)):
        raise IPCError(f'{label}: missing or invalid numeric amount')
    try:
        amount = float(value)
    except OverflowError as exc:
        raise IPCError(f'{label}: non-finite amount') from exc
    if not math.isfinite(amount):
        raise IPCError(f'{label}: non-finite amount')
    return amount


def get_impacts(client: Client, result_id: str, *, include_contributions: bool = True) -> tuple[list, list]:
    raw = client.call('result/total-impacts', {'@id': result_id})
    if not isinstance(raw, list) or not raw:
        raise IPCError('result/total-impacts: no impact results returned; inspect method and model')
    impacts, warnings = [], []
    category_ids = set()
    for row in raw:
        if not isinstance(row, dict) or not isinstance(row.get('impactCategory'), dict):
            raise IPCError('invalid impact result')
        category = row['impactCategory']
        if not isinstance(category.get('@id'), str) or not category['@id']:
            raise IPCError('impact category has no stable identifier')
        if category['@id'] in category_ids:
            raise IPCError('result/total-impacts: duplicate impact category: ' + category['@id'])
        category_ids.add(category['@id'])
        amount = numeric(row.get('amount'), 'impact')
        impact = {'category': category, 'amount': amount}
        if include_contributions:
            contributions = client.call('result/impact-contributions-of', {'@id': result_id, 'impactCategory': category})
            if not isinstance(contributions, list):
                raise IPCError('invalid contribution list')
            for item in contributions:
                if not isinstance(item, dict) or not isinstance(item.get('techFlow'), dict):
                    raise IPCError('invalid contribution entry')
                numeric(item.get('amount'), 'contribution')
            reconciliation = {'sum': None, 'difference': None, 'within_tolerance': None,
                              'relative_tolerance': 1e-6, 'absolute_tolerance': 0.0}
            if contributions:
                total = numeric(math.fsum(numeric(item['amount'], 'contribution') for item in contributions), 'contribution sum')
                reconciliation.update({'sum': total, 'difference': total - amount,
                                       'within_tolerance': math.isclose(total, amount, rel_tol=1e-6, abs_tol=0.0)})
                if not reconciliation['within_tolerance']:
                    warnings.append(f'contributions do not reconcile for category {category["@id"]}')
            else:
                warnings.append(f'no contributions returned for category {category["@id"]}; reconciliation unavailable')
            impact.update(contributions=contributions, reconciliation=reconciliation)
        if not category.get('refUnit'):
            warnings.append(f'category {category["@id"]} has no refUnit in response; verify unit')
        impacts.append(impact)
    return impacts, warnings


def _result_state(client: Client, result_id: str, deadline: float) -> dict:
    if time.monotonic() >= deadline:
        raise IPCError(RESULT_WAIT_TIMEOUT)
    params = {'@id': result_id}
    call_before = getattr(client, 'call_before', None)
    if call_before is None:
        state = client.call('result/state', params)
    else:
        state = call_before('result/state', params, deadline)
    if time.monotonic() >= deadline:
        raise IPCError(RESULT_WAIT_TIMEOUT)
    if not isinstance(state, dict) or state.get('@id') != result_id:
        raise IPCError('result/state: invalid or mismatched result ID')
    return state


def _dispose_result(client: Client, result_id: str, state: dict) -> None:
    settling_error = None
    try:
        # openLCA can publish a result after an early disposal of a scheduled calculation.
        if state.get('isScheduled') is True:
            deadline = time.monotonic() + RESULT_CLEANUP_WAIT_SECONDS
            retried_state = False
            last_transport_error = None
            while state.get('isScheduled') is True:
                try:
                    state = _result_state(client, result_id, deadline)
                except IPCError as exc:
                    transport_failed = isinstance(exc, _IPCTransportError)
                    if transport_failed:
                        last_transport_error = str(exc)
                    if time.monotonic() >= deadline:
                        detail = 'cleanup status deadline exceeded'
                        if last_transport_error is not None:
                            detail += f'; last transport error: {last_transport_error}'
                        raise IPCError(detail) from exc
                    # Only transport failures may be retried throughout the cleanup budget.
                    if retried_state and not transport_failed:
                        raise
                    retried_state = True
                else:
                    last_transport_error = None
                if state.get('isScheduled') is True:
                    time.sleep(min(0.2, max(0, deadline - time.monotonic())))
    except (IPCError, ValueError) as exc:
        settling_error = f'could not confirm calculation settled before disposal: {exc}'
        raise _UnconfirmedResultState(settling_error) from exc
    finally:
        try:
            acknowledgement = client.call('result/dispose', {'@id': result_id})
            if (not isinstance(acknowledgement, dict) or acknowledgement.get('@id') != result_id
                    or acknowledgement.get('error') is not None):
                raise IPCError('result/dispose: invalid or mismatched result acknowledgement')
        except (IPCError, ValueError) as exc:
            if settling_error is not None:
                raise IPCError(f'{settling_error}; disposal also unconfirmed: {exc}') from exc
            raise


def calculate(client: Client, args, *, references: tuple[dict, dict] | None = None,
              include_contributions: bool = True) -> dict:
    """Calculate a result, optionally reusing verified system and method refs from this client."""
    wait_seconds = numeric(args.wait_seconds, 'wait_seconds')
    if wait_seconds <= 0:
        raise IPCError('wait_seconds must be greater than zero')
    if references is None:
        references = (known_ref(client, 'ProductSystem', args.system_id),
                      known_ref(client, 'ImpactMethod', args.method_id))
    system, method = references
    setup = {'target': {'@type': 'ProductSystem', '@id': args.system_id},
             'impactMethod': {'@type': 'ImpactMethod', '@id': args.method_id},
             'amount': args.amount, 'unit': {'@type': 'Unit', '@id': args.unit_id},
             'flowProperty': {'@type': 'FlowProperty', '@id': args.flow_property_id}}
    if getattr(args, 'parameters', None):
        setup['parameters'] = args.parameters
    state = client.call('result/calculate', setup)
    if not isinstance(state, dict) or not isinstance(state.get('@id'), str) or not state['@id']:
        raise IPCError('calculation returned no result ID; no result can be retrieved or disposed')
    result_id = state['@id']
    failure = None
    try:
        deadline = time.monotonic() + wait_seconds
        # Leave time for a first status request even when the budget is shorter than the poll interval.
        delay = min(0.2, wait_seconds / 2)
        while not state.get('error') and state.get('isReady') is not True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise IPCError(RESULT_WAIT_TIMEOUT)
            time.sleep(min(delay, remaining))
            state = _result_state(client, result_id, deadline)
            delay = 0.2
        if state.get('error'):
            raise IPCError(f'calculation failed: {state["error"]}')
        impacts, warnings = get_impacts(client, result_id, include_contributions=include_contributions)
        total_flows = None
        if getattr(args, 'include_total_flows', False):
            total_flows = client.call('result/total-flows', {'@id': result_id})
            if not isinstance(total_flows, list):
                raise IPCError('result/total-flows: invalid inventory list')
            for row in total_flows:
                if not isinstance(row, dict) or not isinstance(row.get('enviFlow'), dict):
                    raise IPCError('result/total-flows: invalid inventory entry')
                flow = row['enviFlow'].get('flow')
                if not isinstance(flow, dict) or not isinstance(flow.get('@id'), str) or not flow['@id']:
                    raise IPCError('result/total-flows: inventory flow has no stable identifier')
                numeric(row.get('amount'), 'inventory amount')
        warnings.append('Database identity, software and unit labels are user supplied and not independently verified by IPC.')
        report = {'calculated_at_utc': datetime.now(timezone.utc).isoformat(),
                  'software': {'name': 'openLCA', 'version_user_asserted': args.software_version},
                  'database': {'name': args.database_label, 'version': args.database_version,
                               'system_model': args.system_model, 'identity_verification': 'user_asserted_not_verified'},
                  'functional_unit_user_asserted': args.functional_unit,
                  'target': system, 'impact_method': method, 'setup': setup,
                  'unit_label_user_asserted': args.unit_label, 'result_id': result_id,
                  'impacts': impacts, 'warnings': warnings}
        if total_flows is not None:
            report['total_flows'] = total_flows
        return report
    except BaseException as exc:
        failure = exc
        raise
    finally:
        try:
            _dispose_result(client, result_id, state)
        except (IPCError, ValueError) as exc:
            if isinstance(exc, _UnconfirmedResultState):
                message = f'result {result_id}: {exc}; disposal acknowledged'
            else:
                message = f'failed to dispose result {result_id}: {exc}'
            if failure is None:
                raise IPCError(message) from exc
            if isinstance(failure, (IPCError, ValueError, OverflowError)):
                raise IPCError(f'{failure}; additionally {message}') from exc
            print(message, file=sys.stderr)


def valid_uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except (AttributeError, TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError('must be a UUID') from exc


def positive(value: str) -> float:
    try:
        result = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError('must be a positive finite number') from exc
    if not math.isfinite(result) or result <= 0:
        raise argparse.ArgumentTypeError('must be a positive finite number')
    return result


def nonempty(value: str) -> str:
    if not value.strip() or 'replace-me' in value.lower():
        raise argparse.ArgumentTypeError('must be nonempty and not a placeholder')
    return value.strip()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    connection = parser.add_mutually_exclusive_group()
    connection.add_argument('--port', type=int, help='explicit local IPC server port')
    connection.add_argument('--candidate-ports', type=candidate_ports, help='comma-separated local ports to probe (default: 8080,18808)')
    connection.add_argument('--start-local', action='store_true', help='start guarded openLCA on a temporary clone of an existing database (verified macOS 2.7.0 only)')
    parser.add_argument('--workspace', type=Path, help='openLCA data workspace for --start-local')
    parser.add_argument('--database', help='existing database name for --start-local')
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'), help='verified openLCA 2.7.0 app path')
    sub = parser.add_subparsers(dest='command', required=True)
    listing = sub.add_parser('list'); listing.add_argument('--type', choices=KINDS, required=True)
    parameters = sub.add_parser('parameters'); parameters.add_argument('--system-id', type=valid_uuid, required=True)
    run = sub.add_parser('calculate')
    for arg in ('system-id', 'method-id', 'unit-id', 'flow-property-id'):
        run.add_argument('--' + arg, type=valid_uuid, required=True)
    for arg in ('unit-label', 'database-label', 'database-version', 'system-model', 'software-version', 'functional-unit'):
        run.add_argument('--' + arg, type=nonempty, required=True)
    run.add_argument('--amount', type=positive, required=True)
    run.add_argument('--wait-seconds', type=positive, default=30)
    run.add_argument('--foreground-mapping', type=Path,
                     help='recheck the selected foreground_links.py mapping CSV before and after calculation')
    run.add_argument('--include-total-flows', action='store_true', help='include inventory; may contain unconnected product or waste flows')
    args = parser.parse_args()
    if args.start_local and (args.workspace is None or not args.database):
        parser.error('--start-local requires --workspace and --database')
    if not args.start_local and (args.workspace is not None or args.database):
        parser.error('--workspace and --database require --start-local')
    try:
        with ExitStack() as stack:
            automatic = args.port is None and not args.start_local
            if args.start_local:
                from openlca_local_launch import launch
                port = stack.enter_context(launch(args.openlca_app, args.workspace, args.database))
                client = Client(port)
            else:
                client = discover_local(args.candidate_ports or DEFAULT_CANDIDATE_PORTS) if automatic else Client(args.port)
            if args.command == 'list':
                output = {'type': args.type, 'descriptors': descriptors(client, args.type),
                          'warning': 'Active database identity is not verified; confirm in openLCA.'}
            elif args.command == 'parameters':
                system = known_ref(client, 'ProductSystem', args.system_id)
                values = client.call('data/get/parameters', {'@type': 'ProductSystem', '@id': args.system_id})
                if not isinstance(values, list) or any(not isinstance(x, dict) for x in values):
                    raise IPCError('invalid parameter list')
                output = {'target': system, 'parameters': values,
                          'warning': 'Active database identity and parameter units require user confirmation.'}
            elif args.foreground_mapping:
                from foreground_links import calculate_with_mapping
                output = calculate_with_mapping(client, args, calculate)
            else:
                output = calculate(client, args)
            if automatic or args.start_local:
                output['connection'] = {'mode': 'guarded-autostart' if args.start_local else 'automatic',
                    'host': '127.0.0.1', 'port': client.port,
                    'identity_verification': 'guarded_temporary_clone' if args.start_local else 'protocol_probe_only_not_authenticated'}
                if args.start_local:
                    output['connection']['database_name'] = args.database
        print(json.dumps(output, ensure_ascii=False, indent=2, allow_nan=False))
        return 0
    except (IPCError, OSError, ValueError, OverflowError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
