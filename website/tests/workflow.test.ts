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
  expect(commands('batch', false, false)[1]).toContain('verify-batch "study/new-batch"');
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
