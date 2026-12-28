import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest } from '../src/lib/io/files';
import { readTable } from '../src/lib/io/table';
import {
  deviceGroups,
  mappingMeterNote,
  pendingDevices,
  registerFor,
} from '../src/lib/workflows/device-coverage';
import { comparePlans } from '../src/lib/workflows/plan-checks';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import {
  defaultMapping,
  deviceUnit,
  makeTaskInput,
  meterNotes,
  preparationReading,
  previewBatch,
  unitConflict,
  type Preparation,
  type TableTask,
} from '../src/lib/workflows/table-input';

const csv = readFileSync('tests/fixtures/AM.csv', 'utf8');
function example(text = csv): Preparation {
  const table = readTable(text, 'csv');
  const mapping = defaultMapping(table);
  return {
    input: { table, name: 'AM.csv' },
    row: 1,
    sourceLang: 'en',
    mapping,
    study: {
      source: 'synthetic oven and reactor',
      boundary: 'preparation and treatment',
      evidence: 'scenario',
      target: 160,
      production: 1000,
      uses: 2,
      energyMode: 'meter',
      trackCoverage: true,
      trackMeterReview: true,
      devices: deviceGroups(table, mapping)
        .filter((g) => ['stirrer', 'pump'].includes(g.name))
        .map((g) => ({
          column: g.name + '_Wh',
          register: registerFor(g),
          unit: 'Wh',
          scope: 'add',
          meterColumn: g.name + '_meter_id',
          channelColumn: g.name + '_channel',
        })),
    },
  };
}
function raw({ input, row, mapping, study }: Preparation, task: TableTask = 'guided') {
  return makeTaskInput(input, task, row, mapping, study, 'en');
}
function quantities(entry: Preparation) {
  const { flows } = JSON.parse(raw(entry));
  const { record } = JSON.parse(raw(entry, 'quick')).campaigns[0];
  const [prep, main] = ['prep-energy', 'treatment-energy'].map((id) => {
    const matches = flows.filter((f: { activity_id: string }) => f.activity_id === id);
    expect(matches).toHaveLength(1);
    return matches[0].quantity;
  });
  expect(record.preparation_activities[1].quantity).toEqual(prep);
  expect(record.cycles[0].activities[0].quantity).toEqual(main);
  return { prep, main };
}
test('AM02 · batch is neither a missing treatment device nor an eligible main or auxiliary reading', () => {
  const e = example();
  const {
    input: { table },
    mapping,
    study,
  } = e;
  expect(pendingDevices(table, mapping, study.devices)).toEqual([]);
  expect(deviceGroups(table, mapping).map((g) => g.name)).toEqual(['stirrer', 'pump']);
  const { main, prep } = quantities(e);
  expect(main).toMatchObject({ value: 0.059, unit: 'kWh' });
  expect(main.source).not.toContain('prep_');
  expect(prep).toMatchObject({ value: 500, unit: 'Wh' });
  expect(prep.source).toContain('OVEN-12');
  expect(prep.source).toContain('B02');
  expect(preparationReading(table, mapping, 1).conflict).toBeUndefined();
  const batch = previewBatch(table, mapping, 1, 40, '160', '2', 0.5);
  expect(batch?.factor).toBe(0.08);
  expect(batch?.rows[0].value).toBeCloseTo(0.04, 14);
  study.devices = [
    {
      column: 'prep_start_kWh',
      unit: 'kWh',
      scope: 'add',
      register: {
        start: { column: 'prep_start_kWh', unit: 'kWh' },
        end: { column: 'prep_end_kWh', unit: 'kWh' },
        source: 'difference',
      },
    },
  ];
  expect(() => raw(e)).toThrow(/preparation column/);
  study.devices = [];
  mapping.meter_Wh = mapping.prep_kWh;
  mapping.prep_kWh = { column: '', unit: 'Wh' };
  expect(() => raw(e)).toThrow(/distinct treatment/);
  study.energyMode = 'difference';
  mapping.meter_start_kWh = mapping.prep_start_kWh;
  mapping.meter_end_kWh = mapping.prep_end_kWh;
  expect(() => raw(e)).toThrow(/distinct treatment/);
});

