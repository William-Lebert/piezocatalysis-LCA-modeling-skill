import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import {
  defaultMapping,
  effectiveUses,
  makeTaskInput,
  previewRun,
  reviewRows,
  sourceRows,
  unitConflict,
} from '../src/lib/workflows/table-input';

const study = {
  source: 'synthetic notebook',
  boundary: 'laboratory',
  target: 72,
  production: 1000,
  uses: 1,
  evidence: 'scenario',
};
function fixture() {
  const table = readTable(readFileSync('public/single-run-example.csv', 'utf8'), 'csv');
  return { input: { table, name: 'runs.csv' }, mapping: defaultMapping(table) };
}
test('an original column and selected source unit survive renaming and row selection', () => {
  const { input, mapping } = fixture();
  input.table.originalHeaders = [...input.table.headers];
  input.table.headers[1] = 'reactor';
  mapping.volume_L = { column: 'reactor', unit: 'mL' };
  input.table.rows[1][1] = '2000';
  const v = JSON.parse(makeTaskInput(input, 'guided', 1, mapping, study, 'en'));
  expect(v.system).toBe('R02');
  expect(v.treatment.volume).toMatchObject({ unit: 'mL', value: 2000 });
  expect(v.treatment.volume.source).toContain('Row 2 · volume_L');
});
test('missing and measured zero remain distinct and recovery is not inferred', () => {
  const { input, mapping } = fixture();
  input.table.rows[0][4] = '0';
  mapping.prep_kWh.column = '';
  input.table.rows[0][10] = null;
  const { campaigns } = JSON.parse(makeTaskInput(input, 'quick', 0, mapping, study, 'zh'));
  const record = campaigns[0].record,
    cycle = record.cycles[0];
  expect(
    record.preparation_activities.map(
      (a: { quantity: { value: number | null } }) => a.quantity.value,
    ),
  ).toEqual([12, null, null]);
  expect(cycle.activities[0].power.value).toBe(0);
  expect(cycle.catalyst_recovered.value).toBeNull();
  expect(record.final_recovered_destination).toBe('unknown');
});
test.each(['', '<0.5', 'NaN', '0.1234567890123456789'])(
  'reports row and concentration column for %s',
  (value) => {
    const { input, mapping } = fixture();
    input.table.rows[1][3] = value;
    expect(() => makeTaskInput(input, 'quick', -1, mapping, study, 'zh')).toThrow(
      /行 2 · out_mg_L/,
    );
  },
);
test('rejects duplicate columns, duplicate IDs and zero target', () => {
  const { input, mapping } = fixture();
  input.table.rows[1][0] = 'R01';
  expect(() => makeTaskInput(input, 'quick', -1, mapping, study, 'en')).toThrow(/Row 2/);
  expect(() => makeTaskInput(input, 'guided', 0, mapping, { ...study, target: 0 }, 'zh')).toThrow(
    /大于零/,
  );
  mapping.in_mg_L.column = mapping.out_mg_L.column;
  expect(() => makeTaskInput(input, 'quick', 0, mapping, study, 'en')).toThrow(/distinct/);
});

test('S01–S03 preview uses source units and never rescales exported observations', () => {
  const table = readTable(readFileSync('tests/fixtures/S.csv', 'utf8'), 'csv');
  const mapping = defaultMapping(table);
  expect(mapping.volume_L).toEqual({ column: 'volume_mL', unit: 'mL' });
  expect(mapping.power_W).toEqual({ column: 'power_kW', unit: 'kW' });
  const input = { table, name: 'S.csv' };
  const before = makeTaskInput(input, 'quick', -1, mapping, study, 'zh');
  expect(previewRun(table, mapping, -1)).toMatchObject({
    id: 'S01',
    water: { volume: 0.5, mass: 15 },
    energy: { kWh: 0.03 },
  });
  expect([0, 1, 2].map((i) => previewRun(table, mapping, i).water?.mass)).toEqual([15, 14, 16]);
  expect(makeTaskInput(input, 'quick', -1, mapping, study, 'zh')).toBe(before);
  const { treatment, flows } = JSON.parse(makeTaskInput(input, 'guided', 0, mapping, study, 'en'));
  expect(treatment.volume).toMatchObject({ value: 500, unit: 'mL' });
  expect(
    flows.find((flow: { activity_id: string }) => flow.activity_id === 'treatment-energy').power,
  ).toMatchObject({ value: 0.06, unit: 'kW' });
});

