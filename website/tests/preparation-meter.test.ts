import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest, jsonText } from '../src/lib/io/files';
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

// Input digests from the AM02 projects saved on 1a71acb. Net readings then
// omitted identifiers from the input, but kept both mappings in the project.
const previousInputs = {
  net: {
    quick: '1830ccb2130273a3c804f97b7d6045604fe46a6a1ab1c943690019d9679084b9',
    guided: 'f23b114d91a1a0957b440d36a547a82d3b297f6d21931abc40fb32b572cd4f8d',
  },
  pair: {
    quick: 'e80769817c3975964c2967d91472aeee48d489da72673f8a94f7c47efc9f4033',
    guided: '8bdd04aefb8ede36372fbe2c8c69c768365d79ae3fea9c0f479f49faa7ba63f8',
  },
};

async function previousProject(
  task: TableTask,
  mode: 'none' | 'meter' | 'batch' | 'both' | 'pair',
) {
  const e = example();
  e.study.prepSource = mode === 'pair' ? 'difference' : 'net';
  if (mode !== 'pair') {
    e.mapping.prep_start_kWh.column = '';
    e.mapping.prep_end_kWh.column = '';
    if (mode === 'none' || mode === 'meter') e.mapping.prep_batch_id.column = '';
    if (mode === 'none' || mode === 'batch') e.mapping.prep_meter_id.column = '';
  }
  const expected = previousInputs[mode === 'pair' ? 'pair' : 'net'][task];
  return savedFixture(e, task, csv, '1a71acb', expected);
}

async function savedFixture(
  e: Preparation,
  task: TableTask,
  text: string,
  build: string,
  expected: string,
) {
  e.input.fileSha256 = await digest(text);
  const current = raw(e, task);
  const doc = JSON.parse(
    await saveProject(
      {
        active: task,
        prepared: { [task]: e },
        drafts: { [task]: current },
        reports: {},
        review: false,
      },
      build,
    ),
  );
  const record = doc.project.records[task];
  record.input_sha256 = expected;
  const restore = async (source = text) => {
    doc.sha256 = await digest(JSON.stringify(doc.project));
    return restoreProject(
      new File([JSON.stringify(doc)], 'saved.json'),
      new File([source], 'AM.csv'),
      'zh',
    );
  };
  return { e, current, expected, project: doc.project, record, restore };
}

for (const task of ['quick', 'guided'] as const) {
  test.each(['none', 'meter', 'batch', 'both', 'pair'] as const)(
    'AM02 · restore previous ' + task + ' input and retain %s mapping',
    async (mode) => {
      const { e, current, expected, restore } = await previousProject(task, mode);
      const restored = await restore();
      const draft = restored.drafts[task];
      const entry = restored.prepared[task];
      if (!entry || !draft) throw Error('missing restored task');
      expect(await digest(draft)).toBe(expected);
      expect(entry.mapping).toEqual(e.mapping);
      expect(raw(entry, task)).toBe(current);
    },
  );
}

test('AM02 · legacy net input still binds original bytes, settings and report', async () => {
  const { current, expected, record, restore } = await previousProject('quick', 'both');
  record.report = {
    schema_version: 'piezolca.experimental-quality/1',
    status: 'evidence_gaps',
    issues: [],
    campaigns: [],
    variables: [],
    input_sha256: expected,
  };
  expect((await restore()).reports.quick).toBe(jsonText(record.report));
  await expect(restore('\uFEFF' + csv)).rejects.toThrow('sourceChanged');
  record.report.input_sha256 = await digest(current);
  await expect(restore()).rejects.toThrow('hash');
  record.report = null;
  record.mapping.prep_kWh.unit = 'kWh';
  await expect(restore()).rejects.toThrow('sourceChanged');
  record.mapping.prep_kWh.unit = 'Wh';
  record.input_sha256 = '0'.repeat(64);
  await expect(restore()).rejects.toThrow('sourceChanged');
});

test('AM02 · the 1 MiB limit applies to the verified input even when new annotations are longer', async () => {
  const { project, record, restore } = await previousProject('quick', 'both');
  const [header, , row] = csv.trim().split(/\r?\n/);
  const batch = async (count: number) => {
    const rows = Array.from({ length: count }, (_, i) => row.replace(/^AM02,/, 'AM' + i + ','));
    const text = [header, ...rows, ''].join('\n');
    project.source_sha256 = await digest(text);
    return restore(text);
  };
  record.row = -1;
  record.input_sha256 = '8aa11cbb5b03d3ca8b4caf5b750631b6d954261918a23cd47e1bc7ab191c015b';
  const restored = await batch(196);
  expect(await digest(restored.drafts.quick ?? '')).toBe(record.input_sha256);
  await expect(batch(197)).rejects.toThrow(/1 MiB/);
});

