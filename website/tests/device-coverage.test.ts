import { readFileSync } from 'node:fs';
import { digest } from '../src/lib/io/files';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import { comparePlans, targetElectricity } from '../src/lib/workflows/plan-checks';
import {
  defaultMapping,
  makeTaskInput,
  previewRun,
  reviewRows,
  type Device,
  type Preparation,
} from '../src/lib/workflows/table-input';

const csv = readFileSync('tests/fixtures/AG.csv', 'utf8');
const stirrer: Device = { column: 'stirrer_Wh', unit: 'Wh', scope: 'add' };

function example(devices: Device[] = [stirrer]): Preparation {
  const table = readTable(csv, 'csv');
  return {
    input: { table, name: 'AG.csv' },
    row: 1,
    mapping: defaultMapping(table),
    sourceLang: 'en',
    study: {
      source: 'AG',
      boundary: 'lab treatment',
      target: 160,
      production: 1000,
      uses: 4,
      evidence: 'scenario',
      energyMode: 'difference',
      devices,
    },
  };
}
function exportReading({ input, mapping, row, study }: Preparation) {
  const quick = JSON.parse(makeTaskInput(input, 'quick', row, mapping, study, 'en'));
  const guided = JSON.parse(makeTaskInput(input, 'guided', row, mapping, study, 'en'));
  const activity = quick.campaigns[0].record.cycles[0].activities[0];
  expect(
    guided.flows.find((flow: { activity_id: string }) => flow.activity_id === 'treatment-energy')
      .quantity,
  ).toEqual(activity.quantity);
  return activity.quantity;
}

test('AG02 · mixed units and a separate outside device preserve one treatment flow', () => {
  const entry = example([
    stirrer,
    { column: 'lamp_kWh', unit: 'kWh', scope: 'add' },
    { column: 'fan_Wh', unit: 'Wh', scope: 'outside' },
  ]);
  const { table } = entry.input;
  table.headers.push('lamp_kWh', 'fan_Wh');
  table.rows[1].push('0.003', '25');
  const q = exportReading(entry);
  expect(q).toMatchObject({ value: 0.043, unit: 'kWh', evidence_class: 'scenario' });
  expect(q.source).toMatch(/stirrer_Wh.*8 Wh.*lamp_kWh.*0.003 kWh.*fan_Wh.*Outside/);
  const run = previewRun(table, entry.mapping, 1, undefined, 'difference', entry.study.devices);
  expect(targetElectricity(run, 'difference', 160)).toBeCloseTo(0.172, 14);
});

test('AG02 · missing and measured zero are distinct in both CLI inputs and the scaled preview', () => {
  const entry = example();
  const table = entry.input.table;
  for (const [cell, value] of [
    [null, null],
    ['', null],
    ['0', 0.032],
  ] as const) {
    table.rows[1][table.headers.indexOf('stirrer_Wh')] = cell;
    expect(exportReading(entry).value).toBe(value);
    const run = previewRun(table, entry.mapping, 1, undefined, 'difference', entry.study.devices);
    expect(targetElectricity(run, 'difference', 160)).toBe(value === null ? undefined : 0.128);
  }
  entry.study.energyMode = 'meter';
  table.rows[1][table.headers.indexOf('meter_Wh')] = '';
  expect(exportReading(entry).value).toBeNull();
});

test('AG06 · including a device larger than the main reading identifies the affected run', () => {
  const entry = example([{ ...stirrer, scope: 'included' }]);
  const rows = reviewRows(
    entry.input.table,
    entry.mapping,
    -1,
    undefined,
    'quick',
    'difference',
    entry.study.devices,
  );
  expect(rows.filter((r) => r.combined?.error === 'coverage').map((r) => r.id)).toEqual(['AG06']);
  entry.row = 5;
  expect(() => exportReading(entry)).toThrow(/Row 6.*AG06.*exceed/);
  entry.study.devices = [stirrer];
  expect(exportReading(entry).value).toBe(0.008);
});

test('AG02 · reject duplicate, pending, cumulative, unit-conflicted and non-meter configurations', () => {
  for (const devices of [
    [stirrer, stirrer],
    [{ ...stirrer, column: 'prep_Wh' }],
    [{ ...stirrer, column: 'meter_Wh' }],
    [{ ...stirrer, scope: '' }],
    [{ ...stirrer, unit: 'kWh' }],
  ] as Device[][]) {
    expect(() => exportReading(example(devices))).toThrow(/column|coverage|unit/);
  }
  const entry = example();
  entry.mapping.meter_start_kWh.column = '';
  entry.study.energyMode = 'meter';
  entry.study.devices = [{ column: 'meter_start_kWh', unit: 'kWh', scope: 'add' }];
  expect(() => exportReading(entry)).toThrow(/net consumption/);
  entry.study.energyMode = 'nameplate';
  expect(() => exportReading(entry)).toThrow(/main meter/);
});

test.each(['-2', 'Inf', '0.0000000000000000001', 'bad'])(
  'AG02 · never omit or round away invalid auxiliary reading %s',
  (value) => {
    const entry = example();
    const table = entry.input.table;
    table.rows[1][table.headers.indexOf('stirrer_Wh')] = value;
    expect(() => exportReading(entry)).toThrow(/Row 2.*AG02/);
  },
);

test('AG02 · compare boundaries even when two plans have equal totals', () => {
  const audit = example([{ ...stirrer, scope: 'outside' }]);
  const guided = {
    ...audit,
    study: { ...audit.study, devices: [{ ...stirrer, scope: 'included' as const }] },
  };
  expect(comparePlans(audit, guided)).toMatchObject({
    boundary: true,
    quick: { kWh: 0.128 },
    guided: { kWh: 0.128 },
  });
  expect(
    comparePlans(audit, { ...guided, study: { ...guided.study, devices: [stirrer] } }),
  ).toMatchObject({ boundary: true, guided: { kWh: 0.16 } });
});

