import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { mappingMeterNote } from '../src/lib/workflows/device-coverage';
import { readTable } from '../src/lib/io/table';
import {
  defaultMapping,
  makeTaskInput,
  meterNotes,
  previewRun,
  type Preparation,
  reviewMaterials,
  reviewRows,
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

test.each(['quick', 'guided', 'notes'] as const)(
  'Single-run %s shares dose readings across source and event checks',
  (task) => {
    const { entry, table, set } = setup(
      'run,volume_L,in_mg_L,out_mg_L,meter_Wh,catalyst_mg,catalyst_loading_mg_L,dose_volume_mL,dosed_at,recovery_completed_at\n' +
        'A,2,24,8,31,400,200,2000,2026-12-22T10:20Z,2026-12-22T09:40Z\n' +
        'B,2,25,9,34,320,200,1600,2026-12-22T11:00Z,2026-12-22T12:00Z',
    );
    entry.row = 0;
    const volumes = countReads(table, 'dose_volume_mL');
    const run = () =>
      task === 'notes'
        ? meterNotes(entry, 'en').get(0)?.join()
        : makeTaskInput(entry.input, task, entry.row, entry.mapping, entry.study, 'en');
    const initial = run();
    expect(initial).toContain('40 minutes early');
    expect(volumes).toEqual([1, 1]);
    set(0, 'recovery_completed_at', '2026-12-22T10:21Z');
    expect(run() ?? '').not.toContain('40 minutes early');
    set(0, 'recovery_completed_at', '2026-12-22T09:40Z');
    if (task !== 'notes') {
      expect(initial).toContain('200 mg/L × 2 L = 400 mg');
      set(1, 'catalyst_loading_mg_L', '210');
      expect(run).toThrow(/dry catalyst mass source/);
      set(1, 'catalyst_loading_mg_L', '200');
    }
    volumes.fill(0);
    expect(run()).toBe(initial);
    expect(volumes).toEqual([1, 1]);
  },
);

test('Reviewing only a recovery destination also shares the dose check', () => {
  const { table, mapping } = setup(
    individual.replace('fresh_catalyst_mg', 'reserved_from_recovery_mg'),
  );
  const volumes = countReads(table, 'dose_volume_mL');
  reviewMaterials(table, mapping, 'en', undefined, 0);
  expect(volumes).toEqual([1, 1]);
});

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
  expect(at(1)).toMatchObject({
    reused: 0.1,
    from: 'A',
    warnings: [expect.stringContaining('Time pending')],
  });
  expect(at(2)?.warnings).toEqual([expect.stringContaining('Time pending')]);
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

const trial = readFileSync('tests/fixtures/AT.csv', 'utf8');
const corrected = trial
  .replace(',70,AT01,150,', ',140,AT01,80,')
  .replace('2026-12-12', '2026-12-14');

test.each(['zh', 'en'] as const)(
  'AT · %s trace the source, never allocate its discrepancy',
  (lang) => {
    const { entry, set, generate } = setup(trial);
    const upstream = lang === 'zh' ? '上游复用' : 'Upstream reuse';
    const note = (row: number) =>
      meterNotes({ ...entry, row }, lang)
        .get(row)
        ?.join(' ') ?? '';
    const cause = 'AT01 → AT02, AT03 / 370 mg > 300 mg / Δ 70 mg';
    expect(note(3)).toContain(upstream);
    expect(note(3)).toContain(cause);
    expect(note(3)).toContain('AT02 → AT04');
    expect(note(1).split(cause)).toHaveLength(2);
    expect(note(4)).not.toContain(cause);
    expect(note(5)).toContain('AT05 (2026-12-13) → AT06 (2026-12-12)');
    expect(note(3)).not.toContain('AT06');
    const { input, mapping, study } = entry;
    const task = JSON.parse(makeTaskInput(input, 'guided', 3, mapping, study, lang));
    const source = task.flows[1].quantity.source;
    expect(mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source }] }, lang)).toBe(
      note(3),
    );
    expect(generate(-1)).toContain('AT05 (2026-12-13)');
    set(2, 'fresh_catalyst_mg', '140');
    set(2, 'reused_dry_mg', '80');
    set(5, 'experiment_date', '2026-12-14');
    for (let i = 0; i < 6; i++) expect(note(i)).toBe('');
    expect(generate(3)).toBe(setup(corrected).generate(3));
    set(1, 'fresh_catalyst_mg', '20');
    expect(note(3)).toContain('Δ 60 mg');
    expect(note(2)).not.toContain(upstream);
  },
);

test('AT · compare only known calendar days, including supplements, regardless of row order', () => {
  const { table, mapping, set, at } = setup(corrected);
  for (const date of ['', '2026-02-29', '2026-11-31', '2026-11', '2026-01/2026-12', '2026-12-13']) {
    set(5, 'experiment_date', date);
    expect(at(5)?.warnings).toEqual([expect.stringContaining('Time pending')]);
  }
  set(5, 'experiment_date', '');
  const review = (date: string) =>
    reviewMaterials(table, mapping, 'en', new Map([[5, { time_scope: date }]])).get(5)?.charge
      ?.warnings;
  expect(review('2026-12-12')?.join()).toContain('1 day');
  expect(review('2026-12-14')).toEqual([]);
  set(5, 'experiment_date', '2026-12-14');
  expect(review('2026-12-12')).toEqual([]);
  table.rows.reverse();
  for (let i = 0; i < 6; i++) expect(at(i)?.warnings).toEqual([]);
  set(0, 'experiment_date', '2026-12-11');
  expect(at(0)?.warnings.join()).toContain('2 days');
  set(0, 'reused_dry_mg', '0');
  set(0, 'fresh_catalyst_mg', '200');
  expect(at(0)?.warnings).toEqual([]);
});

