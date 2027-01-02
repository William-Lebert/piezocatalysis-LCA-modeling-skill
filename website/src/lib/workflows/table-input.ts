import {
  batchColumn,
  deviceColumns,
  coverageNote,
  meterNote,
  type ReviewKind,
  type ReadingSource,
  preparationColumns,
  preparationField,
  deviceGroups,
  registerFor,
  sourceAt,
  pendingDevices,
  type Register,
} from './device-coverage';
import { jsonText, maxBytes, retainsPrecision, type Cell } from '../io/files';
import type { Table } from '../io/table';
import { convert, electricity, removedMass, scale, units, type Unit } from '../science/inventory';
import { t, type Lang, type Pair } from '../site';
import {
  decimalParts,
  decimalQuantity,
  type Decimal,
  differenceOf,
  headerUnit,
  massIn,
  missing,
  numericCell,
  product,
  unitConflict,
} from './table-quantities';
import {
  catalystColumn,
  catalystDose,
  catalystMode,
  doseReader,
  type DoseReader,
  type DoseSource,
  allocationFields,
  checkStock,
  hasDoseConflict,
  type StockReview,
  unsafeDoseUnit,
  unsafeStockUnit,
} from './catalyst';
import {
  basisColumn,
  canConfirmOff,
  durationColumns,
  durationIssue,
  initialDurations,
  runBasis,
  type RunBasis,
} from './run-basis';
import { reviewReuse } from './reuse';
import { validateSource } from './handoff';

export { unitConflict } from './table-quantities';
export type TableTask = 'quick' | 'guided';
export type TableInput = { table: Table; name: string; fileSha256?: string };
type Transfer = TableInput & { task: TableTask };
// One navigation, in this tab only. No file contents in URLs or browser storage.
let transfer: Transfer | undefined;
export function sendTable(value: Transfer) {
  transfer = value;
}
export function takeTable() {
  const value = transfer;
  transfer = undefined;
  return value;
}

const mass = ['g', 'mg', 'kg'];
const volume = ['L', 'mL', 'm3'];
const concentrationUnits = ['mg/L', 'µg/L', 'g/L'];
export const auditFields = [
  ['catalyst_recovered_mg', ['Recovered dry catalyst', '回收催化剂干质量'], ['mg', 'g', 'kg']],
  ['final_recovered_destination', ['Recovered catalyst destination', '回收催化剂去向'], []],
  ['geography', ['Experiment location', '实验地点'], []],
  ['time_scope', ['Experiment date or period', '实验日期或时段'], []],
  ['calibration', ['Calibration record ID', '校准记录编号'], []],
] as const satisfies readonly (readonly [string, Pair, readonly string[]])[];
export type AuditKey = (typeof auditFields)[number][0];
export type Addition = Partial<Record<Exclude<AuditKey, 'catalyst_recovered_mg'>, string>> & {
  meter?: { text: string; unit: string; column: string };
  recovery?: { text: string; unit: string; column: string };
};
export type Additions = ReadonlyMap<number, Addition>;

export const fields = [
  ['run', ['Run ID', '实验编号'], []],
  ['volume_L', ['Common water volume', '进出水共同体积'], volume],
  ['effluent_volume_L', ['Effluent volume', '出水体积'], volume],
  ['in_mg_L', ['Influent concentration', '进水浓度'], concentrationUnits],
  ['out_mg_L', ['Effluent concentration', '出水浓度'], concentrationUnits],
  ['meter_id', ['Meter ID', '电表编号'], []],
  ['meter_channel', ['Main meter channel', '主表通道编号'], []],
  ['meter_start_kWh', ['Initial meter reading', '电表起始读数'], ['kWh', 'Wh']],
  ['meter_end_kWh', ['Final meter reading', '电表结束读数'], ['kWh', 'Wh']],
  ['meter_Wh', ['Metered electricity per run', '每次处理的电表用电量'], ['Wh', 'kWh']],
  ['power_W', ['Treatment power', '处理功率'], ['W', 'kW']],
  ['time_min', ['Treatment duration', '处理时间'], ['min', 'h']],
  ['pause_min', ['Total pause within duration', '处理时长内的暂停总时间'], ['min', 'h']],
  ['standby_W', ['Main equipment standby power', '主设备待机功率'], ['W', 'kW']],
  ['treatment_start_at', ['Actual treatment start', '实际处理开始时间'], []],
  ['treatment_end_at', ['Actual treatment end', '实际处理结束时间'], []],
  ['catalyst_g', ['Dry catalyst dose', '催化剂干投加量'], mass],
  ['catalyst_loading_mg_L', ['Catalyst loading', '催化剂投加浓度'], concentrationUnits],
  ['dose_volume_L', ['Dosing volume', '投加时配液体积'], volume],
  ['fresh_catalyst_g', ['Fresh withdrawal per run', '每次实际新领量'], mass],
  ['recovery_completed_at', ['Recovery completed at', '回收完成时间'], []],
  ['dosed_at', ['Catalyst dosed at', '催化剂投加时间'], []],
  ['reused_from_run', ['Reuse source run ID', '复用来源实验编号'], []],
  ['reused_dry_mg', ['Reused dry catalyst', '复用催化剂干质量'], ['mg', 'g', 'kg']],
  ['disposed_from_recovery_mg', ['Disposed from recovery', '回收后处置量'], ['mg', 'g', 'kg']],
  ['reserved_from_recovery_mg', ['Reserved from recovery', '回收后留样量'], ['mg', 'g', 'kg']],
  ['batch_opening_g', ['Opening stock per batch', '每批期初库存'], mass],
  ['batch_makeup_g', ['Additional supply per batch', '每批外来补料'], mass],
  ['yield_g', ['Dry yield per batch', '每批干产量'], mass],
  ['precursor_g', ['Precursor per batch', '每批前驱体'], mass],
  ['prep_meter_id', ['Preparation meter ID', '制备电表编号'], []],
  ['prep_meter_channel', ['Preparation meter channel', '制备电表通道编号'], []],
  ['prep_batch_id', ['Preparation batch ID', '制备批次编号'], []],
  ['prep_start_kWh', ['Initial preparation meter reading', '制备电表起始读数'], ['kWh', 'Wh']],
  ['prep_end_kWh', ['Final preparation meter reading', '制备电表结束读数'], ['kWh', 'Wh']],
  ['prep_kWh', ['Preparation electricity per batch', '每批制备用电'], ['kWh', 'Wh', 'MJ']],
  ['effective_uses', ['Effective uses column', '有效使用次数来源列'], []],
  ['wash_L', ['Wash water per batch', '每批洗水'], volume],
  ...auditFields,
] as const satisfies readonly (readonly [string, Pair, readonly string[]])[];
type Key = (typeof fields)[number][0];
export function taskFields(task: TableTask, mapping?: Mapping) {
  const tracking = mapping && allocationFields.some((k) => mapping[k].column);
  return fields.filter(([key]) =>
    task === 'quick'
      ? key !== 'effective_uses'
      : !auditFields.some(([auditKey]) => auditKey === key) ||
        (tracking && (key === 'catalyst_recovered_mg' || key === 'final_recovered_destination')),
  );
}

export function requiredColumn(key: Key) {
  return ['run', 'volume_L', 'in_mg_L', 'out_mg_L'].includes(key);
}
type Selection = { column: string; unit: string };
export type Mapping = Record<Key, Selection> & {
  pause_min: Selection & RunBasis;
  catalyst_loading_mg_L: Selection & { basis?: DoseSource; byRow?: Record<number, DoseSource> };
  fresh_catalyst_g: Selection & { basis?: 'fresh' | 'shared' };
};

const auditAliases: Partial<Record<Key, string[]>> = {
  treatment_start_at: ['实际处理开始时间', '处理开始时间', 'treatment_started_at'],
  treatment_end_at: ['实际处理结束时间', '处理结束时间', 'treatment_ended_at'],
  pause_min: ['暂停时间_min', '暂停时长_min', '暂停时间_h', '暂停时长_h'],
  standby_W: ['待机功率_W', '待机功率_kW'],
  recovery_completed_at: ['回收完成时间'],
  dosed_at: ['催化剂投加时间', '投加时间'],
  geography: ['experiment_location', '实验地点'],
  time_scope: ['experiment_date', '实验日期', '实验时段'],
  calibration: ['calibration_id', '校准记录编号', '校准编号'],
  final_recovered_destination: ['回收催化剂去向', '回收去向'],
};

const unitPrefixes: Partial<Record<Key, string[]>> = {
  volume_L: ['influent_volume_', 'volume_'],
  effluent_volume_L: ['effluent_volume_'],
  catalyst_recovered_mg: ['catalyst_recovered_', '回收量_', '催化剂回收量_'],
  meter_start_kWh: ['meter_start_', '电表起始读数_', '电表起始_'],
  meter_end_kWh: ['meter_end_', '电表结束读数_', '电表结束_'],
};

// A meter identifier groups readings for review only. Never guess between two ID columns.
export function meterColumns(table: Table) {
  return table.headers.filter((header, index) =>
    [header, table.originalHeaders?.[index]].some(
      (name) =>
        name &&
        /^(?:meter[ _-]?(?:id|serial(?:[ _-]?(?:no|number))?)|电表编号|电表号|电表序列号)$/i.test(
          name.trim(),
        ),
    ),
  );
}

// Match explicit channel headers only. Ambiguous columns require manual mapping.
export function channelColumn(table: Table, stem?: string) {
  const aliases = stem
    ? ['_channel', '_meter_channel', '通道', '通道编号', '_通道', '_通道编号'].map(
        (s) => stem.toLowerCase() + s,
      )
    : [
        'meter_channel',
        'meter channel',
        'meter_channel_id',
        '电表通道',
        '电表通道编号',
        '主表通道编号',
      ];
  const matches = table.headers.filter((h, i) =>
    [h, table.originalHeaders?.[i]].some(
      (name) => name && aliases.includes(name.trim().toLowerCase()),
    ),
  );
  return matches.length === 1 ? matches[0] : '';
}

export function defaultMapping(table: Table): Mapping {
  const { headers, originalHeaders } = table;
  const mapping = Object.fromEntries(
    fields.map(([key, , units]) => {
      const catalyst = catalystColumn(table, key);
      if (catalyst) return [key, catalyst];
      if (key === 'meter_channel') return [key, { column: channelColumn(table), unit: '' }];
      if (key === 'meter_id') {
        const candidates = meterColumns(table);
        return [key, { column: candidates.length === 1 ? candidates[0] : '', unit: '' }];
      }
      if (key.startsWith('prep_')) {
        const matches = headers.filter((h, i) =>
          [h, originalHeaders?.[i]].some((name) => preparationField(name) === key),
        );
        const column = matches.length === 1 ? matches[0] : '';
        const original = originalHeaders?.[headers.indexOf(column)];
        const hint = headerUnit(original ?? '') ?? headerUnit(column);
        const unit = units.find((u) => u === hint) ?? units[0] ?? '';
        return [key, { column, unit }];
      }
      let index = headers.indexOf(key);
      if (index < 0) index = originalHeaders?.indexOf(key) ?? -1;
      // Accept explicit aliases only when exactly one column identifies the field.
      const aliases = auditAliases[key];
      if (index < 0 && aliases) {
        const matches = headers.flatMap((h, i) =>
          [h, originalHeaders?.[i]].some((name) => name && aliases.includes(name)) ? [i] : [],
        );
        if (matches.length === 1) index = matches[0];
      }
      // Only extend canonical names when the alternative is unambiguous.
      if (index < 0 && units.length) {
        const prefixes = unitPrefixes[key] ?? [key.slice(0, key.indexOf('_') + 1)];
        const candidates = headers.flatMap((h, i) =>
          [h, originalHeaders?.[i]].some(
            (name) =>
              name &&
              units.some((unit) =>
                prefixes.some((prefix) => name === prefix + unit.replace('/', '_')),
              ),
          )
            ? [i]
            : [],
        );
        if (candidates.length === 1) index = candidates[0];
      }
      const column = headers[index] ?? '';
      const hint = headerUnit(originalHeaders?.[index] ?? column);
      return [key, { column, unit: units.find((u) => u === hint) ?? units[0] ?? '' }];
    }),
  ) as Mapping;
  if (!mapping.catalyst_loading_mg_L.column) mapping.dose_volume_L = { column: '', unit: 'L' };
  else if (mapping.catalyst_g.column) mapping.catalyst_loading_mg_L.byRow = {};
  if (mapping.pause_min.column && mapping.power_W.column) {
    const column = basisColumn(table);
    if (column) mapping.pause_min.basisColumn = column;
  }
  if (mapping.pause_min.column && mapping.time_min.column) {
    const active = initialDurations(table);
    if (active) mapping.pause_min.activeByRow = active;
  }
  return mapping;
}

export type EnergyMode = 'difference' | 'meter' | 'average' | 'nameplate';
export type MainSources = Record<number, 'meter' | 'difference'>;

export function energyAt<T extends EnergyMode | ''>(mode: T, index: number, sources?: MainSources) {
  return mode === 'meter' || mode === 'difference' ? (sources?.[index] ?? mode) : mode;
}

// Only the sources used by the selected rows participate in column validation.
export function selectedModes(
  mode: EnergyMode | '',
  row: number,
  count: number,
  sources?: MainSources,
) {
  if (row >= 0 || !sources) return [energyAt(mode, row, sources)];
  const modes = new Set<EnergyMode | ''>();
  for (let index = 0; index < count; index++) modes.add(energyAt(mode, index, sources));
  return Array.from(modes);
}

export function activeField(key: Key, mode: EnergyMode | '') {
  if (key === 'meter_start_kWh' || key === 'meter_end_kWh') return mode === 'difference';
  if (key === 'meter_Wh') return mode === 'meter';
  if (key === 'time_min' || key === 'power_W') return mode === 'average' || mode === 'nameplate';
  return true;
}
export function nameplateRows(table: Table, mapping: Mapping, row: number) {
  const column = table.headers.indexOf(mapping.power_W.column);
  if (column < 0) return false;
  const rating = /nameplate|(?:^|[ _-])rated(?:$|[ _-])|铭牌|额定/i;
  // power_basis describes the selected runs, even when the power column is mapped manually.
  return [table.headers, table.originalHeaders].some((headers) => {
    if (!headers) return false;
    if (rating.test(headers[column])) return true;
    return headers.some((name, basis) => {
      if (name !== 'power_basis' && name !== '功率口径') return false;
      if (row !== -1) return rating.test(String(table.rows[row][basis]));
      return table.rows.some((r) => rating.test(String(r[basis])));
    });
  });
}

