import type { Table } from '../io/table';
import { t, type Lang } from '../site';
import {
  type DoseReader,
  massLedger,
  milligrams,
  recoveryFields,
  reuseFields,
  type StockReview,
} from './catalyst';
import { meterNote, type ReviewKind } from './device-coverage';
import { pauseMinutes } from './run-basis';
import { numericCell } from './table-quantities';
import type { Mapping, ReuseFormat } from './table-input';

export type Charge = {
  id: string;
  fresh?: number;
  dose?: number;
  reused?: number;
  from: string;
  tracked: boolean;
  allocation?: {
    source: string;
    recovered: number;
    assigned?: string;
    disposed?: number;
    reserved?: number;
    left?: string;
  };
  warnings: string[];
  treatmentNotes?: string[];
  possibleNetNote?: string;
  // Original finding → selected run’s downstream explanation.
  upstream?: Map<string, string>;
  uncertainOrder?: boolean;
};

type Recovery = { mg?: number; destination?: string };

// A calendar day has no time zone. Keep it separate from absolute instants.
// Do not let Date.parse fill in the browser's zone or normalize an invalid day.
function recordTime(raw: string, precise: boolean) {
  const date = raw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const day = new Date(date);
  if (!Number.isFinite(day.valueOf()) || !day.toISOString().startsWith(date)) return;
  if (date === raw) return { raw, kind: 'day' as const, value: day.valueOf() / 86400000 };
  if (!precise) return;
  const match =
    /^[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/.exec(
      raw.slice(10),
    );
  if (!match) return;
  if (!match[1] || match[1] === '-00:00') return 'missingZone';
  const value = Date.parse(raw.replace(' ', 'T'));
  if (Number.isFinite(value)) return { raw, kind: 'instant' as const, value };
}

// One explicit source per recipient. A later row may describe an earlier run.
// Never infer links from row order or subtract scenario demand from physical stock.
export function reviewReuse(
  table: Table,
  m: Mapping,
  lang: Lang,
  stock: Map<number, StockReview>,
  row: number,
  doseAt: DoseReader,
  recovery: (i: number) => Recovery,
  dateAt: ((i: number) => string) | undefined,
  format: ReuseFormat,
) {
  const tracked = reuseFields.some((k) => m[k].column);
  const destinations = recoveryFields.filter((k) => m[k].column);
  const current = format === 'current' || format === 'beforeDuration';
  const precise = current || format === 'offsetReuse';
  const paired = current && !!m.dosed_at.column && !!m.recovery_completed_at.column;
  const windowMapped =
    format === 'current' && (!!m.treatment_start_at.column || !!m.treatment_end_at.column);
  if (!tracked && !paired && !windowMapped && !destinations.length && !m.fresh_catalyst_g.column)
    return;
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const column = (key: keyof Mapping) => table.headers.indexOf(m[key].column);
  const run = column('run'),
    batch = column('prep_batch_id'),
    source = column('reused_from_run');
  const text = (i: number, col: number) => String(table.rows[i][col] ?? '').trim();
  const ids = new Map<string, number | null>();
  const safe = (s: string) => s.replace(/\s+/g, ' ').replaceAll(' · ', ' / ');
  const chargeAt = (i: number) => {
    const id = text(i, run);
    if (tracked && id) ids.set(id, ids.has(id) ? null : i);
    const entry: StockReview = stock.get(i) ?? { notes: [] };
    stock.set(i, entry);
    const charge: Charge = {
      id: safe(id || '#' + (i + 1)),
      from: safe(text(i, source)),
      tracked,
      dose: entry.unresolvedDose ? undefined : doseAt(i).mg,
      warnings: [],
    };
    entry.charge = charge;
    for (const [field, key] of [
      ['fresh_catalyst_g', 'fresh'],
      ['reused_dry_mg', 'reused'],
    ] as const) {
      try {
        charge[key] = milligrams(table, i, m[field]);
      } catch {
        /* Invalid readings cannot establish an available amount. */
      }
    }
    return charge;
  };
  // A fresh-only preview has no links. A tracked run can draw from any source row.
  if (!tracked && !paired && !windowMapped && !destinations.length) {
    for (const i of row < 0 ? table.rows.keys() : [row]) chargeAt(i);
    return;
  }
  const rows = table.rows.map((_, i) => chargeAt(i));
  const flag = (i: number, kind: ReviewKind, detail: string, window = false) => {
    const note = meterNote(kind, detail, lang);
    if (window || kind === 'treatmentWindow' || kind === 'durationGap') {
      rows[i].treatmentNotes ??= [];
      rows[i].treatmentNotes.push(note);
    }
    rows[i].warnings.push(note);
    stock.get(i)?.notes.push(note);
    return note;
  };
  const links = new Map<number, number>();
  const outgoing = new Map<number, number[]>();
  type EventKey = 'recovery_completed_at' | 'dosed_at' | 'treatment_start_at' | 'treatment_end_at';
  const times = (key: EventKey) => {
    if ((!tracked && !paired && !windowMapped) || !dateAt) return [];
    const index = column(key);
    return rows.map((_, i) => {
      const raw = index >= 0 ? text(i, index) : key.startsWith('treatment_') ? '' : dateAt(i);
      const time = recordTime(raw, precise);
      return time === 'missingZone' ? { missingZone: true } : { time, missing: !raw };
    });
  };
  const recoveredAt = times('recovery_completed_at');
  const dosedAt =
    m.recovery_completed_at.column === m.dosed_at.column ? recoveredAt : times('dosed_at');
  const reason = (record: (typeof recoveredAt)[number]) => {
    if (record.missing) return tr('missing time', '时间缺失');
    if (record.missingZone) return tr('missing time zone', '缺少时区');
    return tr('invalid date, time or offset', '日期、时间或偏移无效');
  };
  const starts = windowMapped ? times('treatment_start_at') : [];
  const ends = windowMapped ? times('treatment_end_at') : [];
  // Compare only explicitly mapped events. A calendar date is not a clock reading.
  function checkWindow(i: number) {
    const id = rows[i].id;
    const instant = (event: (typeof starts)[number], label: string) => {
      if (event.time?.kind === 'instant') return event.time.value;
      flag(
        i,
        'timePending',
        [id, label, event.time ? tr('time of day missing', '缺少具体时刻') : reason(event)].join(
          ' / ',
        ),
        true,
      );
    };
    const start = instant(starts[i], tr('start', '处理开始'));
    const end = instant(ends[i], tr('end', '处理结束'));
    const dose = m.dosed_at.column ? dosedAt[i].time : undefined;
    const recovery = m.recovery_completed_at.column ? recoveredAt[i].time : undefined;
    const early = (ms: number, label: string) => {
      if (ms <= 0) return;
      const n = Number((ms / 60000).toPrecision(10));
      flag(
        i,
        'treatmentWindow',
        id +
          ' / ' +
          label +
          tr(n + (n === 1 ? ' minute early' : ' minutes early'), '提前 ' + n + ' 分钟'),
      );
    };
    if (start !== undefined && dose?.kind === 'instant')
      early(dose.value - start, tr('start vs dosing: ', '相对投加，处理开始'));
    if (end !== undefined && recovery?.kind === 'instant')
      early(end - recovery.value, tr('recovery vs end: ', '相对处理结束，回收'));
    if (start === undefined || end === undefined) return;
    if (end < start) return early(start - end, tr('end vs start: ', '相对开始，处理结束'));
    const elapsed = (end - start) / 60000;
    if (!m.time_min.column) return;
    let recorded: number;
    try {
      recorded =
        numericCell(table.rows[i][column('time_min')], false) * (m.time_min.unit === 'h' ? 60 : 1);
    } catch {
      return;
    }
    const pause = pauseMinutes(table, m, i);
    const net = m.pause_min.activeByRow?.[i] === 'net';
    if (net && pause !== undefined) recorded += pause;
    if (Math.abs(recorded - elapsed) > 8 * Number.EPSILON * Math.max(recorded, elapsed)) {
      const note = flag(
        i,
        'treatmentWindow',
        id +
          ' / ' +
          tr('elapsed ', '实际 ') +
          elapsed +
          ' min / ' +
          (net ? tr('net + pause ', '净运行加暂停 ') : tr('recorded ', '记录 ')) +
          Number(recorded.toPrecision(10)) +
          ' min',
      );
      if (!net && pause && Math.abs(recorded + pause - elapsed) <= 8 * Number.EPSILON * elapsed)
        rows[i].possibleNetNote = note;
    }
  }
  const checkOrder = (origin: number, child: number, via = '') => {
    // A single experiment date is never evidence for both events in that run.
    const internal = origin === child;
    const first = internal ? dosedAt[origin] : recoveredAt[origin];
    const last = internal ? recoveredAt[child] : dosedAt[child];
    const before = first.time,
      after = last.time;
    if (!before || !after || before.kind !== after.kind || before.value === after.value) {
      if (via) return;
      rows[child].uncertainOrder = true;
      if (!current) return;
      // Each invalid event is reported at its own row and propagated along
      // the existing reuse graph, not repeated at every transfer.
      if (!internal && paired && (!before || !after)) return;
      const label = internal ? rows[child].id : rows[origin].id + ' → ' + rows[child].id;
      const dose = tr('dosing', '投加'),
        recovery = tr('recovery', '回收');
      const detail =
        [
          !before && (internal ? dose : recovery) + ' / ' + reason(first),
          !after && (internal ? recovery : dose) + ' / ' + reason(last),
        ]
          .filter(Boolean)
          .join(' / ') ||
        (before?.kind !== after?.kind
          ? tr('date and timestamp cannot establish order', '日期与时刻精度不同，不足以判断先后')
          : tr('equal times cannot establish order', '记录时间相同，不足以判断先后'));
      flag(child, 'timePending', label + ' / ' + detail);
      return;
    }
    const gap = before.value - after.value;
    if (gap < 0) {
      // Only compare unambiguous instants. This is a boundary check,
      // never a replacement for the recorded duration or either timestamp.
      if (!internal || format !== 'current' || before.kind !== 'instant') return;
      const minutes = -gap / 60000;
      let duration: number;
      try {
        duration =
          numericCell(table.rows[origin][column('time_min')], false) *
          (m.time_min.unit === 'h' ? 60 : 1);
      } catch {
        return;
      }
      if (m.pause_min.activeByRow?.[origin] === 'net') {
        const pause = pauseMinutes(table, m, origin);
        if (pause === undefined) return;
        duration += pause;
      }
      const short = duration - minutes;
      if (!Number.isFinite(short) || short <= Number.EPSILON * 8 * duration) return;
      const fmt = (n: number) => Number(n.toPrecision(10));
      flag(
        origin,
        'durationGap',
        rows[origin].id +
          ' / ' +
          tr('treatment ', '处理 ') +
          fmt(duration) +
          ' min / ' +
          tr('window ', '窗口 ') +
          fmt(minutes) +
          ' min / ' +
          tr(fmt(short) + ' min short', '缺口 ' + fmt(short) + ' 分钟'),
      );
      return;
    }
    const start = rows[origin].id + ' (' + before.raw + ')';
    const end = rows[child].id + ' (' + after.raw + ')';
    const delta =
      before.kind === 'day'
        ? gap + tr(gap === 1 ? ' day early' : ' days early', ' 天')
        : gap % 60000 === 0
          ? tr(
              gap / 60000 + (gap === 60000 ? ' minute early' : ' minutes early'),
              '提前 ' + gap / 60000 + ' 分钟',
            )
          : tr(
              gap / 1000 + (gap === 1000 ? ' second early' : ' seconds early'),
              '提前 ' + gap / 1000 + ' 秒',
            );
    if (internal) {
      flag(
        child,
        'recoveryOrder',
        rows[child].id +
          ' / ' +
          tr('dosed ', '投加 ') +
          before.raw +
          ' / ' +
          tr('recovered ', '回收 ') +
          after.raw +
          ' / ' +
          delta,
      );
    } else flag(child, 'reuseOrder', start + ' → ' + via + end + ' / ' + delta);
  };
  for (const [i, charge] of rows.entries()) {
    if (windowMapped) checkWindow(i);
    if (paired) checkOrder(i, i);
    if (!tracked) continue;
    const { id, dose, reused, fresh } = charge;
    if (reused == null || fresh == null || dose == null) {
      const pending = [
        fresh == null && tr('fresh withdrawal', '实际新领量'),
        reused == null && tr('reused mass', '复用干质量'),
        dose == null && tr('dose', '投加量'),
      ].filter(Boolean);
      flag(i, 'reusePending', id + ' / ' + pending.join(', ') + ' ?');
    } else {
      try {
        const { available, used, mg } = massLedger([fresh, reused], [dose]);
        if (available !== used)
          flag(
            i,
            'reuseBalance',
            id +
              ' / ' +
              fresh +
              ' mg + ' +
              reused +
              ' mg = ' +
              mg(available) +
              ' ≠ ' +
              mg(used) +
              ' / Δ ' +
              mg(used > available ? used - available : available - used),
          );
      } catch {
        flag(i, 'reusePending', id + ' / mg');
      }
    }
    if (reused === 0 || (!charge.from && reused == null)) continue;
    const parent = ids.get(text(i, source));
    if (
      parent == null ||
      ids.get(text(i, run)) !== i ||
      (batch >= 0 && (!text(i, batch) || text(i, batch) !== text(parent, batch)))
    ) {
      flag(i, 'reuseSource', (charge.from || '?') + ' → ' + id);
      continue;
    }
    if (dateAt && parent !== i) checkOrder(parent, i);
    links.set(i, parent);
    const consumers = outgoing.get(parent) ?? [];
    consumers.push(i);
    outgoing.set(parent, consumers);
  }
  // Walk each chain once without recursion, even on an unsorted 10,000-row sheet.
  const cyclic = new Set<number>();
  const visited = new Set<number>();
  for (const start of links.keys()) {
    if (visited.has(start)) continue;
    const path = new Set<number>();
    let at: number | undefined = start;
    while (at !== undefined && !visited.has(at)) {
      path.add(at);
      visited.add(at);
      at = links.get(at);
    }
    if (at === undefined || !path.has(at)) continue;
    let inCycle = false;
    for (const i of path) {
      if (i === at) inCycle = true;
      if (inCycle) {
        cyclic.add(i);
        flag(i, 'reuseCycle', rows[i].from + ' → ' + rows[i].id);
      }
    }
  }
  // Carry the nearest dated source through undated intermediates. Each
  // positive transfer is visited once, independently of CSV order. A gap
  // in the mass evidence or a cycle cannot establish an indirect transfer.
  // A timestamp in the middle must not hide an older calendar-day comparison
  // (or vice versa). Carry only the nearest comparable source of each kind.
  for (const kind of ['day', 'instant'] as const) {
    if (format !== 'calendarReuse' && !precise) break;
    if (
      !links.size ||
      !dosedAt.some((t) => t.time?.kind === kind) ||
      recoveredAt.every((t) => t.time?.kind === kind)
    )
      continue;
    const pending: number[] = [];
    const anchor: (number | undefined)[] = [];
    for (const [i, charge] of rows.entries()) {
      const parent = links.get(i);
      if (parent == null || !charge.reused || cyclic.has(parent)) pending.push(i);
    }
    for (const parent of pending) {
      const origin = recoveredAt[parent].time?.kind === kind ? parent : anchor[parent];
      for (const child of outgoing.get(parent) ?? []) {
        if (!rows[child].reused || cyclic.has(child) || cyclic.has(parent)) continue;
        pending.push(child);
        anchor[child] = origin;
        if (origin == null || origin === parent || dosedAt[child].time?.kind !== kind) continue;
        const via = (links.get(parent) === origin ? '' : '… → ') + rows[parent].id;
        checkOrder(origin, child, via + ' → ');
      }
    }
  }

  // Include terminal runs too. Never add a second disposal inferred from
  // the route label, or treat an unmapped destination as a measured zero.
  const sources = destinations.length ? rows.keys() : outgoing.keys();
  for (const parent of sources) {
    const consumers = outgoing.get(parent) ?? [];
    const affected = [parent, ...consumers];
    const label = !consumers.length
      ? rows[parent].id
      : rows[parent].id +
        ' → ' +
        consumers
          .slice(0, 5)
          .map((i) => rows[i].id)
          .join(', ') +
        (consumers.length > 5 ? ' …' : '');
    const warn = (kind: ReviewKind, detail: string) => {
      for (const i of affected) flag(i, kind, detail);
    };
    const { mg: recovered, destination } = recovery(parent);
    if (consumers.length && destination === 'disposed') warn('reuseDisposed', label);
    else if (consumers.length && destination !== 'retained')
      warn('reusePending', label + ' / ' + tr('destination?', '回收去向待核实'));
    if (recovered == null) {
      warn('reusePending', label + ' / ' + tr('recovered mass?', '回收量待核实'));
      continue;
    }
    const amounts = consumers.map((i) => rows[i].reused);
    const known = amounts.filter((v): v is number => v != null);
    if (known.length !== amounts.length)
      warn('reusePending', label + ' / ' + tr('reused mass?', '复用量待核实'));
    const extra: number[] = [];
    const allocation: NonNullable<Charge['allocation']> = { source: label, recovered };
    const parts: string[] = [];
    for (const key of destinations) {
      const disposal = key === 'disposed_from_recovery_mg';
      const name = disposal ? tr('disposal', '处置') : tr('reserved sample', '留样');
      let value: number | undefined;
      try {
        value = milligrams(table, parent, m[key]);
      } catch {
        // Invalid amounts remain unknown, never deductions or credits.
      }
      if (value == null) {
        warn('reusePending', label + ' / ' + name + ' ?');
        continue;
      }
      allocation[disposal ? 'disposed' : 'reserved'] = value;
      extra.push(value);
      parts.push(name + ' ' + value + ' mg');
    }
    try {
      const { available, used, mg } = massLedger([recovered], [...known, ...extra]);
      const complete = known.length === amounts.length && extra.length === destinations.length;
      const assigned = extra.length ? massLedger([recovered], known) : { mg, used };
      if (known.length === amounts.length) allocation.assigned = assigned.mg(assigned.used);
      if (used > available) {
        const split = extra.some((n) => n > 0);
        const detail = split
          ? [tr('reuse ', '复用 ') + assigned.mg(assigned.used), ...parts].join(' + ') + ' = '
          : '';
        warn(
          split ? 'recoveryOver' : 'reuseOver',
          label +
            ' / ' +
            (complete || !destinations.length ? '' : tr('Known amounts only / ', '仅计已知量 / ')) +
            detail +
            mg(used) +
            ' > ' +
            mg(available) +
            ' / Δ ' +
            mg(used - available),
        );
      }
      // A positive remainder can be legitimate inventory. Only compare a
      // declared disposal with measured draws. Never infer releases or credits.
      if (
        precise &&
        complete &&
        destination === 'disposed' &&
        allocation.disposed != null &&
        available > used
      ) {
        warn(
          'recoveryLeft',
          label + ' / ' + mg(available) + ' − ' + mg(used) + ' = ' + mg(available - used),
        );
      }
      if (complete) allocation.left = mg(available - used);
      if (complete || destinations.length) rows[parent].allocation = allocation;
    } catch {
      warn('reusePending', label + ' / mg');
    }
  }
  if (!dateAt) return; // Exact replay of projects saved before lineage checks.

  // Pass the original finding, never a copy of the accumulated path or a
  // mass adjustment. Start with every direct observation so a shared finding
  // already present on a recipient is forwarded once. Bound work on long,
  // cyclic or heavily flagged chains. All root findings stay in the table.
  const maxDetails = 3;
  const queue = rows.flatMap((charge, index) => charge.warnings.map((root) => ({ index, root })));
  for (const { index, root } of queue) {
    for (const child of outgoing.get(index) ?? []) {
      const charge = rows[child];
      if (cyclic.has(child) || charge.warnings.includes(root)) continue;
      charge.upstream ??= new Map<string, string>();
      const inherited = charge.upstream;
      if (inherited.has(root) || inherited.size > maxDetails) continue;
      const detail =
        inherited.size === maxDetails
          ? tr('More upstream issues. Check the source runs.', '还有其他上游异常，请核对来源实验。')
          : root.replace(' · ', ' / ');
      const note = meterNote(
        'reuseUpstream',
        charge.from + ' → ' + charge.id + ' / ' + detail,
        lang,
      );
      inherited.set(root, note);
      stock.get(child)?.notes.push(note);
      queue.push({ index: child, root });
    }
  }
}