test('AT · a source dated after only one recipient affects that branch and its descendants', () => {
  const { entry, set, at } = setup(corrected);
  set(1, 'experiment_date', '2026-12-07');
  const notes = meterNotes(entry, 'en');
  expect([...notes.keys()].sort()).toEqual([1, 3]);
  expect(notes.get(3)?.join()).toContain('AT01 (2026-12-08) → AT02 (2026-12-07)');
  set(1, 'experiment_date', '2026-12-08');
  expect(at(1)?.uncertainOrder).toBe(true);
  const pending = meterNotes(entry, 'en');
  expect([...pending.keys()].sort()).toEqual([1, 3]);
  for (const warnings of pending.values())
    expect(warnings).toEqual([expect.stringContaining('Time pending')]);
});

test('AT · follow 10,000 unsorted transfers without recursion or unbounded diagnostic text', () => {
  const { table, mapping } = setup(corrected);
  const template = table.rows[1];
  table.rows = Array.from({ length: 10000 }, (_, i) => {
    const row = template.slice();
    row[table.headers.indexOf('run')] = 'N' + i;
    row[table.headers.indexOf('experiment_date')] = new Date(
      Date.UTC(2026, 0, 1, 0, i),
    ).toISOString();
    row[table.headers.indexOf('reused_from_run')] = i ? 'N' + (i - 1) : '';
    row[table.headers.indexOf('reused_dry_mg')] = i ? '220' : '0';
    row[table.headers.indexOf('fresh_catalyst_mg')] = i ? '80' : '290';
    return row;
  }).reverse();
  const downstream = () => reviewMaterials(table, mapping, 'en').get(0)?.charge?.upstream;
  expect([...(downstream()?.values() ?? [])]).toEqual([
    expect.stringContaining('N0 / 290 mg + 0 mg = 290 mg ≠ 300 mg / Δ 10 mg'),
  ]);
  for (const row of table.rows) row[table.headers.indexOf('fresh_catalyst_mg')] = '70';
  const inherited = downstream() ?? new Map();
  expect(inherited.size).toBe(4);
  expect([...inherited.values()].at(-1)).toContain('More upstream issues');
});

const au = readFileSync('tests/fixtures/AU.csv', 'utf8');

test.each(['zh', 'en'] as const)(
  'AU · %s check known endpoints and competing draws on the same recovery',
  (lang) => {
    const { entry, table, mapping, set, at } = setup(au);
    const early = 'AU01 (2026-12-10) → AU02 → AU04 (2026-12-09)';
    const over = '350 mg > 300 mg / Δ 50 mg';
    const notes = () => meterNotes(entry, lang).get(3)?.join('\n') ?? '';
    expect(notes()).toContain(early);
    expect(notes()).toContain(over);
    expect(at(0)?.allocation).toMatchObject({ assigned: '250 mg', disposed: 100, left: '-50 mg' });
    expect(at(2)?.warnings.join()).not.toContain('AU04');
    expect(at(5)?.warnings.join()).toContain('300 minutes early');
    set(5, 'experiment_date', '2026-12-15T15:00:00+08:00');
    expect(at(5)?.warnings).toEqual([]);
    const { study, input } = entry;
    const source = JSON.parse(makeTaskInput(input, 'guided', 3, mapping, study, lang)).flows[1]
      .quantity.source;
    expect(mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source }] }, lang)).toBe(
      notes(),
    );
    expect(makeTaskInput(input, 'quick', -1, mapping, study, lang)).toContain(early);
    set(0, 'disposed_from_recovery_mg', '50');
    expect(notes()).not.toContain(over);
    expect(at(0)?.allocation?.left).toBe('0 mg');
    expect(notes()).toContain(early);
    const corrected = reviewMaterials(
      table,
      mapping,
      lang,
      new Map([[1, { time_scope: '2026-12-11' }]]),
    );
    expect(corrected.get(3)?.notes.join()).toContain('AU02 (2026-12-11) → AU04 (2026-12-09)');
    set(3, 'experiment_date', '2026-12-12');
    expect(at(3)?.uncertainOrder).toBe(true);
    const pending = meterNotes(entry, lang);
    expect([...pending.keys()].sort()).toEqual([1, 3]);
    expect(pending.get(3)?.join()).toContain(lang === 'zh' ? '时间待核' : 'Time pending');
    expect(pending.get(3)?.join()).not.toContain(early);
    set(1, 'experiment_date', '2026-12-11');
    expect(meterNotes(entry, lang).size).toBe(0);
    set(1, 'experiment_date', '');
    table.rows.reverse();
    set(2, 'experiment_date', '2026-12-09');
    expect(at(2)?.warnings.join()).toContain(early);
    set(4, 'reused_dry_mg', '0');
    expect(at(2)?.warnings.join()).not.toContain(early);
  },
);

test('AU · distinguish unknown, zero and reserved samples without changing scenario demand', () => {
  const { set, at, mapping, generate } = setup(
    au
      .replace('disposed_from_recovery_mg', 'reserved_from_recovery_g,disposed_from_recovery_mg')
      .replaceAll(/,7.2,/g, ',7.2,0,'),
  );
  expect(mapping.reserved_from_recovery_mg.unit).toBe('g');
  set(0, 'disposed_from_recovery_mg', '0');
  set(0, 'reserved_from_recovery_g', '0.05');
  expect(at(0)?.allocation).toMatchObject({ reserved: 50, disposed: 0, left: '0 mg' });
  expect(at(0)?.warnings).toEqual([]);
  const clean = generate(3);
  set(0, 'reserved_from_recovery_g', '0.055');
  expect(at(0)?.warnings.join()).toContain('Δ 5 mg');
  for (const value of ['', '-1', 'bad']) {
    set(0, 'disposed_from_recovery_mg', value);
    expect(at(0)?.allocation?.left).toBeUndefined();
    expect(at(0)?.warnings.join()).toContain('Δ 5 mg');
    expect(at(0)?.warnings.join()).toContain('disposal');
  }
  set(0, 'reserved_from_recovery_g', '0.05');
  set(0, 'disposed_from_recovery_mg', '0');
  expect(generate(3)).toBe(clean);
  set(5, 'disposed_from_recovery_mg', '211');
  expect(at(5)?.warnings.join()).toContain('Δ 1 mg');
  mapping.reserved_from_recovery_mg.unit = 'mg';
  expect(() => generate(3)).toThrow();
});