export type LimitKind = 'below_lod' | 'below_loq';
export type Limits = ReadonlyMap<number, LimitKind>;

// A less-than sign alone cannot identify which laboratory threshold was used.
function limitCell(cell: Cell | undefined) {
  if (typeof cell !== 'string' || !cell.trim().startsWith('<')) return;
  const raw = cell.trim();
  try {
    return { raw, value: numericCell(raw.slice(1), true) };
  } catch {
    return { raw, value: undefined };
  }
}

export type Device = {
  column: string;
  unit: 'Wh' | 'kWh';
  scope: '' | keyof typeof scopes;
  meterColumn?: string;
  channelColumn?: string;
  // When there is no net column the start column is the device key.
  register?: Register;
  // Immutable source row indices, including when a single run is handed off.
  byRow?: Record<number, keyof typeof rowScopes>;
};
export const coverageError: Pair = [
  'Included devices exceed the main meter. Check coverage and units.',
  '已含设备的用电量超过主表，请核对计量范围与单位。',
];
export const scopes = {
  add: ['Independent · add once', '独立计量 · 追加一次'],
  included: ['Already in main meter', '总表已含'],
  outside: ['Outside study boundary', '研究边界外'],
} as const;
export const rowScopes = {
  ...scopes,
  duplicate: ['Already counted in another column', '同一笔读数 · 已在其他列计入'],
  separate: ['Verified separate channel or interval', '已核实为独立通道或时段'],
} as const;

export function scopeLabel(scope: keyof typeof rowScopes, fromPower: boolean): Pair {
  return fromPower && scope === 'included'
    ? ['Included in average power', '平均功率已含']
    : rowScopes[scope];
}

export function scopeAt(device: Device, index: number) {
  return device.byRow?.[index] ?? device.scope;
}

export const reuseBases = {
  last: ['Last cycle of a documented series', '有记录的末次循环'],
  history: ['Prior reuse records', '有历史复用记录'],
  scenario: ['Scenario only · unverified', '仅为情景假设 · 未核实'],
} as const;
export type ReuseBasis = keyof typeof reuseBases;
type Study = {
  // Older saved inputs predate annotations on omitted devices.
  trackCoverage?: true;
  trackMeterReview?: true;
  devices?: Device[];
  // An empty list opts into batch checks. Absent in earlier projects whose input hashes are fixed.
  prepDevices?: Device[];
  reuseBasis?: ReuseBasis;
  energyMode?: EnergyMode;
  prepSource?: ReadingSource;
  mainByRow?: MainSources;
  limits?: Limits;
  source: string;
  boundary: string;
  evidence: string;
  target: number;
  production: number;
  uses: number;
};
export type Preparation = {
  input: TableInput;
  mapping: Mapping;
  study: Study;
  row: number;
  sourceLang: Lang;
  additions?: Additions;
};

// Preserve only declared context columns, never arbitrary notes or unrelated data.
const conditionHeaders = new Set([
  'pollutant',
  'water_matrix',
  'process_route',
  'ph',
  'catalyst_name',
  '污染物',
  '目标污染物',
  '水基质',
  '水样基质',
  '工艺路线',
  '处理路线',
  '催化剂名称',
]);
export function conditionColumns(table: Table) {
  return table.headers.flatMap((column, index) => {
    const original = table.originalHeaders?.[index] ?? column;
    return [original, column].some((h) => conditionHeaders.has(h.trim().toLowerCase()))
      ? [{ column, original, index }]
      : [];
  });
}

export function conditions(
  table: Table,
  columns: ReturnType<typeof conditionColumns>,
  index: number,
) {
  return Object.fromEntries(columns.map(({ column, index: i }) => [column, table.rows[index][i]]));
}

// Only entries that actually contributed to the applied Quick Audit draft are eligible.
export function sourceRows({ input, mapping, row }: Preparation) {
  const { table } = input;
  const column = table.headers.indexOf(mapping.run.column);
  const rows = new Map<string, number>();
  for (const index of row === -1 ? table.rows.keys() : [row]) {
    const id = String(table.rows[index][column] ?? '').trim();
    if (!id || rows.has(id)) return;
    rows.set(id, index);
  }
  return rows;
}

// Only explicit dispositions are translated. A mass or a reuse count cannot establish fate.
export function destination(value: Cell | undefined) {
  if (missing(value)) return 'unknown';
  switch (String(value).trim().toLowerCase()) {
    case 'retained':
    case 'stored':
    case '留存':
    case '保存':
      return 'retained';
    case 'disposed':
    case '处置':
    case '已处置':
      return 'disposed';
    case 'unknown':
    case '未知':
      return 'unknown';
    default:
      return undefined;
  }
}

export function auditCell(cell: Cell | undefined, key: AuditKey) {
  if (key === 'final_recovered_destination' && destination(cell) === 'unknown') return;
  return missing(cell) ? undefined : cell;
}

// Reuse is a scenario assumption. A cycle count alone never establishes effective uses.
export function effectiveUses(table: Table, mapping: Mapping, index: number) {
  const column = table.headers.indexOf(mapping.effective_uses.column);
  const cell = table.rows[index]?.[column];
  if (column < 0 || missing(cell)) return { kind: 'default', value: 1 } as const;
  try {
    const value = numericCell(cell, true);
    if (value >= 1) return { kind: 'table', value } as const;
  } catch {
    // Invalid values must be explicitly corrected, never silently replaced by one.
  }
  return { kind: 'invalid', value: undefined } as const;
}

export function previewBatch(
  table: Table,
  mapping: Mapping,
  index: number,
  mass: number | undefined,
  target: string,
  uses: string,
  flow: 'precursor' | number,
) {
  if (!mass) return;
  const grams = (key: 'catalyst_g' | 'yield_g' | 'precursor_g') => {
    if (key === 'catalyst_g' && mapping.catalyst_loading_mg_L.column) {
      const dose = catalystDose(table, mapping, index);
      if (dose.mg == null) throw Error('dose');
      return massIn(dose.mg, 'mg', 'g');
    }
    const field = mapping[key];
    const amount = numericCell(
      table.rows[index][table.headers.indexOf(field.column)],
      key !== 'precursor_g',
    );
    return convert(String(amount), field.unit as Unit, 'g');
  };
  try {
    const count = numericCell(uses, true);
    if (count < 1) return;
    const demand = ((numericCell(target, true) / mass) * grams('catalyst_g')) / count;
    return scale(String(grams('yield_g')), String(demand), [
      flow === 'precursor'
        ? { name: 'precursor', amount: String(grams('precursor_g')), unit: 'g', linear: true }
        : { name: 'preparation', amount: String(flow), unit: 'kWh', linear: true },
    ]);
  } catch {
    return;
  }
}
export function previewPrecursor(
  table: Table,
  mapping: Mapping,
  index: number,
  mass: number | undefined,
  target: string,
  uses: string,
) {
  return previewBatch(table, mapping, index, mass, target, uses, 'precursor')?.rows[0].value;
}

type Excess = { loaded: number; recovered: number; over: number };
export function recoveryState(
  table: Table,
  mapping: Mapping,
  index: number,
  extra?: Addition,
  doseAt?: DoseReader,
): {
  target: string;
  original: Cell | undefined;
  edit?: Addition['recovery'];
  editable: boolean;
  invalid?: boolean;
  value?: number;
  excess?: Excess;
} {
  const row = table.rows[index];
  const { column, unit } = mapping.catalyst_recovered_mg;
  const dose = mapping.catalyst_g;
  const dosing = catalystMode(table, mapping, index) === 'loading';
  const target = column ? unit : dosing ? 'mg' : dose.unit;
  const original = auditCell(row[table.headers.indexOf(column)], 'catalyst_recovered_mg');
  const loaded = row[table.headers.indexOf(dose.column)];
  const edit = extra?.recovery?.column === column ? extra.recovery : undefined;
  function excess(value: number) {
    if ((dosing ? mapping.catalyst_loading_mg_L.column : dose.column) === column) return;
    const mg = dosing ? (doseAt?.(index) ?? catalystDose(table, mapping, index)).mg : undefined;
    if (dosing ? mg == null : missing(loaded)) return;
    const a =
      mg != null
        ? massIn(mg, 'mg', 'g')
        : convert(String(numericCell(loaded, true)), dose.unit as Unit, 'g');
    const b = convert(String(value), target as Unit, 'g');
    // Same dry-gram isclose boundary as cyclic_foreground.py (no additional dosing).
    if (b - a <= Math.max(1e-12, 1e-7 * b)) return;
    return { loaded: a, recovered: b, over: b - a };
  }
  const state = { target, original, edit };
  try {
    const initial = original == null ? undefined : excess(numericCell(original, false));
    const editable = original == null || !!initial;
    if (!editable || !edit?.text.trim()) return { ...state, editable, excess: initial };
    const value = massIn(numericCell(edit.text, false), edit.unit, target);
    return { ...state, editable, value, excess: excess(value) };
  } catch {
    // The normal quantity reader diagnoses invalid table cells. Never silently drop invalid edits.
    return { ...state, editable: original == null || !!edit, invalid: true };
  }
}

// Share the same source selection, dry-unit conversion and recovery corrections
// between the preview, generated provenance and post-import checks.
export function reviewMaterials(
  table: Table,
  mapping: Mapping,
  lang: Lang,
  additions?: Additions,
  row = -1,
  doseAt = doseReader(table, mapping, row),
  traceReuse: ReuseFormat = 'current',
) {
  const stock = checkStock(table, mapping, lang, doseAt);
  if (unsafeStockUnit(table, mapping) || unsafeDoseUnit(table, mapping, 'catalyst_recovered_mg'))
    return stock;
  const fate = table.headers.indexOf(mapping.final_recovered_destination.column);
  const date = table.headers.indexOf(mapping.time_scope.column);
  const dateAt = (i: number) =>
    String(
      auditCell(table.rows[i][date], 'time_scope') ?? additions?.get(i)?.time_scope ?? '',
    ).trim();
  reviewReuse(
    table,
    mapping,
    lang,
    stock,
    row,
    doseAt,
    (index) => {
      const extra = additions?.get(index);
      const state = recoveryState(table, mapping, index, extra, doseAt);
      const route = destination(
        auditCell(table.rows[index][fate], 'final_recovered_destination') ??
          extra?.final_recovered_destination,
      );
      const amount = state.value ?? state.original;
      if (state.invalid || state.excess || amount == null) return { destination: route };
      try {
        return { mg: massIn(numericCell(amount, false), state.target, 'mg'), destination: route };
      } catch {
        return { destination: route };
      }
    },
    traceReuse === 'directReuse' ? undefined : dateAt,
    traceReuse,
  );
  return stock;
}

export function massWarning(issue: Excess, lang: Lang) {
  const unit = Number.isFinite(issue.recovered * 1000) ? 'mg' : 'g';
  const [a, b, d] = [issue.loaded, issue.recovered, issue.over].map(
    (v) => Number((v / units[unit][1]).toPrecision(12)) + ' ' + unit,
  );
  return t(lang, [
    `Loaded ${a}, recovered ${b}, excess ${d}. Check dry mass, units and any additional dosing.`,
    `投入 ${a}，回收 ${b}，超出 ${d}。请核对干基、单位和中途补投记录。`,
  ]);
}

// A manual reading belongs to one empty source cell in its confirmed unit.
// Never reinterpret it after a remap or overwrite a recorded zero.
export function meterState(table: Table, mapping: Mapping, index: number, extra?: Addition) {
  const { column, unit } = mapping.meter_Wh;
  const position = table.headers.indexOf(column);
  const original = table.rows[index][position];
  const editable = position >= 0 && missing(original);
  const edit = extra?.meter;
  const text = editable && edit?.column === column && edit.unit === unit ? edit.text : '';
  const reading = text.trim() || original;
  return { editable, original, text, reading };
}

export function hasReadings(mapping: Mapping) {
  return !!(mapping.meter_start_kWh.column || mapping.meter_end_kWh.column);
}

function cumulativeHeader(table: Table, mapping: Mapping, column = mapping.meter_Wh.column) {
  if (!column) return;
  if (
    [
      mapping.meter_start_kWh,
      mapping.meter_end_kWh,
      mapping.prep_start_kWh,
      mapping.prep_end_kWh,
    ].some((m) => column === m.column)
  )
    return column;
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  return [original, column].find(
    (name) =>
      name &&
      /(?:^|[^a-z])(?:start|end|begin|initial|final|opening|closing|cumulative|totalizer)(?:[^a-z]|$)|meter(?:start|end|totalizer)|表底|累积|累计|起始|终止|结束|期初|期末/i.test(
        name,
      ),
  );
}

export function meterWarning(table: Table, mapping: Mapping, mode: EnergyMode | '', lang: Lang) {
  const treatment =
    mode === 'meter'
      ? [mapping.meter_Wh]
      : mode === 'difference'
        ? [mapping.meter_start_kWh, mapping.meter_end_kWh]
        : [];
  const reserved = preparationColumns(table, mapping);
  for (const { column } of treatment) {
    if (column && (reserved.has(column) || batchColumn(table, column)))
      return (
        column +
        ' · ' +
        t(lang, [
          'Choose a distinct treatment reading. Preparation is counted per batch.',
          '请选择独立的处理读数，制备用电已按批单独核算。',
        ])
      );
  }
  if (mode === 'meter') {
    const header = cumulativeHeader(table, mapping);
    if (header)
      return (
        header +
        ' · ' +
        t(lang, [
          'A cumulative reading is not consumption per run. Select the meter difference or map a net column.',
          '累计读数不能作为单次用电量。请选择电表起止差值或映射净用量列。',
        ])
      );
  }
  if (mode === 'difference') {
    const start = mapping.meter_start_kWh.column,
      end = mapping.meter_end_kWh.column;
    if (!start || !end || start === end)
      return t(lang, [
        'Choose distinct initial and final readings.',
        '请分别选择不同的电表起始列和结束列。',
      ]);
  }
}

type MeterPair = Pick<Mapping, 'meter_start_kWh' | 'meter_end_kWh'>;
function meterEndpoints(table: Table, mapping: MeterPair, index: number) {
  function endpoint(key: 'meter_start_kWh' | 'meter_end_kWh') {
    const { column, unit } = mapping[key];
    const i = table.headers.indexOf(column);
    const raw = table.rows[index][i];
    const value = decimalQuantity(numericCell(raw, false), unit, 'energy');
    return {
      value,
      label: (table.originalHeaders ?? table.headers)[i],
      text: String(raw).trim() + ' ' + unit,
    };
  }
  return { start: endpoint('meter_start_kWh'), end: endpoint('meter_end_kWh') };
}