// Inputs saved on b9adc4f include the digest of the entire CSV, even unmapped values.
const fanInputs = {
  fan_wh: {
    quick: 'dc8feeb4d6bdaf56b84dd60e181056db5db4012dd030a4ca94e5187bf9fe424b',
    guided: 'eecf74e764fa45f03ad6fd9a70a7d3729df9601138fb965135fbbfb86ec47571',
  },
  fan_kwh: {
    quick: '4536b27b6ab715c14d5d754f0cc89614c05b8ac5d2b06f4f33a1894ce5ccf41f',
    guided: '371b5938d2ab1a2b44b1acc08175eda32560f036eb87229426053c2389eae916',
  },
};
for (const task of ['quick', 'guided'] as const) {
  test.each(['fan_wh', 'fan_kwh'] as const)(
    'AM02 · restore ' + task + ' with unmapped %s and keep new coverage checks',
    async (column) => {
      const text =
        csv
          .trimEnd()
          .split(/\r?\n/)
          .map((r, i) => r + (i ? ',20' : ',' + column))
          .join('\n') + '\n';
      const e = example(text);
      const { expected, record, restore } = await savedFixture(
        e,
        task,
        text,
        'b9adc4f',
        fanInputs[column][task],
      );
      const saved = (await restore()).drafts[task];
      expect(await digest(saved ?? '')).toBe(expected);
      await expect(restore(text.replace(',20\n', ',21\n'))).rejects.toThrow('sourceChanged');

      // A fresh mapping, even with no batch devices, must use the current format.
      e.study.prepDevices = [];
      const current = raw(e, task);
      expect(deviceUnit(e.input.table, column)).toBe(column === 'fan_wh' ? 'Wh' : 'kWh');
      expect(current).toContain('Device coverage pending · fan');
      record.study.prepDevices = [];
      await expect(restore()).rejects.toThrow('sourceChanged');
      record.input_sha256 = await digest(current);
      expect((await restore()).drafts[task]).toBe(current);
    },
  );
}

