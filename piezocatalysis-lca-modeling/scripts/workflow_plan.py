"""Portable dependency checks for the optional workflow_state CLI."""
import hashlib
import json
from pathlib import Path, PureWindowsPath
import platform
import re
import shutil
import stat
import subprocess
import sys
import tempfile
from unicodedata import normalize

PLAN = 'piezolca.workflow-plan/1'
STATE = 'piezolca.workflow-state/2'
STATE_FILE = 'workflow-state.json'
SCRIPTS = Path(__file__).resolve().parent
FOREGROUND = 'experimental_foreground.py'
FOREGROUND_FILES = (FOREGROUND, 'audit_and_scale_inventory.py', 'validate_inventory.py')


# Windows device names, including the superscript digits Windows also reserves.
# PurePath.is_reserved() is deprecated in Python 3.13 and removed in 3.15.
WINDOWS_RESERVED_NAMES = frozenset({'CON', 'PRN', 'AUX', 'NUL', 'CONIN$', 'CONOUT$'}
                                   | {prefix + digit for prefix in ('COM', 'LPT')
                                      for digit in '123456789\u00b9\u00b2\u00b3'})


def windows_reserved(name):
    """Return True when one path component names a Windows device, with or without an extension."""
    return name.partition('.')[0].partition(':')[0].rstrip(' ').upper() in WINDOWS_RESERVED_NAMES


def load_json(path, raw=None, *, parse_float=None):
    def unique(pairs):
        data = dict(pairs)
        if len(data) != len(pairs):
            raise ValueError(f'duplicate JSON key in {path}')
        return data

    return json.loads(path.read_bytes() if raw is None else raw, object_pairs_hook=unique, parse_float=parse_float)


