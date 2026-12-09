"""Stage and verify a treated-water research delivery from its retained input."""

import csv
from hashlib import sha256
import io
from itertools import islice
import json
import math
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from experimental_foreground import CSV_FIELDS
from research_delivery import file_sha256, json_bytes, packaged_file, valid_text, verification_summary
from treated_water_comparison import summarize_route
from treated_water_foreground import build
from validate_model_spec import parse_json

SCHEMA = 'piezolca.research-delivery/2'
INVENTORY_SCHEMA = 'piezolca.inventory/2'
INPUT_ARTIFACT = 'artifacts/foreground.json'
DELIVERY_MANIFEST = 'delivery-manifest.json'


def render_json(data):
    fragments = json.JSONEncoder(ensure_ascii=False, indent=2, allow_nan=False).iterencode(data)
    output = io.BytesIO()
    # Limit the temporary text buffer by encoding groups of fragments.
    while group := list(islice(fragments, 8192)):
        output.write(''.join(group).encode('utf-8'))
    output.write(b'\n')
    return output.getvalue()


def inventory_csv(report):
    output = io.StringIO(newline='')
    writer = csv.DictWriter(output, fieldnames=CSV_FIELDS + ['cycle_id', 'inventory_schema_version', 'amount_basis'])
    writer.writeheader()
    for flow in report['functional_unit_flows']:
        writer.writerow({
            'system': report['system'], 'stage': flow['stage'], 'flow_name': flow['flow_name'],
            'amount': flow['amount'], 'unit': flow['unit'], 'direction': flow['direction'],
            'evidence_class': flow['evidence_class'], 'source': flow['source'],
            'dataset_mapping': flow['dataset_mapping'], 'included': str(flow['included']).lower(),
            'note': flow['note'], 'activity_id': flow['activity_id'], 'overlap_group': flow['overlap_group'],
            'cycle_id': flow['cycle'] or '', 'inventory_schema_version': INVENTORY_SCHEMA,
            'amount_basis': 'per_functional_unit',
        })
    return output.getvalue().encode('utf-8')


def delivery_data(raw, input_name, identifier, license_note, *, foreground_sha256=None):
    digest = foreground_sha256 if foreground_sha256 is not None else sha256(raw).hexdigest()
    report = build(parse_json(raw))
    route = summarize_route(report)
    inventory = inventory_csv(report)
    inventory_digest = sha256(inventory).hexdigest()
    warnings = []
    if report['normalization_unavailable_reason']:
        warnings.append(report['normalization_unavailable_reason'])
    if route['operating_metering_status'] != 'complete':
        warnings.append('Declared operating meter coverage is incomplete or requires review.')
    if any(row['included'] and row['amount'] is None for row in report['functional_unit_flows']):
        warnings.append('Some included inventory amounts are unknown.')
    metadata = {
        'schema_version': 'piezolca.inventory-manifest/1',
        'inventory_schema_version': INVENTORY_SCHEMA, 'amount_basis': 'per_functional_unit',
        'inventory_sha256': inventory_digest, 'input_sha256': digest, 'input_name': input_name,
        'generator': 'treated_water_foreground', 'generator_version': '2.4.0',
        'system': report['system'], 'boundary': report['boundary'],
        'functional_unit_type': report['functional_unit']['kind'], 'functional_unit': report['functional_unit'],
        'qualifying_water_m3': report['qualifying_water_m3'],
        'normalization_unavailable_reason': report['normalization_unavailable_reason'],
        'warnings': warnings,
    }
    artifacts = {
        'foreground-report.json': render_json({**report, 'input_sha256': digest}),
        'inventory.csv': inventory,
        'inventory.csv.manifest.json': render_json(metadata),
    }
    methods = (
        '# Treated-water research delivery / 处理水量科研交付\n\n'
        'The functional unit is 1 m³ of qualifying delivered water. 功能单位为 1 m³ 合格净交付水。\n\n'
        'The retained input, foreground report and inventory include recorded conditions, water quantities, '
        'operating electricity and any supplied preparation allocation. Check the recorded scope and missing amounts.\n\n'
        '前景报告保留停机时间、净交付水量、运行用电及已声明的制备分配。数据来源和缺项随原输入保存。'
        '科学结论与环境影响需另行核验。\n\n'
        'Run `piezolca.py verify-delivery DIRECTORY` to rebuild and verify the package from its retained input.\n'
    ).encode('utf-8')
    files = {INPUT_ARTIFACT: raw, **{f'artifacts/{name}': data for name, data in artifacts.items()},
             'methods.md': methods}
    known_digests = {INPUT_ARTIFACT: digest, 'artifacts/inventory.csv': inventory_digest}
    manifest = {
        'schema_version': SCHEMA, 'case_id': identifier, 'license_note': license_note,
        'status': 'review_required', 'input_name': input_name, 'input_sha256': digest,
        'files': {name: known_digests[name] if name in known_digests else sha256(data).hexdigest()
                  for name, data in files.items()},
    }
    return artifacts, files, manifest, route


