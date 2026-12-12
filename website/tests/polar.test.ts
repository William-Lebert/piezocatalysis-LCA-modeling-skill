import { readFile } from 'node:fs/promises';
import read from 'read-excel-file/browser';
import { expect, it } from 'vitest';
import { contributionBook, directSheet } from '../src/lib/io/contributions';
import { radarData, roseData } from '../src/lib/io/polar';

async function workbook() {
  return read(new Uint8Array(await readFile('public/n17-polar.xlsx')));
}
it('matches process UUIDs across independently ranked categories with different units', async () => {
  const book = contributionBook(await workbook());
  const axes = book.categories.map((c) => c.id);
  const radar = radarData(book, axes, [book.processes[3].id, book.processes[0].id]);
  expect(new Set(radar.axes.map((a) => a.unit)).size).toBe(4);
  const totals = [0.37962, 0.28872, 0.116448, 0.3687];
  for (const [i, t] of totals.entries()) {
    expect(radar.axes[i].total).toBeCloseTo(t, 14);
    expect(radar.profiles[0].values[i].share).toBeCloseTo([0.15, 0.135, 0.075, 0.03][i] / t, 14);
    expect(radar.profiles[1].values[i].share).toBe(0);
  }
  expect(() => radarData(book, axes.slice(0, 2), [book.processes[0].id])).toThrow('axes');
});
it('keeps zero sectors, signed values and source order and scales area linearly', async () => {
  const book = contributionBook(await workbook());
  const series = book.series(book.categories[2].id);
  const rose = roseData(series, book.processes);
  expect(rose.sectors.slice(0, 2).map((s) => s.radius)).toEqual([0, 0]);
  expect(rose.sectors[2].radius ** 2).toBeCloseTo(0.0144 / 0.075, 14);
  expect(rose.sectors[3].radius).toBe(1);
  const zeros = roseData(
    { ...series, total: 0, rows: series.rows.map((r) => ({ ...r, amount: 0 })) },
    book.processes,
  );
  expect(zeros.sectors.every((s) => s.radius === 0)).toBe(true);
});
it('stops undefined radar shares and preserves credits and missing-cell checks', async () => {
  const sheets = await workbook();
  const direct = sheets.find((s) => s.sheet === directSheet)?.data.at(-1);
  const totals = sheets.find((s) => s.sheet === 'Impacts')?.data.at(-1);
  if (!direct || !totals) throw Error();
  const book = contributionBook(sheets);
  const ids = book.categories.map((c) => c.id);
  const plot = () => radarData(book, ids, [book.processes[3].id]);
  direct[5] = -0.1;
  totals[4] = 0.2687;
  expect(() => plot()).toThrow('signed');
  const rose = roseData(book.series(ids[3]), book.processes);
  expect(rose.sectors[0].amount).toBe(-0.1);
  expect(rose.sectors[0].radius ** 2).toBeCloseTo(0.1 / 0.2262, 14);
  direct.fill(0, 5);
  totals[4] = 0;
  expect(() => plot()).toThrow('signed');
  direct[5] = null;
  expect(() => plot()).toThrow('missing');
});
