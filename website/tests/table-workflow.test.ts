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

test('X03 keeps both measured volumes, compares litres exactly and never fills a mapped gap', () => {
  const table = readTable(readFileSync('tests/fixtures/X.csv', 'utf8'), 'csv');
  const input = { table, name: 'X.csv' };
  table.headers[1] = 'influent_volume_L';
  const mapping = defaultMapping(table);
  const guided = () => JSON.parse(makeTaskInput(input, 'guided', 2, mapping, study, 'en'));
  const quick = () => JSON.parse(makeTaskInput(input, 'quick', 2, mapping, study, 'en'));
  expect(reviewRows(table, mapping, -1).map((r) => r.index)).toEqual([2]);
  expect(previewRun(table, mapping, 2).water).toMatchObject({ volume: 2, outlet: 1.8, mass: 32 });
  const cycle = quick().campaigns[0].record.cycles[0];
  expect(cycle.effluent_volume.source).toContain('Row 3 · effluent_volume_L');
  expect(guided).toThrow(/X03.*equal volumes/);
  const row = table.rows[2];
  const i = table.headers.indexOf('effluent_volume_L');
  mapping.effluent_volume_L.unit = 'mL';
  row[i] = '1800';
  expect(previewRun(table, mapping, 2).water?.mass).toBe(32);
  row[i] = '2000';
  expect(guided().flows.at(-1).quantity).toMatchObject({ value: 2000, unit: 'mL' });
  row[i] = '5000';
  expect(previewRun(table, mapping, 2).water?.mass).toBe(0);
  row[i] = '5100';
  expect(previewRun(table, mapping, 2).water?.mass).toBe(-1);
  for (const bad of ['', '0', '-1']) {
    row[i] = bad;
    expect(previewRun(table, mapping, 2).water).toBeUndefined();
    expect(quick).toThrow(/positive number/);
  }
});

function recoveryFixture() {
  const table = readTable(readFileSync('tests/fixtures/Y.csv', 'utf8'), 'csv');
  return { input: { table, name: 'Y.csv' }, mapping: defaultMapping(table) };
}

test('recovery preserves mass units, provenance, zeros and blanks independently of reuse', () => {
  const { input, mapping } = recoveryFixture();
  input.table.originalHeaders = [...input.table.headers];
  const column = input.table.headers.indexOf('catalyst_recovered_mg');
  input.table.headers[column] = 'mass';
  const mapped = defaultMapping(input.table);
  const runs = JSON.parse(makeTaskInput(input, 'quick', -1, mapped, study, 'en')).campaigns;
  expect(runs[1].record.cycles[0].catalyst_recovered).toMatchObject({
    value: 0,
    unit: 'mg',
    source: expect.stringContaining('Row 2 · catalyst_recovered_mg'),
  });
  expect(runs[3].record.cycles[0].catalyst_recovered).toMatchObject({ value: null, unit: 'mg' });
  expect(runs[0].record.final_recovered_destination).toBe('retained');
  expect(runs[1]).not.toHaveProperty('disposal_mapping');
  expect(runs[1]).not.toHaveProperty('calibration_status');
  expect(effectiveUses(input.table, mapping, 1).value).toBe(2);
  expect(JSON.parse(makeTaskInput(input, 'guided', 2, mapped, study, 'en'))).not.toHaveProperty(
    'geography',
  );
});

test('fill only gaps on the original row, including zero without overriding measured records', () => {
  const { input, mapping } = recoveryFixture();
  input.table.rows[3][input.table.headers.indexOf('geography')] = '';
  const extra = new Map(
    [1, 3].map(
      (i) =>
        [
          i,
          {
            recovery: { text: '0', unit: 'mg', column: 'catalyst_recovered_mg' },
            geography: 'Lab B',
            time_scope: 'other',
            calibration: 'other',
            final_recovered_destination: 'retained',
          },
        ] as const,
    ),
  );
  const single = (i: number) =>
    JSON.parse(makeTaskInput(input, 'quick', i, mapping, study, 'zh', 'en', extra)).campaigns[0];
  expect(single(1)).toMatchObject({
    id: 'Y02',
    geography: 'Lab-Y',
    record: { final_recovered_destination: 'disposed' },
  });
  expect(single(3)).toMatchObject({
    id: 'Y04',
    geography: 'Lab B',
    time_scope: '2026-11-06',
    calibration: 'CAL-Y04',
    record: { final_recovered_destination: 'retained' },
  });
  expect(single(3).record.cycles[0].catalyst_recovered).toMatchObject({
    value: 0,
    unit: 'mg',
    source: expect.stringContaining('Row 4 · manual recovery'),
  });
  expect(input.table.rows[3][input.table.headers.indexOf('geography')]).toBe('');
});

