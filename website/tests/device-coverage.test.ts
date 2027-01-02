import {
  deviceGroups,
  pendingDevices,
  registerFor,
  mappingWarning,
  mappingMeterNote,
} from '../src/lib/workflows/device-coverage';
import { readFileSync } from 'node:fs';
import { digest } from '../src/lib/io/files';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import { comparePlans, targetElectricity } from '../src/lib/workflows/plan-checks';
import {
  defaultMapping,
  makeTaskInput,
  meterReview,
  meterNotes,
  crossMeterIssues,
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

test('AG02 · even a small excess over a measured main meter is rejected', () => {
  const entry = example([{ ...stirrer, scope: 'included' }]);
  entry.study.energyMode = 'meter';
  entry.study.trackMeterReview = true;
  const { rows, headers } = entry.input.table;
  rows[1][headers.indexOf('meter_Wh')] = '5';
  rows[1][headers.indexOf('stirrer_Wh')] = '5.000000000000001';
  expect(() => exportReading(entry)).toThrow(/exceed/);
  rows[1][headers.indexOf('stirrer_Wh')] = '5';
  expect(exportReading(entry).value).toBe(0.005);
});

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
  // AH02 records three uses, while the inherited guided scenario assumes four.
  expect(comparePlans(audit, other)).toMatchObject({
    id: 'AH02',
    boundary: false,
    preparation: true,
    quick: { prepTarget: 0.02 },
    guided: { prepTarget: 0.015 },
  });
  expect(comparePlans(audit, { ...other, study: { ...other.study, uses: 3 } })).toBeUndefined();
  expect(comparePlans(audit, { ...other, row: 4, study: { ...other.study, uses: 2 } })).toMatchObject({
    id: 'AH05',
    boundary: true,
    preparation: false,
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

function deviceSeries(name = 'AI.csv') {
  const table = readTable(readFileSync('tests/fixtures/' + name, 'utf8'), 'csv');
  const mapping = defaultMapping(table);
  const group = deviceGroups(table, mapping).find((g) => g.name === 'pump');
  const register = group && registerFor(group);
  if (!register) throw Error('missing pump readings');
  const pump: Device & { register: typeof register } = {
    column: 'pump_Wh',
    meterColumn: 'pump_meter_id',
    unit: 'Wh',
    scope: 'add',
    register: { ...register, source: 'difference' },
    byRow: { 2: 'duplicate' },
  };
  const mixer: Device = { ...stirrer, meterColumn: 'stirrer_meter_id', byRow: { 4: 'included' } };
  const entry: Preparation = {
    ...example([mixer, pump]),
    input: { table, name },
    mapping,
  };
  entry.study.trackCoverage = true;
  entry.study.energyMode = 'meter';
  return { entry, pump, mixer, table, mapping };
}

test('AI02 · both CLI inputs use one reading only, with a traceable 4 Wh difference', () => {
  const { entry, pump, table, mapping } = deviceSeries();
  const reading = exportReading(entry);
  expect(reading.value).toBe(0.038);
  expect(reading.source).toMatch(/pump_end_kWh.*pump_start_kWh.*1.009 kWh.*1.005 kWh.*4 Wh/);
  const run = previewRun(table, mapping, 1, undefined, 'meter', entry.study.devices);
  expect(targetElectricity(run, 'meter', 160)).toBe(0.152);
  const other = { ...entry, study: structuredClone(entry.study) };
  pump.register.source = 'net';
  expect(exportReading(entry).value).toBe(0.038);
  expect(comparePlans(entry, other)).toBeDefined();
});
test('AI05 · detect only a real disagreement, preserve measured zero and missing net', () => {
  const { entry, pump, table, mapping } = deviceSeries();
  const parts = (i: number) =>
    previewRun(table, mapping, i, undefined, 'meter', entry.study.devices).combined?.parts?.[1];
  expect(parts(1)?.comparison).toBeUndefined();
  expect(parts(3)?.value).toBe(0);
  expect(parts(4)?.comparison).toEqual({ net: 0.005, difference: 0.006 });
  entry.row = 4;
  expect(exportReading(entry).value).toBe(0.04);
  pump.register.source = 'net';
  expect(exportReading(entry).value).toBe(0.039);
  expect(parts(5)?.value).toBeNull();
  pump.register.source = 'difference';
  expect(parts(5)?.value).toBe(3);
});
test.each(['', '1.004', '-1', 'invalid'])(
  'AI02 · %s cannot silently replace a bad pair with net or zero',
  (raw) => {
    const { entry, pump, table } = deviceSeries();
    table.rows[1][table.headers.indexOf('pump_end_kWh')] = raw;
    expect(() => exportReading(entry)).toThrow();
    pump.register.source = 'net';
    expect(exportReading(entry).value).toBe(0.038);
    expect(exportReading(entry).source).toMatch(/Check|below/);
  },
);
test('AI02 · mixed Wh and kWh endpoints and ambiguous or swapped registrations', () => {
  const { entry, pump, table, mapping } = deviceSeries();
  const index = table.headers.indexOf('pump_end_kWh');
  table.headers[index] = 'pump_end_Wh';
  table.rows[1][index] = '1009';
  pump.register.end = { column: 'pump_end_Wh', unit: 'Wh' };
  expect(exportReading(entry).value).toBe(0.038);
  const { start, end } = pump.register;
  pump.register = { source: 'difference', start: end, end: start };
  expect(() => exportReading(entry)).toThrow(/device readings/);
  table.headers.push('pump_final_Wh');
  const pumpGroup = deviceGroups(table, mapping).find((g) => g.name === 'pump');
  expect(pumpGroup?.end).toHaveLength(2);
  expect(pumpGroup && registerFor(pumpGroup)).toBeUndefined();
});
test('AI02 · no positive assertion of coverage, mark omitted devices across languages', () => {
  const { entry, pump, mixer, table, mapping } = deviceSeries();
  expect(pendingDevices(table, mapping, [mixer, pump])).toEqual([]);
  entry.study.devices = [mixer];
  expect(pendingDevices(table, mapping, [mixer])).toEqual(['pump']);
  const q = exportReading(entry);
  expect(q.value).toBe(0.034);
  const map = { rows: [{ key: 'activity:treatment-energy', source: q.source }] };
  expect(mappingWarning(map, 'zh')).toBe('设备覆盖待核实 · pump');
  pump.scope = 'outside';
  entry.study.devices.push(pump);
  expect(exportReading(entry).source).not.toContain('Device coverage pending');
  expect(exportReading(entry).value).toBe(0.034);
});

test('Group Chinese endpoints once, preserve incomplete devices and ignore unlabelled columns', () => {
  const table = readTable(
    '水泵电表起始读数 [Wh],水泵电表结束读数 (kWh),风机起始_Wh,备注\n0,0.001,0,ok\n',
    'csv',
  );
  const mapping = defaultMapping(table);
  const groups = deviceGroups(table, mapping);
  expect(pendingDevices(table, mapping)).toEqual(['水泵', '风机']);
  expect(registerFor(groups[0])).toMatchObject({
    source: 'difference',
    start: { unit: 'Wh' },
    end: { unit: 'kWh' },
  });
  expect(registerFor(groups[1])).toBeUndefined();
});

function seriesAJ() {
  const { entry, pump, mixer, table, mapping } = deviceSeries('AJ.csv');
  entry.study.target = 120;
  entry.study.uses = 2;
  delete pump.byRow;
  delete mixer.byRow;
  return { entry, pump, table, mapping };
}

test('AJ · check intervals within each auxiliary meter even when using net values', () => {
  const { pump, table, mapping } = seriesAJ();
  pump.register.source = 'net';
  expect(meterReview(table, mapping)?.issues).toEqual([]);
  expect(meterReview(table, mapping, pump)).toMatchObject({
    checked: 5,
    skipped: [{ index: 0, reason: 'reading' }],
    issues: [
      { kind: 'repeat', first: 1, second: 2, wh: 6, meter: 'P-A' },
      { kind: 'overlap', first: 1, second: 3, wh: 2, meter: 'P-A' },
      { kind: 'gap', first: 3, second: 5, wh: 5, meter: 'P-A' },
    ],
  });
  table.rows[2][table.headers.indexOf('pump_meter_id')] = '';
  const check = meterReview(table, mapping, pump);
  expect(check?.skipped).toContainEqual({ index: 2, reason: 'id' });
  expect(check?.issues.some((i) => i.kind === 'repeat')).toBe(false);
  delete pump.meterColumn;
  expect(meterReview(table, mapping, pump)).toMatchObject({
    ambiguous: true,
    checked: 0,
    issues: [],
  });
});

test('AJ · row sources drive preview, plan comparison and both CLI inputs without fallback', () => {
  const { entry, pump, table, mapping } = seriesAJ();
  entry.row = 0;
  expect(() => exportReading(entry)).toThrow();
  pump.register.byRow = { 0: 'net', 4: 'difference' };
  expect(exportReading(entry)).toMatchObject({
    value: 0.033,
    source: expect.stringContaining('Using net reading'),
  });
  entry.row = 4;
  pump.register.source = 'net';
  expect(exportReading(entry)).toMatchObject({
    value: 0.033,
    source: expect.stringContaining('Using difference'),
  });
  const other = { ...entry, study: structuredClone(entry.study) };
  delete pump.register.byRow[4];
  expect(exportReading(entry).value).toBeNull();
  expect(comparePlans(entry, other)).toBeDefined();
  entry.row = 5;
  const zero = previewRun(table, mapping, 5, undefined, 'meter', entry.study.devices);
  expect(zero.combined?.parts?.[1].value).toBe(0);
  expect(exportReading(entry).value).toBe(0.028);
  pump.register.byRow[5] = 'difference';
  expect(exportReading(entry).value).toBe(0.028);
});

test('AJ · project restores the selected row sources and rejects invalid or changed choices', async () => {
  const { entry, pump } = seriesAJ();
  pump.register.byRow = { 0: 'net', 4: 'difference' };
  entry.row = -1;
  entry.study.limits = new Map([[3, 'below_loq']]);
  const source = new File([readFileSync('tests/fixtures/AJ.csv', 'utf8')], 'AJ.csv');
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
  const reg = saved.project.records.quick.study.devices[1].register;
  async function restore() {
    saved.sha256 = await digest(JSON.stringify(saved.project));
    return restoreProject(new File([JSON.stringify(saved)], 'project.json'), source, 'zh');
  }
  expect((await restore()).drafts.quick).toBe(raw);
  for (const value of [{ 6: 'net' }, { '04': 'net' }, { 4: 'auto' }, ['net'], null]) {
    reg.byRow = value;
    await expect(restore()).rejects.toThrow('project');
  }
  reg.byRow = { 0: 'net', 4: 'net' };
  await expect(restore()).rejects.toThrow('sourceChanged');
});

function seriesAK() {
  const series = deviceSeries('AK.csv');
  const { entry, mixer, pump, table, mapping } = series;
  const group = deviceGroups(table, mapping).find((g) => g.name === 'stirrer');
  if (!group) throw Error('missing stirrer');
  mixer.register = registerFor(group);
  delete mixer.byRow;
  delete pump.byRow;
  entry.study.target = 120;
  entry.study.uses = 2;
  entry.study.limits = new Map([[3, 'below_loq']]);
  return series;
}

test('AK · compare a physical meter across device columns and the primary register', () => {
  const { table, mapping, pump, mixer } = seriesAK();
  const issues = () =>
    crossMeterIssues(
      [undefined, mixer, pump].map((device) => ({
        device,
        review: meterReview(table, mapping, device),
      })),
    );
  const set = (column: string, value: string) => {
    table.rows[1][table.headers.indexOf(column)] = value;
  };
  expect(issues()).toEqual([]);
  set('pump_start_kWh', '5.000');
  set('pump_end_kWh', '5.008');
  expect(issues()).toEqual([
    {
      meter: 'K-11',
      first: 0,
      second: 1,
      left: 'stirrer_Wh',
      right: 'pump_Wh',
      kind: 'repeat',
      wh: 8,
    },
  ]);
  set('pump_start_kWh', '5.006');
  set('pump_end_kWh', '5.011');
  expect(issues()).toMatchObject([{ kind: 'overlap', wh: 2 }]);
  set('pump_meter_id', 'K-99');
  expect(issues()).toEqual([]);
  table.rows[0][table.headers.indexOf('meter_end_kWh')] = '8.034';
  set('pump_meter_id', 'M-7');
  set('pump_start_kWh', '8.030');
  set('pump_end_kWh', '8.034');
  expect(issues()).toMatchObject([{ first: 0, second: 1, kind: 'overlap', wh: 4 }]);
  set('pump_meter_id', '');
  expect(issues()).toEqual([]);
});

test('AK · mixed main sources propagate to both tasks, totals and plan checks', () => {
  const { entry, table, mapping } = seriesAK();
  entry.row = 4;
  expect(exportReading(entry).value).toBeNull();
  const original = { ...entry, study: structuredClone(entry.study) };
  entry.study.mainByRow = { 0: 'meter', 4: 'difference' };
  expect(exportReading(entry)).toMatchObject({
    value: 0.045,
    source: expect.stringContaining('8.169 kWh − 8.133 kWh'),
  });
  expect(comparePlans(original, entry)?.guided.mode).toBe('difference');
  entry.study.energyMode = 'difference';
  entry.row = 0;
  expect(exportReading(entry).value).toBe(0.046);
  expect(
    reviewRows(
      table,
      mapping,
      -1,
      undefined,
      'quick',
      'difference',
      entry.study.devices,
      entry.study.mainByRow,
    ).some((f) => f.pair?.error),
  ).toBe(false);
  entry.row = 1;
  expect(exportReading(entry).value).toBe(0.042);
  entry.row = 5;
  expect(exportReading(entry).value).toBe(0.037);
  entry.row = 0;
  mapping.meter_Wh.column = mapping.meter_end_kWh.column;
  expect(() => exportReading(entry)).toThrow(/cumulative/);
});

test('AK · primary-only overrides preserve units, zeros and missing values without power fallback', () => {
  const { entry, table } = seriesAK();
  delete entry.study.devices;
  entry.row = 4;
  entry.study.mainByRow = { 4: 'difference' };
  expect(exportReading(entry)).toMatchObject({ value: 0.036, unit: 'kWh' });
  table.rows[4][table.headers.indexOf('meter_end_kWh')] = '8.133';
  expect(exportReading(entry).value).toBe(0);
  table.rows[4][table.headers.indexOf('meter_end_kWh')] = '8.100';
  expect(() => exportReading(entry)).toThrow(/below initial/);
  entry.study.mainByRow = { 4: 'meter' };
  expect(exportReading(entry)).toMatchObject({ value: null, unit: 'Wh' });
  entry.row = 0;
  entry.study.energyMode = 'difference';
  expect(() => exportReading(entry)).toThrow(/Check both readings/);
  entry.study.mainByRow = { 0: 'meter' };
  expect(exportReading(entry)).toMatchObject({ value: 34, unit: 'Wh' });
});

test('AK · saved primary selections must target valid rows and reproduce the task bytes', async () => {
  const { entry } = seriesAK();
  entry.row = -1;
  entry.study.mainByRow = { 0: 'meter', 4: 'difference' };
  const source = new File([readFileSync('tests/fixtures/AK.csv', 'utf8')], 'AK.csv');
  entry.input.fileSha256 = await digest(await source.arrayBuffer());
  const raw = makeTaskInput(entry.input, 'quick', -1, entry.mapping, entry.study, 'zh');
  entry.sourceLang = 'zh';
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'quick',
        prepared: { quick: entry },
        drafts: { quick: raw },
        reports: {},
        review: false,
      },
      'b'.repeat(40),
    ),
  );
  async function restore(value: unknown) {
    saved.project.records.quick.study.mainByRow = value;
    saved.sha256 = await digest(JSON.stringify(saved.project));
    return restoreProject(new File([JSON.stringify(saved)], 'project.json'), source, 'en');
  }
  expect((await restore(entry.study.mainByRow)).drafts.quick).toBe(raw);
  for (const value of [
    null,
    ['meter'],
    { 6: 'meter' },
    { '04': 'difference' },
    { 0: 'average' },
    { 1: 'nameplate' },
  ]) {
    await expect(restore(value)).rejects.toThrow('project');
  }
  await expect(restore({ 4: 'meter' })).rejects.toThrow('sourceChanged');
});

