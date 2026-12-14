export const units = {
  mg: ['mass', 0.001],
  g: ['mass', 1],
  kg: ['mass', 1000],
  mL: ['volume', 0.001],
  L: ['volume', 1],
  m3: ['volume', 1000],
  Wh: ['energy', 0.001],
  kWh: ['energy', 1],
  MJ: ['energy', 1 / 3.6],
  min: ['time', 1 / 60],
  h: ['time', 1],
  'mg/L': ['concentration', 1],
  'µg/L': ['concentration', 0.001],
  'g/L': ['concentration', 1000],
} as const;
export type Unit = keyof typeof units;
export type InputReason =
  | 'required'
  | 'decimal'
  | 'nonnegative'
  | 'positive'
  | 'range'
  | 'basis'
  | 'reverse'
  | 'meter'
  | 'dimension'
  | 'flowUnit';

export class InputError extends Error {
  constructor(
    readonly field: string,
    readonly reason: InputReason,
    code: string = reason,
  ) {
    super(code);
  }
}

export function numeric(text: string, positive = false, field = 'value') {
  const s = text.trim(),
    n = Number(s);
  if (!s) throw new InputError(field, 'required', 'number');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s))
    throw new InputError(field, 'decimal', 'number');
  if (s.startsWith('-'))
    throw new InputError(field, positive ? 'positive' : 'nonnegative', 'number');
  if (!Number.isFinite(n) || (n === 0 && /[1-9]/.test(s.split(/e/i)[0])))
    throw new InputError(field, 'range', 'number');
  if (n === 0 && positive) throw new InputError(field, 'positive', 'number');
  return n;
}
function checked(value: number, nonzero: boolean, field: string) {
  if (!Number.isFinite(value) || (value === 0 && nonzero)) throw new InputError(field, 'range');
  return value;
}
const multiply = (a: number, b: number, field: string) => checked(a * b, a !== 0 && b !== 0, field);
function divide(a: number, b: number, field: string) {
  return checked(a / b, a !== 0, field);
}
export function convert(value: string, from: Unit, to: Unit, field = 'value') {
  if (!Object.hasOwn(units, from)) throw new InputError('from', 'dimension');
  if (!Object.hasOwn(units, to) || units[from][0] !== units[to][0])
    throw new InputError('to', 'dimension');
  return multiply(numeric(value, false, field), units[from][1] / units[to][1], field);
}
export function removedMass(volume: number, difference: number) {
  if (difference < 0) throw new InputError('cout', 'reverse');
  return multiply(difference, volume, 'volume');
}
export function removal(
  volume: string,
  cin: string,
  cout: string,
  energy: string,
  exact: boolean,
  target = '',
) {
  if (!exact) throw new InputError('basis', 'basis');
  const v = numeric(volume, true, 'volume'),
    start = numeric(cin, false, 'cin'),
    end = numeric(cout, false, 'cout');
  const mass = removedMass(v, start - end),
    electric = energy.trim() === '' ? null : numeric(energy, false, 'energy');
  const goal = target.trim() === '' ? null : numeric(target, true, 'goal');
  const runs = goal === null || mass === 0 ? null : divide(goal, mass, 'goal');
  return {
    runs,
    serviceEnergy: electric === null || runs === null ? null : multiply(electric, runs, 'energy'),
    mass,
    percent: start === 0 ? null : multiply(divide(start - end, start, 'cin'), 100, 'cin'),
    intensity:
      electric === null || mass === 0
        ? null
        : divide(electric, divide(mass, 1000, 'volume'), 'energy'),
  };
}
export interface Segment {
  power: string;
  hours: string;
}
export function electricity(segments: Segment[], metered: boolean) {
  if (!metered || !segments.length) throw new InputError('basis', 'meter');
  return segments.reduce((sum, { power, hours }, i) => {
    const powerField = `segment-${i}-power`,
      timeField = `segment-${i}-hours`;
    const kilowatts = multiply(numeric(power, false, powerField), 0.001, powerField);
    const energy = multiply(kilowatts, numeric(hours, false, timeField), timeField);
    return checked(sum + energy, false, timeField);
  }, 0);
}
export interface Flow {
  name: string;
  amount: string;
  unit: Unit;
  linear: boolean;
}
export function scale(dryYield: string, target: string, flows: Flow[]) {
  const factor = divide(
    numeric(target, true, 'target'),
    numeric(dryYield, true, 'yield'),
    'target',
  );
  if (!flows.length) throw Error('flow');
  const rows = flows.map((flow, i) => {
    const field = `flow-${i}`;
    if (!flow.name.trim()) throw new InputError(field + '-name', 'required', 'flow');
    if (
      !Object.hasOwn(units, flow.unit) ||
      !['mass', 'volume', 'energy'].includes(units[flow.unit][0])
    )
      throw new InputError(field + '-unit', 'flowUnit', 'flow');
    const amount = field + '-amount';
    const value = flow.amount.trim() === '' ? null : numeric(flow.amount, false, amount);
    return {
      ...flow,
      value: value === null || !flow.linear ? null : multiply(value, factor, amount),
    };
  });
  return { factor, rows };
}