test('a renamed column cannot silently change its original unit', () => {
  const {
    input: { table },
  } = fixture();
  table.originalHeaders = [...table.headers];
  table.originalHeaders[1] = 'reactor (mL)';
  const mapping = defaultMapping(table);
  expect(mapping.volume_L.unit).toBe('mL');
  expect(unitConflict(table, mapping.volume_L)).toEqual({ header: 'volume_L', hint: 'L' });
  expect(unitConflict(table, { column: 'volume_L', unit: 'L' })).toEqual({
    header: 'reactor (mL)',
    hint: 'mL',
  });
  expect(unitConflict(table, { column: 'C [μg/L]', unit: 'mg/L' })?.hint).toBe('µg/L');
  expect(unitConflict(table, { column: 'out_mg_L', unit: 'mg/L' })).toBeUndefined();
  expect(unitConflict(table, { column: 'flow', unit: 'W' })).toBeUndefined();
  expect(unitConflict(table, { column: 'prep_kWh', unit: 'Wh' })?.hint).toBe('kWh');
  expect(defaultMapping({ headers: ['volume_mL', 'volume_m3'], rows: [] }).volume_L.column).toBe(
    '',
  );
});

test('a preview never substitutes zero for missing, censored or invalid observations', () => {
  const {
    input: { table },
    mapping,
  } = fixture();
  const row = table.rows[0];
  row[4] = 0;
  row[3] = row[2];
  expect(previewRun(table, mapping, 0)).toMatchObject({ water: { mass: 0 }, energy: { kWh: 0 } });
  row[4] = null;
  row[3] = '<0.5';
  expect(previewRun(table, mapping, 0)).toMatchObject({ water: undefined, energy: undefined });
  row[3] = 100;
  expect(previewRun(table, mapping, 0).water).toBeUndefined();
  mapping.out_mg_L.column = mapping.in_mg_L.column;
  expect(previewRun(table, mapping, 0).water).toBeUndefined();
});

test.each([
  ['µg/L', 9, 'mg/L', 0.009, 0],
  ['mg/L', 0.009, 'mg/L', 0.009, 0],
  ['mg/L', 0, 'µg/L', 0, 0],
  ['mg/L', 0.009, 'µg/L', 9, 0],
  ['g/L', 9e-6, 'µg/L', 9, 0],
  ['µg/L', 9, 'mg/L', 0.0089, 0.0002],
  ['µg/L', 9, 'mg/L', 0.008999999999999998, 4e-18],
  ['µg/L', 9, 'mg/L', 0.009000000000000001, null],
  ['µg/L', 9, 'mg/L', 0.0091, null],
] as const)('compare %s %s and %s %s before scaling', (a, x, b, y, mass) => {
  const { input, mapping } = fixture();
  input.table.rows[0][2] = String(x);
  input.table.rows[0][3] = String(y);
  mapping.in_mg_L.unit = a;
  mapping.out_mg_L.unit = b;
  const water = previewRun(input.table, mapping, 0).water;
  const guided = () => makeTaskInput(input, 'guided', 0, mapping, study, 'en');
  if (mass === null) {
    expect(water).toBeUndefined();
    expect(guided).toThrow(/Effluent exceeds influent/);
  } else {
    expect(water?.mass).toBe(mass);
    expect(JSON.parse(guided()).treatment).toMatchObject({
      influent: { value: x, unit: a },
      effluent: { value: y, unit: b },
    });
  }
});

function seriesT() {
  const table = readTable(readFileSync('tests/fixtures/T.csv', 'utf8'), 'csv');
  const mapping = defaultMapping(table);
  mapping.volume_L = { column: 'reactor_mL', unit: 'mL' };
  mapping.power_W = { column: 'meter_kW', unit: 'kW' };
  return { input: { table, name: 'T.csv' }, mapping };
}
test('preflight separates increases, zero removal, blank and zero power without filtering the table', () => {
  const { input, mapping } = seriesT();
  const { table } = input;
  const original = structuredClone(table);
  expect(reviewRows(table, mapping, -1)).toMatchObject([
    { index: 1, id: 'T02', increase: { start: 32, end: 36 } },
    { index: 2, id: 'T03', water: { mass: 0 } },
    { index: 3, id: 'T04', missingPower: true, energy: undefined },
    { index: 4, id: 'T05', missingPower: false, energy: { kW: 0, kWh: 0 } },
  ]);
  expect(reviewRows(table, mapping, 0)).toHaveLength(0);
  expect(table).toEqual(original);
  const settings = { input, mapping, study, row: 3, sourceLang: 'zh' as const };
  expect([...(sourceRows(settings) ?? [])]).toEqual([['T04', 3]]);
  expect(sourceRows({ ...settings, row: -1 })?.get('T04')).toBe(3);
  table.rows[0][0] = ' T04 ';
  expect(sourceRows({ ...settings, row: -1 })).toBeUndefined();
});
test.each(['en', 'zh'] as const)(
  'preserve %s provenance and localize validation independently',
  (sourceLang) => {
    const { input, mapping } = seriesT();
    const other = sourceLang === 'en' ? 'zh' : 'en';
    for (const task of ['quick', 'guided'] as const) {
      const row = task === 'quick' ? -1 : 3;
      const raw = makeTaskInput(input, task, row, mapping, study, sourceLang);
      expect(makeTaskInput(input, task, row, mapping, study, other, sourceLang)).toBe(raw);
      expect(
        makeTaskInput(input, task, row, mapping, { ...study, target: 45 }, other, sourceLang),
      ).not.toBe(raw);
      expect(
        makeTaskInput(
          input,
          task,
          row,
          { ...mapping, volume_L: { ...mapping.volume_L, unit: 'L' } },
          study,
          other,
          sourceLang,
        ),
      ).not.toBe(raw);
      expect(
        makeTaskInput(input, task, row, mapping, { ...study, boundary: 'new' }, other, sourceLang),
      ).not.toBe(raw);
    }
    input.table.rows[3][2] = 'invalid';
    expect(() => makeTaskInput(input, 'quick', -1, mapping, study, other, sourceLang)).toThrow(
      other === 'zh' ? /行 4/ : /Row 4/,
    );
  },
);

