import type { Sheet, SheetData } from 'read-excel-file/browser';

export const directSheet = 'Direct impact contributions';
export type Contribution = { id: string; name: string; amount: number };
export type Series = {
  id: string;
  name: string;
  unit: string;
  total: number;
  rows: Contribution[];
};

export function worksheet(sheets: Sheet[], name: string) {
  const matches = sheets.filter((s) => s.sheet === name);
  if (matches.length !== 1) throw Error('sheets');
  return matches[0].data;
}
export function header(data: SheetData, label: string) {
  const matches = data.filter((row) => row.includes(label));
  if (matches.length !== 1) throw Error('format');
  return matches[0];
}
function title(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw Error('format');
  return value;
}
function number(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('missing');
  return value;
}
function requiredColumn(labels: SheetData[number], label: string, duplicate = 'duplicateColumn') {
  const index = labels.indexOf(label);
  if (index < 0) throw Error('format');
  if (labels.lastIndexOf(label) !== index) throw Error(duplicate);
  return index;
}
export function setupValue(setup: SheetData, label: string) {
  const row = header(setup, label);
  return row[requiredColumn(row, label, 'duplicateSetting') + 1];
}
export function records(data: SheetData, labels = header(data, 'Impact category UUID')) {
  const id = requiredColumn(labels, 'Impact category UUID');
  const category = requiredColumn(labels, 'Impact category');
  const unit = requiredColumn(labels, 'Reference unit');
  return data
    .slice(data.indexOf(labels) + 1)
    .filter((r) => r.some((v) => v !== null))
    .map((r) => ({
      id: title(r[id]),
      name: title(r[category]),
      unit: title(r[unit]),
      cells: r,
    }));
}
export function impactTotals(sheets: Sheet[]) {
  const data = worksheet(sheets, 'Impacts');
  const labels = header(data, 'Impact category UUID');
  const resultColumn = requiredColumn(labels, 'Result');
  return { totals: records(data, labels), resultColumn };
}
export function contributionBook(sheets: Sheet[]) {
  const data = worksheet(sheets, directSheet);
  const setup = worksheet(sheets, 'Calculation setup');
  const field = (key: string) => title(setupValue(setup, key));
  const { totals, resultColumn } = impactTotals(sheets);
  const ids = header(data, 'Process UUID');
  const names = header(data, 'Process');
  const start = ids.indexOf('Process UUID') + 1;
  if (names.indexOf('Process') !== start - 1) throw Error('format');
  // Ignore trailing blank columns, never drop a missing identifier between processes.
  let end = ids.length;
  while (end > start && data.every((row) => row[end - 1] == null)) end--;
  if (end === start || end - start > 80) throw Error('processes');
  const processes = ids
    .slice(start, end)
    .map((v, i) => ({ id: title(v), name: title(names[start + i]) }));
  if (new Set(processes.map((p) => p.id)).size !== processes.length) throw Error('format');
  const categories = records(data);
  if (!categories.length || new Set(categories.map((c) => c.id)).size !== categories.length)
    throw Error('format');
  const series = (id: string): Series => {
    const category = categories.find((c) => c.id === id);
    if (!category) throw Error('format');
    const hits = totals.filter((t) => t.id === id);
    if (hits.length !== 1 || hits[0].unit !== category.unit || hits[0].name !== category.name)
      throw Error('identity');
    const total = number(hits[0].cells[resultColumn]);
    const rows = processes.map((p, i) => ({ ...p, amount: number(category.cells[start + i]) }));
    const sum = rows.reduce((s, r) => s + r.amount, 0);
    const magnitude = rows.reduce((s, r) => s + Math.abs(r.amount), 0);
    if (
      !Number.isFinite(magnitude) ||
      Math.abs(sum - total) > 1e-9 * Math.max(magnitude, Math.abs(total))
    )
      throw Error('total');
    return {
      id,
      name: category.name,
      unit: category.unit,
      total,
      rows: rows.sort((a, b) => b.amount - a.amount),
    };
  };
  return {
    processes,
    impactCount: totals.length,
    system: field('Product system:'),
    method: field('Impact method:'),
    referenceAmount: field('Amount:'),
    sheets: sheets.map((s) => s.sheet),
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    series,
  };
}
