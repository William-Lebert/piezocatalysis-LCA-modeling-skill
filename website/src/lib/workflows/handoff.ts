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
function field(value: unknown, valid: boolean, name: string): asserts valid {
  if (!valid) throw Error((value === undefined ? 'missing ' : 'invalid ') + name);
}
function textField(value: unknown, name: string) {
  field(value, typeof value === 'string' && !!value.trim(), name);
}
export function validateSource(path: Pathway, raw: string, v: unknown = readJson(raw)) {
  if (!object(v)) throw Error('object');
  if ('schema_version' in v || 'schemaVersion' in v) throw Error('inputKind');
  if (path === 'quick') {
    const campaigns = v.campaigns;
    field(campaigns, Array.isArray(campaigns) && campaigns.length > 0, 'campaigns');
    for (const [i, campaign] of campaigns.entries()) {
      const key = 'campaigns[' + i + ']';
      if (!object(campaign)) throw Error('invalid ' + key);
      textField(campaign.id, key + '.id');
      field(campaign.record, object(campaign.record), key + '.record');
      for (const name of ['cycles', 'preparation_activities']) {
        field(campaign.record[name], Array.isArray(campaign.record[name]), key + '.record.' + name);
      }
    }
  } else {
    textField(v.system, 'system');
    textField(v.boundary, 'boundary');
    for (const name of ['treatment', 'production_target', 'treatment_target', 'dry_yield']) {
      field(v[name], object(v[name]), name);
    }
    field(v.flows, Array.isArray(v.flows), 'flows');
  }
  return raw;
}
function checkHash(value: unknown, name: string, expected: string) {
  textField(value, name);
  if (value !== expected) throw Error('hash ' + name);
}
export function inspectResult(path: Pathway, raw: string, hash: string, review: boolean) {
  const result = readJson(raw);
  if (!object(result)) throw Error('object');
  if (path === 'batch') throw Error('report');
  const schema = path === 'quick' ? 'piezolca.experimental-quality/1' : 'piezolca.workflow-state/2';
  if (result.schema_version === undefined) throw Error('missing schema_version');
  if (result.schema_version !== schema) throw Error('schema ' + schema);
  if (path === 'quick') {
    for (const name of ['issues', 'campaigns', 'variables'])
      field(result[name], Array.isArray(result[name]), name);
    field(
      result.status,
      ['evidence_gaps', 'descriptive_checks_complete_review_still_required'].includes(
        String(result.status),
      ),
      'status',
    );
    checkHash(result.input_sha256, 'input_sha256', hash);
  } else {
    field(result.stage, result.stage === 'foreground', 'stage');
    field(result.status, ['PASS', 'FAILED'].includes(String(result.status)), 'status');
    const dep = result.dependencies;
    field(dep, object(dep), 'dependencies');
    for (const [name, expected] of Object.entries({
      stage: 'foreground',
      mode: 'foreground',
      run: 'runs/foreground-1',
    })) {
      field(dep[name], dep[name] === expected, 'dependencies.' + name);
    }
    field(
      dep.review_required,
      typeof dep.review_required === 'boolean',
      'dependencies.review_required',
    );
    if (dep.review_required !== review) throw Error('review');
    field(dep.inputs, Array.isArray(dep.inputs) && dep.inputs.length === 1, 'dependencies.inputs');
    const input = dep.inputs[0];
    if (!object(input)) throw Error('invalid dependencies.inputs[0]');
    field(input.ref, input.ref === 'case.json', 'dependencies.inputs[0].ref');
    field(
      result.outputs,
      Array.isArray(result.outputs) && (result.status === 'FAILED' || result.outputs.length === 2),
      'outputs',
    );
    if (result.status !== 'FAILED' && review)
      field(result.approval, object(result.approval), 'approval');
    checkHash(input.sha256, 'dependencies.inputs[0].sha256', hash);
  }
  return result;
}
export function commands(path: Pathway, windows: boolean, review: boolean) {
  const python = windows ? 'python' : 'python3';
  const cli = python + ' -X utf8 scripts/';
  const save = (command: string, name: string) =>
    windows
      ? '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n' +
        command + ' | Out-File -Encoding utf8 -NoClobber "study/' + name + '"'
      : '(set -C; ' + command + ' > "study/' + name + '")';
  if (path === 'batch')
    return [
      save(cli + 'piezolca.py preflight-batch "study/batch.json"', 'preflight.json'),
      cli + 'piezolca.py batch "study/batch.json" --output-dir "study/new-batch"',
      save(cli + 'piezolca.py verify-batch "study/new-batch" --evidence', 'verification.json'),
    ];
  if (path === 'quick') {
    const audit = cli + 'experimental_quality.py "study/campaigns.json"';
    return [save(audit, 'quality-result.json')];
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
