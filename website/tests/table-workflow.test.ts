import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readTable } from '../src/lib/io/table';
import { defaultMapping, makeTaskInput } from '../src/lib/workflows/table-input';

const study = {
  source: 'synthetic notebook',
  boundary: 'laboratory',
  target: 72,
  production: 1000,
  uses: 1,
  evidence: 'scenario',
};
function fixture() {
  const table = readTable(readFileSync('public/single-run-example.csv', 'utf8'), 'csv');
  return { input: { table, name: 'runs.csv' }, mapping: defaultMapping(table) };
}
test('an original column and selected source unit survive renaming and row selection', () => {
  const { input, mapping } = fixture();
  input.table.originalHeaders = [...input.table.headers];
  input.table.headers[1] = 'reactor';
  mapping.volume_L = { column: 'reactor', unit: 'mL' };
  input.table.rows[1][1] = '2000';
  const v = JSON.parse(makeTaskInput(input, 'guided', 1, mapping, study, 'en'));
  expect(v.system).toBe('R02');
  expect(v.treatment.volume).toMatchObject({ unit: 'mL', value: 2000 });
  expect(v.treatment.volume.source).toContain('Row 2 · volume_L');
});
test('missing and measured zero remain distinct and recovery is not inferred', () => {
  const { input, mapping } = fixture();
  input.table.rows[0][4] = '0';
  mapping.prep_kWh.column = '';
  input.table.rows[0][10] = null;
  const { campaigns } = JSON.parse(makeTaskInput(input, 'quick', 0, mapping, study, 'zh'));
  const record = campaigns[0].record,
    cycle = record.cycles[0];
  expect(
    record.preparation_activities.map(
      (a: { quantity: { value: number | null } }) => a.quantity.value,
    ),
  ).toEqual([12, null, null]);
  expect(cycle.activities[0].power.value).toBe(0);
  expect(cycle.catalyst_recovered.value).toBeNull();
  expect(record.final_recovered_destination).toBe('unknown');
});
test.each(['', '<0.5', 'NaN', '0.1234567890123456789'])(
  'reports row and concentration column for %s',
  (value) => {
    const { input, mapping } = fixture();
    input.table.rows[1][3] = value;
    expect(() => makeTaskInput(input, 'quick', -1, mapping, study, 'zh')).toThrow(
      /行 2 · out_mg_L/,
    );
  },
);
test('rejects duplicate columns, duplicate IDs and zero target', () => {
  const { input, mapping } = fixture();
  input.table.rows[1][0] = 'R01';
  expect(() => makeTaskInput(input, 'quick', -1, mapping, study, 'en')).toThrow(/Row 2/);
  expect(() => makeTaskInput(input, 'guided', 0, mapping, { ...study, target: 0 }, 'zh')).toThrow(
    /大于零/,
  );
  mapping.in_mg_L.column = mapping.out_mg_L.column;
  expect(() => makeTaskInput(input, 'quick', 0, mapping, study, 'en')).toThrow(/distinct/);
});
