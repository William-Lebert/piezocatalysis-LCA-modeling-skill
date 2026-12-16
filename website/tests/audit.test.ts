import { expect, test } from 'vitest';
import { advice, auditSummary, groupRunGaps, gapName, gapStatus } from '../src/lib/workflows/audit';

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

test('locate missing power by field and ID without recounting or treating zero as missing', () => {
  const field = 'cycle/1/activity/treatment-energy/power';
  const campaigns = ['T04', 'T05'].map((id) => ({ id, campaign: null }));
  const issues = [{ field, status: 'missing_observation', count: 1 }];
  const missing = { campaign: 'T04', qualifier: 'missing', value: null, source: 'notebook' };
  const zero = { campaign: 'T05', qualifier: 'exact', value: 0 };
  const variable = { field, observations: [zero, missing] };
  const summary = auditSummary({ campaigns, issues, variables: [variable] });
  expect(summary?.shared).toHaveLength(1);
  expect(summary?.shared[0].locations).toEqual([{ id: 'T04', source: 'notebook' }]);
  expect(summary?.runs.map((run) => run.gaps.length)).toEqual([0, 0]);
  for (const variables of [
    [variable, variable],
    [null],
    [{ ...variable, field: 'other' }],
    ...[
      [missing, missing],
      [missing, null],
      [{ ...missing, campaign: 'other' }],
      [{ ...missing, value: 0 }],
      [{ ...missing, qualifier: 'censored' }],
    ].map((observations) => [{ field, observations }]),
  ]) {
    expect(auditSummary({ campaigns, issues, variables })?.shared[0].locations).toBeUndefined();
  }
});

test('index keeps status, run identity and issue counts separate from shared gaps', () => {
  const missing = { field: 'calibration', status: 'missing' };
  const other = { ...missing, status: 'unknown' };
  const unusual = { field: '__proto__', status: 'future_status' };
  const groups = [
    ...groupRunGaps([
      { id: 'A', gaps: [missing, missing, other] },
      { id: 'B', gaps: [missing, unusual] },
      { id: 'C', gaps: [] },
    ]).values(),
  ];
  expect(groups.map((g) => [g.count, [...g.ids]])).toEqual([
    [3, ['A', 'B']],
    [1, ['A']],
    [1, ['B']],
  ]);
  expect(gapName(missing, 'zh')).toBe('校准记录');
  expect(gapStatus(missing, 'en')).toBe('Missing');
  expect(gapName(unusual, 'en')).toBe('__proto__');
  expect(gapStatus(unusual, 'zh')).toBe('future_status');
  expect(groupRunGaps([]).size).toBe(0);
});
