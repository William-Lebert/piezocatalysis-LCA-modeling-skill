import { decimalIdentity, retainsPrecision, type Cell } from '../io/files';
import type { Table } from '../io/table';
import { numeric, units, type Unit } from '../science/inventory';
import { preparationField } from './device-coverage';

// Only use explicit unit tokens. A column rename does not rescale any observations.
export function headerUnit(header: string) {
  // Keep the denominator when reading laboratory notation such as mg·L⁻¹ or mg L^-1.
  const token = header.trim().normalize('NFKC');
  const loading = token.match(
    /(?:^|[\s_([·-])([μu]?g|mg)\s*(?:[/_]\s*L|[·⋅*]?\s*L\s*\^?\s*[−-]\s*1)[)\]]?$/i,
  );
  if (loading) return loading[1].toLowerCase().replace(/[uμ]/, 'µ') + '/L';
  const suffix = token.match(/(?:^|[\s_([·-])(mL|L|m3|kg|mg|g|kWh|Wh|MJ|kW|W|min|h)[)\]]?$/);
  if (!suffix) {
    const energy = header.trim().match(/(?:^|[\s_([·-])(kwh|wh)[)\]]?$/i);
    if (energy) return energy[1].length === 3 ? 'kWh' : 'Wh';
  }
  if (!suffix && preparationField(header)) {
    const token = header.trim().toLowerCase();
    return ['kWh', 'Wh', 'MJ'].find((unit) => token.endsWith(unit.toLowerCase()));
  }
  return suffix?.[1];
}

export function columnUnit(table: Table, column: string) {
  return (
    headerUnit(table.originalHeaders?.[table.headers.indexOf(column)] ?? '') ?? headerUnit(column)
  );
}

export function unitConflict(table: Table, { column, unit }: { column: string; unit: string }) {
  if (!column || !unit) return;
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  for (const header of [original, column]) {
    if (!header) continue;
    const hint = headerUnit(header);
    if (hint && hint !== unit) return { header, hint };
  }
}

export function missing(cell: Cell | undefined) {
  return cell == null || (typeof cell === 'string' && !cell.trim());
}

export function numericCell(cell: Cell, positive: boolean) {
  if (typeof cell !== 'number' && typeof cell !== 'string') throw Error('number');
  const text = String(cell).trim();
  const value = numeric(text, positive);
  if (!retainsPrecision(text, value)) throw Error('precision');
  return value;
}

export function decimalParts(value: number): Decimal {
  const [digits, exponent = '0'] = decimalIdentity(String(value)).split('e');
  return { digits: BigInt(digits), power: Number(exponent) };
}

// Align decimal places before subtraction. Rounding each side to a Number first can
// turn a true zero into a positive denominator, or erase a small reported change.
export function decimalQuantity(
  value: number | null,
  unit: string,
  kind: 'volume' | 'concentration' | 'mass' | 'energy',
) {
  const spec = units[unit as Unit];
  if (value === null || spec?.[0] !== kind) throw Error(kind);
  const { digits, power: exponent } = decimalParts(value);
  // Supported units differ from L, mg/L, kWh or g by powers of ten.
  const power = exponent + Math.log10(spec[1]);
  const normalized = Number(digits + 'e' + power);
  if (!Number.isFinite(normalized) || (value !== 0 && normalized === 0)) throw Error('range');
  return { digits, power, normalized };
}

export type Decimal = { digits: bigint; power: number };
export function product(a: Decimal, b: Decimal) {
  const result = { digits: a.digits * b.digits, power: a.power + b.power };
  const value = Number(result.digits + 'e' + result.power);
  if (!Number.isFinite(value) || (result.digits !== 0n && value === 0)) throw Error('range');
  return result;
}

export function differenceOf(start: Decimal, end: Decimal) {
  const power = Math.min(start.power, end.power);
  const delta =
    start.digits * 10n ** BigInt(start.power - power) -
    end.digits * 10n ** BigInt(end.power - power);
  const difference = Number(delta + 'e' + power);
  if (!Number.isFinite(difference) || (delta !== 0n && difference === 0)) throw Error('range');
  return difference;
}

// Shift decimal places once so a typed 185 mg becomes exactly the same JSON number as 0.185 g.
export function massIn(value: number, from: string, to: string) {
  const { digits, power } = decimalQuantity(value, from, 'mass');
  const target = units[to as Unit];
  if (target?.[0] !== 'mass') throw Error('unit');
  const token = digits + 'e' + (power - Math.log10(target[1]));
  const converted = Number(token);
  if (!retainsPrecision(token, converted)) throw Error('precision');
  return converted;
}
