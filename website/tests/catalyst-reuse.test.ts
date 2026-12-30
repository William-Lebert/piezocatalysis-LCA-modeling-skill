import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import {
  defaultMapping,
  makeTaskInput,
  meterNotes,
  type Preparation,
  reviewMaterials,
} from '../src/lib/workflows/table-input';

const csv = readFileSync('tests/fixtures/AS.csv', 'utf8');
function setup(data = csv) {
  const table = readTable(data, 'csv');
  const mapping = defaultMapping(table);
  const entry: Preparation = {
    input: { name: 'AS.csv', table },
    mapping,
    row: -1,
    sourceLang: 'en',
    study: {
      evidence: 'scenario',
      boundary: 'Lab',
      source: 'AS',
      energyMode: 'meter',
      target: 96,
      production: 1000,
      uses: 4,
      prepDevices: [],
    },
  };
  function set(i: number, name: string, value: string) {
    const column = table.headers.indexOf(name);
    expect(column).toBeGreaterThanOrEqual(0);
    table.rows[i][column] = value;
  }
  const at = (i: number) => reviewMaterials(table, mapping, 'en').get(i)?.charge;
  const generate = (index: number) =>
    makeTaskInput(entry.input, index < 0 ? 'quick' : 'guided', index, mapping, entry.study, 'en');
  return { entry, table, mapping, set, at, generate };
}

const individual =
  'run,volume_L,in_mg_L,out_mg_L,meter_Wh,catalyst_mg,fresh_catalyst_mg,catalyst_loading_mg_L,dose_volume_mL\n' +
  'A,2,24,8,31,400,400,200,2000\nB,2,25,9,34,320,0,200,1600';

function countReads(table: Preparation['input']['table'], column: string) {
  const index = table.headers.indexOf(column);
  expect(index).toBeGreaterThanOrEqual(0);
  const reads = table.rows.map(() => 0);
  for (const [i, row] of table.rows.entries()) {
    const cell = row[index];
    Object.defineProperty(row, index, {
      get() {
        reads[i]++;
        return cell;
      },
    });
  }
  return reads;
}

test.each(['quick', 'guided', 'notes'] as const)(
  'Single-run %s skips unrelated fresh withdrawals but checks all dose sources once',
  (task) => {
    const { entry, table, mapping, set } = setup(individual);
    entry.row = 1;
    const run = () =>
      task === 'notes'
        ? meterNotes(entry, 'en')
        : makeTaskInput(entry.input, task, entry.row, mapping, entry.study, 'en');
    const fresh = countReads(table, 'fresh_catalyst_mg');
    const volumes = countReads(table, 'dose_volume_mL');
    const original = run();
    expect(fresh[0]).toBe(0);
    expect(volumes).toEqual([1, 1]);
    if (task !== 'notes') {
      set(0, 'catalyst_loading_mg_L', '210');
      expect(run).toThrow(/dry catalyst mass source/);
      set(0, 'catalyst_loading_mg_L', '200');
      expect(run()).toBe(original);
    }
  },
);

test('Unlinked withdrawals keep the selected source row, measured zero and missing values', () => {
  const { table, mapping, set } = setup(individual);
  mapping.catalyst_loading_mg_L.column = '';
  const mass = countReads(table, 'catalyst_mg');
  const preview = () => reviewMaterials(table, mapping, 'en', undefined, 1).get(1)?.charge;
  expect(preview()).toMatchObject({ id: 'B', fresh: 0, dose: 320, tracked: false });
  expect(mass).toEqual([0, 1]);
  set(1, 'fresh_catalyst_mg', '');
  expect(preview()?.fresh).toBeUndefined();
  expect(reviewMaterials(table, mapping, 'en').get(0)?.charge?.fresh).toBe(400);
});

