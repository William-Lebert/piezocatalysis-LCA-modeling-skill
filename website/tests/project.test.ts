import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest, jsonText } from '../src/lib/io/files';
import { readTable } from '../src/lib/io/table';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import {
  defaultMapping,
  makeTaskInput,
  meterNotes,
  previewRun,
  reviewRows,
  type Preparation,
} from '../src/lib/workflows/table-input';

const csv = readFileSync('tests/fixtures/AD.csv', 'utf8');

test('AD02 · compare the unselected meter without changing the chosen energy', () => {
  const table = readTable(csv.replace(',0.036,', ',0.360,'), 'csv');
  const mapping = defaultMapping(table);
  for (const mode of ['meter', 'difference', 'average'] as const) {
    const runs = reviewRows(table, mapping, -1, undefined, 'quick', mode);
    expect(runs.filter((r) => r.meterConflict).map((r) => r.id)).toEqual(['AD02']);
    const ad = previewRun(table, mapping, 1, undefined, mode);
    expect(ad.meterConflict).toEqual({ net: 0.36, difference: 0.036 });
    expect(ad.meter?.kWh).toBe(mode === 'difference' ? 0.036 : 0.36);
  }
});

test('mixed units, recorded zero, gaps, additions and a rolled-back meter', () => {
  const table = readTable(
    'meter_Wh,meter_start_kWh,meter_end_Wh\n36,42.118,42154\n0,0,0\n,0,36\n0,0,36\n36,1,0\n36,0,0',
    'csv',
  );
  const mapping = defaultMapping(table);
  const check = (i: number) => previewRun(table, mapping, i, undefined, 'meter').meterConflict;
  for (const i of [0, 1, 2, 4]) expect(check(i)).toBeUndefined();
  expect(check(3)).toEqual({ net: 0, difference: 0.036 });
  expect(check(5)?.net).toBeCloseTo(0.036, 16); // Existing Wh conversion multiplies by 0.001.
  expect(check(5)?.difference).toBe(0);
  const entry = { meter: { ...mapping.meter_Wh, text: '360' } };
  expect(previewRun(table, mapping, 2, entry, 'difference').meterConflict).toEqual({
    net: 0.36,
    difference: 0.036,
  });
  expect(previewRun(table, mapping, 4, undefined, 'difference').pair?.error).toBeDefined();
});

async function example(format: 'json' | 'csv' = 'csv') {
  const table = readTable(csv, 'csv');
  const bytes =
    format === 'csv'
      ? '\uFEFF' + csv.replaceAll(',', ';')
      : jsonText({ schemaVersion: 'piezolca.web-table/1', ...table });
  const source = new File([bytes], 'AD.' + format);
  const originalHeaders = table.headers;
  table.originalHeaders = originalHeaders;
  table.headers = table.headers.map((h) => (h === 'run' ? 'sample' : h));
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  const study: Preparation['study'] = {
    source: 'AD data',
    boundary: 'Lab',
    target: 120,
    production: 0,
    uses: 0,
    evidence: 'scenario',
    energyMode: 'difference',
    limits: new Map([[3, 'below_loq']]),
  };
  const quick: Preparation = { input, mapping, study, row: -1, sourceLang: 'zh' };
  const raw = makeTaskInput(input, 'quick', -1, mapping, study, 'zh');
  const report = jsonText({
    schema_version: 'piezolca.experimental-quality/1',
    issues: [],
    campaigns: [],
    variables: [],
    status: 'evidence_gaps',
    input_sha256: await digest(raw),
  });
  const text = await saveProject(
    {
      active: 'quick',
      prepared: { quick },
      drafts: { quick: raw },
      reports: { quick: report },
      review: false,
    },
    'a'.repeat(40),
  );
  return { source, text, raw, report };
}

test.each(['csv', 'json'] as const)(
  'restore mapped %s across languages without persisting the table',
  async (format) => {
    const { source, text, raw, report } = await example(format);
    expect(text).not.toContain('AD01');
    const restored = await restoreProject(new File([text], 'project.json'), source, 'en');
    expect(restored.drafts.quick).toBe(raw);
    expect(restored.reports.quick).toBe(report);
    expect(restored.prepared.quick?.mapping.run.column).toBe('sample');
    expect(restored.prepared.quick?.study.limits?.get(3)).toBe('below_loq');
  },
);

