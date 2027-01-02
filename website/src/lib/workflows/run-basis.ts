import type { Pair } from '../site';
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

function uniqueColumn(table: Table, names: string[]) {
  const matches = table.headers.filter((name, i) =>
    [name, table.originalHeaders?.[i]].some((h) => h && names.includes(h)),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function basisColumn(table: Table) {
  return uniqueColumn(table, ['power_basis', '功率口径']);
}

export function durationColumns(table: Table) {
  return {
    basis: uniqueColumn(table, ['time_basis', 'duration_basis', '时长口径', '时间口径']),
    elapsed: uniqueColumn(table, ['elapsed_min', '总时长_min', '总时长（分钟）', '总时长(分钟)']),
  };
}

function durationSource(table: Table, column: string, i: number) {
  const raw = String(table.rows[i][table.headers.indexOf(column)] ?? '').trim();
  const key = raw.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (
    ['net', 'net running time', 'net duration', '净运行时长', '净时长', '净运行时间'].includes(key)
  )
    return { raw, net: true };
  if (['elapsed', 'elapsed time', 'total', '总时长', '总时间', '含暂停'].includes(key))
    return { raw, net: false };
  return { raw, net: undefined };
}

// Seed the existing per-row selection only on import. Restoring a saved project
// must never reinterpret its original file or replace an explicit elapsed choice.
export function initialDurations(table: Table) {
  const { basis } = durationColumns(table);
  if (!basis) return;
  const active: Record<number, 'net'> = {};
  table.rows.forEach((_, i) => {
    if (durationSource(table, basis, i).net) active[i] = 'net';
  });
  return active;
}

type DurationIssue = { message: Pair; invalid?: boolean };

// Review the log independently of the energy model, including full-period averages.
export function durationIssue(
  table: Table,
  m: Mapping,
  i: number,
  columns: ReturnType<typeof durationColumns>,
): DurationIssue | undefined {
  if (!m.pause_min.column && !columns.elapsed && !columns.basis) return;
  const net = m.pause_min.activeByRow?.[i] === 'net';
  const pause = pauseMinutes(table, m, i);
  const value = (column: string) => table.rows[i][table.headers.indexOf(column)];
  const fmt = (n: number) => Number(n.toPrecision(10)) + ' min';
  const exceeds = (a: number, b: number) => a - b > 8 * Number.EPSILON * Math.max(a, b);
  const source = columns.basis ? durationSource(table, columns.basis, i) : undefined;
  if (m.pause_min.column && pause === undefined)
    return {
      message: ['Check pause duration. Enter 0 for no pause.', '请核对暂停时长，无暂停请填 0。'],
    };
  const tooLong = (pause: number, limit: number): DurationIssue => ({
    invalid: true,
    message: [
      'Pause ' + fmt(pause) + ' exceeds elapsed time ' + fmt(limit),
      '暂停 ' + fmt(pause) + ' 超过总时长 ' + fmt(limit),
    ],
  });
  let elapsed: number | undefined;
  let invalidElapsed: DurationIssue | undefined;
  if (columns.elapsed && !missing(value(columns.elapsed))) {
    try {
      elapsed = numericCell(value(columns.elapsed), false);
    } catch {
      invalidElapsed = {
        message: ['Check elapsed time in minutes.', '请核对总时长（分钟）。'],
      };
    }
    if (elapsed !== undefined && pause !== undefined && exceeds(pause, elapsed))
      return tooLong(pause, elapsed);
  }
  if (!m.time_min.column) return invalidElapsed;
  let recorded: number;
  try {
    recorded = numericCell(value(m.time_min.column), false) * (m.time_min.unit === 'h' ? 60 : 1);
  } catch {
    return { message: ['Check the recorded duration.', '请核对记录时长。'] };
  }
  const total = net && pause !== undefined ? recorded + pause : recorded;
  if (!Number.isFinite(total) || (pause !== undefined && !Number.isFinite(pause)))
    return {
      invalid: true,
      message: ['Check duration units and range.', '请核对时长单位和范围。'],
    };
  if (pause !== undefined && exceeds(pause, total)) return tooLong(pause, total);
  if (invalidElapsed) return invalidElapsed;
  if (elapsed !== undefined && (exceeds(total, elapsed) || exceeds(elapsed, total)))
    return {
      message: [
        'Elapsed ' + fmt(elapsed) + ' · selected basis gives ' + fmt(total),
        '原表总时长 ' + fmt(elapsed) + ' · 所选口径折算为 ' + fmt(total),
      ],
    };
  if (source?.raw && source.net !== net)
    return {
      message: ['Check duration basis against the source.', '请核对时长口径与原表记录。'],
    };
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
