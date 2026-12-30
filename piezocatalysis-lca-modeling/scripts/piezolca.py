#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Upstream: Piezocatalysis LCA Modeling Skill by Xiaoyu Pu (ORCID 0009-0002-3687-7560).
# https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill — see CITATION.cff for the version used.
"""Inspect the local environment, plan workflows, review evidence and run or verify foreground batches."""
import argparse
import json
from pathlib import Path
import platform
import sys

# Isolated Python omits the script directory. Resolve it once before dispatch.
if __name__ == '__main__' and sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from backend_contract import capability_report
from cli_operations import CAPABILITIES
from openlca_local_launch import validate_inputs
from workflow_plan import plan_report


def doctor(app, workspace, database):
    requested = (app is not None, workspace is not None, database is not None)
    if any(requested) and not all(requested):
        raise ValueError('provide --openlca-app, --workspace and --database together')

    preflight = {
        'status': 'NOT_EVALUATED',
        'reason': 'supply the app, workspace and database to check guarded macOS openLCA',
    }
    if all(requested):
        try:
            validate_inputs(app, workspace, database)
        except (OSError, ValueError) as exc:
            preflight = {'status': 'BLOCKED', 'reason': str(exc)}
        else:
            preflight = {'status': 'PASS', 'reason': 'declared app and database passed static launcher checks'}

    report = {
        'schema_version': 'piezolca.doctor/1',
        'python': platform.python_version(),
        'platform': sys.platform,
        'architecture': platform.machine(),
        'workflow_plan': {'status': 'AVAILABLE', 'command': 'piezolca.py plan MANIFEST'},
        'capabilities': capability_report(),
        'guarded_openlca_preflight': preflight,
        'scope': 'Static checks only; no IPC, database clone, calculation or scientific review',
    }
    return report, 2 if preflight['status'] == 'BLOCKED' else 0


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    types = {'path': Path, 'integer': int, 'string': None}
    for op in CAPABILITIES['operations']:
        command = commands.add_parser(op['id'], help=op['help'])
        for arg in op['arguments']:
            name = arg['name']
            kwargs = {'help': arg['help'], 'default': arg['default']}
            if name.startswith('--'):
                kwargs['required'] = arg['required']
            if arg['type'] == 'flag':
                kwargs['action'] = 'store_true'
            else:
                kwargs['type'] = types[arg['type']]
                if arg.get('repeatable'):
                    kwargs['action'] = 'append'
            command.add_argument(name, **kwargs)
    return parser


def main():
    parser = build_parser()
    args = parser.parse_args()

    try:
        if args.command == 'doctor':
            result, code = doctor(args.openlca_app, args.workspace, args.database)
        elif args.command == 'review':
            from research_review import review_evidence
            result, code = review_evidence(experiments=args.experiments, calculation=args.calculation,
                                           mapping=args.foreground_mapping, flow_ids=args.flow_id,
                                           port=args.port)
        elif args.command == 'plan':
            result, code = plan_report(args.manifest)
        elif args.command == 'preflight-batch':
            from foreground_batch import preflight_batch
            result, code = preflight_batch(args.manifest)
        elif args.command == 'verify-batch':
            from foreground_batch import verify_batch
            result, code = verify_batch(args.directory, include_summary=args.evidence)
        elif args.command == 'verify-delivery':
            from research_delivery import packaged_file, verify
            from treated_water_delivery import DELIVERY_MANIFEST, SCHEMA, verify_delivery
            from validate_model_spec import parse_json
            directory = args.directory.resolve()
            manifest = parse_json(packaged_file(directory, DELIVERY_MANIFEST).read_bytes())
            if isinstance(manifest, dict) and manifest.get('schema_version') == SCHEMA:
                result = verify_delivery(directory, recorded=manifest)
            else:
                result = verify(directory, recorded=manifest)
            code = 0
        elif args.command == 'screen-pair':
            from treated_water_screen import screen_pair
            try:
                report = screen_pair(args.directory, args.spec)
                text = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)
                # A redirected JSON report must be UTF-8 regardless of the terminal encoding.
                if hasattr(sys.stdout, 'buffer'):
                    sys.stdout.buffer.write((text + '\n').encode('utf-8'))
                else:
                    print(text)
                return 0
            except KeyboardInterrupt:
                print('ERROR: screen-pair interrupted', file=sys.stderr)
                return 130
            except (RecursionError, OverflowError) as exc:
                raise ValueError(f'invalid screen input or numeric range: {exc}') from exc
        elif args.command == 'batch':
            from foreground_batch import run_batch
            try:
                result, code = run_batch(args.manifest, args.output_dir)
            except KeyboardInterrupt as exc:
                print(f'ERROR: {str(exc) or "batch interrupted"}', file=sys.stderr)
                return 130
        else:
            parser.error('unsupported command')
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=args.command != 'review'))
        return code
    except (OSError, ValueError, TypeError, KeyError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
