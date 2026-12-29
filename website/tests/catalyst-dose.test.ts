import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest } from '../src/lib/io/files';
import { readTable } from '../src/lib/io/table';
import { catalystDose, catalystFields, checkStock } from '../src/lib/workflows/catalyst';
import { mappingMeterNote, deviceGroups, registerFor } from '../src/lib/workflows/device-coverage';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import {
  defaultMapping,
  makeTaskInput,
  previewBatch,
  recoveryState,
  unitConflict,
  type Preparation,
} from '../src/lib/workflows/table-input';
import { aqUpload, aqLoading } from './aq-fixtures';

function example(csv = aqUpload()): Preparation {
  const table = readTable(csv, 'csv');
  const mapping = defaultMapping(table);
  return {
    input: { table, name: 'AQ.csv' },
    mapping,
    row: 1,
    sourceLang: 'en',
    study: {
      evidence: 'scenario',
      source: 'AQ synthetic records',
      boundary: 'Lab preparation and treatment',
      target: 96,
      uses: 1,
      production: 1000,
      energyMode: mapping.meter_Wh.column ? 'meter' : 'average',
      prepDevices: [],
    },
  };
}
function quick({ input, mapping, study }: Preparation) {
  return JSON.parse(makeTaskInput(input, 'quick', -1, mapping, study, 'en')).campaigns[1].record;
}

test.each([
  [aqLoading, 250, 'mg/L'],
  ['Catalyst loading (mg L-1)', 250, 'mg/L'],
  ['catalyst_mg_L', 250, 'mg/L'],
  ['Catalyst loading (mg/L)', 250, 'mg/L'],
  ['catalyst_dose_g_L', 0.25, 'g/L'],
  ['催化剂投加浓度（μg·L⁻¹）', 250000, 'µg/L'],
  ['Catalyst loading (ug L^-1)', 250000, 'µg/L'],
] as const)('AQ02 · %s is a loading, never a dry mass', (header, v, unit) => {
  const table = readTable(
    header + ',influent_volume_mL,effluent_volume_mL\n' + v + ',2000,1800',
    'csv',
  );
  const m = defaultMapping(table);
  expect(m.catalyst_g.column).toBe('');
  expect(m.catalyst_loading_mg_L).toEqual({ column: header, unit });
  expect(catalystDose(table, m, 0)).toMatchObject({ mg: 500, equation: '250 mg/L × 2 L = 500 mg' });
  expect(unitConflict(table, { column: header, unit: 'mg' })?.hint).toBe(unit);
});