function seriesAL() {
  const series = deviceSeries('AL.csv');
  const { table, mapping, entry, pump, mixer } = series;
  delete pump.byRow;
  delete mixer.byRow;
  pump.register.source = 'net';
  pump.channelColumn = 'pump_channel';
  mixer.channelColumn = 'stirrer_channel';
  const g = deviceGroups(table, mapping).find((group) => group.name === 'stirrer');
  if (!g) throw Error('stirrer');
  mixer.register = registerFor(g);
  entry.study.trackMeterReview = true;
  entry.study.target = 120;
  entry.study.mainByRow = { 4: 'difference' };
  const set = (i: number, key: string, value: string | number) => {
    table.rows[i][table.headers.indexOf(key)] = value;
  };
  return { ...series, set };
}

test('AL · preserve both readings and the selected value in existing sources, including zero', () => {
  const { entry, pump, set } = seriesAL();
  const original = exportReading(entry);
  expect(original.value).toBe(0.081);
  expect(original.source).toContain('pump_channel = A');
  const translated = mappingMeterNote(
    { rows: [{ key: 'activity:treatment-energy', source: original.source }] },
    'zh',
  );
  expect(translated).toMatch(/用电差异.*AL02.*pump_Wh.*40 Wh ≠ 4 Wh → 40 Wh/);
  pump.register.byRow = { 1: 'difference' };
  const corrected = exportReading(entry);
  expect(corrected.value).toBe(0.045);
  expect(corrected.source).toContain('40 Wh ≠ 4 Wh → 4 Wh');
  set(1, 'pump_Wh', '0');
  expect(exportReading(entry).source).toContain('0 Wh ≠ 4 Wh → 4 Wh');
  set(1, 'pump_Wh', '4');
  expect(exportReading(entry).source).not.toContain('Electricity conflict');
  set(1, 'meter_Wh', '0');
  expect(exportReading(entry).source).toContain('0 Wh ≠ 36 Wh → 0 Wh');
  entry.row = 5;
  expect(exportReading(entry).value).toBe(0.035);
  expect(exportReading(entry).source).not.toContain('Electricity conflict');
});