test('AM02 · old device hints follow original headers when aliases have different unit casing', () => {
  const e = example();
  const { table } = e.input;
  table.originalHeaders = [...table.headers, 'intake_Wh', 'spare_kwh', 'standby_wh'];
  table.headers.push('inlet_wh', 'dryer_kWh', 'fan_WH');
  for (const row of table.rows) row.push('10', '0.1', '5');
  expect(quantities(e).main.source).toMatch(/Device coverage pending · intake, dryer$/);
  e.study.prepDevices = [];
  expect(quantities(e).main.source).toMatch(/Device coverage pending · inlet, dryer, fan$/);
  expect(deviceUnit(table, 'dryer_kWh')).toBe('kWh');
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
test.each(['quick', 'guided', 'notes'] as const)(
  'AN02 · %s reads preparation only for the selected run without a batch mapping',
  (task) => {
    const e = an();
    e.mapping.prep_batch_id.column = '';
    e.study.energyMode = 'average';
    e.study.devices = [];
    const { table } = e.input;
    table.rows[1][table.headers.indexOf('prep_meter_id')] = '';
    const energy = table.headers.indexOf('prep_Wh');
    const visited = new Set<number>();
    for (const [i, row] of table.rows.entries()) {
      const value = row[energy];
      Object.defineProperty(row, energy, {
        get() {
          visited.add(i);
          return value;
        },
      });
    }
    if (task === 'notes') {
      expect(meterNotes(e, 'en').get(1)?.join(' ')).toContain('Missing meter ID');
    } else {
      const result = raw(e, task);
      expect(result).toContain('Row 2');
      expect(result).toContain('600 Wh');
      expect(result).toContain('Missing meter ID');
    }
    expect([...visited]).toEqual([1]);
    if (task === 'guided') return; // Only quick audit supports all runs.
    visited.clear();
    e.row = -1;
    if (task === 'notes') meterNotes(e, 'en');
    else raw(e, task);
    expect(visited.size).toBe(table.rows.length);
  },
);
test('AN02 · equal totals still reveal a change in preparation device coverage', () => {
  const audit = an();
  audit.study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'included' }];
  const guided = { ...audit, study: { ...audit.study, prepDevices: [] } };
  const diff = comparePlans(audit, guided);
  expect(diff?.preparation).toBe(true);
  expect(diff?.quick.prepKWh).toBe(0.6);
  expect(diff?.guided.prepTarget).toBe(diff?.quick.prepTarget);
  expect(comparePlans(audit, audit)).toBeUndefined();
});
test('AN02 · net-only batch identifiers appear once with or without an extra device', () => {
  for (const withDevice of [true, false]) {
    const e = an();
    if (!withDevice) e.study.prepDevices = [];
    e.mapping.prep_start_kWh.column = '';
    e.mapping.prep_end_kWh.column = '';
    const { prep } = quantities(e);
    expect(prep).toMatchObject(withDevice ? { value: 1, unit: 'kWh' } : { value: 600, unit: 'Wh' });
    expect(prep.source.match(/prep_meter_id = OVEN-19 \/ prep_batch_id = B701/g)).toHaveLength(1);
  }
});
test('AN02 · single-run handoff checks the whole batch and carries both readings through the existing source', () => {
  const e = an();
  const t = e.input.table;
  t.rows[1][t.headers.indexOf('prep_Wh')] = '900';
  t.rows[1][t.headers.indexOf('prep_end_kWh')] = '11.900';
  const { prep } = quantities(e);
  expect(prep.value).toBe(1.3);
  const notes = meterNotes({ ...e, row: -1 }, 'en');
  // AN02 also extends 300 Wh into B702 (AN04 and AN05).
  expect([...notes.keys()]).toEqual([0, 1, 2, 3, 4]);
  expect(notes.get(3)).toEqual(notes.get(4));
  expect(notes.get(3)?.join(' ')).toMatch(/OVEN-19.*B701.*B702.*300 Wh/);
  expect(notes.get(0)?.join(' ')).not.toContain('300 Wh');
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

const aoCsv = readFileSync('tests/fixtures/AO.csv', 'utf8');
function ao(text = aoCsv) {
  const e = example(text);
  e.input.name = 'AO.csv';
  e.study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'add' }];
  const table = e.input.table;
  function set(i: number, key: string, value: string) {
    table.rows[i][table.headers.indexOf(key)] = value;
  }
  function secondBatch(start: string, end: string, id = 'DRY-8') {
    for (const i of [3, 4, 5]) {
      set(i, 'prep_start_kWh', start);
      set(i, 'prep_end_kWh', end);
      set(i, 'prep_meter_id', id);
    }
  }
  const notes = () => meterNotes({ ...e, row: -1 }, 'en');
  return { e, set, secondBatch, notes };
}
test('AO · batch materials compare equivalent units and keep measured zero distinct from a missing value', () => {
  const { e, set, notes } = ao();
  expect(notes().size).toBe(0);
  set(1, 'yield_g', '4');
  set(1, 'precursor_g', '0');
  set(1, 'wash_L', '6');
  set(1, 'prep_meter_id', 'DRY-08');
  const checks = notes();
  expect([...checks.keys()]).toEqual([0, 1, 2]);
  expect(checks.get(1)).toHaveLength(3);
  const { prep, main } = quantities(e);
  expect(prep.value).toBe(0.8);
  expect(main.value).toBe(0.045);
  expect(prep.source).toMatch(/B801.*yield_g.*AO01, AO03 = 8 g ≠ AO02 = 4 g/);
  const zh = mappingMeterNote(
    { rows: [{ key: 'activity:prep-energy', source: prep.source }] },
    'zh',
  );
  expect(zh).toMatch(/同批干产量冲突.*B801.*8 g.*4 g/);
  expect(zh).toMatch(/同批前驱体用量冲突.*12 g.*0 g/);
  expect(zh).toMatch(/同批洗水用量冲突.*3 L.*6 L/);
  set(1, 'precursor_g', '');
  set(1, 'wash_L', '3.00');
  expect(notes().get(1)?.join(' ')).not.toContain('0 g');
  e.mapping.yield_g.unit = 'mg';
  for (const i of [0, 1, 2]) set(i, 'yield_g', i === 1 ? '4000' : '8000');
  expect(notes().get(1)?.join(' ')).toContain('8 g ≠ AO02 = 4 g');
  set(1, 'yield_g', '8e3');
  expect(notes().get(1)?.join(' ') ?? '').not.toContain('dry yield');
  e.mapping.prep_batch_id.column = '';
  expect(notes().size).toBe(0);
});
test('AO · repeated and overlapping preparation intervals are flagged once per reference across batches only', () => {
  const { e, set, secondBatch, notes } = ao();
  secondBatch('41.2', '41.7');
  const repeated = notes();
  expect(repeated.size).toBe(6);
  for (const n of repeated.values()) {
    expect(n).toHaveLength(1);
    expect(n[0]).toMatch(/Repeated preparation interval.*DRY-8.*B801.*B802.*500 Wh/);
  }
  expect(meterNotes(e, 'en').get(1)).toEqual(repeated.get(1));
  expect(quantities(e).prep.source).toMatch(/Repeated preparation interval.*B801.*B802.*500 Wh/);
  secondBatch('41.5', '42');
  expect(notes().get(4)?.join(' ')).toMatch(/Overlapping preparation readings.*B801.*B802.*200 Wh/);
  secondBatch('41.5', '42', 'DRY-9');
  expect(notes().size).toBe(0);
  secondBatch('41.2', '41.7');
  for (const i of [3, 4, 5]) set(i, 'prep_batch_id', 'B801');
  expect(notes().size).toBe(0);
  for (const i of [3, 4, 5]) set(i, 'prep_batch_id', 'B802');
  e.mapping.prep_start_kWh.column = '';
  e.mapping.prep_end_kWh.column = '';
  expect(notes().size).toBe(0);
});
test('AO · a nested conflict is found out of order, missing IDs and zero-length intervals cannot establish overlap', () => {
  const { e, set, secondBatch, notes } = ao();
  secondBatch('41.100', '41.600');
  expect(notes().get(1)?.join(' ')).toContain('400 Wh');
  secondBatch('41.100', '41.900');
  expect(notes().get(1)?.join(' ')).toMatch(/Overlapping preparation readings.*500 Wh/);
  secondBatch('41.200', '41.700', '');
  expect(notes().get(4)?.join(' ')).toContain('Missing meter ID');
  expect(notes().has(1)).toBe(false);
  secondBatch('41.300', '41.300');
  for (const i of [3, 4, 5]) set(i, 'prep_Wh', '0');
  expect(notes().size).toBe(0);
  e.mapping.prep_meter_id.column = '';
  secondBatch('41.200', '41.700');
  for (const i of [3, 4, 5]) set(i, 'prep_Wh', '500');
  expect(notes().size).toBe(0);
});
test('AO · auxiliary batch meters respect mapped channels, exclusions and decimal Wh/kWh endpoints', () => {
  const { e, notes, set } = ao();
  const t = e.input.table;
  t.headers.push('calc_start_kWh', 'calc_end_Wh', 'calc_meter_id', 'calc_channel');
  for (const row of t.rows) row.push('1000.001', '1000301', 'CAL-12', 'A');
  e.study.prepDevices = [
    {
      column: 'prep_calciner_Wh',
      unit: 'Wh',
      scope: 'add',
      meterColumn: 'calc_meter_id',
      channelColumn: 'calc_channel',
      register: {
        start: { column: 'calc_start_kWh', unit: 'kWh' },
        end: { column: 'calc_end_Wh', unit: 'Wh' },
        source: 'difference',
      },
    },
  ];
  expect(notes().get(1)?.join(' ')).toMatch(/CAL-12.*A.*300 Wh/);
  for (const i of [3, 4, 5]) set(i, 'calc_channel', 'B');
  expect(notes().size).toBe(0);
  for (const i of [3, 4, 5]) set(i, 'calc_channel', 'A');
  e.study.prepDevices[0].scope = 'outside';
  expect(notes().size).toBe(0);
});

