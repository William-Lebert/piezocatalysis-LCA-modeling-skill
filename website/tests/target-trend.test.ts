import { readFile } from 'node:fs/promises';
import read from 'read-excel-file/browser';
import { expect, it } from 'vitest';
import { scenarioBook, compareScenarios, trendPoints } from '../src/lib/io/target-trend';
async function sheets(name = 'n17-openlca') {
  return read(new Uint8Array(await readFile('public/' + name + '.xlsx')));
}
async function samples() {
  return Promise.all(
    ['n17-180mg', 'n17-openlca', 'n17-45mg'].map(async (file) => ({
      ...scenarioBook(await sheets(file)),
      file,
      hash: file,
    })),
  );
}
it('reads independent native results and orders the targets numerically', async () => {
  const { sorted, categories } = compareScenarios(await samples());
  const points = trendPoints(sorted, categories[0].id, 90);
  expect(points.map((p) => p.target)).toEqual([45, 90, 180]);
  for (const [i, n] of [0.058224, 0.116448, 0.232896].entries())
    expect(points[i].value).toBeCloseTo(n, 14);
});
it('keeps missing categories, blank cells, actual zero and credits distinct', async () => {
  const source = await sheets();
  const row = source.find((s) => s.sheet === 'Impacts')?.data.at(-1);
  if (!row) throw Error('missing fixture');
  for (const value of [0, -0.1, null]) {
    row[4] = value;
    expect(scenarioBook(source).results[0].value).toBe(value);
  }
  row[4] = '0';
  expect(() => scenarioBook(source)).toThrow('format');
  const list = await samples();
  list[1].results = [];
  const { sorted, categories } = compareScenarios(list);
  expect(trendPoints(sorted, categories[0].id, 90)[1].value).toBeNull();
});
it('rejects duplicate targets, incompatible contexts, category conflicts and invalid scales', async () => {
  const books = await samples();
  expect(() => compareScenarios([books[0], books[0]])).toThrow('duplicate');
  for (const changed of [
    { referenceUnit: 'kg' },
    { context: { ...books[0].context, 'Cutoff:': '0.05' } },
  ])
    expect(() => compareScenarios([{ ...books[0], ...changed }, books[1]])).toThrow('context');
  const bad = structuredClone(books);
  bad[1].results[0].unit = 'different';
  expect(() => compareScenarios(bad)).toThrow('identity');
  const renamed = structuredClone(books);
  renamed[1].results[0].id = 'other-uuid';
  expect(() => compareScenarios(renamed)).toThrow('identity');
  for (const n of [0, -1, NaN, Infinity, Number.MAX_VALUE])
    expect(() => trendPoints(compareScenarios(books).sorted, 'id', n)).toThrow('scale');
});