test('explicit aliases and units are matched without guessing ambiguous columns', () => {
  const table = readTable(
    '催化剂回收量_g,回收去向,实验地点,实验日期,calibration_id,校准编号\n0,已处置,A,2026-01-03,C01,C02',
    'csv',
  );
  expect(defaultMapping(table)).toMatchObject({
    catalyst_recovered_mg: { column: '催化剂回收量_g', unit: 'g' },
    final_recovered_destination: { column: '回收去向' },
    geography: { column: '实验地点' },
    time_scope: { column: '实验日期' },
    calibration: { column: '' },
  });
});

test('bad fate, invalid mass and duplicate mappings cannot silently replace missing records', () => {
  const { input, mapping } = recoveryFixture();
  const run = () => makeTaskInput(input, 'quick', 0, mapping, study, 'en');
  const row = input.table.rows[0],
    column = input.table.headers.indexOf('final_recovered_destination');
  row[column] = 'landfill?';
  expect(run).toThrow(/Row 1.*destination/);
  row[column] = '保存';
  row[input.table.headers.indexOf('catalyst_recovered_mg')] = '-1';
  expect(run).toThrow(/nonnegative/);
  mapping.calibration.column = 'geography';
  expect(run).toThrow(/distinct/);
});

function zFixture() {
  const table = readTable(readFileSync('tests/fixtures/Z.csv', 'utf8'), 'csv');
  // Isolate the historical power-only balance checks. The bilingual Z tests keep both columns mapped.
  const mapping = defaultMapping(table);
  mapping.meter_Wh.column = '';
  return { input: { table, name: 'Z.csv' }, mapping };
}

test('Quick Audit dry balance compares grams using the cyclic foreground tolerances', () => {
  const { input, mapping } = zFixture();
  const { table } = input;
  expect(reviewRows(table, mapping, -1).map((r) => r.index)).toEqual([2, 4]);
  expect(reviewRows(table, mapping, 4, undefined, 'guided')).toHaveLength(0);
  const raw = () => makeTaskInput(input, 'quick', -1, mapping, study, 'en');
  expect(raw).toThrow(/Z05.*400 mg.*460 mg.*60 mg/);
  expect(() => makeTaskInput(input, 'quick', 4, mapping, study, 'zh')).toThrow(/Z05.*超出 60 mg/);
  const col = table.headers.indexOf('catalyst_recovered_g');
  const dose = table.headers.indexOf('catalyst_mg');
  for (const [loaded, recovered, issue] of [
    ['400', '0.400000039', false],
    ['400', '0.400000041', true],
    ['0.000001', '1.0009e-9', false],
    ['0.000001', '1.0011e-9', true],
    ['', '0.5', false],
    ['400', '', false],
  ] as const) {
    table.rows[4][dose] = loaded;
    table.rows[4][col] = recovered;
    expect(reviewRows(table, mapping, 4).length).toBe(Number(issue));
    if (issue) expect(raw).toThrow(/excess/);
    else expect(raw).not.toThrow();
  }
});

test('manual dry mass is normalized once to the recovered column and traced without changing source data', () => {
  const { input, mapping } = zFixture();
  const column = 'catalyst_recovered_g';
  const get = (text: string, unit: string, row = 3) => {
    const edits = new Map([[row, { recovery: { text, unit, column } }]]);
    return JSON.parse(makeTaskInput(input, 'quick', row, mapping, study, 'en', 'en', edits))
      .campaigns[0].record.cycles[0].catalyst_recovered;
  };
  expect(get('185', 'mg')).toMatchObject({
    value: 0.185,
    unit: 'g',
    source: expect.stringContaining('185 mg'),
  });
  expect(get('0.000185', 'kg').value).toBe(0.185);
  expect(get('0', 'mg').value).toBe(0);
  expect(get('1', 'kg', 1).value).toBe(0);
  expect(get('360', 'mg', 4)).toMatchObject({
    value: 0.36,
    unit: 'g',
    source: expect.stringMatching(/0.460 g.*360 mg/),
  });
  expect(() => get('401', 'mg', 4)).toThrow(/excess 1 mg/);
  expect(() => get('201', 'mg')).toThrow(/excess 1 mg/);
  for (const bad of ['-1', 'NaN', '1e-322', '0.123456789012345678901'])
    expect(() => get(bad, 'mg')).toThrow(/mass/);
  expect(input.table.rows[4][input.table.headers.indexOf(column)]).toBe('0.460');
  mapping.catalyst_recovered_mg.unit = 'kg';
  expect(get('185', 'mg')).toMatchObject({ value: 0.000185, unit: 'kg' });
  mapping.catalyst_recovered_mg.column = '';
  expect(get('185', 'mg').value).toBeNull();
});

