"""Run declared cyclic foregrounds and verify their local research deliveries."""

from contextlib import ExitStack
import csv
from hashlib import sha256
import json
import os
from pathlib import Path, PureWindowsPath
import re
from shutil import rmtree
import subprocess
import sys
from tempfile import TemporaryDirectory

from cyclic_foreground import build as build_cyclic_foreground, finite_sum
from research_delivery import (
    SCHEMA as DELIVERY_SCHEMA, artifact_location, assemble, decode_json, file_sha256, json_bytes,
    packaged_file, valid_text, verification_summary, verify, verify_delivery_files,
)
from scenario_comparability import assess
from workflow_plan import fields, load_json, windows_reserved


SCHEMA = 'piezolca.foreground-batch/1'
RESULT_SCHEMA = 'piezolca.foreground-batch-result/1'
WATER_SCHEMA = 'piezolca.foreground-batch/2'
WATER_RESULT_SCHEMA = 'piezolca.foreground-batch-result/2'
PREFLIGHT_SCHEMA = 'piezolca.foreground-batch-preflight/1'
FAILURE_RECORDS = 'batch-failures.json'
CASE_FIELDS = {'id', 'input', 'sha256', 'license_note'}
WATER_SUMMARY_FIELDS = {'schema_version', 'manifest_sha256', 'lcia_status', 'failure_count', 'cases', 'comparability'}
FOREGROUND_TOOL = Path(__file__).with_name('cyclic_foreground.py')


def read_batch(manifest, raw):
    data = load_json(manifest, raw)
    water = isinstance(data, dict) and data.get('schema_version') == WATER_SCHEMA
    fields(data, 'schema_version cases pairs' if water else 'schema_version cases', 'batch manifest')
    if data['schema_version'] not in (SCHEMA, WATER_SCHEMA) or not isinstance(data['cases'], list) or not data['cases']:
        raise ValueError(f'expected {SCHEMA} or {WATER_SCHEMA} with a nonempty cases list')

    seen = set()
    for case in data['cases']:
        allowed = CASE_FIELDS if water else CASE_FIELDS | {'mapping_scope'}
        if not isinstance(case, dict) or not CASE_FIELDS <= set(case) <= allowed:
            raise ValueError('case needs id, input, sha256 and license_note; mapping_scope is supported in /1')
        identifier = case['id']
        if (not isinstance(identifier, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]*', identifier)
                or windows_reserved(identifier)):
            raise ValueError(f'invalid case ID: {identifier!r}')
        folded = identifier.casefold()
        if folded in seen:
            raise ValueError(f'duplicate case ID ignoring letter case: {identifier}')
        seen.add(folded)

        source = case['input']
        if not isinstance(source, str) or not source.strip():
            raise ValueError(f'{identifier}: input must be a manifest-relative file')
        if (PureWindowsPath(source).anchor or '\\' in source
                or any(part in ('', '.', '..') for part in source.split('/'))):
            raise ValueError(f'{identifier}: input must be a manifest-relative file')
        if not isinstance(case['sha256'], str) or not re.fullmatch(r'[a-f0-9]{64}', case['sha256']):
            raise ValueError(f'{identifier}: sha256 must be 64 lowercase hexadecimal digits')
        valid_text(case['license_note'], f'{identifier} license_note')
        if 'mapping_scope' in case:
            valid_text(case['mapping_scope'], f'{identifier} mapping_scope')
    if water:
        from treated_water_comparison import validate_pairs
        validate_pairs(data['pairs'], {case['id'] for case in data['cases']})
    return data


def check_case_input(case, root):
    """Read the input once and retain its actual digest even on a mismatch."""
    try:
        raw = (root / case['input']).read_bytes()
    except (OSError, ValueError, TypeError, OverflowError) as exc:
        return None, None, str(exc)
    digest = sha256(raw).hexdigest()
    if digest != case['sha256']:
        return None, digest, 'input SHA-256 differs from the batch manifest'
    return raw, digest, None