test('AM02 · renaming or clearing preparation columns cannot turn them into treatment devices', () => {
  const e = example();
  const { table } = e.input;
  table.originalHeaders = [...table.headers];
  table.headers = table.headers.map((h) => h.replace(/^prep_/, 'oven_'));
  e.mapping = defaultMapping(table);
  expect(e.mapping.prep_start_kWh.column).toBe('oven_start_kWh');
  e.mapping.prep_start_kWh.column = '';
  e.mapping.prep_end_kWh.column = '';
  expect(deviceGroups(table, e.mapping).map((g) => g.name)).not.toContain('oven');
  e.mapping.prep_kWh = { column: 'oven_end_kWh', unit: 'kWh' };
  expect(() => raw(e)).toThrow(/cumulative/);
  const custom = example(csv.replaceAll('prep_', 'oven_'));
  const oven = deviceGroups(custom.input.table, custom.mapping).find((g) => g.name === 'oven');
  expect(oven && registerFor(oven)).toBeDefined();
  custom.mapping.prep_kWh = { column: 'oven_Wh', unit: 'Wh' };
  expect(pendingDevices(custom.input.table, custom.mapping, custom.study.devices)).toEqual([]);
  custom.study.devices = [{ column: 'oven_end_kWh', unit: 'kWh', scope: 'add' }];
  expect(() => raw(custom)).toThrow(/preparation column/);
});

test('AM02 · mismatch follows the chosen batch source, separate from treatment, into plan and plot review', () => {
  const audit = example(csv.replace('3.000,3.500,B02', '3.000,3.050,B02'));
  const guided = { ...audit, study: { ...audit.study, prepSource: 'difference' as const } };
  const a = quantities(audit),
    g = quantities(guided);
  expect(a.main).toEqual(g.main);
  expect(a.prep.value).toBe(500);
  expect(g.prep).toMatchObject({ value: 0.05, unit: 'kWh', evidence_class: 'scenario' });
  expect(g.prep.source).toContain('3.050 kWh − 3.000 kWh');
  expect(g.prep.source).toContain('500 Wh ≠ 50 Wh → 50 Wh');
  expect(g.main.source).not.toContain('500 Wh');
  expect(comparePlans(audit, guided)).toMatchObject({
    preparation: true,
    quick: { prepKWh: 0.5, prepTarget: 0.04, kWh: 0.236 },
    guided: { prepKWh: 0.05, prepTarget: 0.004, kWh: 0.236 },
  });
  expect(meterNotes(guided, 'zh').get(1)?.join()).toContain('制备用电差异');
  expect(
    mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source: g.prep.source }] }, 'zh'),
  ).toContain('500 Wh ≠ 50 Wh → 50 Wh');
  const corrected = example(csv.replace('3.000,3.500,B02', '3.000,3.050,B02'));
  corrected.input.table.rows[1][corrected.input.table.headers.indexOf('prep_Wh')] = '50';
  expect(quantities(corrected).prep.value).toBe(50);
  expect(meterNotes(corrected, 'en').get(1)).toBeUndefined();
});

test('AM02 · mixed Wh/kWh, MJ, zero, missing net and incomplete or reversed registers', () => {
  const e = example();
  const {
    input: { table },
    mapping,
    study,
  } = e;
  const set = (col: string, value: string) => {
    table.rows[1][table.headers.indexOf(col)] = value;
  };
  mapping.prep_start_kWh.unit = 'Wh';
  set('prep_start_kWh', '3000');
  set('prep_end_kWh', '3.050');
  set('prep_Wh', '0.18');
  mapping.prep_kWh.unit = 'MJ';
  expect(preparationReading(table, mapping, 1).conflict).toBeUndefined();
  expect(quantities(e).prep).toMatchObject({ unit: 'MJ', value: 0.18 });
  set('prep_Wh', '');
  expect(quantities(e).prep.value).toBeNull();
  set('prep_Wh', '0');
  expect(quantities(e).prep.value).toBe(0);
  expect(preparationReading(table, mapping, 1).conflict).toEqual({ net: 0, difference: 0.05 });
  mapping.prep_kWh.column = '';
  expect(quantities(e).prep.value).toBe(0.05);
  set('prep_end_kWh', '3');
  expect(quantities(e).prep.value).toBe(0);
  set('prep_end_kWh', '2.999');
  expect(() => raw(e)).toThrow(/AM02.*below initial/);
  set('prep_start_kWh', '');
  expect(() => raw(e)).toThrow(/AM02.*both readings/);
  mapping.prep_start_kWh.column = '';
  expect(() => raw(e)).toThrow(/AM02.*both readings/);
  study.energyMode = 'average';
  study.devices = [];
  mapping.prep_kWh = { column: 'prep_end_kWh', unit: 'kWh' };
  expect(() => raw(e)).toThrow(/cumulative/);
});