test('AL · compare channels across roles and within a column, flag missing channels, do not infer independence', () => {
  const { table, mapping, entry, pump, set } = seriesAL();
  const review = () => meterReview(table, mapping, pump);
  set(1, 'pump_start_kWh', '8.800');
  set(1, 'pump_end_kWh', '8.809');
  set(1, 'pump_Wh', '9');
  expect(exportReading(entry).source).toContain('Repeated interval · AL02 / L-22/A 9 Wh');
  set(1, 'pump_channel', 'B');
  expect(exportReading(entry).source).not.toContain('Repeated interval');
  set(2, 'pump_start_kWh', '8.800');
  set(2, 'pump_end_kWh', '8.809');
  expect(review()?.issues.filter((x) => x.kind === 'repeat')).toHaveLength(0);
  set(2, 'pump_channel', 'B');
  expect(review()?.issues).toContainEqual({
    first: 1,
    second: 2,
    kind: 'repeat',
    wh: 9,
    meter: 'L-22',
    channel: 'B',
  });
  set(1, 'pump_channel', ' ');
  expect(review()?.skipped).toEqual([{ index: 1, reason: 'channel' }]);
  expect(exportReading(entry).source).toContain('Missing channel');
  set(1, 'pump_channel', 0);
  expect(review()?.checked).toBe(6);
  set(2, 'pump_channel', 0);
  expect(review()?.issues[0]).toMatchObject({ kind: 'repeat', channel: '0' });
  set(1, 'pump_channel', 'B');
  table.headers.push('meter_channel');
  for (const row of table.rows) row.push('M');
  mapping.meter_channel = defaultMapping(table).meter_channel;
  expect(mapping.meter_channel.column).toBe('meter_channel');
  set(1, 'meter_id', 'L-22');
  set(1, 'meter_start_kWh', '8.800');
  set(1, 'meter_end_kWh', '8.809');
  set(1, 'meter_Wh', '9');
  expect(exportReading(entry).value).toBe(0.023);
  pump.meterColumn = 'meter_id';
  expect(exportReading(entry).value).toBe(0.023);
  delete pump.channelColumn;
  expect(() => exportReading(entry)).toThrow(/both channel columns/);
  pump.channelColumn = 'pump_channel';
  set(1, 'meter_channel', 'B');
  expect(() => exportReading(entry)).toThrow(/duplicate/);
  set(1, 'meter_channel', '');
  expect(() => exportReading(entry)).toThrow(/duplicate/);
});

