import { readFile } from 'node:fs/promises';
import read from 'read-excel-file/browser';
import { expect, it } from 'vitest';
import { upstreamBook, breakdown } from '../src/lib/io/upstream';

async function native() {
  return read(new Uint8Array(await readFile('public/n17-upstream.xlsx')));
}
it('keeps path-specific upstream impacts and physical units from the native export', async () => {
  const book = upstreamBook(await native());
  expect(book.unit).toBe('synthetic points');
  const { nodes } = book;
  expect(nodes[0].children).toEqual([1, 2, 6, 7]);
  expect(nodes[2].children).toEqual([3, 4, 5]);
  expect(nodes[1].name).toBe(nodes[3].name);
  expect(nodes[1].result).toBeCloseTo(0.045, 14);
  expect(nodes[3].result).toBeCloseTo(0.03, 14);
  expect(nodes[6].amountUnit).toBe('L');
  expect(nodes[6].amount).toBe(4.5);
  for (const index of [0, 2]) {
    const branch = breakdown(nodes, index);
    expect(branch.complete).toBe(true);
    expect(branch.parts.at(-1)).toEqual({ kind: 'direct', node: index, value: null });
    expect(branch.parts.some((p) => p.kind === 'balance')).toBe(false);
  }
});
it('preserves zero, credits, blanks and undistributed amounts', async () => {
  const { nodes } = upstreamBook(await native());
  nodes[0].direct = 0;
  nodes[1].result = -0.045;
  let branch = breakdown(nodes, 0);
  expect(branch.parts.at(-1)?.value).toBeCloseTo(0.09, 14);
  expect(branch.parts[0].value).toBe(-0.045);
  expect(branch.parts.find((p) => p.kind === 'direct')?.value).toBe(0);
  nodes[0].children = [];
  nodes[0].direct = null;
  branch = breakdown(nodes, 0);
  expect(branch.parts.at(-1)?.value).toBe(nodes[0].result);
  nodes[0].children = [1];
  nodes[1].result = null;
  expect(breakdown(nodes, 0).complete).toBe(false);
});
it('rejects hierarchy, unit and numeric inconsistencies', async () => {
  const sheets = await native();
  for (const [r, c, value, code] of [
    [3, 1, null, 'path'],
    [1, 6, 'Direct contribution [kg]', 'unit'],
    [3, 5, '0', 'number'],
  ] as const) {
    const invalid = structuredClone(sheets);
    invalid[0].data[r][c] = value;
    expect(() => upstreamBook(invalid)).toThrow(code);
  }
});