test('restore rechecks bytes, schema, settings, generated input and evidence independently', async () => {
  const { source, text } = await example();
  const file = (raw: string) => new File([raw], 'project.json');
  const read = (raw: string) => restoreProject(file(raw), source, 'zh');
  await expect(
    restoreProject(file(text), new File([await source.text()], source.name), 'zh'),
  ).rejects.toThrow('sourceChanged');
  await expect(read(text.replace('project/1', 'project/2'))).rejects.toThrow('project');
  await expect(read(text.replace('AD data', 'modified'))).rejects.toThrow('project');
  await expect(read('{"__proto__": {}}')).rejects.toThrow('key');
  const saved = JSON.parse(text);
  const altered = async () => {
    saved.sha256 = await digest(JSON.stringify(saved.project));
    await read(JSON.stringify(saved));
  };
  const record = saved.project.records.quick;
  record.report.input_sha256 = 'b'.repeat(40);
  await expect(altered()).rejects.toThrow('hash');
  record.study.target = 121;
  await expect(altered()).rejects.toThrow('sourceChanged');
  record.additions = [[6, { calibration: 'test' }]];
  await expect(altered()).rejects.toThrow('project');
  record.additions = [];
  record.mapping.meter_Wh.unit = 'J';
  await expect(altered()).rejects.toThrow('project');
});

test('restore version 1 project saved before meter ID mapping without changing CLI input', async () => {
  const { source, text, raw, report } = await example();
  const saved = JSON.parse(text);
  delete saved.project.records.quick.mapping.meter_id;
  saved.sha256 = await digest(JSON.stringify(saved.project));
  const restored = await restoreProject(
    new File([JSON.stringify(saved)], 'legacy.json'),
    source,
    'zh',
  );
  expect(restored.drafts.quick).toBe(raw);
  expect(restored.reports.quick).toBe(report);
  expect(restored.prepared.quick?.mapping.meter_id).toEqual({ column: '', unit: '' });
});

test('AT · restore exact pre-trace inputs, rebuild current warnings and reject changed source bytes', async () => {
  const text = readFileSync('tests/fixtures/AT.csv', 'utf8');
  const source = new File([text], 'AT.csv');
  const table = readTable(text, 'csv');
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  const study: Preparation['study'] = {
    source: 'AT',
    boundary: 'Lab',
    target: 96,
    production: 1000,
    uses: 4,
    evidence: 'scenario',
    energyMode: 'meter',
    prepDevices: [],
  };
  const guided: Preparation = { input, mapping, study, row: 3, sourceLang: 'en' };
  const raw = makeTaskInput(
    input,
    'guided',
    3,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'directReuse',
  );
  expect(raw).not.toContain('Δ 70 mg');
  const snapshot = await saveProject(
    {
      active: 'guided',
      prepared: { guided },
      drafts: { guided: raw },
      reports: {},
      review: false,
    },
    '4dbe0488a626937c72cc8f5f72af2ab77b468303',
  );
  const saved = new File([snapshot], 'project.json');
  const restored = await restoreProject(saved, source, 'zh');
  expect(restored.drafts.guided).toBe(raw);
  if (!restored.prepared.guided) throw Error('Missing Guided LCA input');
  expect(meterNotes(restored.prepared.guided, 'zh').get(3)?.join()).toContain('Δ 70 mg');
  const changed = new File([text.replace('2026-12-12', '2026-12-14')], source.name);
  await expect(restoreProject(saved, changed, 'zh')).rejects.toThrow('sourceChanged');
});

