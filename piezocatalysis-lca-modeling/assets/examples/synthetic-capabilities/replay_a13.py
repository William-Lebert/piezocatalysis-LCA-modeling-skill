"""Replay the public examples from a trusted caller, outside the selected programs."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from a13_check import (DELTA, ENERGY, HIGH, INTENSITY, LOW, WATER, check_foreground,
                       check_manifest, check_screen, digest, document, require, same, verified_batch)
from inspect_package import RELEASE_270, inspect_package

PAIRED = 'synthetic-paired-water-service'


def store(path, value):
    path.write_bytes((json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + '\n').encode())


class Caller:
    """No shell, executable discovery, output reuse or fallback to another version."""

    def __init__(self, archive, skill, pin, root, version='2.8.0'):
        self.archive, self.skill = archive.resolve(), skill.absolute()
        self.pin = pin.lower() if isinstance(pin, str) else pin
        self.version = version
        self.session = uuid4().hex
        self.examples = self.skill / 'assets/examples'
        self.root = root.resolve()
        require(not self.root.is_relative_to(self.skill), 'use a separate working directory')
        self.root.mkdir()
        self.entry('doctor')

    def entry(self, operation):
        return inspect_package(self.archive, self.skill, version=self.version,
                               archive_sha256=self.pin, operation=operation)

    def run(self, label, operation, *args, code=0, timeout=30):
        entry = self.entry(operation)
        flags = ['-I'] if self.version == '2.8.0' else ['-s', '-E']
        argv = [sys.executable, '-B', '-S', '-X', 'utf8', *flags, str(entry), operation, *map(str, args)]
        folder = self.root / label
        folder.mkdir()
        inputs = {str(p): digest(p.read_bytes()) for p in args if isinstance(p, Path) and p.is_file()}
        receipt = dict(study='A13', adapter='PL-S28/1.0.0', run=f'{self.session}/{label}',
                       version=self.version, archive_sha256=self.pin, argv=argv, inputs=inputs,
                       timeout_seconds=timeout, method='offline foreground', operation=operation)
        try:
            result = subprocess.run(argv, cwd=folder, capture_output=True, timeout=timeout, check=False)
            rc, raw, err = result.returncode, result.stdout, result.stderr
        except subprocess.TimeoutExpired as exc:
            rc, raw, err = 'timeout', exc.stdout or b'', exc.stderr or b''
        (folder / 'stdout').write_bytes(raw)
        (folder / 'stderr').write_bytes(err)
        store(folder / 'receipt.json', dict(receipt, exit=rc, stdout_sha256=digest(raw),
                                            stderr_sha256=digest(err)))
        require(rc == code, f'{label} returned {rc}, see {folder}')
        require(all(digest(Path(p).read_bytes()) == h for p, h in inputs.items()), 'changed input')
        return raw

    def verify(self, label, manifest, batch):
        raw = self.run(label, 'verify-batch', batch, '--evidence')
        return verified_batch(manifest, batch, document(raw))

    def build(self, label, manifest):
        batch = self.root / label
        pre = document(self.run(label + '-pre', 'preflight-batch', manifest))
        same(pre['schema_version'], 'piezolca.foreground-batch-preflight/1', 'preflight')
        check_manifest(manifest.read_bytes(), pre, pre['cases'])
        built = document(self.run(label + '-run', 'batch', manifest, '--output-dir', batch))
        verified = document(self.verify(label + '-verify', manifest, batch))
        same(built, verified, 'batch stdout')
        return batch

    def screen(self, label, manifest, batch, spec, **known):
        summary = self.verify(label + '-verify', manifest, batch)
        spec_bytes = spec.read_bytes()
        raw = self.run(label, 'screen-pair', batch, '--spec', spec)
        require((batch / 'summary.json').read_bytes() == summary and spec.read_bytes() == spec_bytes
                and (batch / 'batch-input.json').read_bytes() == manifest.read_bytes(), 'changed request')
        report = check_screen(raw, summary, spec_bytes, **known)
        check_foreground(report, batch)
        return report


def render(report, zh):
    """Render only checked A13 results. No free text from the invoking process."""
    src, base, screen = report['source'], report['baseline'], report['screen']
    heading = '合成情景。未核算制备用电。禁止实测节能或环境排名主张。' if zh else (
        'Synthetic scenario. Preparation unassessed. No measured savings or environmental ranking.')
    lines = [heading, f"{src['pair_id']} | {report['status']} | LCIA {report['claims']['lcia_status']}"]
    for side in ('pc', 'ppc'):
        row = base[side]
        missing = '未核定' if zh else 'unassessed'
        e, v, i = (missing if row[key] is None else row[key] for key in (ENERGY, WATER, INTENSITY))
        lines.append(f"{src[side]['id']} {src[side]['run_id']} {src[side]['input_sha256']} | "
                     f"{e} kWh | {v} m³ | {i} kWh/m³")
    if report['status'] == 'evaluated':
        lines.append(f"PPC − PC = {base[DELTA]:+.12g} kWh/m³ | {base['direction']}")
        roots = screen['break_even']
        lines.append(('持平' if zh else 'Break-even') +
                     f" | {roots['at_baseline_water'][ENERGY]:.12g} kWh @ {base['ppc'][WATER]} m³"
                     f" | {roots['at_baseline_electricity'][WATER]:.12g} m³ @ {base['ppc'][ENERGY]} kWh")
        if screen['status'] == 'evaluated':
            lines.append('条件范围，未验证物理可行性。' if zh else 'Conditional bounds. Feasibility unverified.')
            lines.append(f"{screen['kind']} [{screen[LOW]:+.12g}, {screen[HIGH]:+.12g}] kWh/m³"
                         f" | continuous_reversal={screen['continuous_reversal']}")
    else:
        lines.append('仅诊断' if zh else 'Diagnostics only')
        lines.extend(f"{item['field']} / {item['status']}" for item in report['issues'])
    lines.extend(f'{key} {src[key]}' for key in ('manifest_sha256', 'summary_sha256', 'spec_sha256'))
    return '\n'.join(lines)


def workflow(client, plan):
    doctor = document(client.run('doctor', 'doctor'))
    same(doctor['schema_version'], 'piezolca.doctor/1', 'doctor')
    pending = document(client.run('plan', 'plan', plan, code=2))
    require(pending['scientific_review'] == 'NOT_EVALUATED' and
            pending['stages']['foreground']['status'] == 'PENDING', 'pending plan')
    experiments = client.examples / 'synthetic-quality/synthetic-campaigns.json'
    for label, code, extra in [('REVIEW_REQUIRED', 0, ()), ('BLOCKED', 2, ('--calculation', 'missing.json'))]:
        result = document(client.run(label, 'review', '--experiments', experiments, *extra, code=code))
        same(result['status'], label, 'review')
        same(result['inputs_sha256'], {'experiments': digest(experiments.read_bytes())}, 'experiments')
        sections = result['sections']
        same(sections['calculation']['status'], 'BLOCKED' if code else 'NOT_EVALUATED', 'calculation')
        same(sections['experiments']['recorded_qualifiers'], {'exact': 76, 'missing': 1, 'below_loq': 1},
             'experiment qualifiers')
    for version, path, name, count in [('1', 'synthetic-cycles/batch.json', 'constant', 7),
                                       ('2', PAIRED + '/paired-batch.json', 'PPC', 5)]:
        batch = client.build('v' + version, client.examples / path)
        summary = document((batch / 'summary.json').read_bytes())
        same(summary['schema_version'], 'piezolca.foreground-batch-result/' + version, 'batch version')
        delivery = document(client.run('delivery-' + version, 'verify-delivery', batch / name / 'delivery'))
        require(delivery['status'] == 'hashes_match', 'delivery')
        same(delivery['verified_files'], count, 'verified file count')
        if version == '1':
            same([[c['id'], c['inventory_energy_kwh_per_fu'], c['unknown_included_amounts']]
                  for c in summary['cases']], [['constant', 3.0, 0], ['variable-exact', 1.74, 0],
                                              ['variable-censored', None, 14]], 'cycle results')


def replay(args):
    root = args.output_dir.resolve()
    for skill in (args.skill, args.legacy_skill):
        require(not root.is_relative_to(skill.resolve()), 'output inside installation')
    root.mkdir()
    old = Caller(args.legacy_archive, args.legacy_skill, RELEASE_270, root / 'legacy', '2.7.0')
    new = Caller(args.archive, args.skill, args.sha256, root / 'candidate')
    try:
        old.entry('screen-pair')
    except ValueError as exc:
        require(str(exc) == 'unapproved version or operation', 'unexpected legacy refusal')
    else:
        raise ValueError('unexpected legacy screen-pair')
    store(root / 'legacy-screen.json', dict(version=old.version, operation='screen-pair', status='UNSUPPORTED'))
    for client in (old, new):
        workflow(client, new.examples / 'synthetic-foreground/plan.json')
    new.verify('recheck-cycles', old.examples / 'synthetic-cycles/batch.json', old.root / 'v1')
    paired = new.examples / PAIRED
    spec = paired / 'screen.json'
    refusal = new.run('reject-cycles', 'screen-pair', old.root / 'v1', '--spec', spec, code=1)
    require(not refusal and b'/2' in (new.root / 'reject-cycles/stderr').read_bytes(), 'cycle refusal')
    accepted = {}
    for name in ('screen', 'screen-base', 'screen-points'):
        for client in (old, new):
            report = new.screen(name + '-' + client.root.name, client.examples / PAIRED / 'paired-batch.json',
                                client.root / 'v2', paired / (name + '.json'))
            raw = (new.root / (name + '-' + client.root.name) / 'stdout').read_bytes()
            accepted[name + '-' + client.root.name] = dict(source=report['source'], stdout_sha256=digest(raw))
            if client is old:
                legacy = report
            else:
                same(report, legacy, 'cross-version screen')
        for zh in (False, True):
            print(render(report, zh))
    store(root / 'accepted.json', dict(study='A13', legacy=old.pin, candidate=new.pin, screens=accepted,
                                       scope='synthetic operating electricity only'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ('archive', 'skill', 'legacy-archive', 'legacy-skill', 'output-dir'):
        parser.add_argument('--' + option, type=Path, required=True)
    parser.add_argument('--sha256', required=True, help='candidate ZIP digest from a trusted record')
    try:
        replay(parser.parse_args())
    except (ValueError, OSError, KeyError, TypeError, RecursionError, ArithmeticError) as error:
        sys.exit(f'A13 rejected: {error}')