function aaFixture() {
  const table = readTable(readFileSync('tests/fixtures/AA.csv', 'utf8'), 'csv');
  const input = { table, name: 'AA.csv' };
  return { table, input, mapping: defaultMapping(table) };
}
test('AA02 uses one energy source, with no fallback for a missing or zero reading', () => {
  const { input, table, mapping } = aaFixture();
  expect(mapping.meter_Wh).toEqual({ column: 'meter_Wh', unit: 'Wh' });
  const col = table.headers.indexOf('meter_Wh');
  const activity = (energyMode?: 'average' | 'meter' | 'nameplate') =>
    JSON.parse(makeTaskInput(input, 'quick', 1, mapping, { ...study, energyMode }, 'en'))
      .campaigns[0].record.cycles[0].activities[0];
  expect(() => activity()).toThrow(/electricity source/);
  const meter = activity('meter');
  expect(meter.quantity).toMatchObject({
    value: 42,
    unit: 'Wh',
    source: expect.stringContaining('meter_Wh'),
  });
  expect(meter).not.toHaveProperty('power');
  expect(meter).not.toHaveProperty('duration');
  const power = activity('average');
  expect(power).not.toHaveProperty('quantity');
  expect(power.power.value).toBe(120);
  expect(power.duration.value).toBe(30);
  expect(reviewRows(table, mapping, 1, undefined, 'quick', 'meter')[0].discrepancy).toBeCloseTo(
    0.018,
  );
  table.rows[1][col] = '0';
  expect(activity('meter').quantity.value).toBe(0);
  expect(previewRun(table, mapping, 1).meter?.kWh).toBe(0);
  table.rows[1][col] = '';
  expect(activity('meter').quantity.value).toBeNull();
  expect(previewRun(table, mapping, 1).missingMeter).toBe(true);
  table.rows[1][col] = '-1';
  expect(() => activity('meter')).toThrow(/meter_Wh/);
  expect(activity('average').power.value).toBe(120);
  table.headers[col] = 'meter_kWh';
  table.rows[1][col] = '0.042';
  const kw = defaultMapping(table);
  expect(kw.meter_Wh).toEqual({ column: 'meter_kWh', unit: 'kWh' });
  expect(previewRun(table, kw, 1).meter?.kWh).toBe(0.042);
  mapping.meter_Wh = { column: 'prep_Wh', unit: 'Wh' };
  expect(() => activity('meter')).toThrow(/distinct/);
  mapping.power_W.column = 'nameplate_W';
  table.headers[table.headers.indexOf('power_W')] = 'nameplate_W';
  expect(() => activity('average')).toThrow(/nameplate/);
  expect(activity('nameplate').power.source).toContain('nameplate');
});
test('AA04 requires a positive threshold and an explicit qualifier for each censored run', () => {
  const { input, table, mapping } = aaFixture();
  const limitColumn = table.headers.indexOf('out_mg_L');
  const raw = () =>
    makeTaskInput(
      input,
      'quick',
      -1,
      mapping,
      { ...study, energyMode: 'meter', limits: new Map([[3, 'below_loq']]) },
      'en',
    );
  table.rows[3][limitColumn] = '<0.05';
  expect(() =>
    makeTaskInput(input, 'quick', 3, mapping, { ...study, energyMode: 'average' }, 'en'),
  ).toThrow(/LOD or LOQ/);
  const obs = JSON.parse(raw()).campaigns[3].record.cycles[0].effluent_concentration;
  expect(obs).toMatchObject({
    value: null,
    qualifier: 'below_loq',
    unit: 'mg/L',
    limit: 0.05,
    source: expect.stringContaining('<0.05'),
  });
  expect(previewRun(table, mapping, 3).interval).toEqual([18.95, 19]);
  table.rows[2][limitColumn] = '<0.2';
  expect(previewRun(table, mapping, 2).interval).toEqual([45.65, 46]);
  expect(() => raw()).toThrow(/Row 3/);
  table.rows[2][limitColumn] = '8';
  for (const token of ['<', '<0', '<=1', '<-1', '<1e999', '<0.12345678901234567890']) {
    table.rows[3][limitColumn] = token;
    expect(() => raw()).toThrow(/LOD or LOQ/);
  }
  table.rows[3][limitColumn] = '< 50';
  mapping.out_mg_L.unit = 'µg/L';
  expect(previewRun(table, mapping, 3).interval).toEqual([18.95, 19]);
  table.rows[3][limitColumn] = '0';
  expect(JSON.parse(raw()).campaigns[3].record.cycles[0].effluent_concentration).toMatchObject({
    value: 0,
    qualifier: 'exact',
  });
});