test('AU · check a terminal recovery even without reuse columns, and require distinct mapped draws', () => {
  const { mapping, at, set, generate } = setup(
    au.replace('disposed_from_recovery_mg', '回收后处置量(mg)'),
  );
  mapping.reused_from_run.column = '';
  mapping.reused_dry_mg.column = '';
  set(0, '回收后处置量(mg)', '301');
  expect(at(0)?.warnings.join()).toContain('Δ 1 mg');
  expect(at(0)?.warnings.join()).not.toContain('reused mass?');
  mapping.reserved_from_recovery_mg.column = mapping.disposed_from_recovery_mg.column;
  expect(() => generate(0)).toThrow(/distinct/);
});

const av = readFileSync('tests/fixtures/AV.csv', 'utf8');
test.each(['zh', 'en'] as const)(
  'AV · %s separate unmet disposition from losses and propagate the actual time gap',
  (lang) => {
    const { entry, at, set, generate } = setup(av);
    const notes = () => meterNotes(entry, lang).get(3)?.join('\n') ?? '';
    const time = lang === 'zh' ? '提前 35 分钟' : '35 minutes early';
    const left = '335 mg − 255 mg = 80 mg';
    expect(notes()).toContain(left);
    expect(notes()).toContain(time);
    expect(at(1)?.warnings.join()).toContain('AV01 (2026-12-18T14:35:00+08:00) → AV02');
    expect(at(5)?.warnings).toEqual([]);
    expect(at(5)?.uncertainOrder).toBeFalsy();
    expect(at(0)?.allocation?.left).toBe('0 mg');
    const { input, mapping, study } = entry;
    const source = JSON.parse(makeTaskInput(input, 'guided', 3, mapping, study, lang)).flows[1]
      .quantity.source;
    expect(mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source }] }, lang)).toBe(
      notes(),
    );
    expect(generate(-1)).toContain(left);
    set(1, 'experiment_date', '2026-12-18T15:00+09:00');
    expect(notes()).toContain(time);
    set(1, 'experiment_date', '2026-12-18T08:00Z');
    expect(notes()).not.toContain(time);
    expect(notes()).toContain(left);
    set(3, 'disposed_from_recovery_mg', '335');
    expect(meterNotes(entry, lang).size).toBe(0);
  },
);
test('AV · keep retained stock, unknown amounts, actual zero and overdraw separate', () => {
  const { at, set, mapping } = setup(av);
  set(3, 'final_recovered_destination', 'retained');
  expect(at(3)?.allocation?.left).toBe('80 mg');
  expect(at(3)?.warnings).toEqual([]);
  set(3, 'final_recovered_destination', 'disposed');
  set(3, 'disposed_from_recovery_mg', '0');
  expect(at(3)?.warnings.join()).toContain('335 mg − 0 mg = 335 mg');
  set(3, 'disposed_from_recovery_mg', '');
  expect(at(3)?.allocation?.left).toBeUndefined();
  expect(at(3)?.warnings.join()).toContain('disposal ?');
  set(3, 'disposed_from_recovery_mg', '415');
  expect(at(3)?.warnings.join()).toContain('415 mg > 335 mg / Δ 80 mg');
  set(3, 'disposed_from_recovery_mg', '255');
  set(3, 'reserved_from_recovery_mg', '80');
  expect(at(3)?.warnings).toEqual([]);
  mapping.disposed_from_recovery_mg.column = '';
  expect(at(3)?.warnings).toEqual([]);
});
test('AV · require valid offset times, keep equal instants and missing steps uncertain', () => {
  const { at, set } = setup(av);
  for (const v of [
    '2026-12-18',
    '2026-12-18T13:00',
    '2026-12-18T06:35Z',
    '2026-12-18T13:00-00:00',
    '2026-12-18T13:00+14:30',
    '2026-02-29T23:59Z',
    '2026-12-17T24:00Z',
    '2026-11-30T15:73Z',
  ]) {
    set(1, 'experiment_date', v);
    expect(at(1)?.warnings).toEqual([expect.stringContaining('Time pending')]);
    expect(at(1)?.uncertainOrder).toBe(true);
  }
  set(1, 'experiment_date', '');
  set(3, 'experiment_date', '2026-12-18T06:00Z');
  expect(at(3)?.warnings.join()).toContain('→ AV02 → AV04 (2026-12-18T06:00Z) / 35 minutes early');
  set(1, 'reused_dry_mg', '0');
  expect(at(3)?.warnings.join()).not.toContain('35 minutes early');
});
test('AV · explicit recovery and dosing times take precedence, even across midnight', () => {
  const { mapping, set, at } = setup(
    av
      .trimEnd()
      .split('\n')
      .map((line, i) => line + (i === 0 ? ',recovery_completed_at,dosed_at' : ',,'))
      .join('\n'),
  );
  expect(mapping.dosed_at.column).toBe('dosed_at');
  set(0, 'dosed_at', '2026-12-18T15:00Z');
  set(1, 'recovery_completed_at', '2026-12-18T16:30Z');
  set(0, 'recovery_completed_at', '2026-12-19T00:05+08:00');
  set(1, 'dosed_at', '2026-12-18T15:30:00Z');
  expect(at(1)?.warnings.join()).toContain('35 minutes early');
  set(1, 'dosed_at', '2026-12-18T16:06Z');
  expect(at(1)?.uncertainOrder).toBeFalsy();
  expect(at(1)?.warnings).toEqual([]);
  set(1, 'dosed_at', '');
  expect(at(1)?.uncertainOrder).toBe(true);
  expect(at(1)?.warnings).toEqual([expect.stringContaining('Time pending')]);
});

