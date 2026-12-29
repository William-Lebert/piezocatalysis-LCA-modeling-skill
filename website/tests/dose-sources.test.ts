import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { digest } from '../src/lib/io/files';
import { readTable } from '../src/lib/io/table';
import { catalystDose, checkStock, hasDosingColumn } from '../src/lib/workflows/catalyst';
import { comparePlans } from '../src/lib/workflows/plan-checks';
import { restoreProject, saveProject } from '../src/lib/workflows/project';
import {
  defaultMapping,
  makeTaskInput,
  previewBatch,
  recoveryState,
  type Preparation,
} from '../src/lib/workflows/table-input';

const mixed = readFileSync('tests/fixtures/AR.csv', 'utf8');
const dual =
  'run,volume_L,in_mg_L,out_mg_L,catalyst_g,catalyst_loading_mg_L,dose_volume_mL,yield_g,prep_batch_id\n' +
  'A,2,25,10,0.4,190,2000,0.75,B\nB,2,25,10,0.35,200,1800,0.75,B';
function setup(csv: string): Preparation {
  const table = readTable(csv, 'csv');
  return {
    input: { name: 'AR.csv', table },
    mapping: defaultMapping(table),
    row: -1,
    study: {
      evidence: 'measured',
      boundary: 'Lab',
      source: 'Synthetic AR',
      target: 90,
      production: 1000,
      uses: 1,
      energyMode: csv === dual ? 'average' : 'meter',
      prepDevices: [],
    },
    sourceLang: 'en',
  };
}
function quick({ input, mapping, study }: Preparation) {
  return JSON.parse(makeTaskInput(input, 'quick', -1, mapping, study, 'en')).campaigns;
}

test.each([
  'Dosing volume (mL)',
  'V_dose_mL',
  'dose-volume [mL]',
  '投加时配液体积（mL）',
  'Catalyst dosing volume [mL]',
])(
  'AR02 · recognize %s and compare the two volumes without changing the water balance',
  (column) => {
    const e = setup(mixed.replace('dose_volume_mL', column));
    const {
      input: { table },
      mapping,
    } = e;
    expect(mapping.dose_volume_L).toEqual({ column, unit: 'mL' });
    expect(catalystDose(table, mapping, 1)).toMatchObject({
      mg: 360,
      equation: '200 mg/L × 1.8 L = 360 mg',
      difference: { doseL: 1.8, influentL: 2, deltaL: 0.2, atInfluent: 400 },
    });
    expect(catalystDose(table, mapping, 3).difference).toBeUndefined();
    expect(quick(e)[1].record.initial_catalyst.source).toContain(column + ' = 1800 mL');
    expect(previewBatch(table, mapping, 1, 30, '90', '1', 0.6)?.rows[0].value).toBeCloseTo(
      0.54,
      12,
    );
  },
);
test('Dosing volume · recognize original header aliases, leave competing columns unresolved', () => {
  const table = readTable('catalyst_mg_L,liquid,stock_volume_mL\n200,1800,42', 'csv');
  expect(defaultMapping(table).dose_volume_L.column).toBe('');
  table.originalHeaders = ['catalyst_mg_L', 'V_dose_mL', 'stock_volume_mL'];
  expect(defaultMapping(table).dose_volume_L).toEqual({ column: 'liquid', unit: 'mL' });
  table.headers[2] = 'Dosing volume (L)';
  expect(hasDosingColumn(table)).toBe(true);
  expect(defaultMapping(table).dose_volume_L.column).toBe('');
  const unknown = readTable('catalyst_mg_L,Dosing volume\n200,1800', 'csv');
  expect(hasDosingColumn(unknown)).toBe(true);
  expect(defaultMapping(unknown).dose_volume_L.column).toBe('');
});
test('AR01–AR06 · final dry mass is the same in both tasks, with evidence and true gaps intact', () => {
  const e = setup(mixed);
  const { input, mapping, study } = e;
  const records = quick(e);
  const masses = [400, 360, 420, 300, 300, 270];
  mapping.catalyst_loading_mg_L.basis = 'mass';
  const preferMass = quick(e);
  mapping.catalyst_loading_mg_L.basis = 'loading';
  const preferLoading = quick(e);
  for (const [i, mg] of masses.entries()) {
    const record = records[i].record;
    const chosen = record.initial_catalyst;
    expect(chosen).toMatchObject({
      value: mg,
      unit: 'mg',
      evidence_class: i % 2 ? 'calculated' : 'measured',
    });
    expect(record.cycles[0].catalyst_loaded).toEqual(chosen);
    expect(preferMass[i].record.initial_catalyst).toEqual(chosen);
    expect(preferLoading[i].record.initial_catalyst).toEqual(chosen);
    expect(catalystDose(input.table, mapping, i).mg).toBe(mg);
    const guided = JSON.parse(makeTaskInput(input, 'guided', i, mapping, study, 'en'));
    expect(guided.treatment.catalyst_dose).toEqual(chosen);
  }
  const cell = input.table.headers.indexOf('catalyst_loading_mg_L');
  input.table.rows[1][cell] = '';
  expect(quick(e)[1].record.initial_catalyst.value).toBeNull();
  input.table.rows[1][cell] = 0;
  expect(() => quick(e)).toThrow(/dry dose/);
});
test('Run overrides resolve only their own disagreement, including batch and recovery checks', () => {
  const e = setup(dual);
  const {
    input: { table },
    mapping,
  } = e;
  const loading = mapping.catalyst_loading_mg_L;
  loading.byRow = { 1: 'loading' };
  expect(() => quick(e)).toThrow(/dry catalyst mass source/);
  loading.byRow[0] = 'mass';
  expect(quick(e)[1].record.initial_catalyst.value).toBe(360);
  expect(quick(e)[0].record.initial_catalyst.value).toBe(0.4);
  expect(checkStock(table, mapping, 'en').get(1)?.balance).toContain('760 mg > 750 mg');
  expect(recoveryState(table, mapping, 1).target).toBe('mg');
  const other = structuredClone(e);
  other.input = e.input;
  other.row = 1;
  other.mapping.catalyst_loading_mg_L.byRow = { 0: 'loading', 1: 'mass' };
  expect(recoveryState(table, other.mapping, 1).target).toBe('g');
  expect(checkStock(table, other.mapping, 'en').get(1)?.balance).toContain('730 mg ≤ 750 mg');
  expect(comparePlans(e, other)?.changedFields).toHaveLength(1);
  other.mapping.catalyst_loading_mg_L.byRow[1] = 'loading';
  expect(comparePlans(e, other)).toBeUndefined();
});

