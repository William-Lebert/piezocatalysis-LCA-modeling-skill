import { catalystMode } from './catalyst';
import { sourceRows, type TableInput, type Mapping, type Preparation } from './table-input';
import { object } from '../io/files';
import { t, type Lang, type Pair } from '../site';

const byField: Record<string, Pair> = {
  geography: [
    'Location missing. Record the experimental location and geographic scope.',
    '缺少地域信息。补充实验地点和适用范围。',
  ],
  time_scope: ['Add the dates covered by the experiment.', '补充实验日期和覆盖时段。'],
  calibration: ['Attach the instrument calibration record.', '补充仪器校准记录。'],
  calibration_status: [
    'Calibration unverified. Check the calibration record against the instrument and test date.',
    '校准状态未核实。按仪器编号和实验日期核验校准记录。',
  ],
  final_recovered_destination: [
    'Document where the recovered catalyst went. Do not assume disposal.',
    '查明回收催化剂去向，勿推定为废弃处置。',
  ],
  disposal_mapping: [
    'Identify the disposal process and document the mapping.',
    '补充废弃催化剂处置过程及映射依据。',
  ],
  dependency_reviewed: [
    'Check whether runs share samples or equipment before assuming independence.',
    '核对实验是否共用样品或设备，审查独立性。',
  ],
  distribution_basis_reviewed: [
    'Document the evidence for any assumed distribution.',
    '补充分布假设的依据。',
  ],
};
const byStatus: Record<string, Pair> = {
  invalid_or_incomplete: [
    'Use the reported error to check the cycle inputs.',
    '按报告错误说明核对各循环的输入。',
  ],
  detection_limit_missing_or_invalid: [
    'Check the detection or quantification limit and unit.',
    '核对检出限或定量限及其单位。',
  ],
  unit_mismatch_no_aggregation: [
    'Check units before combining observations.',
    '先核对各次观测单位，再考虑汇总。',
  ],
  mixed_evidence_no_aggregation: [
    'Separate observations by evidence class.',
    '按证据类别拆分观测记录。',
  ],
  missing_in_some_campaigns: [
    'Check which runs recorded this variable.',
    '逐次核对是否记录了该变量。',
  ],
  censored_observation_not_imputed: [
    'Retain the qualifier and limit. Do not substitute zero.',
    '保留删失标记及限值，不以零代替。',
  ],
  missing_observation: [
    'Check for missing measurements. Keep unknown values blank.',
    '回查缺失的实测记录，未知值保留缺测。',
  ],
  insufficient_exact_repeats: [
    'Collect more exact replicate measurements.',
    '补充有确切数值的重复观测。',
  ],
  insufficient_paired_records: [
    'Collect paired measurements of power and duration.',
    '补充同次实验配对的功率与时长记录。',
  ],
};
type Location = { id: string; source: string };
export type Gap = {
  field: string;
  status: string;
  detail?: string;
  locations?: Location[];
};

const warningNotes = new Map([
  [
    'Exact positive campaign removal unavailable; no functional-unit scaling is calculated.',
    '缺少确定的正去除量，无法按功能单位折算。',
  ],
  [
    'Fresh catalyst allocation unavailable; preparation amounts remain unknown.',
    '无法分配新鲜催化剂，制备用量未知。',
  ],
  [
    'Catalyst masses are not declared dry; they cannot be divided by dry yield without conversion.',
    '催化剂未声明为干基，换算前不能用干产量折算。',
  ],
  ['Some catalyst continuity checks are unavailable.', '部分催化剂连续性检查无法完成。'],
  ['Final recovered catalyst destination is unknown.', '最终回收催化剂去向未知。'],
  ['Final disposal amount is unavailable on a dry mass basis.', '无法确定干基最终处置量。'],
  [
    'Catalyst losses are unaccounted mass; their destination is not assumed.',
    '催化剂损失为未核清质量，未推定去向。',
  ],
  ['Some included inventory amounts are unknown.', '部分纳入清单的用量未知。'],
]);
export function warningNote(warning: string) {
  return (
    warningNotes.get(warning) ??
    (warning.endsWith(': repeated flow in one stage/cycle; check double counting.')
      ? '同一阶段或循环存在重复流，请核对是否重复计入。'
      : undefined)
  );
}