function meterDifference(table: Table, mapping: MeterPair, index: number) {
  try {
    const { start, end } = meterEndpoints(table, mapping, index);
    const kWh = differenceOf(end.value, start.value);
    if (kWh < 0)
      return {
        error: [
          'Final reading below initial. Check units, reset or rollover.',
          '结束读数低于起始读数，请核对单位、归零或回卷。',
        ] as Pair,
      };
    const equation = end.text + ' − ' + start.text + ' = ' + kWh + ' kWh';
    return {
      kWh,
      equation,
      interval: { start: start.value, end: end.value },
      source: end.label + ' − ' + start.label + ' · ' + equation,
    };
  } catch {
    return {
      error: [
        'Check both readings. Use nonnegative values in Wh or kWh.',
        '起止读数缺测或无效，请填写非负的 Wh 或 kWh 读数。',
      ] as Pair,
    };
  }
}

export function preparationWarning(table: Table, mapping: Mapping, lang: Lang) {
  const column = mapping.prep_kWh.column;
  const header =
    cumulativeHeader(table, mapping, column) ??
    [column, table.originalHeaders?.[table.headers.indexOf(column)]].find((h) => {
      const key = preparationField(h);
      return key === 'prep_start_kWh' || key === 'prep_end_kWh';
    });
  if (header)
    return {
      key: 'prep_kWh',
      message:
        header +
        ' · ' +
        t(lang, [
          'A cumulative reading is not electricity per batch. Map the two preparation readings separately or choose a net column.',
          '累计读数不能作为每批制备用电。请分别映射制备起止读数，或选择每批净用电列。',
        ]),
    };
  if (
    mapping.prep_start_kWh.column &&
    mapping.prep_start_kWh.column === mapping.prep_end_kWh.column
  )
    return {
      key: 'prep_end_kWh',
      message: t(lang, [
        'Choose distinct initial and final preparation readings.',
        '请选择不同的制备电表起始列和结束列。',
      ]),
    };
}

export function preparationSource(mapping: Mapping): ReadingSource {
  return !mapping.prep_kWh.column && (mapping.prep_start_kWh.column || mapping.prep_end_kWh.column)
    ? 'difference'
    : 'net';
}

// One batch reading, independent of the treatment meter and number of runs.
// Never fill a missing net value from a different source without a choice.
export function preparationReading(
  table: Table,
  mapping: Mapping,
  index: number,
  source = preparationSource(mapping),
) {
  const { prep_kWh: field, prep_start_kWh: start, prep_end_kWh: end } = mapping;
  const raw = table.rows[index][table.headers.indexOf(field.column)];
  const pair =
    start.column || end.column || source === 'difference'
      ? meterDifference(table, { meter_start_kWh: start, meter_end_kWh: end }, index)
      : undefined;
  let net: number | undefined;
  let netError: Pair | undefined;
  if (!missing(raw)) {
    try {
      const value = numericCell(raw, false);
      net =
        field.unit === 'Wh' || field.unit === 'kWh'
          ? decimalQuantity(value, field.unit, 'energy').normalized
          : convert(String(value), field.unit as Unit, 'kWh');
    } catch {
      netError = [
        'Check the nonnegative batch net reading and precision.',
        '请核对每批净用电的非负数值及精度。',
      ];
    }
  }
  const difference = pair?.kWh;
  const kWh = source === 'difference' ? difference : net;
  const conflict =
    net !== undefined &&
    difference !== undefined &&
    Math.abs(net - difference) > 8 * Number.EPSILON * Math.max(net, difference)
      ? { net, difference }
      : undefined;
  const error = source === 'difference' ? pair?.error : netError;
  const issue =
    pair?.error ??
    netError ??
    (field.column && net === undefined && pair
      ? ([
          'Net reading missing. Check the selected source.',
          '净值缺测，请核对选用的来源。',
        ] as Pair)
      : undefined);
  const identity = [mapping.prep_meter_id, mapping.prep_meter_channel, mapping.prep_batch_id]
    .flatMap(({ column }) => {
      const value = table.rows[index][table.headers.indexOf(column)];
      return missing(value) ? [] : [column + ' = ' + String(value).trim()];
    })
    .join(' / ');
  return { source, pair, net, kWh, conflict, error, issue, identity };
}

type BatchReading = ReturnType<typeof preparationReading>;
export function preparationNote(id: string, reading: BatchReading, lang: Lang) {
  const { conflict, kWh, issue } = reading;
  const label = [id, reading.identity].filter(Boolean).join(' / ').replaceAll(' · ', ' / ');
  const prefix = label ? label + ' / ' : '';
  if (conflict && kWh !== undefined)
    return meterNote(
      'preparation',
      prefix + wh(conflict.net) + ' ≠ ' + wh(conflict.difference) + ' → ' + wh(kWh),
      lang,
    );
  if (issue) return meterNote('prepReading', prefix + t(lang, issue), lang);
}

function wh(n: number) {
  return Number((n * 1000).toPrecision(12)) + ' Wh';
}

type Reading = ReturnType<typeof decimalQuantity>;
type ReadingInterval = { start: Reading; end: Reading };
type MeterInterval = ReadingInterval & {
  index: number;
  meter: string;
  channel: string;
};
type MeterIssue = {
  kind: 'repeat' | 'overlap' | 'backward' | 'gap';
  first: number;
  second: number;
  wh: number;
  meter: string;
  channel?: string;
};

// Diagnostics only. Never adjust a run's inventory or infer a reset.
export function meterReview(table: Table, mapping: Mapping, device?: Device) {
  if (device && !device.register) return;
  const pair = device?.register
    ? { meter_start_kWh: device.register.start, meter_end_kWh: device.register.end }
    : mapping;
  const skipped: { index: number; reason: 'id' | 'channel' | 'reading' }[] = [];
  const issues: MeterIssue[] = [];
  const startColumn = pair.meter_start_kWh.column;
  const endColumn = pair.meter_end_kWh.column;
  if (!startColumn || !endColumn || startColumn === endColumn) return;
  const idColumn = table.headers.indexOf(
    device ? (device.meterColumn ?? '') : mapping.meter_id.column,
  );
  const channelIndex = table.headers.indexOf(
    device ? (device.channelColumn ?? '') : mapping.meter_channel.column,
  );
  // A device name alone does not identify the physical meter across runs.
  if (idColumn < 0 && (device || meterColumns(table).length > 1))
    return { issues, skipped, checked: 0, ambiguous: true };
  const groups = new Map<string, MeterInterval[]>();
  const last = new Map<string, MeterInterval>();
  function note(
    meter: string,
    kind: MeterIssue['kind'],
    a: MeterInterval,
    b: MeterInterval,
    high: Reading,
    low: Reading,
  ) {
    // Subtract in decimal before display, even for large cumulative readings.
    const wh = differenceOf(high, low) * 1000;
    if (Number.isFinite(wh))
      issues.push({
        kind,
        first: Math.min(a.index, b.index),
        second: Math.max(a.index, b.index),
        wh: Number(wh.toPrecision(12)),
        meter,
        ...(a.channel ? { channel: a.channel } : {}),
      });
  }
  for (const [index, row] of table.rows.entries()) {
    const meter = idColumn < 0 ? '' : String(row[idColumn] ?? '').trim();
    if (idColumn >= 0 && !meter) {
      skipped.push({ index, reason: 'id' });
      // The skipped interval could belong to any meter. Do not infer a gap across it.
      last.clear();
      continue;
    }
    const channel = String(row[channelIndex] ?? '').trim();
    if (channelIndex >= 0 && !channel) {
      skipped.push({ index, reason: 'channel' });
      last.clear();
      continue;
    }
    const register = JSON.stringify([meter, channel]);
    const previous = last.get(register);
    last.delete(register);
    let endpoints: ReturnType<typeof meterEndpoints>;
    try {
      endpoints = meterEndpoints(table, pair, index);
    } catch {
      skipped.push({ index, reason: 'reading' });
      continue;
    }
    const start = endpoints.start.value,
      end = endpoints.end.value;
    if (end.normalized < start.normalized) {
      skipped.push({ index, reason: 'reading' });
      continue;
    }
    const current = { index, start, end, meter, channel };
    if (previous) {
      if (start.normalized > previous.end.normalized)
        note(meter, 'gap', previous, current, start, previous.end);
      else if (
        start.normalized < previous.start.normalized &&
        end.normalized <= previous.start.normalized
      )
        note(meter, 'backward', previous, current, previous.end, start);
    }
    last.set(register, current);
    if (end.normalized === start.normalized) continue;
    const group = groups.get(register) ?? [];
    group.push(current);
    groups.set(register, group);
  }
  // Sweep by reading, so a copied or nested interval is found even out of order.
  for (const group of groups.values()) {
    const meter = group[0].meter;
    group.sort(
      (a, b) => a.start.normalized - b.start.normalized || b.end.normalized - a.end.normalized,
    );
    let furthest = group[0];
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1],
        current = group[i];
      if (
        prev.start.normalized === current.start.normalized &&
        prev.end.normalized === current.end.normalized
      )
        note(meter, 'repeat', prev, current, current.end, current.start);
      else if (current.start.normalized < furthest.end.normalized) {
        const upper = furthest.end.normalized < current.end.normalized ? furthest.end : current.end;
        note(meter, 'overlap', furthest, current, upper, current.start);
      }
      if (current.end.normalized > furthest.end.normalized) furthest = current;
    }
  }
  issues.sort((a, b) => a.second - b.second || a.first - b.first);
  return { issues, skipped, checked: table.rows.length - skipped.length, groups };
}

// An instrument can move between columns. Only compare explicitly identified,
// positive intervals. A shared register warrants review, never automatic subtraction.
export function crossMeterIssues(
  reviews: { device?: Device; review: ReturnType<typeof meterReview> }[],
) {
  type Interval = MeterInterval & { column?: string };
  const groups = new Map<string, Interval[]>();
  const issues: (MeterIssue & { left?: string; right?: string })[] = [];
  for (const { device, review } of reviews) {
    if (!review?.groups) continue;
    for (const intervals of review.groups.values()) {
      const meter = intervals[0].meter;
      if (!meter) continue;
      const group = groups.get(meter) ?? [];
      for (const interval of intervals) group.push({ ...interval, column: device?.column });
      groups.set(meter, group);
    }
  }
  for (const [meter, intervals] of groups) {
    intervals.sort(
      (a, b) => a.start.normalized - b.start.normalized || b.end.normalized - a.end.normalized,
    );
    // Track each channel separately so a long interval on the current channel
    // cannot hide a shorter overlap on another one.
    type Window = { last: Interval; furthest: Interval };
    const seen = new Map<string | undefined, Map<string, Window>>();
    for (const current of intervals) {
      for (const [column, registers] of seen) {
        if (column === current.column) continue;
        // An unmapped channel is unknown, never evidence of independence.
        const candidates = current.channel
          ? [registers.get(current.channel), registers.get('')]
          : registers.values();
        for (const window of candidates) {
          if (!window) continue;
          const { last, furthest: other } = window;
          if (other.end.normalized <= current.start.normalized) continue;
          const repeat =
            last.start.normalized === current.start.normalized &&
            last.end.normalized === current.end.normalized;
          const partner = repeat ? last : other;
          const upper = partner.end.normalized < current.end.normalized ? partner.end : current.end;
          const wh = differenceOf(upper, current.start) * 1000;
          if (!Number.isFinite(wh)) continue;
          const [a, b] = partner.index <= current.index ? [partner, current] : [current, partner];
          issues.push({
            meter,
            ...(a.channel && b.channel ? { channel: a.channel } : {}),
            first: a.index,
            second: b.index,
            left: a.column,
            right: b.column,
            kind: repeat ? 'repeat' : 'overlap',
            wh: Number(wh.toPrecision(12)),
          });
        }
      }
      const registers = seen.get(current.column) ?? new Map<string, Window>();
      const max = registers.get(current.channel)?.furthest;
      registers.set(current.channel, {
        last: current,
        furthest: max && max.end.normalized >= current.end.normalized ? max : current,
      });
      seen.set(current.column, registers);
    }
  }
  return issues.sort((a, b) => a.second - b.second || a.first - b.first);
}

// Auxiliary meters represent net consumption per run. Never infer independence from a header.
export function deviceUnit(table: Table, column: string) {
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  return headerUnit(original ?? '') ?? headerUnit(column);
}

