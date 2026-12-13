import { expect, it } from 'vitest';
import { plot, processColors, upstreamColors } from '../src/components/plotPalette';

it('gives every supported column a distinct colour, retaining the original six and reserved colours', () => {
  const columns = Array.from({ length: 80 }, (_, i) => ({ id: String(i) }));
  const colors = [...processColors(columns).values()];
  expect(colors.slice(0, 6)).toEqual([
    '#4492aa',
    '#af5981',
    '#bd8027',
    '#356aa5',
    '#8269ac',
    '#208777',
  ]);
  for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  expect(new Set([...colors, plot.negative, plot.balance]).size).toBe(82);
});

it('reserves the parent colour for positive direct contributions in a tree larger than 80 nodes', () => {
  const nodes = Array.from({ length: 83 }, () => ({
    children: [] as number[],
    result: 1,
    direct: 1,
  }));
  nodes[0].children = [1, 2];
  nodes[1].children = Array.from({ length: 79 }, (_, i) => i + 3);
  nodes[2].result = -1;
  nodes[2].children = [82];
  const colors = upstreamColors(nodes);
  expect(new Set([colors[1], ...nodes[1].children.map((i) => colors[i])]).size).toBe(80);
  expect(colors[2]).toBeDefined();
  expect(colors[2]).not.toBe(colors[82]);
  nodes[3].result = 100;
  expect(upstreamColors(nodes)).toEqual(colors);
});
