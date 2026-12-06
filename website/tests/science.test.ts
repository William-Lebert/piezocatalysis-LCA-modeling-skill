import { test, expect } from 'vitest';
import {
  convert,
  removal,
  electricity,
  scale,
  numeric,
  type Unit,
} from '../src/lib/science/inventory';
import golden from './fixtures/science.json';
function same(actual: number | null, expected: number | null | undefined) {
  if (expected === undefined) throw Error('Incomplete golden');
  if (expected === null || Number.isInteger(expected)) {
    expect(actual).toBe(expected);
    return;
  }
  if (actual === null) throw Error('Unexpected null');
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(8 * Number.EPSILON * Math.abs(expected));
}
test.each(golden.removal)('observation $input · $status', (item) => {
  const [v, a, b, e] = item.input;
  if (item.status === 'BLOCKED') {
    expect(() => removal(v, a, b, e, true)).toThrow('reverse');
    return;
  }
  const r = removal(v, a, b, e, true, String(item.target_mg));
  same(r.runs, item.runs);
  same(r.serviceEnergy, item.runs == null ? null : item.runs * Number(e));
  same(r.mass, item.mass);
  same(r.percent, item.percent);
  same(r.intensity, item.intensity);
});
test.each(golden.conversion)('Python conversion %s → %s', (a, b, expected) =>
  same(convert('1', a as Unit, b as Unit), Number(expected)),
);
test('metered segments; optional electricity stays unknown', () => {
  const s = golden.energy.segments.map(([p, t]) => ({ power: String(p), hours: String(t) }));
  s.forEach((v, i) => {
    same(electricity([v], true), golden.energy.per_segment[i]);
  });
  same(electricity(s, true), 0.2);
  expect(removal('1', '20', '5', '', true).intensity).toBeNull();
  expect(removal('1', '20', '5', '', true, '150').serviceEnergy).toBeNull();
  expect(removal('1', '20', '5', '1', true).runs).toBeNull();
  expect(electricity([{ power: '0', hours: '2' }], true)).toBe(0);
});
test('preparation includes separate flows, missing and nonlinear', () => {
  const f = { name: 'precursor', unit: 'g' as Unit, linear: true, amount: '20' };
  const r = scale('10', '100', [f, { ...f, amount: '' }, { ...f, linear: false }]);
  same(r.factor, golden.production.factor);
  expect(r.rows.map((r) => r.value)).toEqual([golden.production.amount, null, null]);
});
test.each(['', ' ', 'NaN', 'Infinity', '-1', '1e999', '1e-999', '0x1', 'true', '2,0'])(
  'reject invalid input %s',
  (v) => expect(() => numeric(v)).toThrow(),
);
test('scientific exclusions and extreme intermediates', () => {
  for (const run of [
    () => numeric('0', true),
    () => removal('0', '1', '0', '', true),
    () => removal('1', '1', '0', '', false),
    () => removal('1e308', '1e308', '0', '', true),
    () => electricity([], true),
    () => electricity([{ power: '1', hours: '1' }], false),
    () => electricity([{ power: '1e-322', hours: '1' }], true),
    () => convert('1', 'mg', 'mg/L'),
    () => convert('1', 'no' as Unit, 'g'),
    () => scale('0', '1', []),
    () => scale('1', '1', []),
    () => scale('1', '1', [{ name: '', unit: 'L', linear: true, amount: '1' }]),
  ])
    expect(run).toThrow();
});