def case_failure(case, reason, observed_sha256):
    failure = {'id': case['id'], 'status': 'failed', 'expected_input_sha256': case['sha256'],
               'reason': reason}
    if observed_sha256 is not None:
        failure['input_sha256'] = observed_sha256
    return failure


def preflight_batch(manifest):
    """Check the manifest and input bytes without building foregrounds or writing artifacts."""
    manifest_bytes = manifest.read_bytes()
    batch = read_batch(manifest, manifest_bytes)
    results, failures = [], 0
    for case in batch['cases']:
        _, digest, error = check_case_input(case, manifest.parent)
        if error is None:
            results.append({'id': case['id'], 'status': 'pass', 'input_sha256': digest})
        else:
            results.append(case_failure(case, error, digest))
            failures += 1
    return {
        'schema_version': PREFLIGHT_SCHEMA,
        'manifest_sha256': sha256(manifest_bytes).hexdigest(),
        'case_count': len(results),
        'failure_count': failures,
        'cases': results,
    }, 2 if failures else 0


def verify_batch(output, *, include_summary=False, water_pair_id=None):
    """Verify the whole batch. A pair ID retains extra /2 evidence for internal service checks."""
    output = output.resolve()
    summary_path = output / 'summary.json'
    raw_summary = summary_path.read_bytes() if water_pair_id is not None else None
    summary = load_json(summary_path, raw_summary)
    summary_digest = sha256(raw_summary).hexdigest() if raw_summary is not None else None
    del raw_summary
    if not isinstance(summary, dict) or summary.get('schema_version') not in (RESULT_SCHEMA, WATER_RESULT_SCHEMA):
        raise ValueError('unsupported batch result schema in summary.json')
    manifest = output / 'batch-input.json'
    raw = manifest.read_bytes()
    digest = sha256(raw).hexdigest()
    if summary.get('manifest_sha256') != digest:
        raise ValueError('summary manifest SHA-256 differs from batch-input.json')
    batch = read_batch(manifest, raw)
    cases = batch['cases']
    water = batch['schema_version'] == WATER_SCHEMA
    if summary['schema_version'] != (WATER_RESULT_SCHEMA if water else RESULT_SCHEMA):
        raise ValueError('batch result schema differs from batch-input.json')
    results = summary.get('cases')
    if (not isinstance(results, list)
            or [row.get('id') if isinstance(row, dict) else None for row in results]
            != [case['id'] for case in cases]):
        raise ValueError('summary case IDs differ from batch-input.json')

    # Retain only the requested pair's extra evidence, but still verify the entire batch.
    evidence = {}
    selected = ()
    if water and water_pair_id is not None:
        pair = next((item for item in batch['pairs'] if item['id'] == water_pair_id), None)
        if pair is not None:
            selected = (pair['pc'], pair['ppc'])
    successful, failed = [], []
    for case, result in zip(cases, results, strict=True):
        if result.get('status') == 'pass':
            if water:
                from treated_water_delivery import verify_case
                try:
                    verified = verify_case(output, case, result,
                                           evidence=evidence if case['id'] in selected else None)
                except (OSError, RuntimeError, ValueError, TypeError, KeyError, OverflowError) as exc:
                    raise ValueError(f"{case['id']}: {exc}") from exc
            else:
                verified = verify_case_delivery(output, case, result)
            successful.append((case, verified))
            continue
        if (result.get('status') != 'failed' or result.get('expected_input_sha256') != case['sha256']
                or not isinstance(result.get('reason'), str)):
            raise ValueError(f"{case['id']}: invalid case status or failure record in summary.json")
        if os.path.lexists(output / case['id']):
            raise ValueError(f"{case['id']}: failed case has saved case output")
        failed.append(result)

    failures = len(failed)
    reported_failures = summary.get('failure_count')
    if type(reported_failures) is not int or reported_failures != failures:
        raise ValueError('summary failure_count differs from case results')
    verify_failure_records(output, summary, failed, required=water and bool(failed))
    verify_summary_field(summary, 'comparability', batch_comparison(batch, successful))
    if water:
        expected_fields = WATER_SUMMARY_FIELDS | ({'failure_records_sha256'} if failed else set())
        if summary.keys() != expected_fields:
            raise ValueError('treated-water batch summary fields differ from the expected layout')
        verify_summary_field(summary, 'lcia_status', 'NOT_RUN')
    result = {
        'status': 'complete_with_failures' if failures else 'complete',
        'manifest_sha256': digest,
        'case_count': len(cases),
        'failure_count': failures,
    }
    if include_summary:
        result['summary'] = summary
    if water_pair_id is not None:
        result['summary_sha256'] = summary_digest
        result['water_evidence'] = evidence
    return result, 2 if failures else 0


