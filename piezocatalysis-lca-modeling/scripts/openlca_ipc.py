"""Shared read-only openLCA transport and errors for CLI and imported clients."""
import argparse
from contextvars import ContextVar
from enum import Enum
import http.client
import json
import math
import socket
import time
import uuid


ALLOWED_METHODS = frozenset({'data/get', 'data/get/descriptors', 'data/get/parameters',
                             'result/calculate', 'result/state',
                             'result/total-impacts', 'result/impact-contributions-of', 'result/total-flows', 'result/dispose'})
MAX_RESPONSE = 32 * 1024 * 1024
RESULT_WAIT_TIMEOUT = 'calculation timed out while waiting for result'


class IPCError(Exception):
    pass


class _IPCTransportError(IPCError):
    """The HTTP request could not complete."""


class EntityNotFound(IPCError):
    """openLCA reported that this explicitly requested entity does not exist."""


def _rpc_object(pairs):
    # Reject ambiguous fields before a later ID or LCIA amount can replace an earlier one.
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('duplicate JSON key in JSON-RPC response')
    return obj


class DisposalState(Enum):
    UNSETTLED = 'unsettled'
    READY = 'ready'
    MISSING_ONCE = 'missing_once'


class Client:
    def __init__(self, port: int, timeout: float = 10):
        if not 1 <= port <= 65535 or not math.isfinite(timeout) or timeout <= 0:
            raise ValueError('invalid port or timeout')
        self.port, self.timeout, self.next_id = port, timeout, 1
        self._deadline = ContextVar('openlca_call_deadline', default=None)
        self._deferred: dict[int, dict[str, DisposalState]] = {}

    @property
    def pending_disposals(self) -> dict[str, DisposalState]:
        # Never send a previous endpoint's result ID to a different server.
        return self._deferred.setdefault(self.port, {})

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
            payload = json.loads(raw, parse_constant=bad_constant, object_pairs_hook=_rpc_object)
        except RecursionError as exc:
            raise IPCError(f'{method}: JSON response exceeds nesting limit') from exc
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
            if payload.get('result') is not None:
                raise IPCError(f'{method}: JSON-RPC response contains both result and error')
            if method == 'data/get' and isinstance(error, dict) and error.get('code') == 404:
                raise EntityNotFound(f'{method}: server error: {error}')
            raise IPCError(f'{method}: server error: {error}')
        if 'result' not in payload:
            raise IPCError(f'{method}: missing result')
        return payload['result']


def valid_uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except (AttributeError, TypeError, ValueError) as exc:
        raise argparse.ArgumentTypeError('must be a UUID') from exc
