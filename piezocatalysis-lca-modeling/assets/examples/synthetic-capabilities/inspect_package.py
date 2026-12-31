"""Example consumer policy. Run a trusted copy. No imports from or execution of the selected Skill."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile


PRODUCT = 'piezocatalysis-lca-modeling'
ENTRY = 'scripts/piezolca.py'
RELEASE_270 = '76143d6a44e7b0d0ee01ca79304004d170ded49fa24c697361e0a1337817c583'
# Frozen v2.7.0 compatibility table and this consumer's independent permission boundary.
LEGACY = {'doctor', 'plan', 'preflight-batch', 'batch', 'verify-batch', 'verify-delivery', 'review'}
OFFLINE = LEGACY | {'screen-pair'}


def _unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('duplicate field in declaration')
    return obj


def pinned_bytes(archive, archive_sha256):
    """Read once and compare with the expected hash from an independent trusted source."""
    raw = Path(archive).read_bytes()
    if sha256(raw).hexdigest() != archive_sha256:
        raise ValueError('archive digest mismatch')
    return raw


def inspect_package(archive, skill, *, version, archive_sha256, operation):
    """Check a pinned ZIP and the extracted installation before using a locally defined argument list."""
    raw = pinned_bytes(archive, archive_sha256)
    allowed = LEGACY if version == '2.7.0' else OFFLINE
    if version not in ('2.7.0', '2.8.0') or operation not in allowed:
        raise ValueError('unapproved version or operation')
    if version == '2.7.0' and archive_sha256 != RELEASE_270:
        raise ValueError('unrecognized legacy release')

    skill = Path(skill)
    if skill.is_symlink() or not skill.is_dir():
        raise ValueError('expected an extracted Skill directory')
    with ZipFile(BytesIO(raw)) as package:
        prefix = PRODUCT + '/'
        if prefix + ENTRY not in package.namelist():
            prefix = PRODUCT + '-skill/' + prefix
        files = {name[len(prefix):]: name for name in package.namelist()
                 if name.startswith(prefix) and not name.endswith('/')}
        if ENTRY not in files or len(set(package.namelist())) != len(package.namelist()):
            raise ValueError('missing entrypoint or duplicate ZIP member')
        target = '--legacy-skill' if version == '2.7.0' else '--skill'
        recovery = (f'Extract the same verified ZIP into a fresh directory, update {target}, '
                    'and choose a new --output-dir.')
        extra_bytecode = False
        for path in skill.rglob('*'):
            if path.is_symlink():
                raise ValueError(f'unexpected link in Skill. {recovery}')
            if path.is_dir():
                continue
            name = files.pop(path.relative_to(skill).as_posix(), None)
            if name is None:
                # Defer rejection so a cache cannot hide a changed or missing original.
                if path.parent.name == '__pycache__' and path.suffix == '.pyc' and path.is_file():
                    extra_bytecode = True
                    continue
                raise ValueError(f'installation differs from archive (unexpected file). {recovery}')
            if not path.is_file() or path.read_bytes() != package.read(name):
                raise ValueError(f'installation differs from archive (changed file). {recovery}')
        if files:
            raise ValueError(f'incomplete installation. {recovery}')
        if extra_bytecode:
            raise ValueError(f'installation differs from archive (extra Python bytecode in __pycache__). '
                             f'{recovery} Use python -B to prevent new cache files.')
        if version == '2.7.0':
            return skill / ENTRY
        declaration = prefix + 'assets/capabilities.json'
        if declaration not in package.namelist():
            raise ValueError('missing declaration')
        data = json.loads(package.read(declaration), object_pairs_hook=_unique)

    if (not isinstance(data, dict) or data.get('schema_version') != 'piezolca.capabilities/1'
            or data.get('product') != PRODUCT or data.get('software_version') != version
            or data.get('entrypoint') != ENTRY):
        raise ValueError('unexpected format, version or entrypoint')
    operations = data.get('operations')
    if (not isinstance(operations, list) or len(operations) != len(OFFLINE)
            or any(not isinstance(op, dict) or not isinstance(op.get('id'), str) for op in operations)
            or {op['id'] for op in operations} != OFFLINE):
        raise ValueError('missing, duplicate or unknown operation')
    selected = next(op for op in operations if op['id'] == operation)
    if operation == 'screen-pair' and (
            selected.get('input') != ['piezolca.foreground-batch-result/2', 'piezolca.pair-screen-spec/1']
            or selected.get('output') != 'piezolca.pair-screen-result/1'
            or selected.get('schema_path') != 'schema_version'):
        raise ValueError('unexpected screen-pair format')
    writes = operation == 'batch'
    read_only = not writes
    if (selected.get('requires_engine') is not False
            or selected.get('read_only') is not read_only
            or selected.get('requires_new_directory') is not writes):
        raise ValueError('operation does not match offline policy')
    return skill / ENTRY