test.each(['row', 'mixed', 'legacy'])(
  'Restore %s sources without changing the input digest',
  async (mode) => {
    const csv = mode === 'row' ? dual : mixed;
    const e = setup(csv);
    const { input, mapping, study } = e;
    const file = new File([csv], input.name);
    input.fileSha256 = await digest(await file.arrayBuffer());
    const loading = mapping.catalyst_loading_mg_L;
    if (mode === 'legacy') delete loading.byRow;
    if (mode === 'row') loading.byRow = { 0: 'mass', 1: 'loading' };
    const raw = makeTaskInput(input, 'quick', -1, mapping, study, 'en');
    expect(JSON.parse(raw).campaigns[1].record.initial_catalyst.value).toBe(
      mode === 'legacy' ? null : 360,
    );
    const saved = await saveProject(
      {
        active: 'quick',
        prepared: { quick: e },
        drafts: { quick: raw },
        reports: {},
        review: false,
      },
      'a'.repeat(40),
    );
    const restore = (text: string) => restoreProject(new File([text], 'project.json'), file, 'zh');
    const result = await restore(saved);
    expect(result.drafts.quick).toBe(raw);
    expect(result.prepared.quick?.mapping.catalyst_loading_mg_L.byRow).toEqual(loading.byRow);
    if (mode !== 'row') return;
    for (const override of [
      { 0: 'unknown' },
      { '01': 'mass' },
      { 2: 'mass' },
      { 0: 'mass', 1: 'mass' },
    ]) {
      const altered = JSON.parse(saved);
      altered.project.records.quick.mapping.catalyst_loading_mg_L.byRow = override;
      altered.sha256 = await digest(JSON.stringify(altered.project));
      await expect(restore(JSON.stringify(altered))).rejects.toThrow();
    }
  },
);