test('AS · stock, reuse and recovery share a single dose reading per run', () => {
  const { entry, table, mapping } = setup();
  const volumes = countReads(table, 'dose_volume_mL');
  const stock = reviewMaterials(table, mapping, 'en', undefined, 1);
  expect(stock.get(0)?.charge?.allocation?.left).toBe('20 mg');
  expect(stock.get(1)?.charge?.dose).toBe(320);
  expect(volumes).toEqual([0, 1, 1, 0, 1, 0]);
  volumes.fill(0);
  const input = makeTaskInput(entry.input, 'quick', -1, mapping, entry.study, 'en');
  expect(JSON.parse(input).campaigns[1].record.initial_catalyst.value).toBe(320);
  expect(volumes).toEqual([0, 1, 1, 0, 1, 0]);
});

test('AS01–AS06 · fresh stock, physical transfers and single-run doses remain independent', () => {
  const { entry, at, mapping, generate } = setup();
  expect(mapping.reused_from_run.column).toBe('reused_from_run');
  expect(mapping.reused_dry_mg).toEqual({ column: 'reused_dry_mg', unit: 'mg' });
  expect(at(0)?.allocation).toMatchObject({ recovered: 300, assigned: '280 mg', left: '20 mg' });
  expect(at(1)).toMatchObject({ fresh: 40, from: 'AS01', reused: 280, dose: 320 });
  expect(at(5)).toMatchObject({ fresh: 0, from: 'AS05', reused: 200, dose: 200 });
  for (let i = 0; i < 6; i++) expect(at(i)?.warnings).toEqual([]);
  const quick = generate(-1),
    guided = generate(1);
  expect(JSON.parse(quick).campaigns[1].record.initial_catalyst.value).toBe(320);
  expect(JSON.parse(guided).treatment.catalyst_dose.value).toBe(320);
  mapping.reused_from_run.column = '';
  mapping.reused_dry_mg.column = '';
  expect(generate(-1)).toBe(quick);
  expect(generate(1)).toBe(guided);
  entry.study.target = 960;
  entry.study.uses = 1;
  expect(at(1)).toMatchObject({ fresh: 40, dose: 320, tracked: false });
});

test.each(['zh', 'en'] as const)(
  'AS · %s diagnostics reach affected runs only, including single-run selection',
  (lang) => {
    const { entry, set, at } = setup();
    set(2, 'reused_from_run', 'AS01');
    set(3, 'reused_dry_mg', '140');
    for (const row of [0, 1, 2]) {
      const notes = meterNotes({ ...entry, row }, lang);
      expect(notes.get(row)?.join(' ')).toContain('AS01 → AS02, AS03 / 520 mg > 300 mg / Δ 220 mg');
    }
    expect(meterNotes(entry, lang).get(3)?.join(' ')).toContain(
      'AS04 / 120 mg + 140 mg = 260 mg ≠ 300 mg / Δ 40 mg',
    );
    expect(at(4)?.warnings).toEqual([]);
    expect(at(5)?.warnings).toEqual([]);
    entry.study.target = 960;
    entry.study.uses = 1;
    expect(meterNotes(entry, lang).get(1)?.join(' ')).toContain('Δ 220 mg');
    set(1, 'fresh_catalyst_mg', '180');
    set(1, 'reused_dry_mg', '140');
    set(2, 'fresh_catalyst_mg', '140');
    set(2, 'reused_dry_mg', '160');
    set(3, 'reused_dry_mg', '180');
    expect(at(0)?.allocation).toMatchObject({ assigned: '300 mg', left: '0 mg' });
    for (let i = 0; i < 6; i++) expect(at(i)?.warnings).toEqual([]);
  },
);

test('Source IDs survive row reordering. Missing, duplicate and foreign-batch sources cannot supply a run', () => {
  const { table, set, at } = setup();
  table.rows.reverse();
  expect(at(4)).toMatchObject({ from: 'AS01', warnings: [] });
  set(5, 'prep_batch_id', 'OTHER');
  expect(at(4)?.warnings.join()).toContain('cross-batch');
  expect(at(5)?.allocation).toBeUndefined();
  set(5, 'prep_batch_id', 'B1201');
  set(0, 'run', 'AS01');
  expect(at(4)?.warnings.join()).toContain('ambiguous');
  set(4, 'reused_from_run', 'absent');
  expect(at(4)?.warnings.join()).toContain('absent → AS02');
  set(4, 'reused_from_run', '');
  expect(at(4)?.warnings.join()).toContain('? → AS02');
});