// Link only explicit, unambiguous missing observations. Never infer them from a falsy value.
function missingLocations(variables: unknown, ids: Set<string>) {
  const locations = new Map<string, Location[]>();
  const seen = new Set<string>();
  if (!Array.isArray(variables)) return locations;
  for (const variable of variables) {
    if (!object(variable) || typeof variable.field !== 'string') continue;
    const field = variable.field;
    if (seen.has(field)) {
      locations.delete(field);
      continue;
    }
    seen.add(field);
    if (!Array.isArray(variable.observations)) continue;
    const matches: Location[] = [];
    const observed = new Set<string>();
    for (const item of variable.observations) {
      if (
        !object(item) ||
        typeof item.campaign !== 'string' ||
        !ids.has(item.campaign) ||
        observed.has(item.campaign)
      )
        break;
      observed.add(item.campaign);
      if (item.qualifier === 'missing' && item.value === null)
        matches.push({
          id: item.campaign,
          source: typeof item.source === 'string' ? item.source : '',
        });
    }
    if (observed.size === variable.observations.length && matches.length)
      locations.set(field, matches);
  }
  return locations;
}
export function advice({ field, status }: Gap, lang: Lang) {
  return t(
    lang,
    Object.hasOwn(byField, field)
      ? byField[field]
      : Object.hasOwn(byStatus, status)
        ? byStatus[status]
        : ['Check the original observation and its source.', '核查原始观测和来源，补充相应记录。'],
  );
}

// Only convert reported dry masses. The CLI owns the balance, especially for missing observations.
function catalystBalance(result: Record<string, unknown> | null) {
  if (result?.catalyst_mass_basis !== 'dry' || result.cycle_count !== 1) return;
  if (
    result.fresh_catalyst_g !== undefined &&
    result.fresh_catalyst_g !== result.initial_catalyst_g
  )
    return;
  function mg(value: unknown) {
    return typeof value === 'number' && value >= 0 && Number.isFinite(value * 1000)
      ? Number((value * 1000).toPrecision(12))
      : null;
  }
  const dose = mg(result.initial_catalyst_g);
  const recovered = mg(result.final_recovered_g);
  const destination = result.final_recovered_destination;
  return {
    dose,
    recovered,
    unaccounted: dose === null || recovered === null ? null : mg(result.unaccounted_catalyst_g),
    destination: destination === 'disposed' || destination === 'retained' ? destination : 'unknown',
  };
}

export type AuditRun = {
  id: string;
  mass: number | null;
  interval?: number[];
  gaps: Gap[];
  warnings: string[];
  balance?: ReturnType<typeof catalystBalance>;
};

// Only use a hash-checked report paired with this physical source row, never a matching name alone.
export function linkedAuditRun(
  report: string | undefined,
  quick: Preparation | undefined,
  input: TableInput,
  mapping: Mapping,
  row: number,
) {
  if (!report || !quick || row < 0) return;
  if (quick.input !== input && (!input.fileSha256 || input.fileSha256 !== quick.input.fileSha256))
    return;
  const table = input.table;
  const basis = catalystMode(table, mapping, row);
  if (basis !== catalystMode(quick.input.table, quick.mapping, row)) return;
  const keys: (keyof Mapping)[] = ['run'];
  if (basis === 'loading') {
    if (!!quick.mapping.dose_volume_L.column !== !!mapping.dose_volume_L.column) return;
    keys.push('catalyst_loading_mg_L', mapping.dose_volume_L.column ? 'dose_volume_L' : 'volume_L');
  } else keys.push('catalyst_g');
  for (const key of keys) {
    const a = quick.mapping[key],
      b = mapping[key];
    if (
      a.unit !== b.unit ||
      quick.input.table.headers.indexOf(a.column) !== table.headers.indexOf(b.column)
    )
      return;
  }
  const rows = sourceRows(quick);
  const id = String(table.rows[row]?.[table.headers.indexOf(mapping.run.column)] ?? '').trim();
  if (!rows || rows.get(id) !== row) return;
  const summary = auditSummary(JSON.parse(report));
  if (
    !summary ||
    summary.runs.length !== rows.size ||
    !summary.runs.every((run) => rows.has(run.id))
  )
    return;
  return summary.runs.find((run) => run.id === id);
}

