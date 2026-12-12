import type { Sheet } from 'read-excel-file/browser';
import { header, records, worksheet } from './contributions';

export function scenarioBook(sheets: Sheet[]) {
  const setup = worksheet(sheets, 'Calculation setup');
  const context = Object.fromEntries(
    [
      'Product system:',
      'Reference process:',
      'Reference process location:',
      'Product:',
      'Impact method:',
      'Normalisation & weighting set:',
      'Allocation method:',
      'Cutoff:',
    ].map((key) => {
      const row = header(setup, key);
      const value = row[row.indexOf(key) + 1];
      if (key === 'Reference process location:' && value == null) return [key, ''];
      if (typeof value !== 'string' || !value.trim()) throw Error('format');
      return [key, value];
    }),
  ) as Record<string, string>;
  const row = header(setup, 'Amount:');
  const amount = String(row[row.indexOf('Amount:') + 1])
    .trim()
    .match(/^([+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s+(.+)$/i);
  if (!amount || !Number.isFinite(Number(amount[1])) || Number(amount[1]) <= 0)
    throw Error('amount');
  const impacts = worksheet(sheets, 'Impacts');
  const index = header(impacts, 'Impact category UUID').indexOf('Result');
  if (index < 0) throw Error('format');
  const results = records(impacts).map(({ id, name, unit, cells }) => {
    const value = cells[index];
    if (value != null && (typeof value !== 'number' || !Number.isFinite(value)))
      throw Error('format');
    return { id, name, unit, value: value ?? null };
  });
  if (new Set(results.map((r) => r.id)).size !== results.length) throw Error('identity');
  return { context, amount: Number(amount[1]), referenceUnit: amount[2], results };
}
export type Scenario = ReturnType<typeof scenarioBook> & { file: string; hash: string };
export function compareScenarios(books: Scenario[]) {
  const sorted = [...books].sort((a, b) => a.amount - b.amount);
  if (sorted.length < 2) throw Error('count');
  const first = sorted[0];
  const categories = new Map<string, { id: string; name: string; unit: string }>();
  const idsByName = new Map<string, string>();
  for (const [i, book] of sorted.entries()) {
    if (
      book.referenceUnit !== first.referenceUnit ||
      Object.keys(first.context).some((k) => book.context[k] !== first.context[k])
    )
      throw Error('context');
    if (i && sorted[i - 1].amount === book.amount) throw Error('duplicate');
    for (const { id, name, unit } of book.results) {
      // A different UUID under the same label must not appear as a missing observation.
      const knownId = idsByName.get(name);
      if (knownId && knownId !== id) throw Error('identity');
      idsByName.set(name, id);
      const old = categories.get(id);
      if (old && (old.name !== name || old.unit !== unit)) throw Error('identity');
      categories.set(id, { id, name, unit });
    }
  }
  if (!categories.size) throw Error('format');
  return { sorted, categories: [...categories.values()] };
}
export function trendPoints(books: Scenario[], category: string, mg: number) {
  if (!Number.isFinite(mg) || mg <= 0) throw Error('scale');
  return books.map(({ amount, file, hash, results }, i) => {
    const target = amount * mg;
    if (!Number.isFinite(target) || target <= 0 || (i && target <= books[i - 1].amount * mg))
      throw Error('scale');
    return {
      target,
      amount,
      file,
      hash,
      value: results.find((r) => r.id === category)?.value ?? null,
    };
  });
}
