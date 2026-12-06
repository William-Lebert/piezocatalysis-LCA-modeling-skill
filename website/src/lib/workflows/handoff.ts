import { object, readJson } from '../io/files';
export type Pathway = 'quick' | 'guided' | 'batch';
export const batchFiles = [
  'batch.json',
  'constant.json',
  'variable-exact.json',
  'variable-censored.json',
];
export function workflow(review: boolean) {
  return {
    schema_version: 'piezolca.workflow-plan/1',
    stages: {
      foreground: {
        mode: 'foreground',
        run: 'runs/foreground-1',
        upstream: [],
        inputs: ['case.json'],
        configuration: [],
        tool: 'experimental_foreground.py',
        context: {},
        outputs: ['foreground.json', 'inventory.csv'],
        review_required: review,
      },
    },
  };
}
export function validateSource(path: Pathway, raw: string) {
  const v = readJson(raw);
  if (!object(v) || 'schema_version' in v || 'schemaVersion' in v) throw Error('shape');
  if (path === 'quick') {
    if (
      !Array.isArray(v.campaigns) ||
      !v.campaigns.length ||
      !v.campaigns.every(
        (c) =>
          object(c) &&
          typeof c.id === 'string' &&
          c.id.trim() &&
          object(c.record) &&
          Array.isArray(c.record.cycles) &&
          Array.isArray(c.record.preparation_activities),
      )
    )
      throw Error('shape');
  } else if (
    typeof v.system !== 'string' ||
    !v.system.trim() ||
    typeof v.boundary !== 'string' ||
    !v.boundary.trim() ||
    !object(v.treatment) ||
    !object(v.production_target) ||
    !object(v.treatment_target) ||
    !object(v.dry_yield) ||
    !Array.isArray(v.flows)
  )
    throw Error('shape');
  return raw;
}
export function inspectResult(path: Pathway, raw: string, hash: string, review: boolean) {
  const result = readJson(raw);
  if (!object(result)) throw Error('shape');
  if (
    path === 'quick' &&
    result.schema_version === 'piezolca.experimental-quality/1' &&
    result.input_sha256 === hash &&
    Array.isArray(result.issues) &&
    Array.isArray(result.campaigns) &&
    Array.isArray(result.variables) &&
    ['evidence_gaps', 'descriptive_checks_complete_review_still_required'].includes(
      String(result.status),
    )
  )
    return result;
  const dep = result.dependencies;
  if (
    path === 'guided' &&
    result.schema_version === 'piezolca.workflow-state/2' &&
    result.stage === 'foreground' &&
    ['PASS', 'FAILED'].includes(String(result.status)) &&
    object(dep) &&
    dep.stage === 'foreground' &&
    dep.mode === 'foreground' &&
    dep.run === 'runs/foreground-1' &&
    dep.review_required === review &&
    Array.isArray(dep.inputs) &&
    dep.inputs.length === 1 &&
    dep.inputs[0]?.ref === 'case.json' &&
    dep.inputs[0]?.sha256 === hash &&
    Array.isArray(result.outputs) &&
    (result.status === 'FAILED' ||
      (result.outputs.length === 2 && (!review || object(result.approval))))
  )
    return result;
  throw Error('report');
}
export function commands(path: Pathway, windows: boolean, review: boolean) {
  const python = windows ? 'python' : 'python3';
  const cli = python + ' -X utf8 scripts/';
  if (path === 'batch')
    return [
      cli + 'piezolca.py batch "study/batch.json" --output-dir "study/new-batch"',
      cli + 'piezolca.py verify-batch "study/new-batch"',
    ];
  if (path === 'quick') {
    const audit = cli + 'experimental_quality.py "study/campaigns.json"';
    return [
      windows
        ? '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n' +
          audit +
          ' | Out-File -Encoding utf8 -NoClobber "study/quality-result.json"'
        : '(set -C; ' + audit + ' > "study/quality-result.json")',
    ];
  }
  return [
    cli + 'piezolca.py doctor',
    cli + 'piezolca.py plan "study/workflow.json"',
    cli +
      'workflow_state.py resume "study/workflow.json" foreground' +
      (review ? ' --approval "approval.json"' : ''),
    cli + 'workflow_state.py status "study/workflow.json"',
  ];
}