export function deviceWarning(
  table: Table,
  mapping: Mapping,
  devices: Device[],
  mode: EnergyMode | '',
  lang: Lang,
  stage: 'treatment' | 'preparation' = 'treatment',
) {
  const primaryChannel = mapping.meter_channel.column;
  if (
    primaryChannel &&
    (!table.headers.includes(primaryChannel) ||
      Object.entries(mapping).some(
        ([key, field]) => key !== 'meter_channel' && field.column === primaryChannel,
      ))
  )
    return t(lang, ['Choose a separate main channel column.', '请单独选择主表通道列。']);
  if (!devices.length) return;
  if (stage !== 'preparation' && mode !== 'meter' && mode !== 'difference' && mode !== 'average')
    return t(lang, [
      'Choose a main meter or average power, or remove the device columns.',
      '请选择主电表或平均输入功率，或移除附加设备列。',
    ]);
  const reserved = preparationColumns(table, mapping);
  const used = new Set(Object.values(mapping).map((field) => field.column));
  for (const device of devices) {
    if (
      device.channelColumn &&
      (!device.meterColumn ||
        !table.headers.includes(device.channelColumn) ||
        used.has(device.channelColumn) ||
        devices.some((d) =>
          [d.meterColumn, d.column, d.register?.start.column, d.register?.end.column].includes(
            device.channelColumn,
          ),
        ))
    )
      return t(lang, [
        'Check the device meter ID and channel columns.',
        '请核对分表编号列和通道列。',
      ]);
    const sharedId = device.meterColumn && device.meterColumn === mapping.meter_id.column;
    if (sharedId && (!primaryChannel || !device.channelColumn))
      return t(lang, [
        'Map both channel columns when sharing the main meter ID.',
        '共用主表编号列时，请分别映射主表和设备的通道列。',
      ]);
    if (
      device.meterColumn &&
      (!table.headers.includes(device.meterColumn) ||
        (!sharedId && used.has(device.meterColumn)) ||
        devices.some((d) => d.column === device.meterColumn))
    )
      return t(lang, ['Choose a separate meter ID column.', '请为附加设备选择单独的电表编号列。']);
    const { column, unit, scope, register } = device;
    if (
      stage !== 'preparation' &&
      [column, register?.start.column, register?.end.column].some(
        (c) => c && (reserved.has(c) || batchColumn(table, c)),
      )
    )
      return t(lang, [
        'A batch preparation column cannot be added to treatment.',
        '每批制备读数不能追加到处理用电。',
      ]);
    const pairOnly = register && column === register.start.column;
    if (register) {
      const { start, end, source } = register;
      const group = deviceGroups(table, mapping).find(
        (g) => (g.net[0] ?? g.start[0])?.column === column,
      );
      const expected = group && registerFor(group);
      if (
        !expected ||
        expected.start.column !== start.column ||
        expected.end.column !== end.column ||
        expected.start.unit !== start.unit ||
        expected.end.unit !== end.unit ||
        (source !== 'net' && source !== 'difference') ||
        (pairOnly && (source !== 'difference' || register.byRow !== undefined)) ||
        start.column === end.column ||
        end.column === column ||
        [start, end].some(
          (c) =>
            !table.headers.includes(c.column) ||
            used.has(c.column) ||
            (c.unit !== 'Wh' && c.unit !== 'kWh') ||
            unitConflict(table, c) ||
            devices.some((d) => d.meterColumn === c.column),
        )
      )
        return t(lang, [
          'Check the two device readings, columns and units.',
          '请核对分表起止读数列和单位。',
        ]);
      used.add(end.column);
      if (!pairOnly) used.add(start.column);
    }
    if (
      !column ||
      !table.headers.includes(column) ||
      used.has(column) ||
      (!pairOnly && cumulativeHeader(table, mapping, column))
    )
      return (
        column +
        ' · ' +
        t(lang, ['Choose a separate net consumption column.', '请选择未重复映射的单次净用电列。'])
      );
    if ((unit !== 'Wh' && unit !== 'kWh') || unitConflict(table, device))
      return (
        column +
        ' · ' +
        t(lang, ['Check the device unit against the column header.', '请核对设备用电单位和列名。'])
      );
    if (!Object.hasOwn(scopes, scope))
      return (
        column +
        ' · ' +
        t(lang, ['Confirm device coverage before applying.', '应用前请确认设备计量范围。'])
      );
    used.add(column);
  }
}

export function batchDeviceWarning(
  table: Table,
  mapping: Mapping,
  devices: Device[],
  treatment: Device[],
  lang: Lang,
) {
  if (!devices.length) return;
  if (
    !mapping.prep_kWh.column &&
    !mapping.prep_start_kWh.column &&
    !mapping.prep_end_kWh.column &&
    devices.some((d) => d.scope === 'included')
  )
    return t(lang, [
      'Map the batch meter before marking a device as included.',
      '请先映射制备总表，再选择“总表已含”。',
    ]);
  const occupied = new Set(treatment.flatMap(deviceColumns).filter(Boolean));
  for (const device of devices) {
    if (
      device.byRow ||
      device.register?.byRow ||
      deviceColumns(device).some((c) => c && occupied.has(c))
    )
      return t(lang, [
        'Use separate columns for preparation and treatment. Apply one choice per batch device.',
        '制备与处理请使用不同的列。每台制备设备统一选择计量范围和来源。',
      ]);
  }
  return deviceWarning(table, mapping, devices, 'meter', lang, 'preparation');
}

type DeviceReading = Pick<Device, 'column' | 'unit' | 'meterColumn'> & {
  meter: string;
  channel: string;
  label: string;
  value: number | null;
  scope: ReturnType<typeof scopeAt>;
  kWh?: number;
  added: boolean;
  equation?: string;
  comparison?: { net: number; difference: number };
  pairError?: Pair;
  readingSource?: Register['source'];
  registerSource?: string;
  interval?: ReadingInterval;
  net?: number;
};
type DeviceTotal = {
  kWh?: number | null;
  parts?: DeviceReading[];
  error?: string;
  repeat?: { other: string; part: DeviceReading };
  orphan?: DeviceReading;
  missingId?: DeviceReading;
};

// Add decimal quantities before converting the total to a JS number. An unknown
// independent reading makes the total unknown, even if the other meters read zero.
type AverageInput = {
  power: number | null;
  duration: number | null;
  cycle?: ReturnType<typeof dutyCycle>;
};

function digitsAt(term: Decimal, power: number) {
  return term.digits * 10n ** BigInt(term.power - power);
}

// Keep both intervals in kW·min until the coverage comparison. Subtracting
// rounded hours first can move a reading across the exact inclusion boundary.
function powerMinutes(
  power: number,
  duration: number,
  mapping: Mapping,
  cycle: AverageInput['cycle'],
): Decimal {
  const minutes = (value: number, unit: string) => {
    const term = decimalParts(value);
    return { ...term, digits: term.digits * (unit === 'h' ? 60n : 1n) };
  };
  const kW = (value: number, unit: string) => {
    const term = decimalParts(value);
    return { ...term, power: term.power - (unit === 'kW' ? 0 : 3) };
  };
  const elapsed = minutes(duration, mapping.time_min.unit);
  const load = kW(power, mapping.power_W.unit);
  if (!cycle || cycle.error)
    return { digits: load.digits * elapsed.digits, power: load.power + elapsed.power };
  const paused = minutes(cycle.pauseValue, mapping.pause_min.unit);
  const standby = kW(cycle.standbyValue, mapping.standby_W.unit);
  const timeScale = Math.min(elapsed.power, paused.power);
  const loadScale = Math.min(load.power, standby.power);
  const idle = digitsAt(paused, timeScale);
  const active = digitsAt(elapsed, timeScale) + (cycle.average ? idle : cycle.net ? 0n : -idle);
  return {
    digits: digitsAt(load, loadScale) * active + digitsAt(standby, loadScale) * idle,
    power: timeScale + loadScale,
  };
}

function deviceTotal(
  table: Table,
  mapping: Mapping,
  index: number,
  devices: Device[],
  primary: number | null,
  unit: string,
  average?: AverageInput,
): DeviceTotal {
  const fromPower = !!average;
  const main = primary === null ? null : decimalQuantity(primary, unit, 'energy');
  const terms = main ? [main] : [];
  const included: Decimal[] = [];
  const parts: DeviceReading[] = [];
  const meterId = (column?: string) =>
    column ? String(table.rows[index][table.headers.indexOf(column)] ?? '').trim() : '';
  const mainId = fromPower ? '' : meterId(mapping.meter_id.column);
  let incomplete = primary === null;
  for (const device of devices) {
    const position = table.headers.indexOf(device.column);
    const cell = table.rows[index][position];
    const label = table.originalHeaders?.[position] ?? device.column;
    let value: number | null = null;
    const scope = scopeAt(device, index);
    const added = scope === 'add' || scope === 'separate';
    let kWh: number | undefined;
    const reg = device.register;
    const readingSource = sourceAt(device, index);
    const usePair = readingSource === 'difference';
    const pair =
      reg && scope !== 'outside'
        ? meterDifference(table, { meter_start_kWh: reg.start, meter_end_kWh: reg.end }, index)
        : undefined;
    const unit = usePair ? 'Wh' : device.unit;
    let net: number | undefined;
    if (scope !== 'outside') {
      try {
        if (reg?.start.column !== device.column && !missing(cell)) {
          value = numericCell(cell, false);
          net = decimalQuantity(value, device.unit, 'energy').normalized;
        }
        if (usePair) {
          if (pair?.kWh === undefined) value = null;
          else {
            const { digits, power } = decimalQuantity(pair.kWh, 'kWh', 'energy');
            value = Number(digits + 'e' + (power + 3));
            if (
              !Number.isFinite(value) ||
              decimalQuantity(value, 'Wh', 'energy').normalized !== pair.kWh
            )
              throw Error('precision');
          }
        }
        if (value !== null) {
          const term = decimalQuantity(value, unit, 'energy');
          kWh = term.normalized;
          if (added) terms.push(term);
          else if (scope === 'included') included.push(term);
        }
      } catch {
        return { error: label };
      }
    }
    const comparison =
      net !== undefined && pair?.kWh !== undefined && net !== pair.kWh
        ? { net, difference: pair.kWh }
        : undefined;
    if (added && value === null) incomplete = true;
    parts.push({
      column: device.column,
      unit,
      equation: pair?.equation,
      pairError: pair?.error,
      comparison,
      readingSource: pair && readingSource,
      registerSource: pair?.source,
      interval: pair?.interval,
      net,
      meterColumn: device.meterColumn,
      meter: meterId(device.meterColumn),
      channel: meterId(device.channelColumn),
      label,
      value,
      scope,
      kWh,
      added,
    });
  }
  // Only positive, equal readings on the same meter in this run are candidates.
  // A repeated ID alone does not identify a time interval or a channel.
  const counted: { meter: string; channel: string; column: string; kWh?: number }[] = [];
  if (mainId && main?.normalized)
    counted.push({
      meter: mainId,
      channel: meterId(mapping.meter_channel.column),
      column: mapping.meter_id.column,
      kWh: main.normalized,
    });
  const match = (part: DeviceReading) =>
    counted.find(
      (other) =>
        part.meter &&
        part.kWh &&
        part.meter === other.meter &&
        part.kWh === other.kWh &&
        (!part.channel || !other.channel || part.channel === other.channel),
    );
  for (const part of parts) if (part.scope === 'included') counted.push(part);
  let repeat: DeviceTotal['repeat'];
  for (const part of parts) {
    if (part.scope !== 'add') continue;
    const other = match(part);
    if (other && !repeat) repeat = { other: other.column, part };
    counted.push(part);
  }
  for (const part of parts) if (part.scope === 'separate') counted.push(part);
  const orphan = parts.find((p) => p.scope === 'duplicate' && !match(p));
  const missingId = parts.find((p) => p.added && p.meterColumn && !p.meter);
  const review = { parts, repeat, orphan, missingId };
  const badPair = parts.find((part) => part.pairError && part.readingSource === 'difference');
  if (badPair) return { ...review, error: badPair.column };
  if (!main || orphan) return { ...review, kWh: null };
  const estimated =
    included.length && average && average.power !== null && average.duration !== null
      ? powerMinutes(average.power, average.duration, mapping, average.cycle)
      : undefined;
  const limit = estimated ?? main;
  const power = Math.min(
    limit.power,
    ...terms.map((term) => term.power),
    ...included.map((term) => term.power),
  );
  const digits = (term: Decimal) => digitsAt(term, power);
  const sumDigits = (list: Decimal[]) => list.reduce((v, term) => v + digits(term), 0n);
  if (sumDigits(included) * (estimated ? 60n : 1n) > digits(limit))
    return { ...review, error: 'coverage' };
  if (incomplete) return { ...review, kWh: null };
  const sum = sumDigits(terms);
  const text = sum + 'e' + power;
  const kWh = Number(text);
  if (!retainsPrecision(text, kWh)) {
    // Calculated kWh may already have a rounding tail (36 W × 1 h).
    // Still require an exact meter subtotal, and never let a positive term disappear.
    const extra = sum - digits(main);
    const subtotal = Number(extra + 'e' + power);
    if (
      !fromPower ||
      !retainsPrecision(extra + 'e' + power, subtotal) ||
      !Number.isFinite(kWh) ||
      kWh <= Math.max(main.normalized, subtotal)
    )
      return { ...review, error: 'kWh' };
  }
  return { ...review, kWh };
}

export function deviceDetails(
  parts: DeviceReading[],
  devices: Device[],
  sourceLang: Lang,
  fromPower = false,
) {
  return parts.map((part, i) =>
    [
      part.label,
      part.meterColumn &&
        part.meterColumn + ' = ' + (part.meter || t(sourceLang, ['missing', '缺测'])),
      part.channel && devices[i].channelColumn + ' = ' + part.channel,
      part.scope && t(sourceLang, scopeLabel(part.scope, fromPower)),
      part.registerSource,
      part.readingSource &&
        part.net !== undefined &&
        t(sourceLang, ['Net use ', '净用电 ']) + part.net + ' kWh',
      part.readingSource &&
        (part.readingSource === 'net'
          ? t(sourceLang, ['Using net reading', '采用净用电'])
          : t(sourceLang, ['Using difference', '采用起止差值'])),
      part.pairError && t(sourceLang, part.pairError),
      part.scope === 'outside'
        ? ''
        : part.value === null
          ? t(sourceLang, ['not recorded', '未记录'])
          : part.value + ' ' + part.unit,
    ]
      .filter(Boolean)
      .join(' · '),
  );
}

// The same batch may appear on many treatment rows. Keep a row's own value even
// if another row disagrees. Never add the repeated rows together or take a vote.
export function batchReading(
  table: Table,
  mapping: Mapping,
  index: number,
  source: ReadingSource | undefined,
  devices: Device[] = [],
) {
  const primary = preparationReading(table, mapping, index, source);
  const configured = !!(mapping.prep_kWh.column || primary.pair);
  const base = primary.kWh ?? (!configured && devices.some((d) => d.scope === 'add') ? 0 : null);
  const total = devices.length
    ? deviceTotal(
        table,
        { ...mapping, meter_id: mapping.prep_meter_id, meter_channel: mapping.prep_meter_channel },
        index,
        devices,
        base,
        'kWh',
      )
    : undefined;
  const error: Pair | undefined =
    primary.error ??
    (total?.repeat
      ? ['Check repeated preparation meter readings.', '请核对重复的制备电表读数。']
      : total?.error === 'coverage'
        ? coverageError
        : total?.error
          ? [
              'Check the batch device reading, endpoints and precision.',
              '请核对制备设备读数、起止列与合计精度。',
            ]
          : undefined);
  return {
    primary,
    parts: total?.parts ?? [],
    error,
    kWh: error ? undefined : total ? (total.kWh ?? undefined) : primary.kWh,
  };
}

export type ReuseFormat =
  'current' | 'beforeDuration' | 'offsetReuse' | 'calendarReuse' | 'directReuse' | 'adjacentReuse';
export type SourceFormat = 'current' | 'beforeDose' | 'batches' | 'legacy';
type BatchInterval = ReadingInterval & { batch: string; indices: number[]; column: string };
type BatchRegister = {
  meter: string;
  channel: string;
  label: string;
  windows: Map<string, BatchInterval>;
};