test('V21 inherits only explicit effective uses and preserves scenario provenance', () => {
  const { input } = fixture();
  const { table } = input;
  table.headers.push('cycles');
  table.rows[0].push('4');
  expect(effectiveUses(table, defaultMapping(table), 0).kind).toBe('default');
  table.headers[table.headers.length - 1] = 'effective_uses';
  const mapping = defaultMapping(table);
  expect(effectiveUses(table, mapping, 0)).toEqual({ kind: 'table', value: 4 });
  const draft = (uses: number) =>
    JSON.parse(makeTaskInput(input, 'guided', 0, mapping, { ...study, uses }, 'en')).treatment
      .effective_uses;
  expect(draft(4)).toMatchObject({
    value: 4,
    unit: 'uses',
    evidence_class: 'scenario',
    source: expect.stringContaining('Row 1 · effective_uses'),
  });
  expect(draft(1).source).toContain('manual effective uses');
  expect(() => draft(0)).toThrow(/at least 1/);
  for (const value of ['0', '0.9', 'NaN', '1.00000000000000001', '<2']) {
    table.rows[0][table.headers.length - 1] = value;
    expect(effectiveUses(table, mapping, 0).kind).toBe('invalid');
  }
});

test('W03 chooses exactly one energy path and retains the original metering boundary', () => {
  const table = readTable(readFileSync('tests/fixtures/W.csv', 'utf8'), 'csv');
  const input = { table, name: 'W.csv' },
    mapping = defaultMapping(table);
  const options = {
    ...study,
    evidence: 'measured',
    energyScope: 'whole system including pump, 30 min',
    energyMode: 'meter' as const,
  };
  const guided = () =>
    JSON.parse(makeTaskInput(input, 'guided', 2, mapping, options, 'zh')).flows[3];
  expect(() => makeTaskInput(input, 'quick', -1, mapping, study, 'en')).toThrow(/nameplate/);
  expect(guided().quantity).toMatchObject({ value: 32, unit: 'Wh', evidence_class: 'measured' });
  expect(guided().quantity.source).toContain(options.energyScope);
  expect(guided()).not.toHaveProperty('power');
  expect(guided()).not.toHaveProperty('duration');
  const estimate = JSON.parse(
    makeTaskInput(input, 'guided', 2, mapping, { ...options, energyMode: 'nameplate' }, 'zh'),
  ).flows[3];
  expect(estimate.power).toMatchObject({ value: 100, evidence_class: 'scenario' });
  expect(estimate.power.source).toContain('铭牌估算');
  expect(estimate).not.toHaveProperty('quantity');
  table.rows[2][table.headers.indexOf('power_basis')] = 'calibrated';
  expect(() => makeTaskInput(input, 'guided', 2, mapping, study, 'en')).not.toThrow();
  const j = table.headers.indexOf('meter_Wh');
  table.rows[0][j] = null;
  table.rows[1][j] = '0';
  const records = JSON.parse(makeTaskInput(input, 'quick', -1, mapping, options, 'en')).campaigns;
  expect(records[0].record.cycles[0].activities[0].quantity.value).toBeNull();
  expect(records[1].record.cycles[0].activities[0].quantity.value).toBe(0);
  expect(reviewRows(table, mapping, -1, 'meter')).toMatchObject([
    { index: 0, missingMeter: true },
    { index: 1, energy: { kWh: 0 } },
  ]);
  table.rows[2][j] = '0.032';
  mapping.meter_Wh.unit = 'kWh';
  expect(previewRun(table, mapping, 2, 'meter').energy?.kWh).toBe(0.032);
  expect(guided().quantity).toMatchObject({ value: 0.032, unit: 'kWh' });
  table.rows[2][j] = '-1';
  expect(guided).toThrow();
});
