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
export type Gap = { field: string; status: string; detail?: string };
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

// Summarize only the local report, after inspectResult has checked its schema and input hash.
// An unfamiliar nested shape must not turn into a misleading "no gaps" or zero result.
export function auditSummary(report: { campaigns: unknown[]; issues: unknown[] }) {
  const runs = new Map<
    string,
    { id: string; mass: number | null; interval?: number[]; gaps: Gap[]; warnings: string[] }
  >();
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
    runs.set(run.id, { id: run.id, mass, interval, gaps: [], warnings });
  }
  if (!runs.size) return;
  const shared: Gap[] = [];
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
    list.push({
      field: issue.field,
      status: issue.status,
      detail: typeof issue.detail === 'string' ? issue.detail : undefined,
    });
  }
  return { runs: [...runs.values()], shared };
}