test('AL · legacy project without channel fields reproduces bytes and still identifies conflicts', async () => {
  const { entry, pump, mixer } = seriesAL();
  delete pump.channelColumn;
  delete mixer.channelColumn;
  delete entry.study.trackMeterReview;
  const source = new File([readFileSync('tests/fixtures/AL.csv', 'utf8')], 'AL.csv');
  entry.input.fileSha256 = await digest(await source.arrayBuffer());
  const raw = makeTaskInput(entry.input, 'quick', 1, entry.mapping, entry.study, 'en');
  expect(raw).not.toContain('Electricity conflict');
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'quick',
        prepared: { quick: entry },
        drafts: { quick: raw },
        reports: {},
        review: false,
      },
      'f'.repeat(40),
    ),
  );
  const record = saved.project.records.quick;
  delete record.mapping.meter_channel;
  const restore = async () => {
    saved.sha256 = await digest(JSON.stringify(saved.project));
    return restoreProject(new File([JSON.stringify(saved)], 'legacy.json'), source, 'zh');
  };
  const old = await restore();
  expect(old.drafts.quick).toBe(raw);
  if (!old.prepared.quick) throw Error('missing restored task');
  expect(meterNotes(old.prepared.quick, 'zh').get(1)?.join('')).toContain('40 Wh ≠ 4 Wh');
  record.study.devices[1].channelColumn = 'absent';
  await expect(restore()).rejects.toThrow('project');
  record.study.devices[1].channelColumn = 'pump_channel';
  await expect(restore()).rejects.toThrow('sourceChanged');
});