type BatchSource = {
  batch: string;
  column: string;
  meter: string;
  channel: string;
  amount?: number;
  interval?: ReadingInterval;
  indices: number[];
};
type ReviewRow = { notes: string[]; stock?: StockReview };
function reviewSources(
  log: BatchSource[],
  rows: ReviewRow[],
  run: (i: number) => string,
  lang: Lang,
) {
  if (log.length < 2) return;
  const first = log[0];
  // Entries already group equal amounts on identical registers and endpoints.
  // Unequal amounts on one register have their own existing batch warning.
  const amounts = new Set<number>();
  const changed = log.some(({ meter, channel, amount, interval }) => {
    if (meter !== first.meter || channel !== first.channel) return true;
    if (amount === undefined || !interval) return false;
    if (amounts.has(amount)) return true;
    amounts.add(amount);
    return false;
  });
  if (!changed) return;
  const examples = log.slice(0, 4).map(({ meter, channel, amount, interval, indices }) => {
    const ids = indices.slice(0, 4).map(run).join(', ') + (indices.length > 4 ? ' …' : '');
    const reading = interval && interval.start.normalized + '–' + interval.end.normalized + ' kWh';
    const origin = [meter, channel, reading].filter(Boolean).join(' / ');
    const value = amount === undefined ? '—' : wh(amount);
    return ids + ' = ' + value + (origin ? ' (' + origin + ')' : '');
  });
  const detail = [
    first.batch,
    first.column,
    examples.join(' ≠ ') + (log.length > 4 ? ' …' : ''),
  ].join(' / ');
  const note = meterNote('batchSource', detail.replaceAll(' · ', ' / '), lang);
  for (const entry of log) for (const i of entry.indices) rows[i].notes.push(note);
}

type StageInterval = ReadingInterval & {
  channel: string;
  column: string;
  id: string;
  indices: number[];
};

// For each interval, look among opposite-stage starts before its end. The largest
// compatible end gives a witness even for nested windows. Sweep both ways so that
// every affected run gets a warning without expanding the batch into run pairs.
function stageWitnesses(
  selected: StageInterval[],
  opposite: StageInterval[],
  report: (a: StageInterval, b: StageInterval) => void,
) {
  selected.sort((a, b) => a.end.normalized - b.end.normalized);
  opposite.sort((a, b) => a.start.normalized - b.start.normalized);
  const furthest = new Map<string, StageInterval>();
  const later = (a?: StageInterval, b?: StageInterval) =>
    !a || (b && b.end.normalized > a.end.normalized) ? b : a;
  let any: StageInterval | undefined;
  let next = 0;
  for (const current of selected) {
    while (next < opposite.length && opposite[next].start.normalized < current.end.normalized) {
      const other = opposite[next++];
      any = later(any, other);
      const prev = furthest.get(other.channel);
      if (!prev || other.end.normalized > prev.end.normalized) furthest.set(other.channel, other);
    }
    // An unmapped channel is not evidence that the readings are independent.
    const match = current.channel ? later(furthest.get(current.channel), furthest.get('')) : any;
    if (match && match.end.normalized > current.start.normalized) report(current, match);
  }
}

function reviewStages(
  table: Table,
  mapping: Mapping,
  devices: Device[],
  includeMain: boolean,
  registers: Map<string, BatchRegister>,
  rows: ReviewRow[],
  run: (i: number) => string,
  lang: Lang,
) {
  const meters = new Map<string, { prep: StageInterval[]; treatment: StageInterval[] }>();
  for (const { meter, channel, windows } of registers.values()) {
    const group = meters.get(meter) ?? { prep: [], treatment: [] };
    for (const item of windows.values())
      group.prep.push({ ...item, channel, id: item.batch || run(item.indices[0]) });
    meters.set(meter, group);
  }
  for (const device of includeMain ? [undefined, ...devices] : devices) {
    const groups = meterReview(table, mapping, device)?.groups;
    if (!groups) continue;
    for (const intervals of groups.values()) {
      const group = meters.get(intervals[0].meter);
      if (!group) continue;
      for (const item of intervals) {
        const scope = device && scopeAt(device, item.index);
        if (device && scope !== 'add' && scope !== 'separate') continue;
        group.treatment.push({
          ...item,
          column: device?.column ?? mapping.meter_start_kWh.column,
          id: run(item.index),
          indices: [item.index],
        });
      }
    }
  }
  for (const [meter, { prep, treatment }] of meters) {
    if (!treatment.length) continue;
    function warn(a: StageInterval, b: StageInterval, indices: number[]) {
      const lo = a.start.normalized > b.start.normalized ? a.start : b.start;
      const hi = a.end.normalized < b.end.normalized ? a.end : b.end;
      const detail = [
        meter,
        a.channel === b.channel ? a.channel : (a.channel || '?') + ' ↔ ' + (b.channel || '?'),
        a.id + ' (' + a.column + ') ↔ ' + b.id + ' (' + b.column + ')',
        wh(differenceOf(hi, lo)),
        lo.normalized + '–' + hi.normalized + ' kWh',
      ]
        .filter(Boolean)
        .join(' / ')
        .replaceAll(' · ', ' / ');
      const note = meterNote('stageOverlap', detail, lang);
      for (const i of indices) if (!rows[i].notes.includes(note)) rows[i].notes.push(note);
    }
    stageWitnesses(prep, treatment, (a, b) => warn(a, b, a.indices));
    stageWitnesses(treatment, prep, (b, a) => warn(a, b, b.indices));
  }
}

// Each interval needs at most one witness. Prefer an exact copy. For a partial
// overlap, compare the nearest later batch and the longest earlier interval
// from a different batch, including when a batch has conflicting records.
function reviewBatchRegister(register: BatchRegister, rows: { notes: string[] }[], lang: Lang) {
  const windows = Array.from(register.windows.values())
    .filter((w) => w.batch)
    .sort((a, b) => a.start.normalized - b.start.normalized || b.end.normalized - a.end.normalized);
  const same = (a: BatchInterval, b?: BatchInterval) =>
    b && a.start.normalized === b.start.normalized && a.end.normalized === b.end.normalized;
  let longest: BatchInterval | undefined;
  let runnerUp: BatchInterval | undefined;
  let next = 0;
  for (const [i, current] of windows.entries()) {
    // Advance once per block of consecutive references to a single batch.
    if (next === i) while (windows[next]?.batch === current.batch) next++;
    const previous = windows[i - 1];
    const later = windows[next];
    const earlier = longest?.batch === current.batch ? runnerUp : longest;
    if (!longest || current.end.normalized > longest.end.normalized) {
      if (longest?.batch !== current.batch) runnerUp = longest;
      longest = current;
    } else if (
      current.batch !== longest.batch &&
      (!runnerUp || current.end.normalized > runnerUp.end.normalized)
    ) {
      runnerUp = current;
    }
    const other = same(current, previous)
      ? previous
      : same(current, later)
        ? later
        : earlier && earlier.end.normalized > current.start.normalized
          ? earlier
          : later;
    if (!other) continue;
    const [left, right] =
      other.start.normalized < current.start.normalized ||
      (other.start.normalized === current.start.normalized && other.batch < current.batch)
        ? [other, current]
        : [current, other];
    const upper = left.end.normalized < right.end.normalized ? left.end : right.end;
    if (upper.normalized <= right.start.normalized) continue;
    const overlap = differenceOf(upper, right.start);
    const detail = [
      register.label,
      left.batch,
      right.batch,
      wh(overlap),
      right.start.normalized + '–' + upper.normalized + ' kWh',
    ]
      .join(' / ')
      .replaceAll(' · ', ' / ');
    const note = meterNote(same(current, other) ? 'batchRepeat' : 'batchOverlap', detail, lang);
    for (const j of current.indices) rows[j].notes.push(note);
  }
}

const batchMaterials = ['yield_g', 'precursor_g', 'wash_L'] as const;
type BatchField = (typeof batchMaterials)[number] | 'batch';

// A treatment run can share a meter with another row's preparation even without batch IDs.
// Only identified registers can supply a cross-stage interval. Net readings alone cannot.
export function canCompareStages(
  mapping: Mapping,
  { energyMode, prepDevices, devices }: Pick<Study, 'energyMode' | 'prepDevices' | 'devices'>,
) {
  const useMain = energyMode === 'meter' || energyMode === 'difference';
  if (!useMain && energyMode !== 'average') return false;
  const identified = (device: Device) => device.register && device.meterColumn;
  const prep =
    (mapping.prep_meter_id.column &&
      mapping.prep_start_kWh.column &&
      mapping.prep_end_kWh.column) ||
    prepDevices?.some(identified);
  const treatment =
    (useMain &&
      mapping.meter_id.column &&
      mapping.meter_start_kWh.column &&
      mapping.meter_end_kWh.column) ||
    devices?.some(identified);
  return !!(prep && treatment);
}

export function reviewBatches(
  table: Table,
  mapping: Mapping,
  study: Pick<Study, 'prepSource' | 'prepDevices' | 'devices' | 'energyMode'>,
  lang: Lang,
  provenance: SourceFormat = 'current',
  rowIndex = -1,
  catalyst = provenance === 'current'
    ? reviewMaterials(table, mapping, lang, undefined, rowIndex)
    : undefined,
) {
  const { prepSource, prepDevices = [], devices = [] } = study;
  const currentSources = provenance === 'current' || provenance === 'beforeDose';
  const crossStage = currentSources && canCompareStages(mapping, study);
  const runColumn = table.headers.indexOf(mapping.run.column);
  const batchIndex = table.headers.indexOf(mapping.prep_batch_id.column);
  const meterColumn = table.headers.indexOf(mapping.prep_meter_id.column);
  const channelColumn = table.headers.indexOf(mapping.prep_meter_channel.column);
  const groups = new Map<
    string,
    { kind: BatchField; identity: string; values: Map<number, number[]> }
  >();
  const registers = new Map<string, BatchRegister>();
  const sources = new Map<string, Map<string, BatchSource>>();
  const run = (i: number) => String(table.rows[i][runColumn] ?? '').trim() || String(i + 1);
  // Preserve source row indices even when reviewing a single run.
  const indices = rowIndex >= 0 && batchIndex < 0 && !crossStage ? [rowIndex] : table.rows.keys();
  const rows: (ReturnType<typeof batchReading> & ReviewRow)[] = [];
  for (const i of indices) {
    const row = table.rows[i];
    const reading = batchReading(table, mapping, i, prepSource, prepDevices);
    const { primary, parts } = reading;
    const notes: string[] = [];
    const batch = String(row[batchIndex] ?? '').trim();
    const meter = String(row[meterColumn] ?? '').trim();
    const channel = String(row[channelColumn] ?? '').trim();
    if (channelColumn >= 0 && !channel && primary.kWh !== undefined)
      notes.push(meterNote('channel', mapping.prep_meter_channel.column, lang));
    if (batchIndex >= 0 && !batch && (primary.kWh !== undefined || parts.some((p) => p.added)))
      notes.push(
        meterNote(
          'prepReading',
          t(lang, ['Missing batch ID, not screened', '批号缺失，未核查同批一致性']),
          lang,
        ),
      );
    if (meterColumn >= 0 && !meter && primary.kWh !== undefined)
      notes.push(meterNote('id', mapping.prep_meter_id.column, lang));
    const observe = (
      kind: BatchField,
      column: string,
      amount: number | undefined,
      meter = '',
      channel = '',
    ) => {
      if (!batch || amount === undefined) return;
      const id = [batch, column, meter, channel];
      const key = JSON.stringify([kind, ...id]);
      let group = groups.get(key);
      if (!group) {
        group = { kind, identity: id.filter(Boolean).join(' / '), values: new Map() };
        groups.set(key, group);
      }
      let indexes = group.values.get(amount);
      if (!indexes) {
        indexes = [];
        group.values.set(amount, indexes);
      }
      indexes.push(i);
    };
    const deviceLog = (
      {
        column,
        kWh: amount,
        meter,
        channel,
        interval,
        added,
      }: Pick<DeviceReading, 'column' | 'kWh' | 'meter' | 'channel' | 'interval' | 'added'>,
      identified: boolean,
    ) => {
      if (
        currentSources &&
        batch &&
        column &&
        (meter || channel || amount !== undefined || interval)
      ) {
        // A mistyped meter ID must not split the log for a single device role.
        const role = JSON.stringify([batch, column]);
        const log = sources.get(role) ?? new Map<string, BatchSource>();
        const key = JSON.stringify([
          meter,
          channel,
          amount,
          interval?.start.normalized,
          interval?.end.normalized,
        ]);
        const match = log.get(key);
        if (match) match.indices.push(i);
        else log.set(key, { batch, column, meter, channel, amount, interval, indices: [i] });
        sources.set(role, log);
      }
      if (!identified) return;
      observe('batch', column, amount, meter, channel);
      if (
        !added ||
        provenance === 'legacy' ||
        (!batch && !currentSources) ||
        !meter ||
        !interval ||
        interval.start.normalized >= interval.end.normalized
      )
        return;
      const key = JSON.stringify([meter, channel]);
      let group = registers.get(key);
      if (!group) {
        group = {
          meter,
          channel,
          label: [meter, channel].filter(Boolean).join(' / '),
          windows: new Map(),
        };
        registers.set(key, group);
      }
      // A preparation can be referenced by multiple runs, in any order.
      const id = JSON.stringify([batch || i, interval.start.normalized, interval.end.normalized]);
      const window = group.windows.get(id);
      if (window) window.indices.push(i);
      else group.windows.set(id, { ...interval, batch, column, indices: [i] });
    };
    if (batch && provenance !== 'legacy') {
      for (const key of batchMaterials) {
        const { column, unit } = mapping[key];
        const cell = row[table.headers.indexOf(column)];
        if (missing(cell)) continue;
        try {
          const value = numericCell(cell, key === 'yield_g');
          observe(
            key,
            column,
            decimalQuantity(value, unit, key === 'wash_L' ? 'volume' : 'mass').normalized,
          );
        } catch {
          // The ordinary field checks handle invalid values. Never compare them as zero.
        }
      }
    }
    deviceLog(
      {
        column: mapping.prep_kWh.column || mapping.prep_start_kWh.column,
        kWh: primary.kWh,
        meter,
        channel,
        interval: primary.pair?.interval,
        added: true,
      },
      (meterColumn < 0 || !!meter) && (channelColumn < 0 || !!channel),
    );
    for (const [j, part] of parts.entries()) {
      if (part.scope === 'outside') continue;
      const label = [part.label, part.meter, part.channel]
        .filter(Boolean)
        .join(' / ')
        .replaceAll(' · ', ' / ');
      if (part.meterColumn && !part.meter) notes.push(meterNote('id', label, lang));
      if (prepDevices[j].channelColumn && !part.channel)
        notes.push(meterNote('channel', label, lang));
      if (part.comparison && part.kWh !== undefined)
        notes.push(
          meterNote(
            'preparation',
            label +
              ' / ' +
              wh(part.comparison.net) +
              ' ≠ ' +
              wh(part.comparison.difference) +
              ' → ' +
              wh(part.kWh),
            lang,
          ),
        );
      if (part.pairError || part.kWh === undefined)
        notes.push(meterNote('prepReading', label, lang));
      deviceLog(
        part,
        (!part.meterColumn || !!part.meter) && (!prepDevices[j].channelColumn || !!part.channel),
      );
    }
    const stock = catalyst?.get(i);
    if (stock) notes.push(...stock.notes);
    rows[i] = { ...reading, notes, stock };
  }
  for (const { kind, identity, values } of groups.values()) {
    if (values.size < 2) continue;
    // Limit repeated provenance in large tables. Each affected row remains flagged.
    const samples = Array.from(values)
      .slice(0, 4)
      .map(
        ([amount, indices]) =>
          indices.slice(0, 4).map(run).join(', ') +
          (indices.length > 4 ? ' …' : '') +
          ' = ' +
          (kind === 'batch' ? wh(amount) : amount + (kind === 'wash_L' ? ' L' : ' g')),
      );
    const text = (
      identity +
      ' / ' +
      samples.join(' ≠ ') +
      (values.size > 4 ? ' …' : '')
    ).replaceAll(' · ', ' / ');
    const note = meterNote(kind, text, lang);
    for (const indices of values.values()) for (const i of indices) rows[i].notes.push(note);
  }
  for (const log of sources.values()) reviewSources([...log.values()], rows, run, lang);
  for (const group of registers.values()) reviewBatchRegister(group, rows, lang);
  if (crossStage && registers.size)
    reviewStages(
      table,
      mapping,
      devices,
      study.energyMode !== 'average',
      registers,
      rows,
      run,
      lang,
    );
  return rows;
}