test('AM02 · confirmed batch choice survives project restore, old unmapped endpoints retain their input hash', async () => {
  const e = example();
  e.input.fileSha256 = await digest(csv);
  e.study.prepSource = 'difference';
  async function saved() {
    const input = raw(e);
    const text = await saveProject(
      {
        active: 'guided',
        prepared: { guided: e },
        drafts: { guided: input },
        reports: {},
        review: false,
      },
      'b'.repeat(40),
    );
    return { input, text };
  }
  const load = (text: string) =>
    restoreProject(new File([text], 'project.json'), new File([csv], 'AM.csv'), 'zh');
  const current = await saved();
  const restored = await load(current.text);
  expect(restored.prepared.guided?.study.prepSource).toBe('difference');
  expect(restored.drafts.guided).toBe(current.input);
  delete e.study.prepSource;
  const added = ['prep_start_kWh', 'prep_end_kWh', 'prep_meter_id', 'prep_batch_id'] as const;
  for (const k of added) e.mapping[k].column = '';
  const legacy = await saved();
  expect(legacy.input).toContain('Device coverage pending · prep');
  const doc = JSON.parse(legacy.text);
  for (const k of added) delete doc.project.records.guided.mapping[k];
  doc.sha256 = await digest(JSON.stringify(doc.project));
  expect((await load(JSON.stringify(doc))).drafts.guided).toBe(legacy.input);
  doc.project.records.guided.study.prepSource = 'unknown';
  doc.sha256 = await digest(JSON.stringify(doc.project));
  await expect(load(JSON.stringify(doc))).rejects.toThrow('project');
});

test('AM02 · explicit batch units survive aliases, including lower-case register exports', () => {
  const e = example(
    csv
      .replace('prep_Wh', 'prep_wh')
      .replace('prep_start_kWh', 'prep_start_wh')
      .replace('prep_end_kWh', 'prepEndkWh'),
  );
  const { table } = e.input;
  table.originalHeaders = [...table.headers];
  table.headers = table.headers.map((h) =>
    h === 'prep_wh' ? 'net' : h === 'prep_start_wh' ? 'oven_before' : h,
  );
  e.mapping = defaultMapping(table);
  expect(e.mapping.prep_kWh).toEqual({ column: 'net', unit: 'Wh' });
  expect(e.mapping.prep_start_kWh).toEqual({ column: 'oven_before', unit: 'Wh' });
  expect(unitConflict(table, { column: 'net', unit: 'kWh' })).toEqual({
    header: 'prep_wh',
    hint: 'Wh',
  });
  e.mapping.prep_end_kWh.column = '';
  e.mapping.prep_kWh = { column: 'prepEndkWh', unit: 'kWh' };
  expect(() => raw(e)).toThrow(/cumulative/);
});

