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
  if (!precise || raw.endsWith('-00:00')) return;
  if (
    !/^[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
      raw.slice(10),
    )
  )
    return;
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
  if (!tracked && !destinations.length && !m.fresh_catalyst_g.column) return;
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
  if (!tracked && !destinations.length) {
    for (const i of row < 0 ? table.rows.keys() : [row]) chargeAt(i);
    return;
  }
  const rows = table.rows.map((_, i) => chargeAt(i));
  const flag = (i: number, kind: ReviewKind, detail: string) => {
    const note = meterNote(kind, detail, lang);
    rows[i].warnings.push(note);
    stock.get(i)?.notes.push(note);
  };
  const links = new Map<number, number>();
  const outgoing = new Map<number, number[]>();
  const current = format === 'current';
  const times = (key: 'recovery_completed_at' | 'dosed_at') => {
    if (!tracked || !dateAt) return [];
    const index = column(key);
    return rows.map((_, i) => recordTime(index < 0 ? dateAt(i) : text(i, index), current));
  };
  const recoveredAt = times('recovery_completed_at');
  const dosedAt =
    m.recovery_completed_at.column === m.dosed_at.column ? recoveredAt : times('dosed_at');
  const checkOrder = (origin: number, child: number, via = '') => {
    const before = recoveredAt[origin],
      after = dosedAt[child];
    if (!before || !after || before.kind !== after.kind || before.value === after.value) {
      if (!via) rows[child].uncertainOrder = true;
      return;
    }
    const gap = before.value - after.value;
    if (gap < 0) return;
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
    flag(child, 'reuseOrder', start + ' → ' + via + end + ' / ' + delta);
  };
  for (const [i, charge] of rows.entries()) {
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
    if (format !== 'calendarReuse' && !current) break;
    if (
      !links.size ||
      !dosedAt.some((t) => t?.kind === kind) ||
      recoveredAt.every((t) => t?.kind === kind)
    )
      continue;
    const pending: number[] = [];
    const anchor: (number | undefined)[] = [];
    for (const [i, charge] of rows.entries()) {
      const parent = links.get(i);
      if (parent == null || !charge.reused || cyclic.has(parent)) pending.push(i);
    }
    for (const parent of pending) {
      const origin = recoveredAt[parent]?.kind === kind ? parent : anchor[parent];
      for (const child of outgoing.get(parent) ?? []) {
        if (!rows[child].reused || cyclic.has(child) || cyclic.has(parent)) continue;
        pending.push(child);
        anchor[child] = origin;
        if (origin == null || origin === parent || dosedAt[child]?.kind !== kind) continue;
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
        current &&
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