// Elapsed time includes all pauses. Only the main power estimate is segmented.
const pauseError: Pair = [
  'Check total pause (0 to elapsed duration) and standby power. Enter 0 explicitly for no pause.',
  '请核对暂停总时间（0 至处理时长）及待机功率。无暂停请明确填 0。',
];
function dutyCycle(
  table: Table,
  mapping: Mapping,
  index: number,
  mode: EnergyMode | '' | undefined,
) {
  const { pause_min: pause, standby_W: standby } = mapping;
  if (!pause.column || mode === 'nameplate') return;
  const { basis, net } = runBasis(table, mapping, index);
  const average = basis === 'average';
  if (average && !net) return;
  const read = (column: string) =>
    numericCell(table.rows[index][table.headers.indexOf(column)], false);
  try {
    const recorded = convert(
      String(read(mapping.time_min.column)),
      mapping.time_min.unit as Unit,
      'min',
    );
    const pauseValue = read(pause.column);
    const minutes = convert(String(pauseValue), pause.unit as Unit, 'min');
    const elapsed = net ? recorded + minutes : recorded;
    if (!Number.isFinite(elapsed) || minutes > elapsed || pause.column === mapping.time_min.column)
      return { error: pauseError };
    if (!minutes) return;
    if (basis === 'off' && !canConfirmOff(table, mapping, index)) return { error: pauseError };
    const standbyValue = basis === 'standby' ? read(standby.column) : 0;
    const watts = standbyValue * (standby.unit === 'kW' ? 1000 : 1);
    const kWh = electricity([{ power: String(watts), hours: String(minutes / 60) }], true);
    return {
      net,
      average,
      recorded,
      elapsed,
      active: net ? recorded : elapsed - minutes,
      minutes,
      watts,
      kWh,
      pauseValue,
      standbyValue,
    };
  } catch {
    return { error: pauseError };
  }
}
function averageEnergy(
  power: number,
  duration: number,
  mapping: Mapping,
  cycle?: ReturnType<typeof dutyCycle>,
) {
  const watts = mapping.power_W.unit === 'kW' ? power * 1000 : power;
  if (cycle?.error) throw Error('pause');
  const hours = cycle
    ? (cycle.average ? cycle.elapsed : cycle.active) / 60
    : convert(String(duration), mapping.time_min.unit as Unit, 'h');
  const segments = [{ power: String(watts), hours: String(hours) }];
  if (cycle && !cycle.average)
    segments.push({
      power: String(cycle.watts),
      hours: String(cycle.minutes / 60),
    });
  const kWh = electricity(segments, true);
  return { power, duration, cycle, energy: { kW: watts / 1000, hours, kWh } };
}

// Never write normalized values back to the table.
export function previewRun(
  table: Table,
  mapping: Mapping,
  rowIndex: number,
  extra?: Addition,
  mode?: EnergyMode | '',
  devices?: Device[],
) {
  const row = table.rows[Math.max(rowIndex, 0)];
  const cell = (key: Key) => row[table.headers.indexOf(mapping[key].column)];
  const distinct = (keys: Key[]) =>
    new Set(keys.map((key) => mapping[key].column)).size === keys.length;
  const limit = limitCell(cell('out_mg_L'));
  let interval: [number, number] | undefined;
  let unequal = false;
  let increase: { start: number; end: number } | undefined;
  function water() {
    const split = !!mapping.effluent_volume_L.column;
    const keys: Key[] = ['volume_L', 'in_mg_L', 'out_mg_L'];
    if (split) keys.push('effluent_volume_L');
    if (!distinct(keys)) return;
    try {
      const litres = (key: 'volume_L' | 'effluent_volume_L') =>
        decimalQuantity(numericCell(cell(key), true), mapping[key].unit, 'volume');
      const vin = litres('volume_L');
      const vout = split ? litres('effluent_volume_L') : vin;
      const start = decimalQuantity(
        numericCell(cell('in_mg_L'), false),
        mapping.in_mg_L.unit,
        'concentration',
      );
      unequal = split && differenceOf(vin, vout) !== 0;
      if (limit) {
        if (limit.value !== undefined) {
          const upper = product(vin, start);
          const threshold = decimalQuantity(limit.value, mapping.out_mg_L.unit, 'concentration');
          interval = [
            differenceOf(upper, product(vout, threshold)),
            differenceOf(upper, { digits: 0n, power: 0 }),
          ];
        }
        return;
      }
      const end = decimalQuantity(
        numericCell(cell('out_mg_L'), false),
        mapping.out_mg_L.unit,
        'concentration',
      );
      const volume = vin.normalized;
      const values = { volume, start: start.normalized, end: end.normalized };
      if (unequal) {
        // Same water balance as cyclic_foreground.py. Preserve the sign in Quick Audit.
        const mass = differenceOf(product(vin, start), product(vout, end));
        return { ...values, outlet: vout.normalized, mass };
      }
      const difference = differenceOf(start, end);
      if (difference < 0) {
        increase = { start: start.normalized, end: end.normalized };
        return;
      }
      return { ...values, mass: removedMass(volume, difference), outlet: undefined };
    } catch {
      return;
    }
  }
  const { reading, text } = meterState(table, mapping, Math.max(rowIndex, 0), extra);
  function netMeter() {
    if (missing(reading) || cumulativeHeader(table, mapping)) return;
    try {
      return {
        reading,
        supplemented: !!text.trim(),
        kWh: convert(String(numericCell(reading, false)), mapping.meter_Wh.unit as Unit, 'kWh'),
      };
    } catch {
      return;
    }
  }
  const net = netMeter();
  const compare =
    net &&
    mapping.meter_start_kWh.column &&
    mapping.meter_end_kWh.column &&
    distinct(['meter_start_kWh', 'meter_end_kWh', 'meter_Wh']);
  const readings =
    mode === 'difference' || compare
      ? meterDifference(table, mapping, Math.max(rowIndex, 0))
      : undefined;
  const pair = mode === 'difference' ? readings : undefined;
  // Ignore only conversion noise. The user must check the instrument resolution and scope.
  const meterConflict =
    compare &&
    readings?.kWh !== undefined &&
    Math.abs(net.kWh - readings.kWh) > 8 * Number.EPSILON * Math.max(net.kWh, readings.kWh)
      ? { net: net.kWh, difference: readings.kWh }
      : undefined;
  const cycle = dutyCycle(table, mapping, Math.max(0, rowIndex), mode);
  function energy() {
    if (!distinct(['power_W', 'time_min'])) return;
    try {
      return averageEnergy(
        numericCell(cell('power_W'), false),
        numericCell(cell('time_min'), false),
        mapping,
        cycle,
      );
    } catch {
      return;
    }
  }
  const meter = !pair
    ? net
    : pair.kWh === undefined
      ? undefined
      : { reading: pair.kWh, supplemented: false, kWh: pair.kWh };
  const estimate = energy();
  const delta = meter && estimate ? Math.abs(meter.kWh - estimate.energy.kWh) : 0;
  const discrepancy =
    meter && estimate && delta > 8 * Number.EPSILON * Math.max(meter.kWh, estimate.energy.kWh)
      ? delta
      : undefined;
  const combined =
    devices?.length && (mode === 'meter' || mode === 'difference' || mode === 'average')
      ? deviceTotal(
          table,
          mapping,
          Math.max(rowIndex, 0),
          devices,
          mode === 'average'
            ? (estimate?.energy.kWh ?? null)
            : meter
              ? Number(meter.reading)
              : null,
          pair || mode === 'average' ? 'kWh' : mapping.meter_Wh.unit,
          mode === 'average' ? (estimate ?? { power: null, duration: null }) : undefined,
        )
      : undefined;
  return {
    id: cell('run'),
    volume: cell('volume_L'),
    duration: cell('time_min'),
    water: water(),
    limit,
    unequal,
    interval,
    pair,
    meterConflict,
    meter,
    combined,
    missingMeter: missing(reading),
    increase,
    missingPower: missing(cell('power_W')),
    missingTime: missing(cell('time_min')),
    energy: estimate?.energy,
    cycle,
    discrepancy,
  };
}

export function reviewRows(
  table: Table,
  mapping: Mapping,
  row: number,
  additions?: Additions,
  task: TableTask = 'quick',
  mode: EnergyMode | '' = 'average',
  devices?: Device[],
  mainByRow?: MainSources,
) {
  const findings = [];
  const columns = durationColumns(table);
  for (const index of row === -1 ? table.rows.keys() : [row]) {
    const preview = previewRun(
      table,
      mapping,
      index,
      additions?.get(index),
      energyAt(mode, index, mainByRow),
      devices,
    );
    const excess =
      task === 'quick'
        ? recoveryState(table, mapping, index, additions?.get(index)).excess
        : undefined;
    const timing = durationIssue(table, mapping, index, columns);
    const basisConflict = mode !== 'nameplate' && runBasis(table, mapping, index).conflict;
    if (
      timing ||
      basisConflict ||
      preview.combined?.repeat ||
      preview.combined?.orphan ||
      preview.combined?.missingId ||
      preview.combined?.parts?.some((p) => p.comparison || p.pairError) ||
      (preview.combined && preview.combined.kWh == null) ||
      preview.meterConflict ||
      preview.discrepancy ||
      preview.cycle?.error ||
      excess ||
      preview.water?.outlet !== undefined ||
      !preview.water?.mass ||
      (mode === 'meter' || mode === 'difference' ? !preview.meter?.kWh : !preview.energy?.kWh)
    )
      findings.push({ index, ...preview, excess, basisConflict, timing });
  }
  return findings;
}

// Rebuild review notes from the original table, including when an older project
// did not serialize them. The selected source is never changed by a diagnostic.
type MeterEntry = Pick<Preparation, 'input' | 'mapping' | 'row' | 'study' | 'additions'>;
export function meterNotes(
  entry: MeterEntry,
  lang: Lang,
  stock = reviewMaterials(entry.input.table, entry.mapping, lang, entry.additions, entry.row),
) {
  const { notes, reviewRow } = treatmentReview(entry, lang);
  const {
    input: { table },
    mapping,
    row,
    study,
  } = entry;
  if (reviewRow) for (const index of row === -1 ? table.rows.keys() : [row]) reviewRow(index);
  const batches = reviewBatches(table, mapping, study, lang, 'current', row, stock);
  const id = table.headers.indexOf(mapping.run.column);
  for (const i of row === -1 ? table.rows.keys() : [row]) {
    const { primary, notes: extra } = batches[i];
    const note = preparationNote(String(table.rows[i][id] ?? i + 1), primary, lang);
    if (note || extra.length)
      notes.set(i, [...(notes.get(i) ?? []), ...(note ? [note] : []), ...extra]);
  }
  return notes;
}