test('No inference from missing quantities. Explicit zero, corrections and destination affect availability', () => {
  const { table, mapping, set, at } = setup();
  set(5, 'fresh_catalyst_mg', '');
  expect(at(5)?.fresh).toBeUndefined();
  expect(at(5)?.warnings.join()).toContain('fresh withdrawal');
  set(0, 'catalyst_recovered_g', '0');
  expect(at(1)?.warnings.join()).toContain('Δ 280 mg');
  set(0, 'catalyst_recovered_g', '');
  set(0, 'final_recovered_destination', '');
  expect(at(1)?.warnings.join()).toContain('recovered mass');
  expect(at(0)?.allocation).toBeUndefined();
  const corrected = reviewMaterials(
    table,
    mapping,
    'en',
    new Map([
      [
        0,
        {
          recovery: { column: 'catalyst_recovered_g', text: '300', unit: 'mg' },
          final_recovered_destination: 'retained',
        },
      ],
    ]),
  );
  expect(corrected.get(0)?.charge?.allocation?.left).toBe('20 mg');
  expect(corrected.get(1)?.charge?.warnings).toEqual([]);
  set(0, 'final_recovered_destination', 'disposed');
  expect(at(1)?.warnings.join()).toContain('disposed');
  set(0, 'catalyst_recovered_g', '0.300');
  set(1, 'reused_dry_mg', '');
  expect(at(0)?.allocation).toBeUndefined();
  expect(at(0)?.warnings.join()).toContain('reused mass');
  set(1, 'reused_dry_mg', '-1');
  expect(at(1)?.reused).toBeUndefined();
});

test('Circular chains and self references must be checked even when all doses balance', () => {
  const { set, at } = setup();
  set(0, 'fresh_catalyst_mg', '300');
  set(0, 'reused_dry_mg', '100');
  set(0, 'reused_from_run', 'AS03');
  for (const i of [0, 1, 2]) expect(at(i)?.warnings.join()).toContain('Circular');
  expect(at(3)?.warnings.join()).not.toContain('Circular');
  set(0, 'reused_from_run', 'AS01');
  expect(at(0)?.warnings.join()).toContain('Circular');
});

test('Chinese roles, kg and g conversions, exact decimal splits, no silent reinterpretation of units', () => {
  const { mapping, at, generate } = setup(
    'run,catalyst_mg,fresh_catalyst_mg,复用来源实验编号,复用干质量（kg）,catalyst_recovered_g,final_recovered_destination\n' +
      'A,1,1,,0,0.0003,retained\nB,0.3,0.2,A,0.0000001,,\nC,0.3,0.1,A,0.0000002,,',
  );
  expect(mapping.reused_dry_mg.unit).toBe('kg');
  expect(at(0)?.allocation).toMatchObject({ assigned: '0.3 mg', left: '0 mg' });
  expect(at(1)).toMatchObject({ reused: 0.1, from: 'A', warnings: [] });
  expect(at(2)?.warnings).toEqual([]);
  mapping.reused_dry_mg.unit = 'mg';
  expect(at(0)).toBeUndefined();
  expect(() => generate(-1)).toThrow('复用干质量');
});

test('A reuse record never makes an unmapped fresh withdrawal count as a full dose', () => {
  const { table, mapping, at } = setup();
  mapping.fresh_catalyst_g.column = '';
  mapping.fresh_catalyst_g.basis = 'fresh';
  const result = reviewMaterials(table, mapping, 'zh').get(1);
  expect(result?.balance).toBeUndefined();
  expect(result?.notes.join()).toContain('同批领用待核对');
  expect(at(1)?.fresh).toBeUndefined();
  expect(at(1)?.reused).toBe(280);
});
