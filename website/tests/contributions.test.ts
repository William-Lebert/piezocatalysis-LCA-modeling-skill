import { readFile } from 'node:fs/promises';
import read from 'read-excel-file/browser';
import { describe, expect, it } from 'vitest';
import { contributionBook, directSheet } from '../src/lib/io/contributions';

async function workbook() {
  return read(new Uint8Array(await readFile('public/n17-openlca.xlsx')));
}
describe('native openLCA direct contributions', () => {
  it('matches the category, units and total independently of sheet order', async () => {
    const book = contributionBook((await workbook()).reverse());
    const series = book.series(book.categories[0].id);
    expect(series.rows.map((r) => r.amount)).toEqual([
      0.07500000000000001, 0.018000000000000002, 0.014400000000000001, 0.009048, 0, 0,
    ]);
    expect(series.total).toBeCloseTo(0.116448, 12);
    expect(book.system).toContain('90 mg');
    expect(series.unit).toBe('synthetic points');
  });
  it('refuses a missing direct matrix, blank contributions, unit changes and inconsistent totals', async () => {
    const sheets = await workbook();
    expect(() => contributionBook(sheets.filter((s) => s.sheet !== directSheet))).toThrow('sheets');
    for (const [sheet, col, value, reason] of [
      [directSheet, 5, null, 'missing'],
      ['Impacts', 3, 'kg', 'identity'],
      ['Impacts', 4, 42, 'total'],
    ] as const) {
      const changed = structuredClone(sheets);
      const row = changed.find((s) => s.sheet === sheet)?.data.at(-1);
      if (!row) throw Error();
      row[col] = value;
      const book = contributionBook(changed);
      expect(() => book.series(book.categories[0].id)).toThrow(reason);
    }
  });
  it('keeps signed contributions', async () => {
    const sheets = await workbook();
    const direct = sheets.find((s) => s.sheet === directSheet)?.data.at(-1);
    const impacts = sheets.find((s) => s.sheet === 'Impacts')?.data.at(-1);
    if (!direct || !impacts) throw Error();
    direct[5] = -0.01;
    impacts[4] = 0.106448;
    const book = contributionBook(sheets);
    expect(book.series(book.categories[0].id).rows.at(-1)?.amount).toBe(-0.01);
  });
});