const aw = readFileSync('tests/fixtures/AW.csv', 'utf8');
test.each(['zh', 'en'] as const)(
  'AW · %s check dosing, recovery and reuse without changing amounts',
  (lang) => {
    const { entry, mapping, set } = setup(aw);
    const early = (n: number) => (lang === 'zh' ? '提前 ' + n + ' 分钟' : n + ' minutes early');
    const zone = lang === 'zh' ? '缺少时区' : 'missing time zone';
    const notes = (i: number) => meterNotes(entry, lang).get(i)?.join('\n') ?? '';
    const task = (i: number, format: 'current' | 'offsetReuse' = 'current') =>
      makeTaskInput(
        entry.input,
        i < 0 ? 'quick' : 'guided',
        i,
        mapping,
        entry.study,
        lang,
        lang,
        undefined,
        format,
      );
    expect(notes(1)).toContain(early(40));
    expect(notes(1)).toContain('10:20+08:00');
    expect(notes(3)).toContain(early(40));
    expect(notes(2)).toBe('');
    expect(notes(5)).toContain(zone);
    expect(notes(5)).not.toContain(early(30));
    // The only changes allowed in either CLI input are the three source annotations.
    let quick = task(-1);
    for (const i of [1, 3, 5]) {
      const annotation = ' · ' + notes(i);
      expect(quick).toContain(annotation);
      quick = quick.replace(annotation, '');
      const guided = task(i);
      expect(guided.replace(annotation, '')).toBe(task(i, 'offsetReuse'));
      const source = JSON.parse(guided).flows[1].quantity.source;
      expect(mappingMeterNote({ rows: [{ key: 'activity:prep-energy', source }] }, lang)).toBe(
        notes(i),
      );
    }
    expect(quick).toBe(task(-1, 'offsetReuse'));
    set(1, 'recovery_completed_at', '2026-12-22T10:55+08:00');
    expect(notes(1)).toBe('');
    expect(notes(3)).toContain(early(50));
    set(3, 'dosed_at', '2026-12-22T11:05+08:00');
    set(5, 'dosed_at', '2026-12-23T08:40+08:00');
    expect(notes(5)).toContain(early(30));
    expect(notes(5)).not.toContain(zone);
    set(5, 'dosed_at', '2026-12-23T01:40Z');
    set(1, 'recovery_completed_at', '2026-12-22T02:55Z');
    expect(meterNotes(entry, lang).size).toBe(0);
    set(1, 'recovery_completed_at', '2026-12-22T10:55');
    expect(notes(3)).toContain(zone);
    expect(task(3)).toContain(zone);
    expect(notes(2)).toBe('');
  },
);

test('AW · standalone events and equal instants never rely on a transfer or the browser zone', () => {
  const { mapping, at, set, generate } = setup(aw);
  mapping.reused_from_run.column = '';
  mapping.reused_dry_mg.column = '';
  mapping.fresh_catalyst_g.column = '';
  mapping.disposed_from_recovery_mg.column = '';
  mapping.reserved_from_recovery_mg.column = '';
  expect(at(1)?.warnings.join()).toContain('40 minutes early');
  expect(generate(1)).toContain('40 minutes early');
  set(1, 'recovery_completed_at', '2026-12-22T02:20Z');
  expect(at(1)?.warnings.join()).toContain('Time pending');
  set(1, 'recovery_completed_at', '2026-12-22T02:21Z');
  expect(at(1)?.warnings).toEqual([]);
  set(1, 'recovery_completed_at', '2026-12-22T02:21-00:00');
  expect(at(1)?.warnings.join()).toContain('missing time zone');
  mapping.recovery_completed_at.column = '';
  expect(at(1)?.warnings ?? []).toEqual([]);
});

const ax = readFileSync('tests/fixtures/AX.csv', 'utf8');
function mixedStudy() {
  const sample = setup(ax);
  Object.assign(sample.entry.study, {
    energyMode: 'average',
    uses: 5,
    devices: ['stirrer', 'pump'].map((name) => ({
      column: name + '_Wh',
      meterColumn: name + '_meter_id',
      unit: 'Wh',
      scope: 'add',
    })),
  });
  return sample;
}

test.each([
  ['30', 'W', '10', 'min'],
  ['0.03', 'kW', '10', 'min'],
  ['20', 'W', '0.25', 'h'],
  ['0.02', 'kW', '0.25', 'h'],
] as const)('AX01 · included devices against %s %s × %s %s', (power, unit, time, durationUnit) => {
  const { entry, table, mapping, set } = mixedStudy();
  entry.study.trackMeterReview = true;
  for (const device of entry.study.devices ?? []) device.scope = 'included';
  mapping.power_W.unit = unit;
  mapping.time_min.unit = durationUnit;
  set(0, 'power_W', power);
  set(0, 'time_min', time);
  const preview = () =>
    previewRun(table, mapping, 0, undefined, 'average', entry.study.devices).combined;
  const run = (task: 'quick' | 'guided') =>
    makeTaskInput(entry.input, task, 0, mapping, entry.study, 'en');
  for (const pump of ['1.999', '2']) {
    set(0, 'pump_Wh', pump);
    expect(preview()?.kWh).toBeCloseTo(0.005, 15);
    expect(JSON.parse(run('quick')).campaigns[0].record.cycles[0].activities).toHaveLength(1);
    expect(JSON.parse(run('guided')).flows[3].quantity.value).toBeCloseTo(0.005, 15);
  }
  const original = run('guided');
  for (const pump of ['2.001', '2.0000000000000004']) {
    set(0, 'pump_Wh', pump);
    expect(preview()?.error).toBe('coverage');
    for (const task of ['quick', 'guided'] as const) expect(() => run(task)).toThrow(/exceed/);
  }
  set(0, 'pump_Wh', '2');
  delete entry.study.trackMeterReview;
  expect(run('guided')).toBe(original);
});

