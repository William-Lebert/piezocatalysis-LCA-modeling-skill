import { object, type Cell } from '../io/files';
import { safeCSV } from '../io/table';

const quantity = (v: unknown): v is number | null =>
  v === null || (typeof v === 'number' && Number.isFinite(v));
export function targetMapping(value: unknown, hash: string) {
  if (!object(value) || !object(value.treatment) || !object(value.mass_check)) return;
  const tx = value.treatment;
  const fu = tx.functional_unit;
  const dry = value.mass_check.dry_yield_g;
  const batches = tx.preparation_batches;
  const runs = tx.treatment_runs;
  if (
    !object(fu) ||
    typeof fu.value !== 'number' ||
    typeof fu.unit !== 'string' ||
    !quantity(batches) ||
    !quantity(runs) ||
    !quantity(dry) ||
    !Array.isArray(tx.flows)
  )
    return;
  const rows = [];
  for (const f of tx.flows) {
    if (
      !object(f) ||
      typeof f.activity_id !== 'string' ||
      typeof f.flow_name !== 'string' ||
      !quantity(f.original_value) ||
      typeof f.original_unit !== 'string' ||
      !quantity(f.amount) ||
      typeof f.unit !== 'string' ||
      typeof f.source !== 'string' ||
      (f.direction !== 'input' && f.direction !== 'output') ||
      (f.stage !== 'preparation' && f.stage !== 'treatment')
    )
      return;
    rows.push({
      key: 'activity:' + f.activity_id,
      name: f.flow_name,
      direction: f.direction,
      basis: f.stage === 'preparation' ? 'per_batch' : 'per_run',
      original: f.original_value,
      originalUnit: f.original_unit,
      factor: f.stage === 'preparation' ? batches : runs,
      amount: f.amount,
      unit: f.unit,
      source: f.source,
    });
  }
  rows.push({
    key: 'internal:dry-catalyst',
    name: 'Dry catalyst (internal)',
    direction: 'input',
    basis: 'per_batch',
    original: dry,
    originalUnit: 'g',
    factor: batches,
    amount: dry === null || batches === null ? null : dry * batches,
    unit: 'g',
    source: 'mass_check.dry_yield_g × treatment.preparation_batches',
  });
  return { rows, hash, target: fu.value, targetUnit: fu.unit };
}
export type TargetMapping = NonNullable<ReturnType<typeof targetMapping>>;
export function mappingCSV(m: TargetMapping) {
  const headers = [
    'exchange_key',
    'flow_name',
    'direction',
    'original_basis',
    'original_amount',
    'original_unit',
    'scale_factor',
    'target_amount',
    'target_unit',
    'functional_unit_amount',
    'functional_unit_unit',
    'source',
    'foreground_sha256',
    'consumer_uuid',
    'exchange_internal_id',
    'provider_uuid',
  ];
  return safeCSV({
    headers,
    rows: m.rows.map((r): Cell[] => [
      r.key,
      r.name,
      r.direction,
      r.basis,
      r.original,
      r.originalUnit,
      r.factor,
      r.amount,
      r.unit,
      m.target,
      m.targetUnit,
      r.source,
      m.hash,
      '',
      '',
      '',
    ]),
  });
}
type ExtraExchange = {
  consumer: string;
  consumer_uuid: string;
  exchange_id: number;
  flow: string;
  direction: 'input' | 'output';
  amount: number | null;
  unit: string;
  providers: string[];
  same_flow: boolean;
};
export type Coverage = { status: 'unchecked' | 'partial' | 'checked'; extras: ExtraExchange[] };
function coverage(value: unknown): Coverage {
  if (value === undefined) return { status: 'unchecked', extras: [] };
  if (
    !object(value) ||
    (value.status !== 'checked' && value.status !== 'partial') ||
    !Array.isArray(value.extras)
  )
    throw Error();
  const ids = new Set<string>();
  for (const x of value.extras) {
    if (
      !object(x) ||
      ![x.consumer, x.consumer_uuid, x.flow, x.unit].every(
        (v) => typeof v === 'string' && v.trim(),
      ) ||
      !Number.isSafeInteger(x.exchange_id) ||
      (x.direction !== 'input' && x.direction !== 'output') ||
      !quantity(x.amount) ||
      (x.amount !== null && x.amount < 0) ||
      typeof x.same_flow !== 'boolean' ||
      !Array.isArray(x.providers) ||
      !x.providers.every((v: unknown) => typeof v === 'string' && v.trim())
    )
      throw Error();
    const id = x.consumer_uuid + '/' + x.exchange_id;
    if (ids.has(id)) throw Error();
    ids.add(id);
  }
  return { status: value.status === 'checked' ? 'checked' : 'partial', extras: value.extras };
}