def verify_failure_records(output, summary, failed, required=False):
    if not required and 'failure_records_sha256' not in summary and not os.path.lexists(output / FAILURE_RECORDS):
        return  # Older batches recorded failures only in summary.json.
    try:
        records = packaged_file(output, FAILURE_RECORDS).read_bytes()
    except ValueError as exc:
        raise ValueError(f'batch failure records file missing or changed: {FAILURE_RECORDS}') from exc
    if sha256(records).hexdigest() != summary.get('failure_records_sha256'):
        raise ValueError(f'summary failure records SHA-256 differs from {FAILURE_RECORDS}')
    if records != json_bytes(failed):
        raise ValueError(f'summary failure records differ from {FAILURE_RECORDS}')


def verify_summary_field(summary, key, expected):
    try:
        actual = json_bytes(summary[key])
    except (KeyError, ValueError) as exc:
        raise ValueError(f'invalid or missing summary {key}') from exc
    if actual != json_bytes(expected):
        raise ValueError(f'summary {key} differs from verified case data')


def verify_case_delivery(output, case, result):
    identifier = case['id']
    relative = f'{identifier}/delivery'
    if result.get('delivery') != relative or result.get('input_sha256') != case['sha256']:
        raise ValueError(f'{identifier}: delivery path or input SHA-256 differs from batch-input.json')
    delivery = output / relative
    try:
        if delivery.resolve() != delivery:
            raise ValueError('delivery directory is not at its recorded location')
        paths, hashes, delivery_status = verify_delivery_files(delivery)
        foreground = artifact_location('foreground', case['input'])
        if paths['foreground'] != foreground:
            raise ValueError('delivery file missing or changed: ' + foreground)
        if hashes['foreground'] != case['sha256']:
            raise ValueError('delivery foreground SHA-256 differs from batch-input.json')
        foreground_summary = summarize_foreground(verify_case_files(delivery.parent, case, paths, hashes))
        for key, expected in foreground_summary.items():
            verify_summary_field(result, key, expected)
        verify_summary_field(result, 'delivery_status', delivery_status)
        verify_summary_field(result, 'verification', verification_summary(len(paths)))
        return foreground_summary
    except (OSError, RuntimeError, ValueError, TypeError, KeyError, OverflowError) as exc:
        raise ValueError(f'{identifier}: {exc}') from exc


def verify_case_files(directory, case, paths, hashes):
    def case_file(relative):
        try:
            return packaged_file(directory, relative)
        except ValueError as exc:
            raise ValueError(f'batch case file missing or changed: {relative}') from exc

    snapshot = f"input/{Path(case['input']).name}"
    raw = case_file(snapshot).read_bytes()
    if sha256(raw).hexdigest() != case['sha256']:
        raise ValueError(f'{snapshot} SHA-256 differs from batch-input.json')

    for relative, role in (('inventory.csv', 'inventory'),
                           ('inventory.csv.manifest.json', 'inventory_manifest')):
        expected_path = artifact_location(role, relative)
        if paths[role] != expected_path:
            raise ValueError(f'delivery {role} path differs from batch layout (expected {expected_path})')
        if file_sha256(case_file(relative)) != hashes[role]:
            raise ValueError(f'{relative} SHA-256 differs from the verified delivery copy')

    # Derive the expected report from the verified input to retain the existing batch format.
    relative = 'foreground-report.json'
    report_path = case_file(relative)
    try:
        report = json_bytes(load_json(report_path))
    except ValueError as exc:
        raise ValueError(f'{relative}: {exc}') from exc
    expected = build_cyclic_foreground(decode_json(raw))
    if report != json_bytes(expected):
        raise ValueError(f'{relative} differs from the verified input snapshot')
    return expected