test('An ambiguous loading or a recovered concentration requires a deliberate mapping', () => {
  for (const headers of [
    'catalyst_recovered_mg_L,out_mg_L',
    'catalyst_mg_L,catalyst_loading_g_L',
  ]) {
    expect(defaultMapping(readTable(headers + '\n1,2', 'csv')).catalyst_loading_mg_L.column).toBe(
      '',
    );
  }
});
test('The original unit survives renaming, including while rebuilding a task', () => {
  const e = example();
  const { table } = e.input;
  table.originalHeaders = table.headers.slice();
  table.headers[table.headers.indexOf(aqLoading)] = 'catalyst_mg';
  e.mapping = defaultMapping(table);
  expect(() => quick(e)).toThrow(/original units/);
  const alt = example();
  alt.mapping.catalyst_loading_mg_L.unit = 'g/L';
  expect(() => quick(alt)).toThrow(/original units/);
  alt.mapping.catalyst_loading_mg_L = { column: 'yield_g', unit: 'mg/L' };
  expect(() => quick(alt)).toThrow(/original units/);
});
test('An explicit dosing volume changes only the dry dose, never the water balance', () => {
  const e = example(
    'run,volume_L,in_mg_L,out_mg_L,catalyst_mg_L,dose_volume_mL,catalyst_recovered_g\nA,2,22,6,250,2000,0.475\nB,2,22,6,250,1800,0.475',
  );
  const { table } = e.input;
  expect(catalystDose(table, e.mapping, 1).mg).toBe(450);
  expect(recoveryState(table, e.mapping, 1).excess?.over).toBeCloseTo(0.025, 12);
  e.study.evidence = 'measured';
  table.rows[1][6] = '0.425';
  const record = quick(e);
  expect(record.initial_catalyst).toMatchObject({
    value: 450,
    unit: 'mg',
    evidence_class: 'calculated',
  });
  expect(record.initial_catalyst.source).toContain('dose_volume_mL = 1800 mL');
  expect(record.cycles[0].catalyst_loaded).toEqual(record.initial_catalyst);
  expect(record.cycles[0].catalyst_added.value).toBe(0);
  table.rows[1][5] = '';
  expect(() => quick(e)).toThrow(/B.*dosing volume/);
  table.rows[1][5] = 0;
  expect(() => quick(e)).toThrow(/B.*dry dose/);
  table.rows[1][4] = '';
  expect(quick(e).initial_catalyst.value).toBeNull();
});
test('Two conflicting measurements are compared. Only the selected source enters the model', () => {
  const e = example(
    'run,volume_L,in_mg_L,out_mg_L,catalyst_g,catalyst_mg_L\nA,2,22,6,0.5,250\nB,2,22,6,0.5,350',
  );
  const {
    mapping,
    input: { table },
  } = e;
  expect(checkStock(table, mapping, 'en').has(0)).toBe(false);
  expect(checkStock(table, mapping, 'en').get(1)?.notes.join()).toContain(
    '500 mg ≠ 700 mg / Δ 200 mg',
  );
  expect(() => quick(e)).toThrow(/dry catalyst mass source/);
  // The dose source is a column setting. Selecting one run for the meter review
  // must not hide a disagreement in another run mapped to the same columns.
  expect(() => makeTaskInput(e.input, 'quick', 0, mapping, e.study, 'en')).toThrow(
    /dry catalyst mass source/,
  );
  mapping.catalyst_loading_mg_L.basis = 'mass';
  expect(quick(e).initial_catalyst).toMatchObject({ value: 0.5, unit: 'g' });
  mapping.catalyst_loading_mg_L.basis = 'loading';
  expect(quick(e).initial_catalyst).toMatchObject({ value: 700, unit: 'mg' });
  expect(checkStock(table, mapping, 'zh').get(1)?.notes.join()).toContain('采用 700 mg');
});
test('B1001 · count each actual row once across targets, preparations and varying effective uses', () => {
  const e = example();
  const { table } = e.input;
  e.mapping.fresh_catalyst_g.basis = 'fresh';
  for (const [goal, uses, kWh] of [
    [96, 1, 0.75],
    [96, 3, 0.25],
    [192, 1, 1.5],
  ]) {
    e.study.target = goal;
    e.study.uses = uses;
    const preview = previewBatch(table, e.mapping, 1, 32, String(goal), String(uses), 0.6);
    expect(preview?.rows[0].value).toBeCloseTo(kWh, 12);
    const stock = checkStock(table, e.mapping, 'en');
    expect(stock.get(1)?.balance).toContain('1200 mg ≤ 1200 mg / remaining 0 mg');
    expect(stock.get(4)?.balance).toContain('1200 mg ≤ 1600 mg / remaining 400 mg');
    expect([...stock.values()].flatMap((r) => r.notes)).toEqual([]);
    expect(quick(e).initial_catalyst.value).toBe(500);
  }
});
test('Only B1001 has a 200 mg shortfall and its existing source carries the warning', () => {
  const e = example(aqUpload(true));
  const stock = () => checkStock(e.input.table, e.mapping, 'zh');
  expect(stock().get(1)?.notes[0]).toContain('可能超量');
  e.mapping.fresh_catalyst_g.basis = 'fresh';
  expect([...stock()].filter(([, s]) => s.notes.length).map(([i]) => i)).toEqual([0, 1, 2]);
  const source = quick(e).preparation_activities[1].quantity.source;
  expect(mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source }] }, 'en')).toContain(
    'Batch catalyst overdraw · B1001 / AQ01, AQ02, AQ03 / 1200 mg > 1000 mg / excess 200 mg',
  );
  e.mapping.fresh_catalyst_g.basis = 'shared';
  expect(stock().get(1)?.notes[0]).toContain('待核对');
  expect(stock().get(1)?.balance).toBeUndefined();
});
test.each(['en', 'zh'] as const)(
  'AQ02 · %s single-run inputs retain both batch overdraw and cross-stage overlap',
  (lang) => {
    // A 480 Wh preparation overlaps the first 15 Wh of AQ02 on the same meter.
    const { input, mapping, study } = example(
      aqUpload(true).replaceAll('OV-1,80.000,80.480,B1001', 'RX-4,20.364,20.844,B1001'),
    );
    mapping.fresh_catalyst_g.basis = 'fresh';
    for (const task of ['quick', 'guided'] as const) {
      const raw = makeTaskInput(input, task, 1, mapping, study, lang);
      expect(raw).toContain('250 mg/L × 2 L = 500 mg');
      expect(raw).toContain('B1001 / AQ01, AQ02, AQ03 / 1200 mg > 1000 mg');
      expect(raw).toContain(lang === 'zh' ? '超出 200 mg' : 'excess 200 mg');
      expect(raw).toMatch(/RX-4.*B1001.*AQ02.*15 Wh.*20.829–20.844 kWh/);
    }
  },
);
test('One batch budget, a measured zero withdrawal, and unresolved records', () => {
  const table = readTable(
    'run,prep_batch_id,yield_g,catalyst_mg,fresh_catalyst_mg,batch_opening_g,batch_makeup_mg\nA,B,0.5,500,500,0.1,100\nB,B,0.5,500,0,0.1,100\nC,B,0.5,500,250,0.1,100',
    'csv',
  );
  const m = defaultMapping(table);
  const review = () => checkStock(table, m, 'en').get(1);
  expect(review()?.balance).toContain('750 mg > 700 mg');
  expect(review()?.notes[0]).toContain('excess 50 mg');
  table.rows[2][4] = 200;
  expect(review()?.notes).toEqual([]);
  expect(review()?.balance).toContain('remaining 0 mg');
  for (const [col, v] of [
    [0, 'A'],
    [2, '0.3'],
    [4, ''],
    [4, '-1'],
    [5, 0.2],
    [6, 0],
  ] as const) {
    const old = table.rows[1][col];
    table.rows[1][col] = v;
    expect(review()?.balance).toBeUndefined();
    expect(review()?.notes[0]).toContain('Check withdrawals');
    table.rows[1][col] = old;
  }
});
test('Small decimal withdrawals do not invent a shortfall', () => {
  const table = readTable(
    'run,prep_batch_id,yield_mg,catalyst_mg\nA,one,0.3,0.1\nB,one,0.3,0.2',
    'csv',
  );
  expect(checkStock(table, defaultMapping(table), 'en').get(0)?.balance).toContain(
    'remaining 0 mg',
  );
});