function treatmentReview(
  { input: { table }, mapping, row, study, additions }: MeterEntry,
  lang: Lang,
) {
  const notes = new Map<number, string[]>();
  const { energyMode: mode, devices = [], mainByRow } = study;
  const mixed = mode === 'average' && devices.length > 0;
  if (mode !== 'average' && mode !== 'meter' && mode !== 'difference')
    return { notes, reviewRow: undefined };
  const id = table.headers.indexOf(mapping.run.column);
  const add = (index: number, kind: ReviewKind, detail: string) => {
    if (row !== -1 && row !== index) return;
    const text = String(table.rows[index][id] ?? index + 1) + ' / ' + detail;
    const items = notes.get(index) ?? [];
    items.push(meterNote(kind, text.replaceAll(' · ', ' / '), lang));
    notes.set(index, items);
  };
  const registers = devices.filter((d) => d.register);
  const reviews = (mode === 'average' ? registers : [undefined, ...registers]).map((device) => ({
    device,
    review: meterReview(table, mapping, device),
  }));
  const interval = (issue: MeterIssue) => {
    const text = [[issue.meter, issue.channel].filter(Boolean).join('/'), issue.wh + ' Wh']
      .filter(Boolean)
      .join(' ');
    add(issue.first, issue.kind, text);
    if (issue.second !== issue.first) add(issue.second, issue.kind, text);
  };
  for (const { review, device } of reviews) {
    review?.issues.forEach(interval);
    if (!device)
      for (const skip of review?.skipped ?? [])
        add(skip.index, skip.reason, mapping.meter_id.column || mapping.meter_start_kWh.column);
  }
  crossMeterIssues(reviews).forEach(interval);
  // Consume the reviewed readings in the same row, without retaining a second table.
  const reviewRow = (index: number) => {
    const selected = energyAt(mode, index, mainByRow);
    const run = previewRun(table, mapping, index, additions?.get(index), selected, devices);
    const basis = runBasis(table, mapping, index);
    if (basis.conflict) add(index, 'powerBasis', basis.basis);
    function compare(
      label: string,
      pair: { net: number; difference: number },
      difference: boolean,
    ) {
      add(
        index,
        'conflict',
        label +
          ' / ' +
          wh(pair.net) +
          ' ≠ ' +
          wh(pair.difference) +
          ' → ' +
          wh(difference ? pair.difference : pair.net),
      );
    }
    // Without a pause mapping retain the original source text and model digest.
    if (mapping.pause_min.column && run.discrepancy && run.energy && run.meter) {
      const scaled =
        run.water && !run.unequal && run.water.mass > 0 && study.target > 0
          ? run.discrepancy * (study.target / run.water.mass)
          : undefined;
      add(
        index,
        'powerGap',
        wh(run.meter.kWh) +
          ' ≠ ' +
          wh(run.energy.kWh) +
          ' / Δ ' +
          wh(run.discrepancy) +
          (scaled && Number.isFinite(scaled)
            ? t(lang, [' / target ', ' / 目标 ']) + wh(scaled)
            : ''),
      );
    }
    if (!mixed && run.meterConflict)
      compare(mapping.meter_Wh.column, run.meterConflict, selected === 'difference');
    for (const [i, part] of (run.combined?.parts ?? []).entries()) {
      const label = [part.column, part.meter, part.channel].filter(Boolean).join('/');
      if (part.meterColumn && !part.meter) add(index, 'id', part.column);
      if (devices[i].channelColumn && !part.channel) add(index, 'channel', label);
      if (part.pairError) add(index, 'reading', label);
      if (part.comparison) compare(label, part.comparison, part.readingSource === 'difference');
    }
    return run;
  };
  return { notes, reviewRow };
}

export class TaskSizeError extends Error {
  constructor(lang: Lang) {
    super(
      t(lang, [
        'Task exceeds 1 MiB. Choose one record or split the table.',
        '任务超过 1 MiB。请选择一条记录或拆分表格。',
      ]),
    );
  }
}