def check_inputs_outside_output(cases, root, output):
    output = output.resolve()
    depth = len(output.parts)
    for case in cases:
        try:
            parts = (root / case['input']).resolve().parts
            # The output directory is empty but already exists, so the filesystem can
            # compare identity even when the declared path uses different casing.
            overlaps = len(parts) >= depth and Path(*parts[:depth]).samefile(output)
        except (OSError, RuntimeError, ValueError):
            # Individual input read errors are reported while processing cases.
            continue
        if overlaps:
            raise ValueError(f'{case["id"]}: batch output would contain its declared input {case["input"]!r}')


def summarize_foreground(report):
    included = [row for row in report['functional_unit_flows'] if row['included']]
    energy = [row['amount'] for row in included if row['kind'] == 'energy']
    return {
        'functional_unit': report['functional_unit'],
        'boundary': report['boundary'],
        'inventory_rows': len(report['functional_unit_flows']),
        'inventory_energy_kwh_per_fu': finite_sum(energy, 'inventory electricity') if energy else None,
        'unknown_included_amounts': sum(row['amount'] is None for row in included),
        'warnings': report['warnings'],
    }


def run_case(case, input_name, raw, output):
    with TemporaryDirectory(prefix='.case-', dir=output) as temp:
        stage = Path(temp)
        # Use the verified bytes and preserve the filename recorded by the inventory tool.
        snapshot = stage / 'input' / input_name
        snapshot.parent.mkdir()
        snapshot.write_bytes(raw)
        inventory = stage / 'inventory.csv'
        completed = subprocess.run(
            [sys.executable, '-B', '-X', 'utf8', str(FOREGROUND_TOOL), str(snapshot),
             '--inventory-csv', str(inventory)], capture_output=True, check=False,
        )
        if completed.returncode:
            errors = completed.stderr.decode('utf-8', errors='replace').strip().splitlines()
            reason = errors[-1] if errors else 'no error message returned'
            raise ValueError(f'foreground exited {completed.returncode}: {reason}')
        report = json.loads(completed.stdout)
        (stage / 'foreground-report.json').write_bytes(completed.stdout)
        spec = {
            'schema_version': DELIVERY_SCHEMA,
            'title': case['id'],
            'license_note': case['license_note'],
            'artifacts': {
                'foreground': snapshot.relative_to(stage).as_posix(),
                'inventory': inventory.name,
                'inventory_manifest': inventory.name + '.manifest.json',
            },
        }
        delivery = stage / 'delivery'
        assembled = assemble(spec, stage, delivery)
        verification = verify(delivery)
        result = {
            'id': case['id'],
            'status': 'pass',
            'input_sha256': case['sha256'],
            **summarize_foreground(report),
            'delivery': f"{case['id']}/delivery",
            'delivery_status': assembled['status'],
            'verification': verification,
        }
        destination = output / case['id']
        if os.path.lexists(destination):
            raise FileExistsError(f'case directory already exists: {case["id"]}')
        stage.rename(destination)
    return result


def remove_batch_artifact(path, remove, cleanup_errors):
    try:
        remove(path)
    except OSError as exc:
        cleanup_errors.append(f'{path}: {exc}')