test('AB03 accepts only a missing reading at its original position, column and unit', () => {
  const table = readTable(readFileSync('tests/fixtures/AB.csv', 'utf8'), 'csv');
  const mapping = defaultMapping(table);
  const params = { ...study, energyMode: 'meter' as const };
  const edit = (text: string) => ({ meter: { ...mapping.meter_Wh, text } });
  const submit = (text: string, index = 2, selected = mapping) => {
    const raw = makeTaskInput(
      { name: 'AB.csv', table }, 'quick', index, selected, params, 'en', 'en',
      new Map([[index, edit(text)]]),
    );
    return JSON.parse(raw).campaigns[0].record.cycles[0].activities[0];
  };
  expect(submit('0').quantity.value).toBe(0);
  expect(submit(' ').quantity.value).toBeNull();
  expect(submit('29', 1).quantity.value).toBe(38);
  expect(submit('29', 4).quantity.value).toBe(0);
  expect(submit('29', 2, { ...mapping, meter_Wh: { ...mapping.meter_Wh, unit: 'kWh' } })
    .quantity.value).toBeNull();
  expect(previewRun(table, mapping, 2, { meter: { ...edit('29').meter, column: 'other' } })
    .missingMeter).toBe(true);
  for (const value of ['-1', '1.00000000000000001', 'NaN', '3 Wh']) {
    expect(() => submit(value)).toThrow(/Row 3.*meter_Wh/);
    expect(previewRun(table, mapping, 2, edit(value)).meter).toBeUndefined();
  }
  expect(reviewRows(table, mapping, 2, new Map([[2, edit('29')]]), 'quick', 'meter')[0]
    .discrepancy).toBeCloseTo(0.001, 12);
  const power = JSON.parse(makeTaskInput(
    { name: 'AB.csv', table }, 'quick', 2, mapping, { ...study, energyMode: 'average' },
    'en', 'en', new Map([[2, edit('29')]]),
  )).campaigns[0].record.cycles[0].activities[0];
  expect(power).not.toHaveProperty('quantity');
  expect(power.power.value).toBe(90);
  expect(previewRun(table, mapping, 2).missingMeter).toBe(true);
});

test('an entry in a renamed kWh column retains the original unit, source and evidence class', () => {
  const table = readTable(readFileSync('tests/fixtures/AB.csv', 'utf8').replace('meter_Wh', 'meter_kWh'), 'csv');
  table.originalHeaders = [...table.headers];
  table.headers[table.headers.indexOf('meter_kWh')] = 'energy';
  const mapping = defaultMapping(table);
  const edit = { meter: { ...mapping.meter_Wh, text: '0.029' } };
  const input = { name: 'AB.csv', table };
  const studyMeter = { ...study, energyMode: 'meter' as const, evidence: 'measured' };
  const raw = makeTaskInput(input, 'quick', 2, mapping, studyMeter, 'zh', 'en', new Map([[2, edit]]));
  const quantity = JSON.parse(raw).campaigns[0].record.cycles[0].activities[0].quantity;
  expect(quantity).toEqual({
    value: 0.029, unit: 'kWh', evidence_class: 'measured',
    source: expect.stringMatching(/Row 3 · meter_kWh · manual meter entry · 0.029 kWh/),
  });
  expect(previewRun(table, mapping, 2, edit).meter?.kWh).toBe(0.029);
  expect(makeTaskInput(input, 'quick', 2, mapping, studyMeter, 'en', 'en', new Map([[2, edit]])))
    .toBe(raw);
});

