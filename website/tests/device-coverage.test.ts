import { readFileSync } from 'node:fs';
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