def run_batch(manifest, output):
    manifest_bytes = manifest.read_bytes()
    batch = read_batch(manifest, manifest_bytes)
    cleanup_errors = []
    try:
        with ExitStack() as rollback:
            def on_rollback(path, remove):
                rollback.callback(remove_batch_artifact, path, remove, cleanup_errors)

            output.mkdir(mode=0o700)
            on_rollback(output, Path.rmdir)
            check_inputs_outside_output(batch['cases'], manifest.parent, output)
            result, code = write_batch(batch, manifest.parent, manifest_bytes, output, on_rollback)
            pending = output / '.summary.json.pending'
            summary_bytes = (json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf-8')
            write_batch_file(pending, summary_bytes, on_rollback)
            publish_summary(pending, output / 'summary.json', rollback)
        return result, code
    except (OSError, ValueError, TypeError, KeyError, KeyboardInterrupt) as exc:
        if not cleanup_errors:
            raise
        details = f'batch cleanup incomplete for {output}\n' + '\n'.join(cleanup_errors)
        if isinstance(exc, KeyboardInterrupt):
            raise KeyboardInterrupt(f'{str(exc) or "batch interrupted"}\n{details}') from exc
        raise OSError(f'{exc}\n{details}') from exc


def write_batch_file(path, data, on_rollback):
    with path.open('xb') as stream:
        on_rollback(path, Path.unlink)
        stream.write(data)


def publish_summary(pending, destination, rollback):
    if os.path.lexists(destination):
        raise FileExistsError(f'batch summary already exists: {destination}')
    pending_stat = pending.stat()
    try:
        pending.rename(destination)
        rollback.pop_all()
    except KeyboardInterrupt:
        try:
            published_stat = destination.lstat()
        except FileNotFoundError:
            pass
        else:
            # An interrupt can arrive after the OS has committed the rename.
            if os.path.samestat(pending_stat, published_stat):
                rollback.pop_all()
        raise


def write_batch(batch, root, manifest_bytes, output, on_rollback):
    write_batch_file(output / 'batch-input.json', manifest_bytes, on_rollback)
    water = batch['schema_version'] == WATER_SCHEMA
    process_case = run_case
    if water:
        from treated_water_delivery import run_case as process_case
    results, successful, failed = [], [], []
    for case in batch['cases']:
        input_bytes, observed_sha256, error = check_case_input(case, root)
        if error is not None:
            failure = case_failure(case, error, observed_sha256)
            results.append(failure)
            failed.append(failure)
            continue
        try:
            result = process_case(case, Path(case['input']).name, input_bytes, output)
        except (OSError, ValueError, TypeError, KeyError, OverflowError, csv.Error) as exc:
            failure = case_failure(case, str(exc), observed_sha256)
            results.append(failure)
            failed.append(failure)
            continue

        on_rollback(output / case['id'], rmtree)
        results.append(result)
        successful.append((case, result))

    failures = len(failed)
    summary = {
        'schema_version': WATER_RESULT_SCHEMA if water else RESULT_SCHEMA,
        'manifest_sha256': sha256(manifest_bytes).hexdigest(),
        'lcia_status': 'NOT_RUN',
        'failure_count': failures,
        'cases': results,
        'comparability': batch_comparison(batch, successful),
    }
    if failed:
        records = json_bytes(failed)
        write_batch_file(output / FAILURE_RECORDS, records, on_rollback)
        summary['failure_records_sha256'] = sha256(records).hexdigest()
    return summary, 2 if failures else 0


def batch_comparison(batch, successful):
    if batch['schema_version'] == WATER_SCHEMA:
        from treated_water_comparison import summarize_pairs
        return summarize_pairs(batch['pairs'], successful)
    return summarize_comparability(successful)


def summarize_comparability(successful):
    contexts = []
    for case, foreground in successful:
        unit = foreground['functional_unit']
        context = {
            'id': case['id'],
            'functional_unit_type': 'apparent_pollutant_removal',
            'functional_unit': f"{float(unit['value']):.17g} {unit['unit']}",
            'system_boundary': foreground['boundary'],
        }
        if 'mapping_scope' in case:
            context['mapping_scope'] = case['mapping_scope']
        contexts.append(context)

    if len(contexts) >= 2:
        comparison = assess({'cases': contexts})
    else:
        comparison = {'status': 'not_evaluated', 'ranking_permitted_by_context_check': False,
                      'reason': 'fewer than two completed cases'}
    comparison['case_ids'] = [context['id'] for context in contexts]
    return comparison
