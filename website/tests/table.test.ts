import { test, expect } from 'vitest';
import { duplicateColumns, inspectCsv, readTable, mapFields, safeCSV } from '../src/lib/io/table';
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

test('delimiter previews preserve quoted cells, BOM and record boundaries', () => {
  const raw = '\uFEFFsample;unit;note\r\nS1;mL;"a;b, c\nnext line"\r\n';
  const result = inspectCsv(raw);
  expect(result).toHaveProperty('choices');
  if (!('choices' in result)) throw Error('Expected delimiter choices');
  expect(result.choices[1]).toEqual({
    table: {
      headers: ['sample', 'unit', 'note'],
      rows: [['S1', 'mL', 'a;b, c\nnext line']],
    },
  });
  expect(result.choices[0]).toHaveProperty('error');
});
test('ordinary and quoted single-column CSV imports need no delimiter choice', () => {
  for (const raw of ['sample,note\nS1,"a;b"', '"sample;note"\n"a;b"', 'value\n1\n2'])
    expect(inspectCsv(raw)).toEqual({ table: readTable(raw, 'csv') });
});
test('ambiguous CSV keeps its valid single-column option and validates both interpretations', () => {
  const raw = 'sample;amount\nS1;2';
  expect(inspectCsv(raw)).toEqual({
    choices: [
      { table: readTable(raw, 'csv') },
      { table: { headers: ['sample', 'amount'], rows: [['S1', '2']] } },
    ],
  });
  expect(inspectCsv('sample;sample\na;b')).toMatchObject({
    choices: [{ table: { headers: ['sample;sample'] } }, { error: 'headers' }],
  });
  expect(() => inspectCsv('x'.repeat(maxBytes + 1))).toThrow('limit');
});

test('column conflicts preserve source positions across groups and use the mapping validation rule', () => {
  const names = [' id ', 'ID', 'mass', 'id', 'mass ', 'id'];
  expect([...duplicateColumns(names)]).toEqual([
    ['id', [0, 3, 5]],
    ['mass', [2, 4]],
  ]);
  expect(() => mapFields({ headers: ['a', 'b'], rows: [] }, [' id', 'id '])).toThrow('headers');
  expect(duplicateColumns(['id', 'ID']).size).toBe(0);
});
