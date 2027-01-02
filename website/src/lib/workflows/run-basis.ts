import type { Table } from '../io/table';
import type { Mapping } from './table-input';
import { numericCell, missing } from './table-quantities';

export type PowerBasis = 'average' | 'off' | 'standby';
export type RunBasis = {
  basis?: 'off' | 'standby';
  basisColumn?: string;
  byRow?: Record<number, PowerBasis>;
  activeByRow?: Record<number, 'net'>;
};

export function basisColumn(table: Table) {
  const matches = table.headers.filter((name, i) =>
    [name, table.originalHeaders?.[i]].some((h) => h === 'power_basis' || h === '功率口径'),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

// The column describes power, never whether the time field is net of pauses.
export function runBasis(table: Table, m: Mapping, i: number) {
  const pause = m.pause_min;
  const column = pause.basisColumn;
  const raw = column ? String(table.rows[i][table.headers.indexOf(column)] ?? '').trim() : '';
  const key = raw.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const operating = ['operating', 'operating power', '开机功率', '运行功率'].includes(key);
  const average = ['average', 'full period average', '全程平均功率', '全程平均'].includes(key);
  const detected: PowerBasis | undefined = average
    ? 'average'
    : operating && m.standby_W.column
      ? 'standby'
      : undefined;
  const override = pause.byRow?.[i];
  const basis = override ?? detected ?? pause.basis ?? 'average';
  const net = pause.activeByRow?.[i] === 'net';
  return {
    basis,
    net,
    raw,
    detected,
    override,
    conflict: operating ? basis === 'average' : average ? basis !== 'average' : !!raw,
  };
}

export function pauseMinutes(table: Table, m: Mapping, i: number) {
  const pause = m.pause_min;
  if (!pause.column) return;
  try {
    return (
      numericCell(table.rows[i][table.headers.indexOf(pause.column)], false) *
      (pause.unit === 'h' ? 60 : 1)
    );
  } catch {
    return;
  }
}

// An explicit off confirmation may fill an empty standby cell, never mask a positive reading.
export function canConfirmOff(table: Table, m: Mapping, i: number) {
  const column = m.standby_W.column;
  if (!column) return true;
  const cell = table.rows[i][table.headers.indexOf(column)];
  try {
    return missing(cell) || numericCell(cell, false) === 0;
  } catch {
    return false;
  }
}