export function readLinks(v: unknown, m: TargetMapping) {
  if (
    !object(v) ||
    v.schema_version !== 'piezolca.foreground-links/1' ||
    v.foreground_sha256 !== m.hash ||
    typeof v.system_name !== 'string' ||
    typeof v.system_uuid !== 'string' ||
    !Array.isArray(v.exchanges) ||
    v.exchanges.length !== m.rows.length
  )
    throw Error();
  // Old link reports contain no quantitative evidence.
  const ref = v.model_reference;
  if (
    ref !== undefined &&
    (!object(ref) ||
      typeof ref.amount !== 'number' ||
      !Number.isFinite(ref.amount) ||
      ref.amount <= 0 ||
      typeof ref.unit !== 'string' ||
      !ref.unit.trim() ||
      typeof ref.unit_uuid !== 'string' ||
      !ref.unit_uuid ||
      typeof ref.property_uuid !== 'string' ||
      !ref.property_uuid)
  )
    throw Error();
  const reference = ref && {
    amount: ref.amount,
    unit: ref.unit,
    unitId: ref.unit_uuid,
    propertyId: ref.property_uuid,
  };
  const expected = new Map(m.rows.map((r) => [r.key, r]));
  const conflicts: { key: string; target: number; model: number; unit: string }[] = [];
  let checked = 0;
  const rows = new Map<
    string,
    {
      status: string;
      selected: string | null;
      actual: string[];
      waste: boolean;
      model?: number;
      mismatch: boolean;
    }
  >();
  for (const e of v.exchanges) {
    if (
      !object(e) ||
      typeof e.exchange_key !== 'string' ||
      typeof e.status !== 'string' ||
      !['linked', 'not_linked', 'requires_review', 'not_checked'].includes(e.status) ||
      !(typeof e.selected_provider === 'string' || e.selected_provider === null) ||
      typeof e.waste_output !== 'boolean' ||
      !Array.isArray(e.actual_providers) ||
      !e.actual_providers.every((p: unknown) => typeof p === 'string') ||
      (e.status === 'linked' && (!e.selected_provider || e.actual_providers.length !== 1)) ||
      (e.status === 'not_linked' && e.actual_providers.length !== 0)
    )
      throw Error();
    const row = expected.get(e.exchange_key);
    if (!row) throw Error();
    expected.delete(e.exchange_key);
    const model = e.model_amount;
    let mismatch = false;
    if (model !== undefined || e.model_unit !== undefined) {
      if (
        !reference ||
        typeof model !== 'number' ||
        !Number.isFinite(model) ||
        model < 0 ||
        e.model_unit !== row.unit ||
        !['linked', 'not_linked'].includes(e.status)
      )
        throw Error();
      // Use the verified foreground, never the editable mapping's target_amount.
      if (row.amount !== null) {
        checked++;
        mismatch = Math.abs(model - row.amount) > 1e-9 * Math.max(model, Math.abs(row.amount));
        if (mismatch) conflicts.push({ key: row.key, target: row.amount, model, unit: row.unit });
      }
    }
    rows.set(e.exchange_key, {
      model,
      mismatch,
      status: e.status,
      selected: e.selected_provider,
      actual: e.actual_providers,
      waste: e.waste_output,
    });
  }
  return {
    coverage: coverage(v.foreground_coverage),
    system: v.system_name,
    uuid: v.system_uuid,
    rows,
    reference,
    checked,
    conflicts,
  };
}
