import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import { comparePlans } from '../src/lib/workflows/plan-checks';
import {
  defaultMapping,
  meterReview,
  type Preparation,
} from '../src/lib/workflows/table-input';

const csv = readFileSync('tests/fixtures/AE.csv', 'utf8');
function example(): Preparation {
  const table = readTable(csv, 'csv');
  return {
    input: { table, name: 'AE.csv', fileSha256: 'a'.repeat(64) },
    row: 1,
    sourceLang: 'en',
    mapping: defaultMapping(table),
    study: {
      source: 'lab',
      target: 160,
      evidence: 'scenario',
      boundary: 'lab',
      energyMode: 'difference',
      production: 1000,
      uses: 4,
    },
  };
}

test('AE02 compares the same experiment using each applied source and target', () => {
  const guided = example();
  const audit = example();
  audit.row = -1;
  audit.study.uses = audit.study.production = 0;
  expect(comparePlans(audit, guided)).toBeUndefined();
  audit.study.energyMode = 'average';
  expect(comparePlans(audit, guided)).toMatchObject({
    id: 'AE02',
    quick: { kWh: 0.12 },
    guided: { kWh: 0.112 },
  });
  audit.study.target = 200;
  expect(comparePlans(audit, guided)?.quick.kWh).toBeCloseTo(0.15, 14);
  audit.study.energyMode = 'difference';
  expect(comparePlans(audit, guided)?.quick.kWh).toBeCloseTo(0.14, 14);
  audit.study.target = 160;
  audit.study.energyMode = 'meter';
  expect(comparePlans(audit, guided)?.quick.kWh).toBeCloseTo(0.112, 14);
});

test('identical file names or run labels alone do not establish common origin', () => {
  const guided = example(),
    audit = example();
  audit.study.target = 200;
  audit.row = 2;
  expect(comparePlans(audit, guided)).toBeUndefined();
  audit.row = -1;
  audit.input.fileSha256 = 'b'.repeat(64);
  expect(comparePlans(audit, guided)).toBeUndefined();
  audit.input.fileSha256 = guided.input.fileSha256;
  audit.mapping.run.column = 'calibration_id';
  expect(comparePlans(audit, guided)).toBeUndefined();
});

test('missing, supplemented and measured zero readings stay distinct', () => {
  const guided = example(),
    audit = example();
  guided.study.energyMode = audit.study.energyMode = 'meter';
  audit.input.table.rows[1][7] = guided.input.table.rows[1][7] = '';
  audit.additions = new Map([[1, { meter: { ...audit.mapping.meter_Wh, text: '0' } }]]);
  expect(comparePlans(audit, guided)?.quick.kWh).toBe(0);
  expect(comparePlans(audit, guided)?.guided.kWh).toBeUndefined();
  audit.additions = new Map([[1, { meter: { ...audit.mapping.meter_Wh, text: '0.025' } }]]);
  expect(comparePlans(audit, guided)?.quick.kWh).toBeCloseTo(0.1, 14);
});

function review(rows: string) {
  const table = readTable('run,meter_start_kWh,meter_end_Wh,meter_id\n' + rows, 'csv');
  return meterReview(table, defaultMapping(table))?.issues;
}
test('mixed units, separate meters, touching intervals and zero draws', () => {
  expect(review('A,1,1020,m1\nB,1,1020,m2\nC,1.02,1020,m1\nD,1.02,1040,m1')).toEqual([]);
  expect(review('A,1,1020,m1\nB,1.01,1030,m2\nC,1.005,1010,m1')).toMatchObject([
    { kind: 'overlap', first: 0, second: 2, wh: 5 },
  ]);
});
test('AE03 overlaps AE02 by 20 Wh and leaves a separate 20 Wh gap', () => {
  const { input, mapping } = example();
  expect(meterReview(input.table, mapping)?.issues).toEqual([]);
  input.table.rows[2].splice(-2, 2, '18.435', '18.464');
  expect(meterReview(input.table, mapping)?.issues).toMatchObject([
    { kind: 'overlap', first: 1, second: 2, wh: 20 },
    { kind: 'gap', first: 2, second: 3, wh: 20 },
  ]);
});
test('repeat intervals, backward readings, missing and invalid endpoints', () => {
  const issues = review('A,1,1028,m\nB,1.028,1056,m\nC,1,1028,m\nD,0.4,500,m');
  expect(issues).toContainEqual(
    expect.objectContaining({ kind: 'repeat', first: 0, second: 2, wh: 28 }),
  );
  expect(issues).toContainEqual(expect.objectContaining({ kind: 'backward', first: 2, second: 3 }));
  expect(review('A,1,1020,m\nB,,1040,m\nC,1.04,1060,m\nD,2,1990,m')).toEqual([]);
});

test('cumulative readings keep small differences and a zero draw is not a duplicate', () => {
  const issues = review('A,10000000,10000000030,m\nB,10000000.01,10000000050,m');
  expect(issues?.[0].wh).toBe(20);
  expect(review('A,0,0,m\nB,0,0,m')).toEqual([]);
});
test('a study boundary change is visible even with equal electricity', () => {
  const a = example(),
    g = example();
  a.study.boundary = 'field';
  expect(comparePlans(a, g)?.boundary).toBe(true);
  a.study.boundary = g.study.boundary;
  a.mapping.in_mg_L.unit = 'g/L';
  expect(comparePlans(a, g)?.changedFields.map(([key]) => key)).toEqual(['in_mg_L']);
});
