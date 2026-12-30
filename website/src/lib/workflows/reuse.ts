import type { Table } from '../io/table';
import { t, type Lang } from '../site';
import { type DoseReader, massLedger, milligrams, reuseFields, type StockReview } from './catalyst';
import { meterNote, type ReviewKind } from './device-coverage';
import type { Mapping } from './table-input';

export type Charge = {
  id: string;
  fresh?: number;
  dose?: number;
  reused?: number;
  from: string;
  tracked: boolean;
  allocation?: { source: string; recovered: number; assigned: string; left: string };
  warnings: string[];
  // Original finding → selected run’s downstream explanation.
  upstream?: Map<string, string>;
  uncertainOrder?: boolean;
};

type Recovery = { mg?: number; destination?: string };

// A study period is free text. Compare complete calendar dates only, in UTC
// so that timezone offsets and daylight saving never change the day count.
function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value + 'T00:00:00Z');
  if (Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value))
    return date.valueOf() / 86400000;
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
) {
  const tracked = reuseFields.some((k) => m[k].column);
  if (!tracked && !m.fresh_catalyst_g.column) return;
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
  if (!tracked) {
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
  for (const [i, charge] of rows.entries()) {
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
    if (dateAt && parent !== i) {
      const start = dateAt(parent);
      const end = dateAt(i);
      const before = day(start);
      const after = day(end);
      if (before == null || after == null || before === after) charge.uncertainOrder = true;
      else if (after < before) {
        const days = before - after;
        flag(
          i,
          'reuseOrder',
          `${charge.from} (${start}) → ${id} (${end}) / ${days}` +
            tr(days === 1 ? ' day early' : ' days early', ' 天'),
        );
      }
    }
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
  for (const [parent, consumers] of outgoing) {
    const affected = [parent, ...consumers];
    const label =
      rows[parent].id +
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
    if (destination === 'disposed') warn('reuseDisposed', label);
    else if (destination !== 'retained')
      warn('reusePending', label + ' / ' + tr('destination?', '回收去向待核实'));
    if (recovered == null) {
      warn('reusePending', label + ' / ' + tr('recovered mass?', '回收量待核实'));
      continue;
    }
    const amounts = consumers.map((i) => rows[i].reused);
    const known = amounts.filter((v): v is number => v != null);
    if (known.length !== amounts.length)
      warn('reusePending', label + ' / ' + tr('reused mass?', '复用量待核实'));
    try {
      const { available, used, mg } = massLedger([recovered], known);
      if (used > available)
        warn(
          'reuseOver',
          label + ' / ' + mg(used) + ' > ' + mg(available) + ' / Δ ' + mg(used - available),
        );
      if (known.length === amounts.length) {
        const allocation = {
          source: label,
          recovered,
          assigned: mg(used),
          left: mg(available - used),
        };
        rows[parent].allocation = allocation;
      }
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