// Published build b9d0f778, using the original browser downloads for the two
// single-variable scenarios. Project recovery must still bind their old bytes.
test('AO · restore pre-review projects exactly, recheck the original table and reject altered evidence', async () => {
  for (const [file, expected, warning] of [
    [
      'yield.csv',
      'a85f4c935b644c97b8fe14c4a77fb3998e0c6e17dc5f71afe5e70113d77144c1',
      '8 g ≠ AO02 = 4 g',
    ],
    [
      'repeat.csv',
      '548f13dc816a669a857d633e922db0e66a0901a03e900eb0ad5d960a19ab67e4',
      'B802 / 500 Wh',
    ],
  ]) {
    const text = (
      file === 'yield.csv'
        ? aoCsv.replace(',36,400,8,12,', ',36,400,4,12,')
        : aoCsv.replaceAll('41.700,42.200,B802', '41.200,41.700,B802')
    ).replaceAll('\n', '\r\n');
    const { e } = ao(text);
    e.input.name = file;
    e.input.fileSha256 = await digest(text);
    e.study.prepSource = 'net';
    e.study.source = 'AO synthetic preparation records';
    e.study.boundary = 'Lab preparation and treatment';
    const old = makeTaskInput(
      e.input,
      'guided',
      1,
      e.mapping,
      e.study,
      'en',
      'en',
      undefined,
      'legacy',
    );
    expect(await digest(old)).toBe(expected);
    expect(old).not.toContain(warning);
    expect(raw(e)).toContain(warning);
    const saved = await saveProject(
      {
        active: 'guided',
        prepared: { guided: e },
        drafts: { guided: old },
        reports: {},
        review: false,
      },
      'b9d0f778e1d9627d0e4758b8ac186704c2ddd654',
    );
    const load = (source: string) =>
      restoreProject(new File([saved], 'project.json'), new File([source], file), 'zh');
    const project = await load(text);
    expect(project.drafts.guided).toBe(old);
    if (!project.prepared.guided) throw Error('missing restored task');
    expect(meterNotes(project.prepared.guided, 'zh').get(1)?.join(' ')).toContain(warning);
    await expect(load(aoCsv)).rejects.toThrow('sourceChanged');
  }
});
