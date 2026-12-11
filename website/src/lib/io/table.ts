import Papa from 'papaparse';
import { object, readJson, safeKey, maxRows, maxBytes, type Cell } from './files';
export interface Table {
  originalHeaders?: string[];
  headers: string[];
  rows: Cell[][];
}
export function duplicateColumns(names: string[]): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  names.forEach((name, index) => {
    const key = name.trim();
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  for (const [name, group] of groups) {
    if (!name || group.length < 2) groups.delete(name);
  }
  return groups;
}
function validHeaders(columns: unknown[]): asserts columns is string[] {
  if (
    !columns.length ||
    columns.length > 128 ||
    !columns.every((h): h is string => typeof h === 'string' && safeKey(h)) ||
    duplicateColumns(columns).size > 0
  )
    throw Error('headers');
}
export function readTable(raw: string, format: 'csv' | 'json', delimiter: ',' | ';' = ','): Table {
  if (new TextEncoder().encode(raw).length > maxBytes) throw Error('limit');
  const text = raw.replace(/^\uFEFF/, '');
  let headers: unknown[], rows: Cell[][];
  let originalHeaders: string[] | undefined;
  if (format === 'csv') {
    const result = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: false });
    if (result.errors.length) throw Error('csv ' + ((result.errors[0].row ?? 0) + 1));
    const lines = result.data;
    if (/[\r\n]$/.test(text) && lines.at(-1)?.length === 1 && lines.at(-1)?.[0] === '') lines.pop();
    headers = lines.shift() ?? [];
    rows = lines;
  } else {
    const v = readJson(text);
    if (
      !object(v) ||
      v.schemaVersion !== 'piezolca.web-table/1' ||
      !Array.isArray(v.headers) ||
      !Array.isArray(v.rows)
    )
      throw Error('schema');
    headers = v.headers;
    rows = v.rows;
    if ('originalHeaders' in v) {
      if (!Array.isArray(v.originalHeaders) || v.originalHeaders.length !== headers.length)
        throw Error('headers');
      validHeaders(v.originalHeaders);
      originalHeaders = v.originalHeaders;
    }
    if (
      Object.keys(v).some(
        (k) => !['schemaVersion', 'headers', 'originalHeaders', 'rows'].includes(k),
      )
    )
      throw Error('schema');
  }
  validHeaders(headers);
  if (!rows.length || rows.length > maxRows) throw Error('limit');
  rows.forEach((r, i) => {
    if (!Array.isArray(r) || r.length !== headers.length) throw Error('width ' + (i + 2));
    r.forEach((v, j) => {
      if (!(v === null || ['boolean', 'number', 'string'].includes(typeof v)))
        throw Error('cell ' + (i + 2) + ' ' + (j + 1));
    });
  });
  return originalHeaders ? { originalHeaders, headers, rows } : { headers, rows };
}
export type CsvPreview = { table: Table } | { error: string };
export function inspectCsv(raw: string): { table: Table } | { choices: [CsvPreview, CsvPreview] } {
  if (new TextEncoder().encode(raw).length > maxBytes) throw Error('limit');
  // Inspect the first logical record, respecting quotes and embedded newlines.
  const header = Papa.parse<string[]>(raw, { delimiter: ';', preview: 1 }).data[0];
  if (!header || header.length < 2) return { table: readTable(raw, 'csv') };
  function preview(delimiter: ',' | ';'): CsvPreview {
    try {
      return { table: readTable(raw, 'csv', delimiter) };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return { error: error.message };
    }
  }
  const comma = preview(',');
  const semicolon = preview(';');
  if ('error' in semicolon) {
    if ('error' in comma) throw Error(comma.error);
    if (comma.table.headers.length > 1) return comma;
  }
  return { choices: [comma, semicolon] };
}
export function mapFields(table: Table, names: string[]): Table {
  validHeaders(names);
  if (names.length !== table.headers.length) throw Error('headers');
  return { headers: [...names], rows: table.rows };
}
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
function csvCell(v: Cell): string {
  if (v === null) return '';
  if (typeof v !== 'string') return String(v);
  if (decimal.test(v) && Number.isFinite(Number(v))) return v;
  return (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(v) ? "'" : '') + v;
}
export function safeCSV(table: Table) {
  return (
    '\uFEFF' +
    Papa.unparse(
      [table.headers, ...table.rows].map((row) => row.map(csvCell)),
      { newline: '\r\n', quotes: true },
    ) +
    '\r\n'
  );
}