def verify_package(directory, manifest, *, recorded=None, foreground_sha256=None):
    if recorded is None:
        recorded = parse_json(packaged_file(directory, DELIVERY_MANIFEST).read_bytes())
    if json_bytes(recorded) != json_bytes(manifest):
        raise ValueError('delivery manifest differs from rebuilt case and retained input')
    for name, digest in manifest['files'].items():
        if name == INPUT_ARTIFACT and foreground_sha256 is not None:
            actual = foreground_sha256
        else:
            actual = file_sha256(packaged_file(directory, name))
        if actual != digest:
            raise ValueError(f'delivery file SHA-256 differs: {name}')
    return verification_summary(len(manifest['files']))


def verify_delivery(directory, *, recorded=None):
    directory = directory.resolve()
    if recorded is None:
        recorded = parse_json(packaged_file(directory, DELIVERY_MANIFEST).read_bytes())
    if not isinstance(recorded, dict) or recorded.get('schema_version') != SCHEMA:
        raise ValueError(f'expected {SCHEMA} delivery manifest')
    raw = packaged_file(directory, INPUT_ARTIFACT).read_bytes()
    digest = sha256(raw).hexdigest()
    if digest != recorded.get('input_sha256'):
        raise ValueError('delivery foreground SHA-256 differs from delivery manifest')
    for field in ('input_name', 'case_id', 'license_note'):
        valid_text(recorded.get(field), field)
    _, _, manifest, _ = delivery_data(
        raw, recorded['input_name'], recorded['case_id'], recorded['license_note'], foreground_sha256=digest)
    return verify_package(directory, manifest, recorded=recorded, foreground_sha256=digest)


def case_summary(case, manifest, route, verification):
    return {
        'id': case['id'], 'status': 'pass', 'input_sha256': manifest['input_sha256'], 'route': route,
        'delivery': f"{case['id']}/delivery", 'delivery_status': manifest['status'], 'verification': verification,
    }


def same_summary_value(actual, expected):
    """Compare decoded JSON with a rebuilt summary, preserving number types and signed zero."""
    pending = [(actual, expected)]
    while pending:
        left, right = pending.pop()
        kind = type(right)
        if type(left) is not kind:
            return False
        if kind is dict:
            if left.keys() != right.keys():
                return False
            pending.extend((left[key], value) for key, value in right.items())
        elif kind is list:
            if len(left) != len(right):
                return False
            pending.extend(zip(left, right))
        elif left != right:
            return False
        elif kind is float:
            if not math.isfinite(right):
                return False
            if right == 0.0 and math.copysign(1.0, left) != math.copysign(1.0, right):
                return False
    return True


def run_case(case, input_name, raw, output):
    artifacts, files, manifest, route = delivery_data(raw, input_name, case['id'], case['license_note'])
    with TemporaryDirectory(prefix='.case-', dir=output) as folder:
        stage = Path(folder).resolve()
        snapshot = stage / 'input' / input_name
        snapshot.parent.mkdir()
        snapshot.write_bytes(raw)
        for name, data in artifacts.items():
            (stage / name).write_bytes(data)

        delivery = stage / 'delivery'
        for name, data in files.items():
            path = delivery / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        (delivery / DELIVERY_MANIFEST).write_bytes(render_json(manifest))
        verification = verify_package(delivery, manifest)
        destination = output / case['id']
        if os.path.lexists(destination):
            raise FileExistsError(f"case directory already exists: {case['id']}")
        stage.rename(destination)
    return case_summary(case, manifest, route, verification)


def verify_case(output, case, result):
    identifier = case['id']
    directory = output / identifier
    name = Path(case['input']).name
    raw = packaged_file(directory, f'input/{name}').read_bytes()
    digest = sha256(raw).hexdigest()
    if digest != case['sha256']:
        raise ValueError('case input SHA-256 differs from batch-input.json')
    artifacts, _, manifest, route = delivery_data(raw, name, identifier, case['license_note'], foreground_sha256=digest)
    for relative, expected in artifacts.items():
        if packaged_file(directory, relative).read_bytes() != expected:
            raise ValueError(f'{relative} differs from the verified case input')
    verification = verify_package(directory / 'delivery', manifest)
    expected = case_summary(case, manifest, route, verification)
    if not same_summary_value(result, expected):
        raise ValueError('case summary differs from the rebuilt delivery')
    return expected
