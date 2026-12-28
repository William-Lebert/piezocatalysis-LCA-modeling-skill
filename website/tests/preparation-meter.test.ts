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

test('AM02 · changing only effective uses changes the target preview, not the batch or treatment', () => {
  const audit = example(csv.replace('3.000,3.500,B02', '3.000,3.050,B02'));
  audit.study.prepSource = 'difference';
  const guided = { ...audit, study: { ...audit.study, uses: 4 } };
  expect(comparePlans(audit, guided)).toMatchObject({
    preparation: true,
    quick: { prepKWh: 0.05, prepTarget: 0.004, kWh: 0.236 },
    guided: { prepKWh: 0.05, prepTarget: 0.002, kWh: 0.236 },
  });
  guided.study.uses = 2;
  expect(comparePlans(audit, guided)).toBeUndefined();
});

test('AM02 · an unavailable target preview differs from a measured zero', () => {
  const audit = example();
  const { table } = audit.input;
  table.rows[1][table.headers.indexOf('prep_Wh')] = '0';
  table.rows[1][table.headers.indexOf('effective_uses')] = 'invalid';
  const guided = { ...audit, study: { ...audit.study, uses: 2 } };
  expect(comparePlans(audit, guided)).toMatchObject({
    preparation: true,
    quick: { prepTarget: undefined },
    guided: { prepTarget: 0 },
  });
});

test('AM02 · net-only preparation keeps mapped identifiers in both workflows', () => {
  const e = example();
  e.mapping.prep_start_kWh.column = '';
  e.mapping.prep_end_kWh.column = '';
  const { prep, main } = quantities(e);
  expect(prep).toMatchObject({ value: 500, unit: 'Wh' });
  expect(prep.source).toContain('prep_meter_id = OVEN-12 / prep_batch_id = B02');
  expect(main.source).not.toContain('OVEN-12');
  e.mapping.prep_meter_id.column = '';
  expect(quantities(e).prep.source).toMatch(/prep_Wh · prep_batch_id = B02$/);
  e.mapping.prep_batch_id.column = '';
  expect(quantities(e).prep.source).toBe('synthetic oven and reactor · AM.csv · Row 2 · prep_Wh');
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
  e.study.prepSource = 'net';
  e.mapping.prep_start_kWh.column = '';
  e.mapping.prep_end_kWh.column = '';
  const net = await saved();
  expect(net.input).toContain('prep_meter_id = OVEN-12 / prep_batch_id = B02');
  expect((await load(net.text)).drafts.guided).toBe(net.input);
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