def sha256(path):
    if not path.is_file():
        raise ValueError(f'not a regular file: {path}')
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def signature(data):
    raw = json.dumps(data, ensure_ascii=True, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(raw.encode('ascii')).hexdigest()


def fields(value, required, label):
    if not isinstance(value, dict) or set(value) != set(required.split()):
        raise ValueError(f'{label} must declare exactly these fields: {required}')


def label(value):
    return isinstance(value, str) and bool(value.strip())


def portable_path(path):
    """Compare canonically equivalent path names without rewriting file references."""
    return PureWindowsPath(normalize('NFC', str(path)))


class WorkflowPlan:
    def __init__(self, path):
        self.path = Path(path).resolve(strict=True)
        self.root = self.path.parent
        plan = load_json(self.path)
        fields(plan, 'schema_version stages', 'plan')
        stages = plan['stages']
        if plan['schema_version'] != PLAN or not isinstance(stages, dict) or not stages:
            raise ValueError('expected a portable workflow plan with named stages')
        self.stages = stages
        self.runs = {}
        for name, stage in stages.items():
            if not re.fullmatch(r'[a-z][a-z0-9_-]*', name):
                raise ValueError(f'invalid stage name: {name}')
            self.validate_stage(name, stage)
        self.order = self.topological_order()
        portable_runs = {name: portable_path(path) for name, path in self.runs.items()}
        plan_path = portable_path(self.path)
        for name, directory in portable_runs.items():
            if plan_path.is_relative_to(directory):
                raise ValueError(f'{name}: run directory contains the plan')
            for other, other_dir in portable_runs.items():
                if name != other and directory.is_relative_to(other_dir):
                    raise ValueError(f'{name}: overlapping run directories')
            stage = stages[name]
            refs = stage['inputs'] + stage['configuration']
            if stage['mode'] != 'foreground':
                refs += stage['tool']['files']
            for value in stage['context'].values():
                refs += value['files']
            for ref in refs:
                target = portable_path(self.input_path(ref).resolve())
                for owner, run in portable_runs.items():
                    if target.is_relative_to(run):
                        if owner not in stage['upstream'] or target not in {
                            run / portable_path(filename) for filename in stages[owner]['outputs']
                        }:
                            raise ValueError(f'{name}: {ref} requires a declared upstream artifact')

    def project_path(self, ref):
        if (not label(ref) or any(char in '<>:"\\|?*' or ord(char) < 32 for char in ref)
                or any(not part or part.endswith(('.', ' ')) or windows_reserved(part)
                       for part in ref.split('/'))):
            raise ValueError(f'expected a portable project-relative path: {ref!r}')
        path = self.root
        for part in ref.split('/'):
            path = path / part
            try:
                info = path.lstat()
            except (FileNotFoundError, NotADirectoryError):
                continue
            attributes = getattr(info, 'st_file_attributes', 0)
            reparse_point = getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0)
            if stat.S_ISLNK(info.st_mode) or attributes & reparse_point:
                raise ValueError(f'linked project path: {ref}')
        return path

    def input_path(self, ref):
        if isinstance(ref, dict):
            fields(ref, 'external', 'external input')
            if not label(ref['external']) or not Path(ref['external']).is_absolute():
                raise ValueError('external input needs an absolute path on this host')
            return Path(ref['external'])
        return self.project_path(ref)

    def validate_files(self, refs, *, required=False):
        if not isinstance(refs, list) or (required and not refs):
            raise ValueError('expected a declared file list')
        paths = [self.input_path(ref).resolve() for ref in refs]
        if len(set(paths)) != len(paths):
            raise ValueError('duplicate file reference')

    def validate_stage(self, name, stage):
        fields(stage, 'mode run upstream inputs configuration tool context outputs review_required', name)
        self.runs[name] = self.project_path(stage['run'])
        if stage['mode'] not in ('foreground', 'manual', 'engine') or type(stage['review_required']) is not bool:
            raise ValueError(f'{name}: invalid mode or review gate')
        for key in ('upstream', 'outputs'):
            items = stage[key]
            if (not isinstance(items, list) or not all(label(item) for item in items)
                    or len(set(items)) != len(items)):
                raise ValueError(f'{name}: expected a list of distinct {key}')
        outputs = stage['outputs']
        if not outputs or len({portable_path(item).name.casefold() for item in outputs}) != len(outputs):
            raise ValueError(f'{name}: outputs must be distinct and nonempty')
        for output in outputs:
            if output.casefold() == STATE_FILE or '/' in output:
                raise ValueError(f'{name}: invalid output name {output}')
            self.project_path(f'{stage["run"]}/{output}')
        self.validate_files(stage['inputs'])
        self.validate_files(stage['configuration'])
        tool = stage['tool']
        if stage['mode'] == 'foreground':
            if tool != FOREGROUND or len(stage['inputs']) != 1 or set(stage['outputs']) != {'foreground.json', 'inventory.csv'}:
                raise ValueError(f'{name}: foreground needs one source, {FOREGROUND} and its two standard outputs')
        else:
            fields(tool, 'name version files', f'{name}: tool')
            if not label(tool['name']) or not label(tool['version']):
                raise ValueError(f'{name}: name and version are required')
            self.validate_files(tool['files'], required=True)
        context = stage['context']
        if stage['mode'] == 'engine':
            fields(context, 'software database method', f'{name}: engine context')
            for key, value in context.items():
                fields(value, 'id files', f'{name}: {key}')
                if not label(value['id']):
                    raise ValueError(f'{name}: missing {key} identity')
                self.validate_files(value['files'], required=True)
        elif context != {}:
            raise ValueError(f'{name}: software/database context belongs to an engine stage')

    def topological_order(self):
        order, visiting, done = [], set(), set()

        def visit(name):
            if name not in self.stages:
                raise ValueError(f'unknown upstream stage: {name}')
            if name in visiting:
                raise ValueError(f'cyclic stage dependency: {name}')
            if name not in done:
                visiting.add(name)
                for upstream in self.stages[name]['upstream']:
                    visit(upstream)
                visiting.remove(name)
                done.add(name)
                order.append(name)

        for name in self.stages:
            visit(name)
        return order

    def snapshot(self, refs):
        return [{'ref': ref, 'sha256': sha256(self.input_path(ref))} for ref in refs]

    def output_snapshot(self, stage):
        return self.snapshot([f'{stage["run"]}/{name}' for name in stage['outputs']])

    def dependencies(self, name, upstream):
        stage = self.stages[name]
        tool = stage['tool']
        if stage['mode'] == 'foreground':
            tool = {'name': FOREGROUND, 'version': f'{platform.python_implementation()} {platform.python_version()}',
                    'files': {file: sha256(SCRIPTS / file) for file in FOREGROUND_FILES}}
        else:
            tool = {**tool, 'files': self.snapshot(tool['files'])}
        return {
            'stage': name, 'mode': stage['mode'], 'run': stage['run'],
            'inputs': self.snapshot(stage['inputs']),
            'configuration': self.snapshot(stage['configuration']),
            'tool': tool, 'outputs': stage['outputs'], 'review_required': stage['review_required'],
            'context': {key: {'id': value['id'], 'files': self.snapshot(value['files'])}
                        for key, value in stage['context'].items()},
            'upstream': {key: signature(upstream[key]) for key in stage['upstream']},
        }

    def approval(self, ref, name, request):
        path = self.project_path(ref)
        approval_path = portable_path(path)
        if any(approval_path.is_relative_to(portable_path(run)) for run in self.runs.values()):
            raise ValueError('store approvals outside stage run directories')
        raw = path.read_bytes()
        approval = load_json(path, raw)
        fields(approval, 'stage request reviewer', 'approval')
        if approval['stage'] != name or approval['request'] != request or not label(approval['reviewer']):
            raise ValueError(f'{name}: human approval must match the current request and identify the reviewer')
        return {'ref': ref, 'sha256': hashlib.sha256(raw).hexdigest()}

    def state_path(self, stage):
        return self.project_path(f'{stage["run"]}/{STATE_FILE}')

    def verify(self, name, expected, request, state):
        stage = self.stages[name]
        fields(state, 'schema_version stage status dependencies outputs approval legacy_sha256 error', 'stage record')
        if state['schema_version'] != STATE or state['stage'] != name or state['status'] not in ('PASS', 'FAILED'):
            raise ValueError('invalid stage record identity or status')
        fields(state['dependencies'], ' '.join(expected), 'recorded dependencies')
        prior = state['dependencies']
        reasons = [f'{key} changed' for key in expected if key != 'context' and expected[key] != prior[key]]
        if not isinstance(prior['context'], dict):
            raise ValueError('invalid recorded context')
        reasons.extend(f'{role} context changed' for role in sorted(expected['context'].keys() | prior['context'].keys())
                       if expected['context'].get(role) != prior['context'].get(role))
        if state['status'] == 'FAILED':
            return 'FAILED', [state['error'], *reasons]
        if stage['review_required']:
            try:
                if self.approval(state['approval']['ref'], name, request) != state['approval']:
                    reasons.append('approval file changed')
            except (OSError, ValueError, TypeError, KeyError) as exc:
                reasons.append(f'approval unavailable or invalid: {exc}')
        live_outputs = self.output_snapshot(stage)
        if state['outputs'] != live_outputs:
            reasons.append('output content or paths changed')
        return ('STALE', reasons) if reasons else ('PASS', [])

    def inspect(self):
        rows, verified, expected = {}, {}, {}
        for name in self.order:
            stage = self.stages[name]
            row = {'status': 'BLOCKED', 'reasons': [], 'approval_request': None}
            rows[name] = row
            missing = [key for key in stage['upstream'] if key not in verified]
            if missing:
                row['reasons'].append('upstream unavailable: ' + ', '.join(missing))
                continue
            try:
                dependencies = self.dependencies(name, verified)
                expected[name] = dependencies
                request = signature(dependencies)
                if stage['review_required']:
                    row['approval_request'] = request
            except (OSError, ValueError) as exc:
                row['reasons'].append(f'dependency unavailable: {exc}')
                continue
            try:
                path = self.state_path(stage)
                if not path.exists():
                    row.update(status='PENDING', reasons=['stage record missing'])
                    continue
                state = load_json(path)
                status, reasons = self.verify(name, dependencies, request, state)
                row.update(status=status, reasons=reasons)
                if status == 'PASS':
                    verified[name] = state
            except (OSError, ValueError, TypeError, KeyError) as exc:
                row['reasons'].append(f'stage record or output unavailable: {exc}')
        return rows, verified, expected

    def prepare(self, name, approval_ref):
        if name not in self.stages:
            raise ValueError(f'unknown stage: {name}')
        rows, verified, expected = self.inspect()
        if name not in expected:
            raise ValueError('; '.join(rows[name]['reasons']))
        stage = self.stages[name]
        if self.state_path(stage).exists():
            raise ValueError(f'{name}: an attempt is already recorded; select a new run directory')
        if bool(approval_ref) != stage['review_required']:
            raise ValueError(f'{name}: approval must be supplied exactly when the plan requires human review')
        dependencies = expected[name]
        approval = self.approval(approval_ref, name, signature(dependencies)) if approval_ref else None
        return dependencies, approval, verified

    def finish(self, name, dependencies, approval, action=None, *, legacy=None, failure=None):
        stage = self.stages[name]
        state = {'schema_version': STATE, 'stage': name, 'status': 'FAILED', 'dependencies': dependencies,
                 'outputs': [], 'approval': approval, 'legacy_sha256': legacy, 'error': None}
        try:
            if failure is not None:
                if not label(failure):
                    raise ValueError('the failure reason was empty')
                raise ValueError(failure)
            if action is not None:
                action()
            state['outputs'] = self.output_snapshot(stage)
            current = WorkflowPlan(self.path)
            _, _, expected = current.inspect()
            if expected.get(name) != dependencies:
                raise ValueError('dependencies changed during the attempt')
            if approval and self.approval(approval['ref'], name, signature(dependencies)) != approval:
                raise ValueError('approval changed during the attempt')
            state['status'] = 'PASS'
        except (OSError, ValueError) as exc:
            state['error'] = str(exc)
        with self.state_path(stage).open('x', encoding='utf-8') as stream:
            json.dump(state, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
        return state

    def resume(self, name, dependencies, approval):
        stage, directory = self.stages[name], self.runs[name]
        if stage['mode'] != 'foreground':
            raise ValueError(f'{name}: only the offline foreground operation can resume here')
        directory.mkdir(parents=True, exist_ok=False)

        def run_foreground():
            source = self.input_path(stage['inputs'][0])
            with tempfile.TemporaryDirectory(dir=directory) as temp:
                snapshot = Path(temp) / 'input.json'
                shutil.copyfile(source, snapshot)
                if sha256(snapshot) != dependencies['inputs'][0]['sha256']:
                    raise ValueError('foreground source changed before execution')
                flags = ['-I'] if sys.flags.isolated else []
                command = [sys.executable, *flags, '-X', 'utf8', str(SCRIPTS / FOREGROUND), str(snapshot),
                           '--inventory-csv', str(directory / 'inventory.csv')]
                result = subprocess.run(command, capture_output=True, check=False)
            if result.returncode:
                error = result.stderr.decode('utf-8', errors='replace').strip()
                raise ValueError(f'foreground exited {result.returncode}: {error}')
            (directory / 'foreground.json').write_bytes(result.stdout)

        return self.finish(name, dependencies, approval, run_foreground)

    def migrate(self, name, legacy, dependencies, approval, verified, legacy_check):
        stage = self.stages[name]
        if stage['mode'] == 'foreground':
            raise ValueError('migrate into a manual stage; automatic tool provenance cannot be inferred')
        legacy_hash = sha256(legacy)
        old = load_json(legacy)
        result = legacy_check(legacy)
        if result['file_integrity'] != 'PASS' or old['stage'] != name:
            raise ValueError('legacy record is stale or its stage does not match')
        files = dependencies['inputs'] + dependencies['configuration'] + dependencies['tool']['files']
        for entry in dependencies['context'].values():
            files += entry['files']
        declared = {(self.input_path(item['ref']).resolve(), item['sha256']) for item in files}
        recorded = {(Path(item['path']).resolve(), item['sha256']) for item in old['inputs']}
        old_upstream = {item['sha256']: Path(item['path']) for item in old['dependencies']}
        new_upstream = {verified[key]['legacy_sha256']: key for key in stage['upstream']}
        if old_upstream.keys() != new_upstream.keys() or len(old_upstream) != len(old['dependencies']):
            raise ValueError('legacy upstream records must match the portable declarations exactly')
        for fingerprint, old_path in old_upstream.items():
            key = new_upstream[fingerprint]
            past = load_json(old_path)
            for item in past['outputs']:
                original = (Path(item['path']).resolve(), item['sha256'])
                portable = (self.runs[key] / original[0].name, item['sha256'])
                if original in recorded and original not in declared and portable in declared:
                    recorded.remove(original)
                    recorded.add(portable)
        if declared != recorded:
            raise ValueError('legacy inputs must match the portable declarations exactly')
        outputs = {Path(item['path']).name: item for item in old['outputs']}
        if len(outputs) != len(old['outputs']) or set(outputs) != set(stage['outputs']):
            raise ValueError('legacy output basenames must match the declared outputs')
        directory = self.runs[name]
        directory.mkdir(parents=True, exist_ok=False)

        def copy_outputs():
            for filename, item in outputs.items():
                destination = directory / filename
                shutil.copyfile(item['path'], destination)
                if sha256(destination) != item['sha256']:
                    raise ValueError(f'legacy output changed while copying: {filename}')
            if sha256(legacy) != legacy_hash or legacy_check(legacy)['file_integrity'] != 'PASS':
                raise ValueError('legacy record or dependencies changed during migration')

        return self.finish(name, dependencies, approval, copy_outputs, legacy=legacy_hash)


def add_commands(sub):
    for command in ('plan', 'status', 'resume', 'capture', 'migrate'):
        parser = sub.add_parser(command)
        parser.add_argument('manifest', type=Path)
        if command in ('resume', 'capture', 'migrate'):
            parser.add_argument('stage')
            parser.add_argument('--approval', help='project-relative human approval JSON')
        if command == 'migrate':
            parser.add_argument('legacy', type=Path)
        if command == 'capture':
            parser.add_argument('--failure', help='record a separate manual run as failed with this reason')


def plan_report(manifest, *, include_actions=True):
    workflow = WorkflowPlan(manifest)
    rows, _, _ = workflow.inspect()
    if include_actions:
        for name, row in rows.items():
            if row['status'] != 'PASS':
                row['action'] = {
                    'foreground': 'resume in a fresh run directory once dependencies and review are ready',
                    'manual': 'produce the declared outputs separately and capture them',
                    'engine': 'obtain engine authorization separately and capture existing outputs',
                }[workflow.stages[name]['mode']]
    result = {'stages': rows, 'scientific_review': 'NOT_EVALUATED',
              'scope': 'Declared file contents and identities only'}
    return result, 0 if all(row['status'] == 'PASS' for row in rows.values()) else 2


def run_command(args, legacy_check):
    if args.command in ('plan', 'status'):
        return plan_report(args.manifest, include_actions=args.command == 'plan')

    workflow = WorkflowPlan(args.manifest)
    name = args.stage
    dependencies, approval, verified = workflow.prepare(name, args.approval)
    if args.command == 'resume':
        state = workflow.resume(name, dependencies, approval)
    elif args.command == 'migrate':
        state = workflow.migrate(name, args.legacy, dependencies, approval, verified, legacy_check)
    else:
        if workflow.stages[name]['mode'] == 'foreground':
            raise ValueError('use resume to record automatic foreground tool provenance')
        if not workflow.runs[name].is_dir():
            raise ValueError('capture requires an existing run directory with separately produced outputs')
        state = workflow.finish(name, dependencies, approval, failure=args.failure)
    status = state['status']
    return {'stage': name, 'status': status, 'error': state['error'],
            'scientific_review': 'NOT_EVALUATED'}, 0 if status == 'PASS' else 2