test.each([true, false])(
  'Restore exact project inputs across languages · legacy %s',
  async (legacy) => {
    const csv = legacy
      ? readFileSync('tests/fixtures/AQ.csv', 'utf8').replaceAll(',1.2,2.4,', ',1,2.4,')
      : aqUpload(true);
    const e = example(csv);
    const { input, mapping, study } = e;
    if (!legacy) mapping.fresh_catalyst_g.basis = 'fresh';
    const file = new File([csv], input.name);
    input.fileSha256 = await digest(await file.arrayBuffer());
    const raw = makeTaskInput(
      input,
      'quick',
      1,
      mapping,
      study,
      'en',
      'en',
      undefined,
      legacy ? 'beforeDose' : 'current',
    );
    const saved = await saveProject(
      {
        active: 'quick',
        prepared: { quick: e },
        drafts: { quick: raw },
        reports: {},
        review: false,
      },
      'b'.repeat(40),
    );
    const data = JSON.parse(saved);
    if (legacy) {
      for (const k of catalystFields) delete data.project.records.quick.mapping[k];
      data.sha256 = await digest(JSON.stringify(data.project));
    }
    const restored = await restoreProject(
      new File([JSON.stringify(data)], 'project.json'),
      file,
      'zh',
    );
    expect(restored.drafts.quick).toBe(raw);
    expect(restored.prepared.quick?.mapping.catalyst_loading_mg_L.column).toBe(
      legacy ? '' : aqLoading,
    );
  },
);

// Exact Quick Audit bytes downloaded from d56e0b015aba. A matching digest
// establishes which mistaken assumption was used. It cannot validate the dose.
test('Archived AQ02 · preserve the recorded 250 mg, block reapplying it and remap to 500 mg', async () => {
  let csv = aqUpload();
  for (const [original, replacement] of [
    ['0.378', '0.190'],
    ['0.475', '0.225'],
    ['0.280', '0.140'],
    ['0.416', '0.260'],
    ['0.472', '0.192'],
    ['0.230', '0.218'],
  ]) {
    csv = csv.replace(',' + original + ',', ',' + replacement + ',');
  }
  const e = example(csv);
  const { input, mapping, study } = e;
  input.name = 'low.csv';
  input.fileSha256 = await digest(csv);
  e.row = -1;
  study.source =
    'AQ synthetic bench records. Each row uses a fresh dry charge. No stock, makeup or transfer.';
  study.production = 0;
  study.uses = 0;
  study.trackCoverage = true;
  study.trackMeterReview = true;
  study.prepSource = 'net';
  study.prepDevices = [{ column: 'prep_calciner_Wh', unit: 'Wh', scope: 'add' }];
  study.devices = deviceGroups(input.table, mapping)
    .filter((g) => ['stirrer', 'pump'].includes(g.name))
    .map((g) => ({
      column: g.name + '_Wh',
      unit: 'Wh',
      scope: 'add',
      register: registerFor(g),
      meterColumn: g.name + '_meter_id',
      channelColumn: g.name + '_channel',
    }));
  mapping.catalyst_g = { column: aqLoading, unit: 'mg' };
  mapping.catalyst_loading_mg_L.column = '';
  const raw = makeTaskInput(
    input,
    'quick',
    -1,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'beforeDose',
  );
  expect(await digest(raw)).toBe(
    'd32707f4a6251484788a7c8f293ed20e559f599dbbe10a351936fddfacdfde9a',
  );
  const text = await saveProject(
    { active: 'quick', prepared: { quick: e }, drafts: { quick: raw }, reports: {}, review: false },
    'd56e0b015abaf0e541bbc73be6005cef3ef524c7',
  );
  const restored = await restoreProject(
    new File([text], 'project.json'),
    new File([csv], input.name),
    'zh',
  );
  expect(restored.drafts.quick).toBe(raw);
  expect(checkStock(input.table, mapping, 'zh').get(1)?.notes.join()).toContain('催化剂单位冲突');
  expect(() => quick(e)).toThrow(/original units/);
  e.mapping = defaultMapping(input.table);
  expect(quick(e).initial_catalyst.value).toBe(500);
});