test('AX02 · an upward rounding tail cannot absorb a real excess over 36 Wh', () => {
  const { entry, generate, set } = mixedStudy();
  for (const device of entry.study.devices ?? []) device.scope = 'included';
  set(1, 'stirrer_Wh', '34');
  set(1, 'pump_Wh', '2.0000000000000004');
  expect(() => generate(1)).toThrow(/exceed/);
  set(1, 'pump_Wh', '2');
  expect(JSON.parse(generate(1)).flows[3].quantity.value).toBeCloseTo(0.036, 15);
});

test.each(['quick', 'guided'] as const)('AX04 · %s reviews each device once per edit', (task) => {
  const { entry, table, mapping } = mixedStudy();
  entry.study.trackMeterReview = true;
  const devices = entry.study.devices;
  if (!devices) throw Error('Missing device configuration');
  const reads = countReads(table, 'pump_Wh');
  const run = () => makeTaskInput(entry.input, task, 3, mapping, entry.study, 'en');
  const original = run();
  expect(reads).toEqual([0, 0, 0, 1, 0, 0]);
  devices[1].byRow = { 3: 'included' };
  expect(run()).not.toBe(original);
  delete devices[1].byRow;
  expect(run()).toBe(original);
  expect(reads).toEqual([0, 0, 0, 3, 0, 0]);
});

test('AX04 · retain power pairs in audit, total only independent energy in guided', () => {
  const { entry, generate, set } = mixedStudy();
  const activities = JSON.parse(generate(-1)).campaigns[3].record.cycles[0].activities;
  expect(activities[0]).toMatchObject({ power: { value: 32 }, duration: { value: 60 } });
  expect(activities.slice(1).map((a: { quantity: { value: number } }) => a.quantity.value)).toEqual(
    [4, 4],
  );
  const energy = () => JSON.parse(generate(3)).flows[3].quantity;
  expect(energy()).toMatchObject({ value: 0.04, unit: 'kWh', evidence_class: 'scenario' });
  expect(energy().source).toContain('32 W');
  expect(energy().source).toContain('60 min');
  expect(energy().source).toContain('pump_Wh');
  entry.study.evidence = 'measured';
  expect(energy().evidence_class).toBe('calculated');
  set(3, 'pump_meter_id', 'ST-802');
  expect(() => generate(3)).toThrow(/duplicate/);
  set(3, 'pump_meter_id', 'PM-603');
  set(3, 'pump_Wh', '');
  expect(energy().value).toBeNull();
  set(3, 'pump_Wh', '0');
  expect(energy().value).toBe(0.036);
  set(3, 'time_min', '');
  expect(energy().value).toBeNull();
  set(3, 'time_min', '0');
  expect(energy().value).toBe(0.004);
});

test('AX02 · duration check follows offsets, reaches AX04 and preserves historical inputs', () => {
  const { entry, mapping, set, generate } = mixedStudy();
  const warnings = (i: number) => meterNotes(entry, 'en').get(i)?.join(' ') ?? '';
  expect(warnings(1)).toContain('35 min short');
  expect(warnings(3)).toContain('35 min short');
  expect(warnings(2)).toBe('');
  expect(generate(3)).toContain('35 min short');
  set(1, 'recovery_completed_at', '2026-11-12T01:25Z');
  expect(warnings(1)).toContain('35 min short');
  set(1, 'recovery_completed_at', '2026-11-12T01:25');
  expect(warnings(1)).toContain('missing time zone');
  expect(warnings(1)).not.toContain('short');
  set(1, 'recovery_completed_at', '2026-11-12T10:10+08:00');
  expect(warnings(1)).toBe('');
  expect(warnings(3)).toContain('30 minutes early');
  mapping.time_min.unit = 'h';
  set(0, 'time_min', '0.75');
  set(1, 'time_min', '1.5');
  expect(warnings(1)).toContain('20 min short');
  set(1, 'time_min', '');
  expect(warnings(1)).toBe('');
});

test('AX · a parallel main meter stays a comparison, missing independent use stays missing', () => {
  const { entry, table, mapping, set, generate } = mixedStudy();
  table.headers.push('meter_Wh');
  for (const row of table.rows) row.push('58');
  mapping.meter_Wh.column = 'meter_Wh';
  const devices = entry.study.devices;
  if (!devices) throw Error('Missing device configuration');
  devices[1].byRow = { 3: 'included' };
  expect(JSON.parse(generate(3)).flows[3].quantity.value).toBe(0.036);
  expect(JSON.parse(generate(-1)).campaigns[3].record.cycles[0].activities).toHaveLength(2);
  delete devices[1].byRow;
  expect(JSON.parse(generate(3)).flows[3].quantity.value).toBe(0.04);
  set(3, 'stirrer_Wh', '');
  const cycle = JSON.parse(generate(-1)).campaigns[3].record.cycles[0];
  expect(cycle.activities[1].quantity.value).toBeNull();
  expect(cycle.activities[2].quantity.value).toBe(4);
  set(3, 'stirrer_Wh', '4');
  set(3, 'power_W', '0.032');
  mapping.power_W.unit = 'kW';
  expect(JSON.parse(generate(3)).flows[3].quantity.value).toBe(0.04);
});