function acInput() {
  const table = readTable(readFileSync('tests/fixtures/AC.csv', 'utf8'), 'csv');
  const mapping = defaultMapping(table);
  const input = { name: 'AC.csv', table };
  const options = { ...study, target: 90, energyMode: 'difference' as const };
  const guided = () => JSON.parse(makeTaskInput(input, 'guided', 1, mapping, options, 'en'));
  return { table, mapping, input, guided };
}
test('endpoints alone require selection and yield one net kWh quantity even across units', () => {
  const { input, table, mapping, guided } = acInput();
  mapping.meter_Wh.column = '';
  expect(() => makeTaskInput(input, 'quick', 1, mapping, study, 'en')).toThrow(
    /electricity source/,
  );
  const i = table.headers.indexOf('meter_start_kWh');
  table.headers[i] = '电表起始读数_Wh';
  table.rows[1][i] = '12500';
  mapping.meter_start_kWh = defaultMapping(table).meter_start_kWh;
  expect(mapping.meter_start_kWh.unit).toBe('Wh');
  const energy = () =>
    guided().flows.filter((f: { activity_id: string }) => f.activity_id === 'treatment-energy');
  expect(energy()).toHaveLength(1);
  expect(energy()[0].quantity).toMatchObject({
    value: 0.042,
    unit: 'kWh',
    source: expect.stringContaining('12.542 kWh − 12500 Wh'),
  });
  table.rows[1][i] = '12542';
  expect(energy()[0].quantity.value).toBe(0);
  expect(previewRun(table, mapping, 1, undefined, 'difference').meter?.kWh).toBe(0);
  mapping.meter_start_kWh = mapping.meter_end_kWh;
  expect(guided).toThrow(/distinct/);
});
test('a missing, negative, rounded or reset reading cannot silently select power or net consumption', () => {
  const { table, mapping, guided } = acInput();
  for (const value of [null, '', '-1', '12.500000000000000001', '12.499', '1e999']) {
    table.rows[1][table.headers.indexOf('meter_end_kWh')] = value;
    expect(guided).toThrow(/Row 2 · AC02/);
    const issue = reviewRows(table, mapping, -1, undefined, 'quick', 'difference').find(
      (r) => r.index === 1,
    );
    expect(issue?.pair?.error).toBeTruthy();
    expect(issue?.meter).toBeUndefined();
  }
});
test('cumulative readings cannot masquerade as net consumption after column renaming', () => {
  const { input, table, mapping } = acInput();
  table.originalHeaders = [...table.headers];
  const end = mapping.meter_end_kWh;
  mapping.meter_end_kWh = mapping.meter_Wh;
  expect(() => makeTaskInput(input, 'guided', 1, mapping, { ...study, energyMode: 'meter' }, 'en'))
    .toThrow(/cumulative reading/);
  mapping.meter_end_kWh = end;
  for (const header of ['meter_start_kWh', 'meter_end_kWh', '累计电量_kWh', '电表期末读数_Wh']) {
    table.originalHeaders[7] = header;
    expect(() =>
      makeTaskInput(input, 'quick', 1, mapping, { ...study, energyMode: 'meter' }, 'zh'),
    ).toThrow(/累计读数/);
    expect(previewRun(table, mapping, 1).meter).toBeUndefined();
  }
});
test('context alone binds a new input without changing the treatment amount', () => {
  const { table, mapping, input, guided } = acInput();
  const quick = () =>
    makeTaskInput(input, 'quick', 1, mapping, { ...study, energyMode: 'meter' }, 'en');
  const before = guided(),
    campaign = quick();
  for (const field of ['pollutant', 'water_matrix', 'process_route', 'pH']) {
    const i = table.headers.indexOf(field),
      original = table.rows[1][i];
    table.rows[1][i] = table.rows[2][i];
    expect(quick()).not.toBe(campaign);
    const after = guided();
    expect(after.treatment.influent.source).not.toBe(before.treatment.influent.source);
    expect(after.flows).toEqual(before.flows);
    table.rows[1][i] = original;
  }
});
