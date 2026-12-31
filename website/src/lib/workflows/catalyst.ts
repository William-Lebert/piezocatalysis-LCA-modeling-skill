import type { Table } from '../io/table';
import { retainsPrecision } from '../io/files';
import { units, type Unit } from '../science/inventory';
import { t, type Lang, type Pair } from '../site';
import { meterNote } from './device-coverage';
import type { Charge } from './reuse';
import type { Mapping } from './table-input';
import {
  type Decimal,
  decimalQuantity,
  differenceOf,
  headerUnit,
  massIn,
  missing,
  numericCell,
  product,
} from './table-quantities';

// Only infer a role from a single, explicitly named column. A pollutant
// concentration or recovered mass must never become the initial charge.
const roles = {
  catalyst_loading_mg_L:
    /^(?:catalyst(?:[ _-](?:dose|loading|concentration))?|催化剂(?:投加浓度|投加量|浓度))(?=[\s_([·-]+(?:[μµu]?g|mg)(?:\s|[·⋅*/_L]))/i,
  dose_volume_L:
    /^(?:(?:catalyst[\s_-]+)?dos(?:e|ing)[\s_-]+volume|v[\s_-]*dose|(?:催化剂)?(?:投加时)?配液体积)(?=$|[\s_([·-]+(?:mL|L|m3)[)\]]?$)/i,
  fresh_catalyst_g:
    /^(?:fresh_catalyst|catalyst_withdrawal|实际新领量|新领量)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
  reused_dry_mg:
    /^(?:reused[ _-]dry(?:[ _-]mass)?|复用干质量|复用催化剂干质量)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
  reused_from_run: /^(?:reused[ _-]from[ _-]run|复用来源实验(?:编号)?|复用来源)$/i,
  disposed_from_recovery_mg:
    /^(?:disposed[ _-]from[ _-]recovery|回收后处置量|回收料处置量)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
  reserved_from_recovery_mg:
    /^(?:(?:reserved|archived|sampled)[ _-]from[ _-]recovery|回收后留样量|回收料留样量)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
  batch_opening_g: /^(?:batch_opening|期初库存)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
  batch_makeup_g: /^(?:batch_makeup|外来补料)(?=[\s_([·-]+(?:mg|g|kg)[)\]]?$)/i,
};
export const reuseFields = ['reused_from_run', 'reused_dry_mg'] as const;
export const recoveryFields = ['disposed_from_recovery_mg', 'reserved_from_recovery_mg'] as const;
export const allocationFields = [...reuseFields, ...recoveryFields] as const;
export const stockFields = ['fresh_catalyst_g', 'batch_opening_g', 'batch_makeup_g'] as const;
export const catalystFields = Object.keys(roles) as (keyof typeof roles)[];
export function catalystColumn(table: Table, key: keyof Mapping) {
  if (!Object.hasOwn(roles, key)) return;
  const pattern = roles[key as keyof typeof roles];
  if (key === 'reused_from_run') {
    const matches = table.headers.filter((column, i) =>
      [column, table.originalHeaders?.[i]].some((name) => name && pattern.test(name.trim())),
    );
    return { column: matches.length === 1 ? matches[0] : '', unit: '' };
  }
  const dimension =
    key === 'catalyst_loading_mg_L' ? 'concentration' : key === 'dose_volume_L' ? 'volume' : 'mass';
  const fallback = {
    column: '',
    unit:
      dimension === 'concentration'
        ? 'mg/L'
        : dimension === 'volume'
          ? 'L'
          : key === 'reused_dry_mg' || recoveryFields.some((k) => k === key)
            ? 'mg'
            : 'g',
  };
  let result: typeof fallback | undefined;
  for (const [i, column] of table.headers.entries()) {
    for (const name of [column, table.originalHeaders?.[i]]) {
      if (!name || !pattern.test(name.trim().normalize('NFKC'))) continue;
      const unit = headerUnit(name);
      if (!unit || units[unit as Unit]?.[0] !== dimension) continue;
      if (result) return fallback;
      result = { column, unit };
      break;
    }
  }
  return result ?? fallback;
}

// A renamed header is not a unit conversion. Check both names and do
// not let the ordinary same-dimension override turn a loading into a mass.
export function unsafeDoseUnit(table: Table, mapping: Mapping, key: keyof Mapping) {
  if (key === 'reused_from_run') return false;
  const strict =
    catalystFields.some((k) => key === k) ||
    (key === 'volume_L' && mapping.catalyst_loading_mg_L.column && !mapping.dose_volume_L.column);
  if (!strict && key !== 'catalyst_g' && key !== 'catalyst_recovered_mg' && key !== 'yield_g')
    return false;
  const { column, unit } = mapping[key];
  if (!column) return false;
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  return [original, column].some((name) => {
    const hint = name && headerUnit(name);
    return (
      !!hint && hint !== unit && (strict || units[hint as Unit]?.[0] !== units[unit as Unit]?.[0])
    );
  });
}
export function hasDosingColumn(table: Table) {
  return table.headers.some((h, i) =>
    [h, table.originalHeaders?.[i]].some(
      (name) => name && roles.dose_volume_L.test(name.trim().normalize('NFKC')),
    ),
  );
}
function value(table: Table, i: number, field: Mapping[keyof Mapping]) {
  return table.rows[i]?.[table.headers.indexOf(field.column)];
}
export type DoseSource = 'mass' | 'loading';
export function catalystMode(table: Table, m: Mapping, i: number): DoseSource {
  const loading = m.catalyst_loading_mg_L;
  if (!loading.column) return 'mass';
  if (!m.catalyst_g.column) return 'loading';
  // An empty overrides map enables per-run matching. Older saved mappings
  // without one must reproduce the original column-wide choice and digest.
  if (loading.byRow) {
    const weighed = !missing(value(table, i, m.catalyst_g));
    const concentration = !missing(value(table, i, loading));
    if (weighed !== concentration) return weighed ? 'mass' : 'loading';
    if (loading.byRow[i]) return loading.byRow[i];
  }
  return loading.basis ?? 'mass';
}
export function milligrams(
  table: Table,
  i: number,
  field: Mapping[keyof Mapping],
  positive = false,
) {
  const raw = value(table, i, field);
  return raw == null || missing(raw)
    ? undefined
    : massIn(numericCell(raw, positive), field.unit, 'mg');
}
type Dose = {
  mg?: number;
  weighed?: number;
  calculated?: number;
  equation?: string;
  detail?: string;
  difference?: { doseL: number; influentL: number; deltaL: number; atInfluent?: number };
  error?: Pair;
};
function dryMass(concentration: Decimal, litres: Decimal) {
  const amount = product(concentration, litres);
  const token = amount.digits + 'e' + amount.power;
  const calculated = Number(token);
  if (!retainsPrecision(token, calculated)) throw Error('precision');
  return calculated;
}
export function catalystDose(table: Table, mapping: Mapping, i: number): Dose {
  const loading = mapping.catalyst_loading_mg_L;
  const volume = mapping.dose_volume_L.column ? mapping.dose_volume_L : mapping.volume_L;
  const original = (field: Mapping[keyof Mapping]) =>
    table.originalHeaders?.[table.headers.indexOf(field.column)] ?? field.column;
  try {
    const weighed = milligrams(table, i, mapping.catalyst_g, true);
    if (!loading.column) return { mg: weighed, weighed };
    const raw = value(table, i, loading);
    const byLoading = catalystMode(table, mapping, i) === 'loading';
    if (raw == null || missing(raw))
      return { mg: byLoading ? undefined : weighed, weighed, detail: original(loading) + ' = —' };
    const v = value(table, i, volume);
    if (v == null || missing(v))
      return { error: ['Enter the actual dosing volume.', '请补充实际配液体积。'] };
    const concentration = decimalQuantity(numericCell(raw, true), loading.unit, 'concentration');
    const litres = decimalQuantity(numericCell(v, true), volume.unit, 'volume');
    const calculated = dryMass(concentration, litres);
    const equation =
      concentration.normalized + ' mg/L × ' + litres.normalized + ' L = ' + calculated + ' mg';
    const detail =
      original(loading) +
      ' = ' +
      String(raw) +
      ' ' +
      loading.unit +
      ' · ' +
      original(volume) +
      ' = ' +
      String(v) +
      ' ' +
      volume.unit +
      ' · ' +
      equation;
    const dose: Dose = {
      mg: byLoading ? calculated : weighed,
      weighed,
      calculated,
      equation,
      detail,
    };
    // Compare in litres. The counterfactual is for review only and cannot
    // change a valid dose, the water balance or the exported evidence.
    if (volume.column !== mapping.volume_L.column) {
      try {
        const inlet = decimalQuantity(
          numericCell(value(table, i, mapping.volume_L), true),
          mapping.volume_L.unit,
          'volume',
        );
        const deltaL = Math.abs(differenceOf(inlet, litres));
        if (deltaL) {
          dose.difference = { doseL: litres.normalized, influentL: inlet.normalized, deltaL };
          dose.difference.atInfluent = dryMass(concentration, inlet);
        }
      } catch {
        // Water preflight checks the inlet. If only the alternative product
        // exceeds supported precision, still display the volume difference.
      }
    }
    return dose;
  } catch {
    return {
      error: [
        'Check the dry dose, loading, dosing volume and numerical precision.',
        '请核对干投加量、投加浓度、配液体积及数值精度。',
      ],
    };
  }
}

export type DoseReader = (index: number) => Dose;

// One review owns these readings. Edits to cells, units or source choices start a new review.
export function doseReader(table: Table, m: Mapping, row = -1): DoseReader {
  const all = row < 0 || m.prep_batch_id.column || reuseFields.some((key) => m[key].column);
  const readings: Dose[] = [];
  return (i: number) => {
    // Check other rows for source conflicts without retaining their provenance strings.
    if (!all && i !== row) return catalystDose(table, m, i);
    readings[i] ??= catalystDose(table, m, i);
    return readings[i];
  };
}

export type StockReview = {
  charge?: Charge;
  notes: string[];
  balance?: string;
  unresolvedDose?: boolean;
  difference?: Dose['difference'];
  missingDose?: boolean;
  evidence?: string;
};
// Check every row, including when a single run is selected for review.
export function hasDoseConflict(stock: ReadonlyMap<number, StockReview>) {
  for (const entry of stock.values()) if (entry.unresolvedDose) return true;
  return false;
}
const show = (n: number) => Number(n.toPrecision(12)) + ' mg';
// Sum the reported decimals at one scale. Never round a balance before comparing it.
export function massLedger(supply: number[], draws: number[]) {
  const all = [...supply, ...draws].map((n) => decimalQuantity(n, 'mg', 'mass'));
  const p = all.reduce((v, x) => Math.min(v, x.power), all[0].power);
  const values = all.map((x) => x.digits * 10n ** BigInt(x.power - p));
  const total = (v: bigint[]) => v.reduce((a, b) => a + b, 0n);
  const mg = (v: bigint) => {
    const n = Number(v + 'e' + (p + 3));
    if (!Number.isFinite(n) || (n === 0 && v !== 0n)) throw Error('range');
    return show(n);
  };
  return {
    available: total(values.slice(0, supply.length)),
    used: total(values.slice(supply.length)),
    mg,
  };
}
const clean = (s: string) => s.replaceAll(' · ', ' / ');
export function unsafeStockUnit(table: Table, m: Mapping) {
  return (['catalyst_g', 'yield_g', 'volume_L', ...catalystFields] as const).find((k) =>
    unsafeDoseUnit(table, m, k),
  );
}
export function checkStock(table: Table, m: Mapping, lang: Lang, doseAt = doseReader(table, m)) {
  const reviews = new Map<number, StockReview>();
  const groups = new Map<string, number[]>();
  const run = (i: number) => String(value(table, i, m.run) ?? '').trim();
  const shown = (i: number) => clean(run(i) || '#' + (i + 1));
  const review = (i: number) => {
    let item = reviews.get(i);
    if (!item) {
      item = { notes: [] };
      reviews.set(i, item);
    }
    return item;
  };
  // Old, digest-verified projects may have treated a concentration as a dry
  // mass. Preserve the archived bytes, but never use them to clear a balance.
  const unsafe = unsafeStockUnit(table, m);
  if (unsafe) {
    const column = m[unsafe].column;
    const original = table.originalHeaders?.[table.headers.indexOf(column)] ?? column;
    for (const i of table.rows.keys())
      review(i).notes.push(meterNote('doseUnit', clean(original) + ' / ' + m[unsafe].unit, lang));
    return reviews;
  }
  const loading = m.catalyst_loading_mg_L;
  if (!m.prep_batch_id.column && !loading.column) return reviews;
  const fresh = m.fresh_catalyst_g;
  for (const i of table.rows.keys()) {
    if (loading.column) {
      const { weighed, calculated, mg, difference, error } = doseAt(i);
      if (difference) review(i).difference = difference;
      if (mg == null && !error) review(i).missingDose = true;
      if (mg != null && weighed != null && calculated != null && weighed !== calculated) {
        const resolved = loading.byRow?.[i] ?? loading.basis;
        if (!resolved) review(i).unresolvedDose = true;
        review(i).notes.push(
          meterNote(
            'dose',
            shown(i) +
              ' / ' +
              show(weighed) +
              ' ≠ ' +
              show(calculated) +
              ' / Δ ' +
              show(Math.abs(weighed - calculated)) +
              ' / ' +
              (resolved ? t(lang, ['used ', '采用 ']) : t(lang, ['preview ', '预览 '])) +
              show(mg),
            lang,
          ),
        );
      }
    }
    const batch = String(value(table, i, m.prep_batch_id) ?? '').trim();
    if (!(fresh.column || m.catalyst_g.column || m.catalyst_loading_mg_L.column)) continue;
    if (!batch) {
      // No silent pooling of unrelated rows with absent batch IDs.
      if (m.prep_batch_id.column && (fresh.column || fresh.basis)) {
        review(i).notes.push(
          meterNote(
            'withdrawalReview',
            shown(i) + ' / ' + t(lang, ['missing batch ID', '批号缺失']),
            lang,
          ),
        );
      }
      continue;
    }
    const rows = groups.get(batch) ?? [];
    rows.push(i);
    groups.set(batch, rows);
  }
  const ledgerColumns = stockFields
    .filter((k) => m[k].column)
    .map(
      (k) =>
        (table.originalHeaders?.[table.headers.indexOf(m[k].column)] ?? m[k].column) +
        ' (' +
        m[k].unit +
        ')',
    );
  // Each batch has one yield, one opening balance and one external supply
  // total. Only actual runs enter the ledger. Never multiply by the service
  // target, divide by a scenario's effective uses or infer reuse from recovery.
  const needsWithdrawals = !fresh.column && reuseFields.some((key) => m[key].column);
  for (const [batch, rows] of groups) {
    const names = rows.slice(0, 6).map(shown).join(', ') + (rows.length > 6 ? ' …' : '');
    const label = clean(batch) + ' / ' + names;
    const warn = (message: string) => {
      for (const i of rows) review(i).notes.push(message);
    };
    const uncertain = () => warn(meterNote('withdrawalReview', label, lang));
    const basis = fresh.column ? 'recorded' : (fresh.basis ?? 'screen');
    if (needsWithdrawals || basis === 'shared' || !m.yield_g.column) {
      uncertain();
      continue;
    }
    const perBatch = (field: Mapping[keyof Mapping], positive = false) => {
      if (!field.column) return 0;
      const totals = new Set(rows.map((i) => milligrams(table, i, field, positive)));
      if (!positive) totals.delete(undefined);
      return totals.size === 1 ? [...totals][0] : undefined;
    };
    try {
      const produced = perBatch(m.yield_g, true);
      const opening = perBatch(m.batch_opening_g),
        makeup = perBatch(m.batch_makeup_g);
      const ids = new Set(rows.map(run));
      if (
        produced == null ||
        opening == null ||
        makeup == null ||
        ids.has('') ||
        ids.size !== rows.length
      ) {
        if (
          produced != null ||
          fresh.column ||
          basis !== 'screen' ||
          rows.some((i) => missing(value(table, i, m.yield_g)))
        )
          uncertain();
        continue;
      }
      const draws = rows.map((i) => (fresh.column ? milligrams(table, i, fresh) : doseAt(i).mg));
      if (!draws.every((n): n is number => n != null)) {
        uncertain();
        continue;
      }
      const { available, used, mg } = massLedger([produced, opening, makeup], draws);
      const detail = label + ' / ' + mg(used) + (used > available ? ' > ' : ' ≤ ') + mg(available);
      const inputs =
        m.batch_opening_g.column || m.batch_makeup_g.column
          ? ' (' + show(produced) + ' + ' + show(opening) + ' + ' + show(makeup) + ')'
          : '';
      const caption =
        detail +
        inputs +
        ' / ' +
        (used > available
          ? t(lang, ['excess ', '超出 ']) + mg(used - available)
          : t(lang, ['remaining ', '结余 ']) + mg(available - used));
      for (const [j, i] of rows.entries()) {
        const entry = review(i);
        entry.balance = caption;
        if (ledgerColumns.length) {
          entry.evidence = [
            ...ledgerColumns,
            (basis === 'screen'
              ? t(lang, ['Estimated withdrawal ', '本行新领试算 '])
              : t(lang, ['Withdrawal ', '本行新领量 '])) + show(draws[j]),
            caption,
          ].join(' · ');
        }
      }
      if (used > available)
        warn(meterNote(basis === 'screen' ? 'withdrawalEstimate' : 'withdrawal', caption, lang));
    } catch {
      uncertain();
    }
  }
  return reviews;
}