test('AX · duration uses elapsed time across midnight and does not compare dates alone', () => {
  const { set, at } = mixedStudy();
  set(0, 'dosed_at', '2026-11-11T23:40+08:00');
  set(0, 'recovery_completed_at', '2026-11-11T16:25Z');
  expect(at(0)?.warnings).toEqual([]);
  set(0, 'recovery_completed_at', '2026-11-11T16:20Z');
  expect(at(0)?.warnings.join()).toContain('5 min short');
  set(0, 'dosed_at', '2026-11-11');
  set(0, 'recovery_completed_at', '2026-11-12');
  set(0, 'time_min', '2880');
  expect(at(0)?.warnings).toEqual([]);
});

function intermittent() {
  const sample = setup(readFileSync('tests/fixtures/AY.csv', 'utf8'));
  Object.assign(sample.entry.study, {
    energyMode: 'average',
    trackMeterReview: true,
    devices: mixedStudy().entry.study.devices,
  });
  const power = () => JSON.parse(sample.generate(3)).flows[3].quantity;
  const activities = () => JSON.parse(sample.generate(-1)).campaigns[3].record.cycles[0].activities;
  return { ...sample, power, activities };
}

test.each(['off', 'standby'] as const)('AY04 · exact included limit with pause %s', (basis) => {
  const { entry, mapping, table, set, power } = intermittent();
  const activities = () =>
    JSON.parse(makeTaskInput(entry.input, 'quick', 3, mapping, entry.study, 'en')).campaigns[0]
      .record.cycles[0].activities;
  mapping.pause_min.basis = basis;
  // 40 W for 36 min = 24 Wh. Standby at 5 W for 12 min adds exactly 1 Wh.
  const limit = basis === 'off' ? 24 : 25;
  if (basis === 'standby') {
    table.headers.push('standby_kW');
    for (const row of table.rows) row.push('0.005');
    mapping.standby_W = { column: 'standby_kW', unit: 'kW' };
  }
  mapping.time_min.unit = 'h';
  set(3, 'time_min', '0.8');
  for (const device of entry.study.devices ?? []) device.scope = 'included';
  set(3, 'stirrer_Wh', String(limit - 2));
  const preview = () => previewRun(table, mapping, 3, undefined, 'average', entry.study.devices);
  for (const tracked of [true, false]) {
    if (!tracked) delete entry.study.trackMeterReview;
    expect(preview().combined?.kWh).toBeCloseTo(limit / 1000, 15);
    expect(power().value).toBeCloseTo(limit / 1000, 15);
    expect(activities()).toHaveLength(basis === 'off' ? 1 : 2);
    set(3, 'pump_Wh', '2.0000000000000004');
    expect(preview().combined?.error).toBe('coverage');
    expect(power).toThrow(/AY04.*exceed/);
    expect(activities).toThrow(/AY04.*exceed/);
    set(3, 'pump_Wh', '2');
    expect(power().value).toBeCloseTo(limit / 1000, 15);
  }
});

test('AY · compare real treatment instants, propagate and clear each finding independently', () => {
  const { set, generate, at } = intermittent();
  expect(at(1)?.warnings.join()).toContain('10 minutes early');
  expect(generate(3)).toContain('10 minutes early');
  set(1, 'recovery_completed_at', '2026-12-03T01:20Z');
  expect(at(1)?.warnings).toEqual([]);
  expect(generate(3)).toContain('5 minutes early');
  set(3, 'dosed_at', '2026-12-03T09:23+08:00');
  expect(at(3)?.warnings).toEqual([]);
  set(3, 'treatment_start_at', '2026-12-03T09:22+08:00');
  expect(at(3)?.warnings.join()).toContain('1 minute early');
  expect(at(3)?.warnings.join()).toContain('51 min');
  set(3, 'treatment_start_at', '2026-12-03T09:25');
  expect(at(3)?.warnings.join()).toContain('missing time zone');
  set(3, 'treatment_start_at', '2026-12-03T10:20+08:00');
  expect(at(3)?.warnings.join()).toContain('7 minutes early');
});

test('AY · separate elapsed average and switched-off intervals, keep meter and auxiliaries independent', () => {
  const { entry, mapping, power, activities } = intermittent();
  expect(power().value).toBeCloseTo(0.038, 12);
  expect(power().source).toContain('8 Wh');
  mapping.pause_min.basis = 'off';
  expect(power().value).toBeCloseTo(0.03, 12);
  expect(power().source).not.toContain('8 Wh');
  expect(activities()[0]).toMatchObject({
    power: { value: 40 },
    duration: { value: 36, unit: 'min' },
  });
  entry.study.energyMode = 'meter';
  expect(power().value).toBeCloseTo(0.03, 12);
  delete mapping.pause_min.basis;
  expect(power().value).toBeCloseTo(0.03, 12);
  expect(power().source).toContain('8 Wh');
});

test('AY · metered standby power uses its own units. Missing, negative and overlong pauses never become zero', () => {
  const { mapping, table, set, power, activities, generate } = intermittent();
  table.headers.push('standby_kW');
  for (const r of table.rows) r.push('');
  mapping.standby_W = { column: 'standby_kW', unit: 'kW' };
  mapping.pause_min.basis = 'standby';
  expect(() => power()).toThrow(/AY04/);
  set(3, 'standby_kW', '0.005');
  mapping.pause_min.unit = 'h';
  set(3, 'pause_min', '0.2');
  expect(power().value).toBeCloseTo(0.031, 12);
  expect(
    activities().find((a: { activity_id: string }) => a.activity_id === 'treatment-standby')
      .quantity.value,
  ).toBeCloseTo(0.001, 12);
  const campaigns = JSON.parse(generate(-1)).campaigns;
  type Load = { activity_id: string; quantity: { value: number } };
  type Campaign = { record: { cycles: { activities: Load[] }[] } };
  const standby = campaigns.map((c: Campaign) =>
    c.record.cycles[0].activities.find((a) => a.activity_id === 'treatment-standby')?.quantity.value,
  );
  expect(standby).toEqual([0, 0, 0, 0.001, 0, 0]);
  set(3, 'standby_kW', '0');
  expect(power().value).toBeCloseTo(0.03, 12);
  for (const bad of ['', '-1', '0.81']) {
    set(3, 'pause_min', bad);
    expect(() => power()).toThrow(/AY04/);
  }
});

