import { expect, test } from 'vitest';
import { advice, auditSummary } from '../src/lib/workflows/audit';

test('separate per-run issues from shared gaps even if the CLI orders them differently', () => {
  const shared = { field: 'cycle/1/power', status: 'missing_observation' };
  const gap = {
    campaign: 'B',
    field: 'cyclic_foreground',
    status: 'invalid_or_incomplete',
    detail: 'check volume',
  };
  const summary = auditSummary({
    campaigns: [
      { id: 'A', campaign: { apparent_removal_mg: 0 } },
      { id: 'B', campaign: null },
      { id: 'C', campaign: { apparent_removal_mg: null, apparent_removal_interval_mg: [8, 10] } },
      { id: 'D', campaign: { apparent_removal_mg: -1 }, warnings: ['Review the effluent'] },
    ],
    issues: [shared, gap],
  });
  expect(summary?.runs).toMatchObject([
    { id: 'A', mass: 0, gaps: [] },
    { id: 'B', mass: null, gaps: [{ field: 'cyclic_foreground', detail: 'check volume' }] },
    { id: 'C', mass: null, interval: [8, 10] },
    { id: 'D', mass: -1, warnings: ['Review the effluent'] },
  ]);
  expect(summary?.shared).toEqual([shared]);
  expect(advice(shared, 'zh')).toContain('缺测');
  expect(advice(gap, 'en')).toContain('cycle inputs');
  expect(advice({ field: 'unknown', status: 'future' }, 'zh')).toContain('原始观测');
});

test('unrecognized report data defers to original JSON without false assurance', () => {
  const campaign = { id: 'R', campaign: { apparent_removal_mg: 1 } };
  for (const campaigns of [
    [],
    [null],
    [campaign, campaign],
    [{ id: 'R', campaign: { apparent_removal_mg: '0' } }],
  ]) {
    expect(auditSummary({ campaigns, issues: [] })).toBeUndefined();
  }
  for (const issue of [null, { field: 'x', status: 'missing', campaign: 'other' }]) {
    expect(auditSummary({ campaigns: [campaign], issues: [issue] })).toBeUndefined();
  }
});
