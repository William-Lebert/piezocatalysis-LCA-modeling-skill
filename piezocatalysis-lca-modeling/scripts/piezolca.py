#!/usr/bin/env python3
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    inspect = commands.add_parser('doctor', help='report offline capabilities and optional openLCA prerequisites')
    inspect.add_argument('--openlca-app', type=Path, help='path to the installed macOS openLCA app')
    inspect.add_argument('--workspace', type=Path, help='existing openLCA workspace')
    inspect.add_argument('--database', help='existing database name within the workspace')
    plan = commands.add_parser('plan', help='report which stages need review or rerunning')
    plan.add_argument('manifest', type=Path, help='portable workflow manifest')
    batch = commands.add_parser('batch', help='build a local batch of cyclic or treated-water foregrounds')
    batch.add_argument('manifest', type=Path, help='foreground batch manifest')
    batch.add_argument('--output-dir', type=Path, required=True, help='new directory for batch results')
    preflight = commands.add_parser('preflight-batch', help='check a batch manifest and input digests without writing')
    preflight.add_argument('manifest', type=Path, help='foreground batch manifest')
    verification = commands.add_parser('verify-batch', help='check a saved foreground batch without writing files')
    verification.add_argument('directory', type=Path, help='existing batch output directory')
    verification.add_argument('--evidence', action='store_true', help='include the verified batch summary')
    delivery = commands.add_parser('verify-delivery', help='verify a saved single-case research delivery')
    delivery.add_argument('directory', type=Path, help='existing delivery directory')
    review = commands.add_parser('review', help='diagnose research evidence without recalculating')
    review.add_argument('--experiments', type=Path, help='experimental_quality campaign JSON')
    review.add_argument('--calculation', type=Path, help='saved openlca_readonly calculation JSON')
    review.add_argument('--port', type=int, help='existing local IPC server for live checks only')
    review.add_argument('--foreground-mapping', type=Path, help='CSV used for the saved calculation')
    review.add_argument('--flow-id', action='append', help='flow UUID for factor checks, repeatable')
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
        else:
            from foreground_batch import run_batch
            try:
                result, code = run_batch(args.manifest, args.output_dir)
            except KeyboardInterrupt as exc:
                print(f'ERROR: {str(exc) or "batch interrupted"}', file=sys.stderr)
                return 130
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=args.command != 'review'))
        return code
    except (OSError, ValueError, TypeError, KeyError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