test.each(['zh', 'en'] as const)('AY · %s linked figure notes distinguish power and time', (lang) => {
  const { entry, mapping, set } = intermittent();
  const figure = () => {
    const guided = makeTaskInput(entry.input, 'guided', 3, mapping, entry.study, lang);
    const flows = JSON.parse(guided).flows;
    return mappingMeterNote({
      rows: [1, 3].map((i) => ({
        key: 'activity:' + flows[i].activity_id,
        source: flows[i].quantity.source,
      })),
    }, lang);
  };
  expect(figure()).toContain(lang === 'zh' ? '提前 10 分钟' : '10 minutes early');
  expect(figure()).toContain('Δ 8 Wh');
  mapping.pause_min.basis = 'off';
  expect(figure()).not.toContain('Δ 8 Wh');
  set(1, 'recovery_completed_at', '2026-12-03T09:20+08:00');
  expect(figure()).toContain(lang === 'zh' ? '提前 5 分钟' : '5 minutes early');
  set(3, 'dosed_at', '2026-12-03T09:23+08:00');
  expect(figure()).toBe('');
});

test('AY · unmapped pauses preserve pre-existing model inputs, full pauses preserve zero', () => {
  const { entry, mapping, power, set } = intermittent();
  mapping.pause_min.column = '';
  expect(power().source).not.toContain('Δ 8 Wh');
  mapping.pause_min = { column: 'pause_min', unit: 'min', basis: 'off' };
  set(3, 'pause_min', '48');
  expect(power().value).toBe(0.006);
  entry.study.devices = [];
  expect(power().value).toBe(0);
  set(3, 'time_min', '0.8');
  mapping.time_min.unit = 'h';
  set(3, 'pause_min', '12');
  expect(power().value).toBe(0.024);
});

function azStudy() {
  const sample = setup(readFileSync('tests/fixtures/AZ.csv', 'utf8'));
  Object.assign(sample.entry.study, {
    energyMode: 'average',
    uses: 3,
    trackMeterReview: true,
    devices: mixedStudy().entry.study.devices,
  });
  const energy = (i: number) => JSON.parse(sample.generate(i)).flows[3].quantity;
  return { ...sample, energy };
}

test('AZ · operating and average rows have distinct durations and a single standby load', () => {
  const { generate, energy, mapping, entry, table } = azStudy();
  const runs = JSON.parse(generate(-1)).campaigns;
  const loads = (i: number) => runs[i].record.cycles[0].activities;
  expect(loads(1)[0].duration.value).toBe(32);
  expect(loads(1)[1]).toMatchObject({
    activity_id: 'treatment-standby',
    quantity: { value: 0.001 },
  });
  expect(loads(2)[0].duration.value).toBe(40);
  expect(loads(2)[1]).toMatchObject({
    activity_id: 'treatment-standby',
    quantity: { value: 0, source: expect.stringContaining('included in the full-period average') },
  });
  expect(loads(2)).toHaveLength(4);
  expect(energy(1).value).toBeCloseTo(0.04);
  expect(energy(2).value).toBeCloseTo(0.035);
  expect(energy(2).source).toContain('power_basis');
  for (const i of [1, 2])
    expect(
      previewRun(table, mapping, i, undefined, 'average', entry.study.devices).combined?.kWh,
    ).toBeCloseTo(energy(i).value);
});

test('AZ · explicitly confirm net time and keep elapsed-window warning on treatment until resolved', () => {
  const { set, at, energy, mapping, generate, entry } = azStudy();
  set(1, 'time_min', '32');
  expect(at(1)?.possibleNetNote).toContain('elapsed 42 min');
  const raw = JSON.parse(generate(1)).flows;
  expect(raw[3].quantity.source).toContain('42 min');
  expect(raw[1].quantity.source).not.toContain('42 min');
  mapping.pause_min.activeByRow = { 1: 'net' };
  expect(at(1)?.warnings).toEqual([]);
  expect(energy(1).value).toBeCloseTo(0.04);
  expect(energy(1).source).toContain('net');
  expect(JSON.parse(generate(-1)).campaigns[1].record.cycles[0].activities[0].duration.value).toBe(
    32,
  );
  set(1, 'meter_Wh', '33');
  entry.study.energyMode = 'meter';
  expect(energy(1).value).toBeCloseTo(0.04);
});

test('AZ · net duration with a full-period average restores elapsed time exactly once', () => {
  const { mapping, energy, generate, set, at, entry } = azStudy();
  set(2, 'time_min', '0.5');
  mapping.time_min.unit = 'h';
  mapping.pause_min.activeByRow = { 2: 'net' };
  expect(at(2)?.warnings).toEqual([]);
  expect(energy(2).value).toBeCloseTo(0.035);
  expect(JSON.parse(generate(-1)).campaigns[2].record.cycles[0].activities[0].duration.value).toBe(
    40,
  );
  const stirrer = entry.study.devices?.[0];
  if (!stirrer) throw Error('Missing stirrer');
  stirrer.scope = 'included';
  set(2, 'stirrer_Wh', '30');
  expect(energy(2).value).toBeCloseTo(0.032);
  set(2, 'stirrer_Wh', '30.001');
  expect(() => energy(2)).toThrow(/exceed/);
});