const anCsv = readFileSync('tests/fixtures/AN.csv', 'utf8');
function an() {
  const e = example(anCsv);
  e.input.name = 'AN.csv';
  e.study.target = 200;
  e.study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'add' }];
  return e;
}
test('AN02 · a batch furnace contributes once per batch in both CLI inputs', () => {
  const e = an();
  const { prep, main } = quantities(e);
  expect(main).toMatchObject({ value: 0.06, unit: 'kWh' });
  expect(main.source).not.toContain('prep_calciner');
  expect(prep).toMatchObject({ value: 1, unit: 'kWh' });
  expect(prep.source).toContain('600 Wh');
  expect(prep.source).toMatch(/prep_calciner_Wh.*400 Wh/);
  expect(meterNotes(e, 'en').size).toBe(0);
  const other = an();
  other.input = e.input;
  other.study.prepDevices = [];
  expect(comparePlans(e, other)?.quick.prepTarget).toBeCloseTo(0.1, 14);
  expect(comparePlans(e, other)?.guided.prepTarget).toBeCloseTo(0.06, 14);
});
test('AN02 · single-run handoff checks the whole batch and carries both readings through the existing source', () => {
  const e = an();
  const t = e.input.table;
  t.rows[1][t.headers.indexOf('prep_Wh')] = '900';
  t.rows[1][t.headers.indexOf('prep_end_kWh')] = '11.900';
  const { prep } = quantities(e);
  expect(prep.value).toBe(1.3);
  const notes = meterNotes({ ...e, row: -1 }, 'en');
  expect([...notes.keys()]).toEqual([0, 1, 2]);
  expect(notes.get(1)?.join(' ')).toMatch(/B701.*OVEN-19.*AN01.*AN03.*600 Wh.*AN02.*900 Wh/);
  const localized = mappingMeterNote(
    { rows: [{ key: 'activity:prep-energy', source: prep.source }] },
    'zh',
  );
  expect(localized).toMatch(/同批.*B701.*600 Wh.*900 Wh/);
  t.rows[1][t.headers.indexOf('prep_meter_id')] = 'OTHER';
  expect(meterNotes(e, 'en').size).toBe(0);
  t.rows[1][t.headers.indexOf('prep_meter_id')] = 'OVEN-19';
  t.rows[1][t.headers.indexOf('prep_batch_id')] = '';
  expect(meterNotes(e, 'en').get(1)?.join(' ') ?? '').not.toContain('B701');
});
test('AN · an unmeasured device makes the batch total unknown and a measured zero is retained', () => {
  const e = an(),
    t = e.input.table;
  const column = t.headers.indexOf('prep_calciner_Wh');
  t.rows[1][column] = '';
  expect(quantities(e).prep.value).toBeNull();
  t.rows[1][column] = '0';
  const { prep } = quantities(e);
  expect(prep.value).toBe(0.6);
  expect(prep.source).toMatch(/prep_calciner_Wh.*0 Wh/);
  expect(meterNotes(e, 'en').get(1)?.join(' ')).toMatch(/B701.*400 Wh.*0 Wh/);
  e.study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'included' }];
  expect(quantities(e).prep.value).toBe(0.6);
});
test('AN · prevent double mapping, cumulative readings as net, and renamed explicit preparation columns in treatment', () => {
  const e = an(),
    t = e.input.table;
  const extra = e.study.prepDevices?.[0];
  if (!extra) throw Error('missing test device');
  extra.column = 'pump_Wh';
  expect(() => raw(e)).toThrow();
  extra.column = 'prep_end_kWh';
  expect(() => raw(e)).toThrow();
  e.study.prepDevices = [];
  t.originalHeaders = [...t.headers];
  t.headers[t.headers.indexOf('prep_calciner_Wh')] = 'heater_Wh';
  e.study.devices = [...(e.study.devices ?? []), { column: 'heater_Wh', unit: 'Wh', scope: 'add' }];
  expect(() => raw(e)).toThrow(/preparation/i);
});
test('AN · mixed-unit devices share a batch but keep separate net, register and meter checks', () => {
  const e = an(),
    table = e.input.table;
  table.headers.push('dryer_start_kWh', 'dryer_end_Wh', 'dryer_Wh', 'dryer_meter_id');
  for (const row of table.rows) row.push('20.5', '20600', '100', 'DRY-3');
  const group = deviceGroups(table, e.mapping).find((g) => g.name === 'dryer');
  if (!group) throw Error('missing test pair');
  const register = registerFor(group);
  if (!register) throw Error('missing test register');
  register.source = 'difference';
  e.study.prepDevices?.push({
    column: 'dryer_Wh',
    unit: 'Wh',
    scope: 'add',
    register,
    meterColumn: 'dryer_meter_id',
  });
  expect(quantities(e).prep.value).toBe(1.1);
  table.rows[1][table.headers.indexOf('dryer_Wh')] = '110';
  expect(quantities(e).prep.source).toContain('110 Wh ≠ 100 Wh → 100 Wh');
  register.source = 'net';
  const { prep, main } = quantities(e);
  expect(prep.value).toBe(1.11);
  expect(prep.source).toMatch(/B701.*DRY-3.*100 Wh.*110 Wh/);
  expect(main.value).toBe(0.06);
  table.rows[1][table.headers.indexOf('dryer_meter_id')] = 'DRY-4';
  expect(quantities(e).prep.source).not.toContain('Preparation batch conflict');
  table.rows[1][table.headers.indexOf('prep_batch_id')] = '';
  expect(quantities(e).prep.source).toContain('Missing batch ID');
});
test('AN · batch devices can be metered without a main reading but cannot be included in a nonexistent meter', () => {
  const e = an();
  for (const key of ['prep_kWh', 'prep_start_kWh', 'prep_end_kWh'] as const)
    e.mapping[key].column = '';
  expect(quantities(e).prep.value).toBe(0.4);
  e.study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'included' }];
  expect(() => raw(e)).toThrow(/Map the batch meter/);
});

test('AN · a lower-case batch meter unit survives renaming and cannot be read as Wh', () => {
  const e = an(),
    t = e.input.table;
  const idx = t.headers.indexOf('prep_calciner_Wh');
  t.originalHeaders = [...t.headers];
  t.originalHeaders[idx] = 'prep_calciner_kwh';
  t.headers[idx] = 'furnace';
  for (const row of t.rows) row[idx] = '0.4';
  expect(deviceUnit(t, 'furnace')).toBe('kWh');
  e.study.prepDevices = [{ column: 'furnace', unit: 'Wh', scope: 'add' }];
  expect(() => raw(e)).toThrow(/device unit/);
  e.study.prepDevices[0].unit = 'kWh';
  expect(quantities(e).prep.value).toBe(1);
});
