import { test, expect } from 'vitest';
import { readTable, mapFields, safeCSV } from '../src/lib/io/table';
import { readJson, maxRows, maxBytes } from '../src/lib/io/files';
test('BOM, quotes, newline, Chinese, blank and censored rows', () => {
  const table = readTable('\uFEFF源,量,备注\r\n"甲,乙",,"below_loq\n第二行 ""引用"""\r\n', 'csv');
  expect(table.rows).toEqual([['甲,乙', '', 'below_loq\n第二行 "引用"']]);
  expect(readTable(safeCSV(table), 'csv')).toEqual(table);
  expect(mapFields(table, ['source', 'amount', 'note']).rows).toBe(table.rows);
});
test.each([
  'a,a\n1,2',
  'a,\n1,2',
  'a,b\n1',
  'a,b\n1,2,3',
  '__proto__\n1',
  'a\n"unclosed',
  'a,b\n1,2\n\n3,4',
])('invalid CSV %s', (s) => expect(() => readTable(s, 'csv')).toThrow());
test('JSON preserves scalar types and escaped HTML as text', () => {
  const original = { headers: ['value'], rows: [[null], [0], [false], ['<b>label</b>']] };
  expect(
    readTable(JSON.stringify({ schemaVersion: 'piezolca.web-table/1', ...original }), 'json'),
  ).toEqual(original);
  for (const s of ['{', '{}', '{"constructor":1}', '{"v":1e999}'])
    expect(() => readTable(s, 'json')).toThrow();
  expect(() => readJson('{"nested":{"__proto__":null}}')).toThrow();
});
test('spreadsheet-safe CSV handles formula-like text and exact numeric strings', () => {
  const rows = [
    ['=SUM(1,2)'],
    [' \t@x'],
    ['+formula'],
    ['-cmd'],
    ['-1.2e3'],
    [-1],
    ['\tordinary'],
    [null],
  ];
  expect(readTable(safeCSV({ headers: ['value'], rows }), 'csv').rows).toEqual([
    ["'=SUM(1,2)"],
    ["' \t@x"],
    ["'+formula"],
    ["'-cmd"],
    ['-1.2e3'],
    ['-1'],
    ["'\tordinary"],
    [''],
  ]);
});
test('explicit width, cell and file limits', () => {
  const s = 'a\n' + '1\n'.repeat(maxRows);
  expect(readTable(s, 'csv').rows).toHaveLength(maxRows);
  expect(() => readTable(s + '1\n', 'csv')).toThrow('limit');
  expect(() => readTable('a'.repeat(maxBytes + 1), 'csv')).toThrow('limit');
  expect(() =>
    readTable(
      JSON.stringify({ schemaVersion: 'piezolca.web-table/1', headers: ['a'], rows: [[{ x: 1 }]] }),
      'json',
    ),
  ).toThrow('cell 2 1');
  expect(() => mapFields({ headers: ['a'], rows: [] }, ['x', 'x'])).toThrow('headers');
});

test('multiple mapping rounds keep the original header and refuse unrepresented fields', () => {
  const v = {
    schemaVersion: 'piezolca.web-table/1',
    originalHeaders: ['raw'],
    headers: ['amount'],
    rows: [[3]],
  };
  expect(readTable(JSON.stringify(v), 'json').originalHeaders).toEqual(['raw']);
  for (const other of [
    { ...v, extra: 'lost' },
    { ...v, originalHeaders: [] },
    { ...v, originalHeaders: ['__proto__'] },
  ])
    expect(() => readTable(JSON.stringify(other), 'json')).toThrow();
  for (const body of ['{"v":1e-999}', '{"v":9007199254740993}'])
    expect(() => readJson(body)).toThrow();
});

test('JSON rejects duplicate fields and records precision errors before conversion', () => {
  for (const s of [
    '{"rows":[1],"rows":[2]}',
    '{"a":{"x":1,"x":2}}',
    '{"v":0.10000000000000001}',
    '{"v":0.000000000000000123456789012345678901}',
  ])
    expect(() => readJson(s)).toThrow();
  for (const s of ['{"v":1.000000e-3}', '{"v":0.05}', '{"v":-1.2e+3}'])
    expect(readJson(s)).toEqual(JSON.parse(s));
});