test('AZ · explicit off can resolve missing standby without masking a measurement', () => {
  const { mapping, energy, set, generate } = azStudy();
  mapping.pause_min.byRow = { 1: 'off' };
  expect(() => energy(1)).toThrow(/AZ02/);
  set(1, 'standby_W', '');
  expect(energy(1).value).toBeCloseTo(0.039);
  delete mapping.pause_min.byRow;
  expect(() => energy(1)).toThrow(/AZ02/);
  set(1, 'standby_W', '0');
  expect(energy(1).value).toBeCloseTo(0.039);
  mapping.pause_min.byRow = { 2: 'standby' };
  expect(generate(2)).toContain('Check power basis');
  expect(energy(2).value).toBeCloseTo(0.0275);
  expect(energy(1).value).toBeCloseTo(0.039);
});

test('AZ · Chinese power basis cannot turn a nameplate into a measured average', () => {
  const csv = readFileSync('tests/fixtures/AZ.csv', 'utf8').replace('power_basis', '功率口径');
  const { mapping, entry, set, generate } = setup(csv);
  expect(mapping.pause_min.basisColumn).toBe('功率口径');
  entry.study.energyMode = 'average';
  set(1, '功率口径', '开机功率');
  expect(JSON.parse(generate(1)).flows[3].quantity.value).toBeCloseTo(0.033);
  set(1, '功率口径', '铭牌功率');
  mapping.pause_min.byRow = { 1: 'average' };
  expect(() => generate(1)).toThrow(/nameplate/);
  expect(() => generate(-1)).toThrow(/nameplate/);
  expect(() => generate(2)).not.toThrow();
});

const ba = readFileSync('tests/fixtures/BA.csv', 'utf8');

test('BA · preflight distinguishes a pause longer than the run from a missing or zero pause', () => {
  const { table, mapping, set } = setup(ba);
  const issues = () => reviewRows(table, mapping, -1).filter((r) => r.timing);
  expect(issues().map((r) => r.id)).toEqual(['BA03']);
  expect(issues()[0].timing).toMatchObject({ invalid: true });
  set(2, 'pause_min', '32');
  expect(issues()).toEqual([]);
  for (const pause of ['', '-1', 'NaN']) {
    set(2, 'pause_min', pause);
    expect(issues()[0].timing?.message[1]).toContain('暂停时长');
  }
  set(2, 'pause_min', '0');
  expect(issues()).toEqual([]);
  set(1, 'elapsed_min', '9');
  expect(issues()[0].timing?.message[0]).toContain('10 min exceeds elapsed time 9 min');
  set(1, 'elapsed_min', '39');
  expect(issues()[0].timing?.message[1]).toContain('39 min');
  set(1, 'elapsed_min', 'invalid');
  expect(issues()[0].timing?.message[1]).toContain('总时长');
});

test('BA · recognize original Chinese headings, respect overrides and never guess ambiguous columns', () => {
  const table = readTable(
    'run,time_h,时长口径,暂停时长_min,总时长（分钟）\nA,0.5,净运行时长,10,40\nB,0.5,总时长,10,30\nC,0.5,unknown,0,30',
    'csv',
  );
  table.originalHeaders = [...table.headers];
  table.headers[2] = 'basis';
  const mapping = defaultMapping(table);
  expect(mapping.pause_min.activeByRow).toEqual({ 0: 'net' });
  const warnings = () => reviewRows(table, mapping, -1).filter((r) => r.timing);
  expect(warnings().map((r) => r.id)).toEqual(['C']);
  mapping.pause_min.activeByRow = {};
  expect(warnings()[0].timing?.message[0]).toContain('40 min');
  table.headers.push('time_basis');
  expect(defaultMapping(table).pause_min.activeByRow).toBeUndefined();
});

test('BA · automatic time selections produce identical Quick Audit and Guided LCA inputs to manual confirmation', () => {
  const { entry, table, mapping, generate, set } = setup(ba);
  set(2, 'pause_min', '8');
  Object.assign(entry.study, {
    energyMode: 'average',
    uses: 3,
    trackMeterReview: true,
    devices: mixedStudy().entry.study.devices,
  });
  expect(mapping.pause_min.activeByRow).toEqual({ 1: 'net', 4: 'net' });
  const audit = generate(-1);
  const guided = table.rows.map((_, i) => generate(i));
  expect(JSON.parse(guided[1]).flows[3].quantity.value).toBeCloseTo(0.03, 12);
  expect(JSON.parse(guided[4]).flows[3].quantity.value).toBeCloseTo(0.023, 12);
  const runs = JSON.parse(audit).campaigns;
  expect(runs[1].record.cycles[0].activities[0].duration.value).toBe(30);
  expect(runs[4].record.cycles[0].activities[1].quantity.value).toBe(0);
  table.headers[table.headers.indexOf('time_basis')] = 'unmapped';
  mapping.pause_min.activeByRow = { 1: 'net', 4: 'net' };
  expect(generate(-1)).toBe(audit);
  expect(table.rows.map((_, i) => generate(i))).toEqual(guided);
});

test('BA · an impossible pause is still identified with an invalid elapsed cell or only a meter', () => {
  const { table, mapping, set } = setup(ba);
  set(2, 'elapsed_min', 'invalid');
  expect(reviewRows(table, mapping, 2)[0]?.timing?.invalid).toBe(true);
  const minimal = readTable('run,meter_Wh,elapsed_min,pause_min\nM,0,32,40', 'csv');
  const [row] = reviewRows(minimal, defaultMapping(minimal), -1, undefined, 'quick', 'meter');
  expect(row.timing?.invalid).toBe(true);
  expect(row.meter?.kWh).toBe(0);
});