// Summarize only the local report, after inspectResult has checked its schema and input hash.
// An unfamiliar nested shape must not turn into a misleading "no gaps" or zero result.
export function auditSummary(report: {
  campaigns: unknown[];
  issues: unknown[];
  variables?: unknown;
}) {
  const runs = new Map<string, AuditRun>();
  for (const run of report.campaigns) {
    if (!object(run) || typeof run.id !== 'string' || !run.id.trim() || runs.has(run.id)) return;
    const result = run.campaign;
    if (result !== null && !object(result)) return;
    const mass = result?.apparent_removal_mg ?? null;
    if (mass !== null && (typeof mass !== 'number' || !Number.isFinite(mass))) return;
    const bounds = result?.apparent_removal_interval_mg;
    const interval =
      mass === null &&
      Array.isArray(bounds) &&
      bounds.length === 2 &&
      bounds.every(Number.isFinite) &&
      bounds[0] <= bounds[1]
        ? bounds
        : undefined;
    const warnings = run.warnings ?? [];
    if (!Array.isArray(warnings) || !warnings.every((w) => typeof w === 'string')) return;
    runs.set(run.id, {
      id: run.id,
      mass,
      interval,
      gaps: [],
      warnings,
      balance: catalystBalance(result),
    });
  }
  if (!runs.size) return;
  const shared: Gap[] = [];
  const missing = missingLocations(report.variables, new Set(runs.keys()));
  for (const issue of report.issues) {
    if (!object(issue) || typeof issue.field !== 'string' || typeof issue.status !== 'string')
      return;
    const list =
      issue.campaign === undefined
        ? shared
        : typeof issue.campaign === 'string'
          ? runs.get(issue.campaign)?.gaps
          : undefined;
    if (!list) return;
    const matches =
      list === shared && issue.status === 'missing_observation'
        ? missing.get(issue.field)
        : undefined;
    list.push({
      locations:
        matches && (issue.count === undefined || issue.count === matches.length)
          ? matches
          : undefined,
      field: issue.field,
      status: issue.status,
      detail: typeof issue.detail === 'string' ? issue.detail : undefined,
    });
  }
  return { runs: [...runs.values()], shared };
}

// Keep issue counts distinct from affected runs. Shared findings stay in their own section.
export function groupRunGaps(runs: { id: string; gaps: Gap[] }[]) {
  const groups = new Map<string, { gap: Gap; count: number; ids: Set<string> }>();
  for (const run of runs) {
    for (const gap of run.gaps) {
      const key = JSON.stringify([gap.field, gap.status]);
      const group = groups.get(key) ?? {
        gap,
        count: 0,
        ids: new Set<string>(),
      };
      group.count++;
      group.ids.add(run.id);
      groups.set(key, group);
    }
  }
  return groups;
}

const fieldNames = new Map<string, Pair>([
  ['geography', ['Experiment location', '实验地点']],
  ['time_scope', ['Study period', '实验时间范围']],
  ['calibration', ['Calibration record', '校准记录']],
  ['calibration_status', ['Calibration status', '校准状态']],
  ['final_recovered_destination', ['Recovered catalyst destination', '回收催化剂去向']],
  ['disposal_mapping', ['Disposal mapping', '处置映射']],
  ['cyclic_foreground', ['Cycle inputs', '循环输入']],
]);
export function gapName(gap: Gap, lang: Lang) {
  const name = fieldNames.get(gap.field);
  return name ? t(lang, name) : gap.field || gap.status;
}

const statusLabels = new Map<string, Pair>([
  ['final_catalyst_route_unconfirmed', ['Disposal route unconfirmed', '处置路径未确认']],
  ['missing', ['Missing', '缺失']],
  ['not_verified', ['Unverified', '未核实']],
  ['unknown', ['Unknown', '未知']],
  ['invalid_or_incomplete', ['Invalid or incomplete', '无效或不完整']],
  ['not_confirmed', ['Unconfirmed', '未确认']],
  ['missing_observation', ['Missing observation', '缺测']],
]);
export function gapStatus(gap: Gap, lang: Lang) {
  const label = statusLabels.get(gap.status);
  return label ? t(lang, label) : gap.status;
}
