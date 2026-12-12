import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { commands, inspectResult, validateSource, workflow } from '../src/lib/workflows/handoff';
const example = (p: string) =>
  readFileSync('../piezocatalysis-lca-modeling/assets/examples/' + p, 'utf8');
test('native templates and gate', () => {
  expect(validateSource('quick', example('synthetic-quality/synthetic-campaigns.json'))).toContain(
    'fictional-1',
  );
  expect(validateSource('guided', example('synthetic-foreground/case-b.json'))).toContain(
    'Synthetic-B',
  );
  expect(workflow(true).stages.foreground.review_required).toBe(true);
  expect(commands('guided', false, true)[2]).toContain('--approval "approval.json"');
  expect(commands('quick', true, false)[0]).toContain('NoClobber');
  expect(commands('batch', false, false)[0]).toContain('preflight-batch "study/batch.json"');
  expect(commands('batch', false, false)[2]).toContain('verify-batch "study/new-batch" --evidence');
});
test.each(['{}', 'null', '[]', '{', '{"campaigns":[{}]}'])('reject an incomplete input %s', (s) => {
  for (const route of ['quick', 'guided'] as const)
    expect(() => validateSource(route, s)).toThrow();
});
test('unsupported or unbound evidence cannot advance a route', () => {
  for (const route of ['quick', 'guided'] as const)
    for (const body of [{}, { schema_version: 'future/3', status: 'PASS' }])
      expect(() => inspectResult(route, JSON.stringify(body), 'abc', false)).toThrow();
});

test('guided evidence distinguishes an incomplete report, an approval conflict and different input bytes', () => {
  const dep = {
    stage: 'foreground',
    mode: 'foreground',
    run: 'runs/foreground-1',
    review_required: false,
    inputs: [{ ref: 'case.json', sha256: 'abc' }],
  };
  const report = {
    schema_version: 'piezolca.workflow-state/2',
    stage: 'foreground',
    status: 'FAILED',
    dependencies: dep,
    outputs: [],
  };
  const inspect = (body: unknown, hash = 'abc', review = false) =>
    inspectResult('guided', JSON.stringify(body), hash, review);
  expect(inspect(report)).toEqual(report);
  expect(() => inspect({ ...report, outputs: undefined })).toThrow('missing outputs');
  expect(() => inspect({ ...report, schema_version: 'future/3' })).toThrow(
    'schema piezolca.workflow-state/2',
  );
  expect(() => inspect(report, 'abc', true)).toThrow('review');
  expect(() => inspect(report, 'different')).toThrow('hash dependencies.inputs[0].sha256');
  expect(() =>
    inspect({ ...report, dependencies: { ...dep, inputs: [{ ref: 'case.json' }] } }),
  ).toThrow('missing dependencies.inputs[0].sha256');
});
