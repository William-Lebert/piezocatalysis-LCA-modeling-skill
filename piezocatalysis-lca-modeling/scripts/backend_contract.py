#!/usr/bin/env python3
"""Plan a software-neutral model request and run a supported read-only backend."""

import argparse
import json
from pathlib import Path
import sys

if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from evidence_chain import digest
from sensitivity_report import num, text
from validate_model_spec import SUPPORTED_SCHEMA_VERSION, parse_json, placeholders, validate


CAPABILITIES = 'piezolca.backend-capabilities/1'
REQUEST = 'piezolca.backend-request/1'
PLAN = 'piezolca.backend-plan/1'
RESULT = 'piezolca.backend-result/1'
FIELDS = {'schema_version', 'backend', 'operation', 'model_spec_sha256', 'system', 'include_inventory', 'wait_seconds'}

BACKENDS = {
    'openlca': {
        'status': 'supported_for_declared_scope',
        'operations': ['absolute_lcia'],
        'calculation_kind': 'actual_deterministic',
        'model_scope': 'existing product system with a separately reviewed binding, method and reference flow',
        'engine_version_scope': '2.7.0',
        'connections': {
            'guarded_local_clone': 'verified macOS distribution only; signed runtime and temporary source database clone',
            'explicit_loopback_port': 'existing compatible local IPC; database and engine identity user asserted',
        },
        'parameter_overrides_in_contract': False,
        'native_parameter_workflow': 'parameter_sensitivity.py or foreground_lcia.py with their own validation',
        'optional_inventory': 'native explicit total-flows response',
        'result_kind': 'absolute LCIA per declared functional unit',
        'persistent_database_writes': False,
        'transient_resources': 'calculation result allocated and disposed; guarded mode also creates a temporary clone',
        'licensing': 'user-authorized local software and data; no licensed database is included',
        'verification_scope': 'reference and category metadata, absolute results and cleanup; mapping and factor coverage are separate',
    },
    'brightway': {
        'status': 'experimental_standalone_example',
        'operations': [],
        'model_scope': 'independent fictional one-process arithmetic example',
        'example_engine_versions': {'bw2calc': '3.1.0', 'bw2data': '4.8', 'bw_processing': '1.6'},
        'native_adapter': False,
        'example_writes': 'isolated temporary synthetic project only',
        'licensing': 'optional dependencies and any actual database need separate license review',
        'verification_scope': 'independent synthetic example; cross-engine equivalence is not established',
    },
    'simapro': {
        'status': 'manual_guidance_only',
        'operations': [],
        'model_scope': 'human-confirmed import, Excel links or separately authorized COM evaluation',
        'native_adapter': False,
        'licensing': 'check software edition, data license and COM entitlement independently',
        'verification_scope': 'SimaPro LCIA and automation not verified for this contract',
    },
}


def capability_report():
    return {'schema_version': CAPABILITIES, 'model_spec_version': SUPPORTED_SCHEMA_VERSION,
            'request_schema': REQUEST, 'result_schema': RESULT, 'backends': BACKENDS}


def plan_request(model, model_hash, request):
    if not isinstance(request, dict) or request.get('schema_version') != REQUEST:
        raise ValueError(f'expected {REQUEST}')
    if request.keys() - FIELDS:
        raise ValueError('unsupported request fields: ' + ', '.join(sorted(request.keys() - FIELDS)))
    backend = request.get('backend')
    if not isinstance(backend, str) or backend not in BACKENDS or request.get('operation') != 'absolute_lcia':
        raise ValueError('known backend and absolute_lcia operation required')
    if request.get('model_spec_sha256') != model_hash:
        raise ValueError('model specification digest differs from request')
    errors = validate(model)
    if errors:
        raise ValueError('; '.join(errors))
    name = text(request.get('system'), 'request system')
    matches = [system for system in model['systems'] if system['name'] == name]
    if len(matches) != 1:
        raise ValueError('request system not uniquely present in model specification')
    include_inventory = request.get('include_inventory', False)
    if type(include_inventory) is not bool:
        raise ValueError('include_inventory must be boolean')
    wait = num(request.get('wait_seconds', 30), 'wait seconds')
    if wait <= 0:
        raise ValueError('wait seconds must be positive')
    gaps = placeholders(model)
    if not BACKENDS[backend]['operations']:
        status = 'backend_execution_unavailable'
    elif gaps:
        status = 'model_review_required'
    else:
        status = 'binding_required'
    return {'schema_version': PLAN, 'status': status, 'backend': backend, 'operation': 'absolute_lcia',
            'model_spec_sha256': model_hash, 'model_spec_version': model['schema_version'],
            'system': name, 'mode': matches[0]['mode'], 'functional_unit': model['functional_unit'],
            'system_boundary': model['system_boundary'], 'lcia_declaration': model['lcia'],
            'foreground_inventory': matches[0]['foreground_inventory'], 'data_policy': model['data_policy'],
            'placeholder_paths': gaps,
            'include_inventory': include_inventory, 'wait_seconds': wait, 'calculation_performed': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('capabilities')
    for command in ('plan', 'calculate'):
        command_parser = commands.add_parser(command)
        command_parser.add_argument('--model', type=Path, required=True)
        command_parser.add_argument('--request', type=Path, required=True)
        if command == 'calculate':
            command_parser.add_argument('--binding', type=Path, required=True)
            modes = command_parser.add_mutually_exclusive_group(required=True)
            modes.add_argument('--port', type=int)
            modes.add_argument('--start-local', action='store_true')
            command_parser.add_argument('--workspace', type=Path)
            command_parser.add_argument('--database')
            command_parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    args = parser.parse_args()
    try:
        if args.command == 'capabilities':
            output = capability_report()
        else:
            model_raw = args.model.read_bytes()
            model = parse_json(model_raw)
            request_raw = args.request.read_bytes()
            request = parse_json(request_raw)
            plan = plan_request(model, digest(model_raw), request)
            plan['request_sha256'] = digest(request_raw)
            if args.command == 'plan':
                output = plan
            else:
                if plan['status'] != 'binding_required':
                    raise ValueError('calculation is unavailable: ' + plan['status'])
                from openlca_adapter import execute
                output = {'schema_version': RESULT, **execute(plan, args)}
        print(json.dumps(output, ensure_ascii=False, indent=2, allow_nan=False))
        return 0
    except (OSError, ValueError, TypeError, KeyError, OverflowError, RecursionError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
