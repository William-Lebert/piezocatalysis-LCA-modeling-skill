#!/usr/bin/env python3
"""Inspect the local environment and plan workflows without running LCA."""
import argparse
import json
from pathlib import Path
import platform
import sys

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
    args = parser.parse_args()

    try:
        if args.command == 'doctor':
            result, code = doctor(args.openlca_app, args.workspace, args.database)
        else:
            result, code = plan_report(args.manifest)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return code
    except (OSError, ValueError, TypeError, KeyError) as exc:
        print(f'ERROR: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