export function makeTaskInput(
  input: TableInput,
  task: TableTask,
  rowIndex: number,
  mapping: Mapping,
  study: Study,
  lang: Lang,
  // Keep the source annotations of the applied input independent of the current UI.
  sourceLang: Lang = lang,
  additions?: Additions,
  format: SourceFormat | ReuseFormat | 'beforeRunBasis' = 'current',
) {
  const historicalReuse =
    format === 'beforeDuration' ||
    format === 'offsetReuse' ||
    format === 'calendarReuse' ||
    format === 'directReuse' ||
    format === 'adjacentReuse';
  const provenance = historicalReuse || format === 'beforeRunBasis' ? 'current' : format;
  if (!(study.target > 0) || (task === 'guided' && !(study.production > 0)))
    throw Error(t(lang, ['Target quantities must be positive.', '目标量必须大于零。']));
  const { table, name } = input;
  const selected = task === 'quick' && rowIndex === -1 ? table.rows.keys() : [rowIndex];
  if ((mapping.meter_Wh.column || hasReadings(mapping)) && !study.energyMode)
    throw Error(t(lang, ['Select the electricity source.', '请选择处理用电来源。']));
  if (provenance === 'current') {
    const key = taskFields(task, mapping).find(([k]) => unsafeDoseUnit(table, mapping, k))?.[0];
    if (key)
      throw Error(
        mapping[key].column +
          ' · ' +
          t(lang, [
            'Match the original units. Map catalyst concentration and dry mass separately.',
            '请按原始单位分别映射催化剂投加浓度与干质量。',
          ]),
      );
  }
  const defaultMode = study.energyMode ?? 'average';
  const modes = selectedModes(defaultMode, rowIndex, table.rows.length, study.mainByRow);
  const legacyCoverage =
    !study.prepSource && !mapping.prep_start_kWh.column && !mapping.prep_end_kWh.column;
  // Only reproduce the earlier source text for old project hashes. Always enforce stage boundaries.
  const legacy =
    study.prepDevices === undefined && !allocationFields.some((k) => mapping[k].column);
  const pending = study.trackCoverage
    ? coverageNote(
        pendingDevices(
          table,
          mapping,
          [...(study.devices ?? []), ...(study.prepDevices ?? [])],
          legacyCoverage,
          // Before prepDevices, only correctly cased Wh and kWh produced a coverage note.
          legacy,
        ),
        sourceLang,
      )
    : '';
  const warning =
    preparationWarning(table, mapping, lang)?.message ??
    modes.map((mode) => meterWarning(table, mapping, mode, lang)).find(Boolean) ??
    batchDeviceWarning(table, mapping, study.prepDevices ?? [], study.devices ?? [], lang) ??
    deviceWarning(table, mapping, study.devices ?? [], defaultMode, lang);
  if (warning) throw Error(warning);
  if (modes.includes('meter') && !mapping.meter_Wh.column)
    throw Error(t(lang, ['Choose a meter column.', '请选择电表用量列。']));
  if (defaultMode === 'average' && nameplateRows(table, mapping, rowIndex))
    throw Error(
      t(lang, [
        'Use the nameplate scenario or a meter reading for runs marked as nameplate.',
        '标注铭牌功率的记录请使用铭牌估算情景或电表读数。',
      ]),
    );
  const indexes = Object.fromEntries(
    fields.map(([key]) => [key, table.headers.indexOf(mapping[key].column)]),
  ) as Record<Key, number>;
  const used = new Set<number>();
  for (const [key, label] of taskFields(task, mapping)) {
    if (!modes.some((mode) => activeField(key, mode))) continue;
    const index = indexes[key];
    if (index < 0 && !requiredColumn(key)) continue;
    if (
      key === 'dose_volume_L' &&
      (index === indexes.volume_L || index === indexes.effluent_volume_L)
    )
      continue;
    if (index < 0 || used.has(index))
      throw Error(
        t(lang, label) + ' · ' + t(lang, ['Choose a distinct column.', '请选择独立的来源列。']),
      );
    used.add(index);
  }
  const doseAt = doseReader(table, mapping, rowIndex);
  const stock =
    (!legacy || mapping.catalyst_loading_mg_L.byRow) && provenance === 'current'
      ? reviewMaterials(
          table,
          mapping,
          sourceLang,
          additions,
          rowIndex,
          doseAt,
          historicalReuse ? format : 'current',
        )
      : undefined;
  if (stock && hasDoseConflict(stock))
    throw Error(t(lang, ['Choose the dry catalyst mass source.', '请选择催化剂干质量来源。']));
  const batches = legacy
    ? undefined
    : reviewBatches(table, mapping, study, sourceLang, provenance, rowIndex, stock);
  const review = study.trackMeterReview
    ? treatmentReview({ input, mapping, row: rowIndex, study, additions }, sourceLang)
    : undefined;
  const context = conditionColumns(table);
  const ids = new Set<string>();
  // The CLI compares activity IDs across the selected campaigns. A full-period
  // average already accounts for standby, so the *additional* load is zero.
  const includeStandby =
    task === 'quick' &&
    defaultMode === 'average' &&
    !!mapping.pause_min.column &&
    (rowIndex === -1
      ? table.rows.some((_, i) => runBasis(table, mapping, i).basis === 'standby')
      : runBasis(table, mapping, rowIndex).basis === 'standby');
  const campaigns = [];
  let size = 0;
  for (const index of selected) {
    const mode = energyAt(defaultMode, index, study.mainByRow);
    const row = table.rows[index];
    const at = t(lang, ['Row ', '行 ']) + (index + 1);
    const idCell = row[indexes.run];
    const id =
      typeof idCell === 'number' || typeof idCell === 'string' ? String(idCell).trim() : '';
    if (!id || ids.has(id) || id.toLowerCase().includes('replace-me'))
      throw Error(at + ' · ' + t(lang, ['Enter a unique run ID.', '请填写唯一的实验编号。']));
    ids.add(id);
    const source =
      study.source + ' · ' + name + ' · ' + t(sourceLang, ['Row ', '行 ']) + (index + 1);
    const declared = (value: number | null, unit: string) => ({
      value,
      unit,
      evidence_class: 'scenario',
      source: study.source,
    });
    const extra = additions?.get(index);
    const quantity = (key: Exclude<Key, 'run'>, positive = false) => {
      const column = indexes[key];
      const entry = key === 'meter_Wh' ? meterState(table, mapping, index, extra) : undefined;
      const cell = entry ? entry.reading : row[column];
      if (key !== 'effluent_volume_L' && !requiredColumn(key) && missing(cell)) {
        return {
          value: null,
          unit: mapping[key].unit,
          evidence_class: study.evidence,
          source:
            source +
            ' · ' +
            ((table.originalHeaders ?? table.headers)[column] ?? key) +
            ' · ' +
            t(sourceLang, ['not recorded', '未记录']),
        };
      }
      let value: number;
      try {
        value = numericCell(cell, positive);
      } catch (cause) {
        if (cause instanceof Error && cause.message === 'precision')
          throw Error(
            at +
              ' · ' +
              table.headers[column] +
              ' · ' +
              t(lang, ['Value exceeds supported precision.', '数值超出可保留的精度。']),
          );
        throw Error(
          at +
            ' · ' +
            table.headers[column] +
            ' · ' +
            t(
              lang,
              positive
                ? ['A positive number is required.', '需要正数。']
                : ['A nonnegative number is required.', '需要非负数。'],
            ),
        );
      }
      const origin = source + ' · ' + (table.originalHeaders ?? table.headers)[column];
      const manual = entry?.text.trim();
      return {
        value,
        unit: mapping[key].unit,
        evidence_class: study.evidence,
        source: manual
          ? [
              origin,
              t(sourceLang, ['manual meter entry', '补录电表用量']),
              manual + ' ' + mapping[key].unit,
            ].join(' · ')
          : origin,
      };
    };
    const water = quantity('volume_L', true),
      discharge = mapping.effluent_volume_L.column ? quantity('effluent_volume_L', true) : water,
      cin = quantity('in_mg_L'),
      limit = limitCell(row[indexes.out_mg_L]);
    // Existing provenance fields follow the input through both CLI paths and foreground.json.
    if (
      context.length ||
      mode === 'difference' ||
      study.devices?.length ||
      study.prepDevices?.length
    ) {
      if (context.length) cin.source += ' · ' + JSON.stringify(conditions(table, context, index));
      if (input.fileSha256) cin.source += ' · SHA-256 ' + input.fileSha256;
    }
    const qualifier = study.limits?.get(index);
    if (limit) {
      const field = at + ' · ' + mapping.out_mg_L.column + ' · ';
      if (limit.value === undefined || !['below_lod', 'below_loq'].includes(qualifier ?? ''))
        throw Error(
          field +
            t(lang, [
              'Enter < followed by a positive limit and select LOD or LOQ.',
              '请在 < 后填正限值，并选择 LOD 或 LOQ。',
            ]),
        );
    }
    const cout = limit
      ? {
          value: null,
          qualifier,
          limit: limit.value,
          unit: mapping.out_mg_L.unit,
          evidence_class: study.evidence,
          source: [
            source,
            (table.originalHeaders ?? table.headers)[indexes.out_mg_L],
            limit.raw,
          ].join(' · '),
        }
      : { ...quantity('out_mg_L'), qualifier: 'exact' };
    if (
      task === 'guided' &&
      discharge !== water &&
      differenceOf(
        decimalQuantity(water.value, water.unit, 'volume'),
        decimalQuantity(discharge.value, discharge.unit, 'volume'),
      ) !== 0
    )
      throw Error(
        at +
          ' · ' +
          id +
          ' · ' +
          t(lang, [
            'Guided LCA requires equal volumes. Keep this run in Quick Audit.',
            'Guided LCA 仅支持等体积，请在 Quick Audit 中保留这条记录。',
          ]),
      );
    if (
      task === 'guided' &&
      !limit &&
      differenceOf(
        decimalQuantity(cin.value, cin.unit, 'concentration'),
        decimalQuantity(cout.value, cout.unit, 'concentration'),
      ) < 0
    )
      throw Error(
        at +
          ' · ' +
          t(lang, [
            'Effluent exceeds influent. Check concentrations and units.',
            '出水浓度高于进水，请核对浓度与单位。',
          ]),
      );
    const dose = quantity('catalyst_g', true);
    if (mapping.catalyst_loading_mg_L.column) {
      const reading = doseAt(index);
      if (reading.error) throw Error([at, id, t(lang, reading.error)].join(' · '));
      const byLoading = catalystMode(table, mapping, index) === 'loading';
      if (byLoading) {
        dose.unit = 'mg';
        dose.value = reading.mg ?? null;
        dose.source = source;
        if (reading.mg != null && (study.evidence === 'measured' || study.evidence === 'reported'))
          dose.evidence_class = 'calculated';
      }
      dose.source += ' · ' + reading.detail + ' · ' + study.evidence;
      if (mapping.catalyst_g.column)
        dose.source +=
          ' · ' +
          t(
            sourceLang,
            byLoading ? ['loading × volume', '投加浓度 × 配液体积'] : ['weighed mass', '直接称量'],
          );
      if (reading.weighed != null)
        dose.source += ' · ' + mapping.catalyst_g.column + ' = ' + reading.weighed + ' mg';
    }
    const dry = quantity('yield_g', true);
    function primaryElectricity(reading: BatchReading) {
      const { pair, error, net } = reading;
      if (!pair) {
        const quantityPerBatch = quantity('prep_kWh');
        // The batch annotations below already identify the meter in multi-device projects.
        if (legacy && provenance === 'current' && reading.identity)
          quantityPerBatch.source += ' · ' + reading.identity;
        return quantityPerBatch;
      }
      if (error)
        throw Error(
          at +
            ' · ' +
            id +
            ' · ' +
            t(lang, ['Preparation meter', '制备电表']) +
            ' · ' +
            t(lang, error),
        );
      const fromPair = reading.source === 'difference';
      const q = fromPair
        ? { value: pair.kWh, unit: 'kWh', evidence_class: study.evidence }
        : quantity('prep_kWh');
      const netColumn = (table.originalHeaders ?? table.headers)[indexes.prep_kWh];
      return {
        value: q.value,
        unit: q.unit,
        evidence_class: q.evidence_class,
        source: [
          source,
          netColumn &&
            netColumn +
              ' = ' +
              (net === undefined
                ? t(sourceLang, ['unverified', '待核实'])
                : String(row[indexes.prep_kWh]).trim() + ' ' + mapping.prep_kWh.unit),
          pair.source,
          !reading.issue && !reading.conflict && reading.identity,
          fromPair
            ? t(sourceLang, ['Using preparation difference per batch', '每批制备采用起止差值'])
            : t(sourceLang, ['Using net reading per batch', '每批制备采用净值']),
          preparationNote(id, reading, sourceLang),
        ]
          .filter(Boolean)
          .join(' · '),
      };
    }
    // Preserve old project digests only on replay. New window findings belong to treatment.
    const timing = format === 'current' ? (stock?.get(index)?.charge?.treatmentNotes ?? []) : [];
    function batchElectricity() {
      const batch = batches?.[index];
      const reading = batch?.primary ?? preparationReading(table, mapping, index, study.prepSource);
      if (batch?.error && !reading.error) throw Error([at, id, t(lang, batch.error)].join(' · '));
      const q = primaryElectricity(reading);
      if (!batch) return q;
      const details = batch.parts.length > 0;
      const hasPrimary = mapping.prep_kWh.column || reading.pair;
      const annotations = [
        !reading.pair && reading.identity,
        details && !reading.pair && q.value != null && q.value + ' ' + q.unit,
        ...deviceDetails(batch.parts, study.prepDevices ?? [], sourceLang),
        batch.stock?.evidence,
        ...batch.notes.filter((note) => !timing.includes(note)),
      ];
      return {
        ...q,
        ...(details ? { value: batch.kWh ?? null, unit: 'kWh' } : {}),
        source: [hasPrimary ? q.source : source, ...annotations].filter(Boolean).join(' · '),
      };
    }
    const prep = [
      {
        activity_id: 'precursor',
        flow_name: 'precursor',
        kind: 'material',
        direction: 'input',
        quantity: quantity('precursor_g'),
      },
      {
        activity_id: 'prep-energy',
        flow_name: 'preparation electricity',
        kind: 'energy',
        direction: 'input',
        quantity: batchElectricity(),
      },
      {
        activity_id: 'wash',
        flow_name: 'wash water',
        kind: 'material',
        direction: 'input',
        quantity: quantity('wash_L'),
      },
    ];
    const energyInput = (key: 'meter_Wh' | 'power_W') => {
      const q = quantity(key);
      const basis =
        mode === 'nameplate'
          ? t(sourceLang, ['nameplate estimate', '铭牌估算'])
          : mode === 'meter'
            ? t(sourceLang, ['meter per run', '每次电表用电量'])
            : '';
      return {
        ...q,
        evidence_class: mode === 'nameplate' ? 'scenario' : q.evidence_class,
        source: [q.source, basis, key === 'power_W' && pending].filter(Boolean).join(' · '),
      };
    };
    const reviewed = review?.reviewRow?.(index);
    const notes = [...(review?.notes.get(index) ?? []), ...timing];
    const basis = runBasis(table, mapping, index);
    if (mode !== 'nameplate' && (basis.raw || basis.override)) {
      notes.push((mapping.pause_min.basisColumn || 'power_basis') + ' → ' + basis.basis);
    }
    const cycle = reviewed ? reviewed.cycle : dutyCycle(table, mapping, index, mode);
    if (cycle?.error) throw Error(at + ' · ' + id + ' · ' + t(lang, cycle.error));
    const mixed = mode === 'average' && (!!study.devices?.length || !!cycle);
    const powerInput =
      mode === 'average' || mode === 'nameplate'
        ? { power: energyInput('power_W'), duration: quantity('time_min') }
        : undefined;
    // Preserve the original elapsed quantity before Quick Audit switches to active minutes.
    const average = powerInput && {
      power: powerInput.power.value,
      duration: powerInput.duration.value,
      cycle,
    };
    const pauseSource = cycle
      ? [
          mapping.time_min.column +
            ' = ' +
            cycle.recorded +
            ' min' +
            (cycle.net ? t(sourceLang, [' net', ' 净运行']) : ''),
          mapping.pause_min.column + ' = ' + cycle.minutes + ' min',
          cycle.average
            ? t(sourceLang, ['full-period average', '全程平均功率'])
            : (basis.basis === 'off'
                ? t(sourceLang, ['confirmed off', '确认断电'])
                : mapping.standby_W.column) +
              ' = ' +
              cycle.watts +
              ' W',
        ].join(' / ')
      : '';
    const calculated = ['measured', 'reported'].includes(study.evidence)
      ? 'calculated'
      : study.evidence;
    if (powerInput && cycle) {
      powerInput.duration = {
        value: cycle.average ? cycle.elapsed : cycle.active,
        unit: 'min',
        source: source + ' · ' + pauseSource,
        evidence_class: calculated,
      };
    }
    if (powerInput && !study.devices?.length && notes.length)
      powerInput.power.source = [powerInput.power.source, ...notes].join(' · ');
    function netElectricity() {
      if (powerInput) {
        const { power, duration } = powerInput;
        const value =
          power.value == null || duration.value == null
            ? null
            : (reviewed?.energy?.kWh ??
              averageEnergy(power.value, duration.value, mapping, cycle).energy.kWh);
        return {
          value,
          unit: 'kWh',
          evidence_class: calculated,
          source: [
            source,
            study.evidence,
            mapping.power_W.column,
            mapping.time_min.column,
            (power.value ?? '?') +
              ' ' +
              power.unit +
              ' × ' +
              (duration.value ?? '?') +
              ' ' +
              duration.unit,
            ...(cycle ? [pauseSource] : []),
          ].join(' · '),
        };
      }
      if (mode !== 'difference') return energyInput('meter_Wh');
      const pair = reviewed?.pair ?? meterDifference(table, mapping, index);
      if (pair.error) throw Error(at + ' · ' + id + ' · ' + t(lang, pair.error));
      return {
        value: pair.kWh,
        unit: 'kWh',
        evidence_class: study.evidence,
        source: source + ' · ' + pair.source,
      };
    }
    // Quick Audit pairs operating power with active duration. Standby is a separate load.
    // Guided LCA maps the same inputs to one treatment-energy exchange.
    const auxiliary: {
      activity_id: string;
      flow_name: string;
      kind: 'energy';
      direction: 'input';
      quantity: {
        value: number | null;
        unit: string;
        evidence_class: string;
        source: string;
      };
    }[] = [];
    // In standby mode, a validated zero-length pause contributes exactly zero
    // even without a power measurement. Omission would look like a missing load.
    if (includeStandby)
      auxiliary.push({
        activity_id: 'treatment-standby',
        flow_name: 'standby electricity',
        kind: 'energy',
        direction: 'input',
        quantity: {
          value: cycle ? cycle.kWh : 0,
          unit: 'kWh',
          source:
            source +
            ' · ' +
            (basis.basis === 'average'
              ? t(sourceLang, [
                  'Standby included in the full-period average. Additional load = 0 kWh.',
                  '全程平均功率已含待机，额外计入 0 kWh。',
                ])
              : pauseSource || mapping.pause_min.column + ' = 0 min'),
          evidence_class: calculated,
        },
      });
    function combinedTreatment() {
      const main = netElectricity();
      const channel = mapping.meter_channel.column;
      const mainRegister =
        !mixed &&
        channel &&
        [
          String(row[indexes.meter_id] ?? ''),
          channel + ' = ' + String(row[indexes.meter_channel] ?? ''),
        ]
          .filter(Boolean)
          .join(' / ');
      const annotations = [!powerInput && pauseSource, mainRegister, ...notes, pending];
      if (!study.devices?.length)
        return { ...main, source: [main.source, ...annotations].filter(Boolean).join(' · ') };
      // A preview can omit an unconvertible meter. Never treat that as missing input.
      const total =
        (mode === 'meter' && !reviewed?.meter ? undefined : reviewed?.combined) ??
        deviceTotal(table, mapping, index, study.devices, main.value, main.unit, average);
      if (total.repeat || total.orphan)
        throw Error(
          at +
            ' · ' +
            id +
            ' · ' +
            t(lang, ['Review duplicate device readings.', '请核对重复计量。']),
        );
      if (total.error === 'coverage') throw Error(at + ' · ' + id + ' · ' + t(lang, coverageError));
      if (total.error || !total.parts)
        throw Error(
          at +
            ' · ' +
            id +
            ' · ' +
            total.error +
            ' · ' +
            t(lang, ['Check device readings and total precision.', '请核对设备读数及合计精度。']),
        );
      const detail = deviceDetails(total.parts, study.devices, sourceLang, mixed);
      if (powerInput && task === 'quick') {
        for (const [i, part] of total.parts.entries()) {
          if (!part.added) continue;
          auxiliary.push({
            activity_id: 'treatment-device-' + (i + 1),
            flow_name: 'electricity · ' + part.label,
            kind: 'energy',
            direction: 'input',
            quantity: {
              value: part.value,
              unit: part.unit,
              evidence_class: study.evidence,
              source: [source, detail[i]].join(' · '),
            },
          });
        }
        powerInput.power.source = [powerInput.power.source, ...detail, ...notes]
          .filter(Boolean)
          .join(' · ');
      }
      const primary =
        main.value === null
          ? t(sourceLang, ['not recorded', '未记录'])
          : main.value + ' ' + main.unit;
      return {
        ...main,
        value: total.kWh,
        unit: 'kWh',
        source: [
          main.source,
          ...(mode === 'difference' ? [] : [primary]),
          ...detail,
          ...annotations,
        ]
          .filter(Boolean)
          .join(' · '),
      };
    }
    const combined = mixed || !powerInput ? combinedTreatment() : undefined;
    const energy = {
      activity_id: 'treatment-energy',
      flow_name: 'treatment electricity',
      kind: 'energy',
      direction: 'input',
      ...(powerInput && (!mixed || task === 'quick') ? powerInput : { quantity: combined }),
    };
    const shared = {
      system: id,
      boundary: study.boundary,
      dry_yield: dry,
      treatment_target: declared(study.target, 'mg'),
    };
    if (task === 'guided') {
      if (!Number.isFinite(study.uses) || study.uses < 1)
        throw Error(t(lang, ['Effective uses must be at least 1.', '有效使用次数至少为 1。']));
      const origin = effectiveUses(table, mapping, index);
      const usesSource =
        origin.kind === 'table' && origin.value === study.uses
          ? source + ' · ' + (table.originalHeaders ?? table.headers)[indexes.effective_uses]
          : origin.kind === 'default' && study.uses === 1
            ? study.source
            : source + ' · ' + t(sourceLang, ['manual effective uses', '手动设定有效使用次数']);
      const draft = {
        ...shared,
        production_target: declared(study.production, 'g'),
        treatment: {
          volume: water,
          influent: cin,
          effluent: cout,
          catalyst_dose: dose,
          effective_uses: {
            ...declared(study.uses, 'uses'),
            source: study.reuseBasis
              ? usesSource + ' · ' + t(sourceLang, reuseBases[study.reuseBasis])
              : usesSource,
          },
        },
        flows: [
          ...prep.map((flow) => ({ ...flow, stage: 'preparation', included: true })),
          { ...energy, stage: 'treatment', included: true },
          ...(['input', 'output'] as const).map((direction) => ({
            activity_id: direction === 'input' ? 'feed' : 'effluent',
            flow_name: direction === 'input' ? 'feed water' : 'effluent water',
            direction,
            stage: 'treatment',
            included: true,
            quantity: direction === 'input' ? water : discharge,
          })),
        ],
      };
      return validateSource(task, jsonText(draft));
    }
    const evidence = (key: Exclude<AuditKey, 'catalyst_recovered_mg'>) => {
      const cell = auditCell(row[indexes[key]], key) ?? extra?.[key];
      if (missing(cell)) return;
      if (typeof cell === 'string' || typeof cell === 'number') return String(cell).trim();
      throw Error(at + ' · ' + key + ' · ' + t(lang, ['Check the record.', '请核对记录。']));
    };
    const fate = destination(evidence('final_recovered_destination'));
    if (!fate)
      throw Error(
        at +
          ' · ' +
          id +
          ' · ' +
          t(lang, [
            'Check catalyst destination (stored, retained, disposed or unknown).',
            '请核对回收去向（留存、已处置或未知）。',
          ]),
      );
    const recovery = recoveryState(table, mapping, index, extra, doseAt);
    let recovered = mapping.catalyst_recovered_mg.column
      ? quantity('catalyst_recovered_mg')
      : declared(null, recovery.target);
    if (recovery.invalid)
      throw Error(
        at +
          ' · ' +
          id +
          ' · ' +
          t(lang, ['Check the recovered mass and unit.', '请核对回收量及单位。']),
      );
    if (recovery.excess) throw Error(at + ' · ' + id + ' · ' + massWarning(recovery.excess, lang));
    if (recovery.value !== undefined && recovery.edit) {
      const prior =
        recovered.value === null
          ? source
          : recovered.source + ' · ' + String(recovery.original) + ' ' + recovered.unit;
      recovered = {
        value: recovery.value,
        unit: recovery.target,
        evidence_class: study.evidence,
        source:
          prior +
          ' · ' +
          t(sourceLang, ['manual recovery', '补录回收量']) +
          ' · ' +
          recovery.edit.text.trim() +
          ' ' +
          recovery.edit.unit,
      };
    }
    const campaign = {
      id,
      geography: evidence('geography'),
      time_scope: evidence('time_scope'),
      calibration: evidence('calibration'),
      record: {
        ...shared,
        catalyst_mass_basis: 'dry',
        initial_catalyst: dose,
        final_recovered_destination: fate,
        preparation_activities: prep,
        cycles: [
          {
            cycle_id: '1',
            catalyst_added: declared(0, dose.unit),
            catalyst_loaded: dose,
            catalyst_recovered: recovered,
            influent_volume: water,
            effluent_volume: discharge,
            influent_concentration: cin,
            effluent_concentration: cout,
            activities: [energy, ...auxiliary],
          },
        ],
      },
    };
    size += JSON.stringify(campaign).length;
    if (size > maxBytes) throw new TaskSizeError(lang);
    campaigns.push(campaign);
  }
  const raw = jsonText({ campaigns });
  if (new TextEncoder().encode(raw).length > maxBytes) throw new TaskSizeError(lang);
  return validateSource(task, raw);
}