const ahCsv = readFileSync('tests/fixtures/AH.csv', 'utf8');
function series() {
  const table = readTable(ahCsv, 'csv');
  const mixer: Device = { ...stirrer, meterColumn: 'stirrer_meter_id' };
  const pump: Device = {
    column: 'pump_Wh',
    unit: 'Wh',
    scope: 'add',
    meterColumn: 'pump_meter_id',
  };
  const entry = example([mixer, pump]);
  entry.input = { table, name: 'AH.csv' };
  entry.mapping = defaultMapping(table);
  entry.study.energyMode = 'meter';
  entry.study.target = 144;
  entry.study.limits = new Map([[3, 'below_loq']]);
  const preview = (i: number) =>
    previewRun(table, entry.mapping, i, undefined, 'meter', entry.study.devices).combined;
  return { entry, table, mixer, pump, preview };
}

test('AH03 · require a decision on a shared reading, never drop both copies', () => {
  const { entry, mixer, pump, preview } = series();
  entry.row = 2;
  expect(preview(2)?.repeat).toMatchObject({
    other: 'stirrer_Wh',
    part: { meter: 'SP3', value: 6 },
  });
  expect(() => exportReading(entry)).toThrow(/AH03.*duplicate/);
  expect(preview(0)?.repeat).toBeUndefined();
  expect(preview(0)?.kWh).toBe(0.033);
  pump.byRow = { 2: 'separate' };
  expect(exportReading(entry).value).toBe(0.036);
  pump.byRow = { 2: 'duplicate' };
  expect(exportReading(entry).value).toBe(0.03);
  mixer.byRow = { 2: 'duplicate' };
  expect(() => exportReading(entry)).toThrow(/AH03.*duplicate/);
  mixer.byRow = { 2: 'outside' };
  expect(preview(2)?.orphan?.column).toBe('pump_Wh');
  expect(preview(2)?.kWh).toBeNull();
});

test('AH03 · compare Wh with kWh and distinguish missing IDs, different readings and zero', () => {
  const { table, pump, preview } = series();
  const i = table.headers.indexOf('pump_Wh');
  table.headers[i] = 'pump_kWh';
  pump.column = 'pump_kWh';
  pump.unit = 'kWh';
  table.rows[2][i] = '0.006';
  expect(preview(2)?.repeat?.part.meter).toBe('SP3');
  table.rows[2][i] = '0.005';
  expect(preview(2)?.repeat).toBeUndefined();
  table.rows[2][i] = '0.006';
  table.rows[2][table.headers.indexOf('pump_meter_id')] = '';
  expect(preview(2)?.missingId?.column).toBe('pump_kWh');
  expect(preview(2)?.repeat).toBeUndefined();
  table.rows[2][table.headers.indexOf('pump_meter_id')] = 'R1';
  table.rows[2][i] = '0.024';
  expect(preview(2)?.repeat?.other).toBe('meter_id');
  expect(preview(3)?.kWh).toBe(0.031);
  expect(preview(5)?.kWh).toBeNull();
});

test('AH05 · compare only the current run and the effective device boundary', () => {
  const { entry, mixer, pump, preview } = series();
  mixer.byRow = { 4: 'included' };
  pump.byRow = { 2: 'duplicate' };
  expect(preview(1)?.kWh).toBe(0.035);
  expect(preview(4)?.kWh).toBe(0.035);
  const audit = { ...entry, row: -1 };
  const other = {
    ...entry,
    study: { ...entry.study, devices: [{ ...mixer, byRow: undefined }, pump] },
  };
  expect(comparePlans(audit, other)).toBeUndefined();
  expect(comparePlans(audit, { ...other, row: 4 })).toMatchObject({
    id: 'AH05',
    boundary: true,
    quick: { kWh: 0.14 },
    guided: { kWh: 0.164 },
  });
  expect(
    comparePlans(audit, {
      ...entry,
      study: { ...entry.study, devices: [{ ...mixer, meterColumn: undefined }, pump] },
    })?.boundary,
  ).toBe(true);
});

test('AH · rebuild the other language from source bytes and reject invalid exceptions', async () => {
  const { entry, mixer, pump } = series();
  mixer.byRow = { 4: 'included' };
  pump.byRow = { 2: 'duplicate' };
  entry.row = -1;
  const source = new File([ahCsv], 'AH.csv');
  entry.input.fileSha256 = await digest(await source.arrayBuffer());
  const raw = makeTaskInput(entry.input, 'quick', -1, entry.mapping, entry.study, 'en');
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'quick',
        prepared: { quick: entry },
        drafts: { quick: raw },
        reports: {},
        review: false,
      },
      'a'.repeat(40),
    ),
  );
  async function restore() {
    saved.sha256 = await digest(JSON.stringify(saved.project));
    return restoreProject(new File([JSON.stringify(saved)], 'project.json'), source, 'zh');
  }
  expect((await restore()).drafts.quick).toBe(raw);
  const device = saved.project.records.quick.study.devices[0];
  for (const value of [
    { 6: 'add' },
    { '-1': 'outside' },
    { '04': 'add' },
    { 4: 'other' },
    ['add'],
    null,
  ]) {
    device.byRow = value;
    await expect(restore()).rejects.toThrow('project');
  }
  device.byRow = { 4: 'outside' };
  await expect(restore()).rejects.toThrow('sourceChanged');
  device.meterColumn = 'missing';
  await expect(restore()).rejects.toThrow('project');
});