test('AU · replay the previous date checks only for an exact project and source digest', async () => {
  const text = readFileSync('tests/fixtures/AU.csv', 'utf8');
  const source = new File([text], 'AU.csv');
  const table = readTable(text, 'csv');
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  mapping.disposed_from_recovery_mg.column = '';
  const study: Preparation['study'] = {
    source: 'AU',
    boundary: 'Lab',
    target: 96,
    production: 1000,
    uses: 5,
    evidence: 'scenario',
    energyMode: 'meter',
    prepDevices: [],
  };
  const guided: Preparation = { input, mapping, study, row: 3, sourceLang: 'en' };
  const raw = makeTaskInput(
    input,
    'guided',
    3,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'adjacentReuse',
  );
  expect(raw).not.toContain('1 day early');
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'guided',
        prepared: { guided },
        drafts: { guided: raw },
        reports: {},
        review: false,
      },
      '42d6dc56a0c450c8a9537150eda965ac1a1205bf',
    ),
  );
  delete saved.project.records.guided.mapping.disposed_from_recovery_mg;
  delete saved.project.records.guided.mapping.reserved_from_recovery_mg;
  saved.sha256 = await digest(JSON.stringify(saved.project));
  const file = new File([JSON.stringify(saved)], 'legacy.json');
  const restored = await restoreProject(file, source, 'zh');
  expect(restored.drafts.guided).toBe(raw);
  const current = restored.prepared.guided;
  if (!current) throw Error('Missing guided record');
  expect(current.mapping.disposed_from_recovery_mg.column).toBe('');
  expect(meterNotes(current, 'zh').get(3)?.join()).toContain('1 天');
  await expect(restoreProject(file, new File([text + '\n'], 'AU.csv'), 'zh')).rejects.toThrow(
    'sourceChanged',
  );
});
test('AV · restore pre-clock inputs by digest and recheck the current table', async () => {
  const text = readFileSync('tests/fixtures/AV.csv', 'utf8');
  const source = new File([text], 'AV.csv');
  const table = readTable(text, 'csv');
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  const study: Preparation['study'] = {
    source: 'AV',
    boundary: 'Lab',
    target: 96,
    production: 1000,
    uses: 7,
    evidence: 'scenario',
    energyMode: 'meter',
    prepDevices: [],
  };
  const guided: Preparation = { input, mapping, study, row: 3, sourceLang: 'en' };
  const raw = makeTaskInput(
    input,
    'guided',
    3,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'calendarReuse',
  );
  expect(raw).not.toContain('35 minutes early');
  expect(raw).not.toContain('335 mg − 255 mg');
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'guided',
        prepared: { guided },
        drafts: { guided: raw },
        reports: {},
        review: false,
      },
      '91d6fe870e8fb6eb35aece44d079204293f78108',
    ),
  );
  delete saved.project.records.guided.mapping.dosed_at;
  delete saved.project.records.guided.mapping.recovery_completed_at;
  saved.sha256 = await digest(JSON.stringify(saved.project));
  const file = new File([JSON.stringify(saved)], 'old.json');
  const restored = await restoreProject(file, source, 'zh');
  expect(restored.drafts.guided).toBe(raw);
  const item = restored.prepared.guided;
  if (!item) throw Error('Missing guided record');
  const notes = meterNotes(item, 'zh').get(3)?.join();
  expect(notes).toContain('提前 35 分钟');
  expect(notes).toContain('335 mg − 255 mg = 80 mg');
  await expect(
    restoreProject(file, new File([text.replace(',255,0', ',335,0')], source.name), 'zh'),
  ).rejects.toThrow('sourceChanged');
});

test('AW · preserve previous time-aware drafts by digest and recheck event order', async () => {
  const text = readFileSync('tests/fixtures/AW.csv', 'utf8');
  const source = new File([text], 'AW.csv');
  const table = readTable(text, 'csv');
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  const study: Preparation['study'] = {
    source: 'AW',
    boundary: 'Lab',
    target: 96,
    production: 1000,
    uses: 7,
    evidence: 'scenario',
    energyMode: 'meter',
    prepDevices: [],
  };
  const guided: Preparation = { input, mapping, study, row: 3, sourceLang: 'en' };
  const raw = makeTaskInput(
    input,
    'guided',
    3,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'offsetReuse',
  );
  expect(raw).not.toContain('40 minutes early');
  const saved = JSON.parse(
    await saveProject(
      {
        active: 'guided',
        prepared: { guided },
        drafts: { guided: raw },
        reports: {},
        review: false,
      },
      '1005c81eb0d51021f1ca348fc125b0171ecf57ac',
    ),
  );
  const file = new File([JSON.stringify(saved)], 'old.json');
  const restored = await restoreProject(file, source, 'zh');
  expect(restored.drafts.guided).toBe(raw);
  const item = restored.prepared.guided;
  if (!item) throw Error('Missing guided record');
  const notes = meterNotes(item, 'zh').get(3)?.join();
  expect(notes).toContain('提前 40 分钟');
  expect(meterNotes(item, 'zh').has(5)).toBe(false);
  await expect(
    restoreProject(file, new File([text.replace('T09:40', 'T10:55')], source.name), 'zh'),
  ).rejects.toThrow('sourceChanged');
});

test('AX · restore pre-duration projects by exact hash and rebuild the current warning', async () => {
  const text = readFileSync('tests/fixtures/AX.csv', 'utf8');
  const source = new File([text], 'AX.csv');
  const table = readTable(text, 'csv');
  const input = { table, name: source.name, fileSha256: await digest(await source.arrayBuffer()) };
  const mapping = defaultMapping(table);
  const study: Preparation['study'] = {
    source: 'AX',
    boundary: 'Lab',
    target: 96,
    production: 1000,
    uses: 5,
    evidence: 'scenario',
    energyMode: 'average',
    prepDevices: [],
  };
  const guided: Preparation = { input, mapping, study, row: 3, sourceLang: 'en' };
  const raw = makeTaskInput(
    input,
    'guided',
    3,
    mapping,
    study,
    'en',
    'en',
    undefined,
    'beforeDuration',
  );
  expect(raw).not.toContain('35 min short');
  const saved = await saveProject(
    { active: 'guided', prepared: { guided }, drafts: { guided: raw }, reports: {}, review: false },
    'd028247ef6ec290cc75ace2d38665b3e022e4eb0',
  );
  const file = new File([saved], 'old.json');
  const restored = await restoreProject(file, source, 'zh');
  expect(restored.drafts.guided).toBe(raw);
  const item = restored.prepared.guided;
  if (!item) throw Error('Missing guided record');
  expect(meterNotes(item, 'zh').get(3)?.join()).toContain('缺口 35 分钟');
  await expect(
    restoreProject(file, new File([text.replace('09:25', '10:10')], source.name), 'zh'),
  ).rejects.toThrow('sourceChanged');
});

test.each([true, false])(
  'AZ · restore confirmed durations or a pre-basis project by exact hash (legacy %s)',
  async (legacy) => {
    const text = readFileSync('tests/fixtures/AZ.csv', 'utf8').replace(',60,42,4,', ',60,32,4,');
    const file = new File([text], 'AZ.csv');
    const table = readTable(text, 'csv');
    const input = { table, name: file.name, fileSha256: await digest(await file.arrayBuffer()) };
    const mapping = defaultMapping(table);
    if (legacy) {
      delete mapping.pause_min.basisColumn;
      mapping.pause_min.basis = 'standby';
    } else {
      mapping.pause_min.byRow = { 2: 'average' };
      mapping.pause_min.activeByRow = { 1: 'net' };
    }
    const study: Preparation['study'] = {
      source: 'AZ',
      boundary: 'Lab',
      target: 96,
      production: 1000,
      uses: 3,
      evidence: 'scenario',
      energyMode: 'average',
      trackMeterReview: true,
      prepDevices: [],
    };
    const quick: Preparation = { input, study, row: -1, sourceLang: 'en', mapping };
    const raw = makeTaskInput(
      input,
      'quick',
      -1,
      mapping,
      study,
      'en',
      'en',
      undefined,
      legacy ? 'beforeRunBasis' : 'current',
    );
    const saved = await saveProject(
      { active: 'quick', prepared: { quick }, drafts: { quick: raw }, reports: {}, review: false },
      'a'.repeat(40),
    );
    const restore = (s: string) => restoreProject(new File([s], 'p.json'), file, 'zh');
    const result = await restore(saved);
    expect(result.drafts.quick).toBe(raw);
    expect(result.prepared.quick?.mapping.pause_min).toEqual(mapping.pause_min);
    for (const bad of [
      { byRow: { 6: 'off' } },
      { activeByRow: { 1: 'elapsed' } },
      { basisColumn: 'run' },
    ]) {
      const data = JSON.parse(saved);
      Object.assign(data.project.records.quick.mapping.pause_min, bad);
      data.sha256 = await digest(JSON.stringify(data.project));
      await expect(restore(JSON.stringify(data))).rejects.toThrow();
    }
  },
);
