import type { Table } from '../io/table';
import type { Lang } from '../site';
import type { Device, Mapping } from './table-input';

type Column = { column: string; unit: 'Wh' | 'kWh' };
export type ReadingSource = 'net' | 'difference';
export type Register = {
  start: Column;
  end: Column;
  source: ReadingSource;
  byRow?: Record<number, ReadingSource>;
};

export function sourceAt(device: Device, index: number) {
  return device.register?.byRow?.[index] ?? device.register?.source;
}
type Group = { name: string; net: Column[]; start: Column[]; end: Column[] };

// Reserve explicitly labelled batch readings even after a column rename or unmapping.
// A device name such as "oven" alone says nothing about its stage.
export function preparationField(name?: string) {
  const header = name?.trim();
  if (!header) return;
  if (/^(?:prep(?:aration)?_meter_id|制备电表编号)$/i.test(header)) return 'prep_meter_id';
  if (
    /^(?:prep(?:aration)?_(?:meter_)?channel(?:_id)?|制备(?:电表|主表)?通道(?:编号)?)$/i.test(
      header,
    )
  )
    return 'prep_meter_channel';
  if (/^(?:prep(?:aration)?_batch_id|制备批次(?:编号)?)$/i.test(header)) return 'prep_batch_id';
  const match = header.match(
    /^(?:prep(?:aration)?(?:[ _-]meter)?|制备(?:电表|用电)?)[ _-]?(?:(start|initial|起始(?:读数)?|期初|end|final|结束(?:读数)?|期末|net|净用电)[ _-]?)?(kWh|Wh|MJ)$/i,
  );
  if (!match) return;
  const [, part, unit] = match;
  if (!part || /^(net|净用电)$/i.test(part)) return 'prep_kWh';
  if (unit.toUpperCase() === 'MJ') return;
  return /^(start|initial|起始|期初)/i.test(part) ? 'prep_start_kWh' : 'prep_end_kWh';
}

// A second explicitly labelled batch device is still a candidate, but only for preparation.
// Check both names so renaming a column cannot change its stage.
export function batchColumn(table: Table, column: string) {
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  return [column, original].some(
    (name) =>
      name &&
      !preparationField(name) &&
      /^(?:prep(?:aration)?[ _-]|制备)/i.test(name.trim()) &&
      devicePart(name),
  );
}

function devicePart(header?: string, exactUnitCase = false) {
  const match = header?.trim().match(/^(.+?)[\s_([·-]+(kWh|Wh)[)\]]?$/i);
  if (!match) return;
  const [, stem, suffix] = match;
  const unit: Column['unit'] = suffix.toLowerCase() === 'kwh' ? 'kWh' : 'Wh';
  if (exactUnitCase && suffix !== unit) return;
  const endpoint = stem.match(
    /^(.+?)(?:[ _-]+(?:meter[ _-]+)?(start|initial|end|final)|[ _-]?(?:电表)?(起始|结束|期初|期末)(?:读数)?)$/i,
  );
  const name = endpoint?.[1] ?? stem;
  const part: 'net' | 'start' | 'end' = !endpoint
    ? 'net'
    : /^(start|initial|起始|期初)$/i.test(endpoint[2] ?? endpoint[3])
      ? 'start'
      : 'end';
  return { name, part, unit };
}

export function preparationColumns(table: Table, mapping: Mapping, exactUnitCase = false) {
  const reserved = new Set(
    [mapping.prep_kWh.column, mapping.prep_start_kWh.column, mapping.prep_end_kWh.column].filter(
      Boolean,
    ),
  );
  const stems = new Set<string>();
  // Manual preparation mapping also reserves sibling readings of that device.
  const headers = table.headers.map((column, i) => [column, table.originalHeaders?.[i]]);
  for (const [i, names] of headers.entries()) {
    const column = table.headers[i];
    if (!reserved.has(column) && !names.some(preparationField)) continue;
    reserved.add(column);
    for (const name of names) {
      const stem = devicePart(name, exactUnitCase)?.name.toLowerCase();
      if (stem) stems.add(stem);
    }
  }
  for (const [i, names] of headers.entries())
    if (names.some((h) => stems.has(devicePart(h, exactUnitCase)?.name.toLowerCase() ?? '')))
      reserved.add(table.headers[i]);
  return reserved;
}

// A name identifies candidate columns only. Neither a name nor a meter ID
// establishes whether a device belongs inside the experimental boundary.
export function deviceGroups(
  table: Table,
  mapping: Mapping,
  reserved?: Set<string>,
  exactUnitCase = false,
) {
  reserved ??= preparationColumns(table, mapping, exactUnitCase);
  const groups = new Map<string, Group>();
  for (const m of Object.values(mapping)) reserved.add(m.column);
  for (const [index, column] of table.headers.entries()) {
    if (reserved.has(column)) continue;
    const match =
      devicePart(column, exactUnitCase) ??
      devicePart(table.originalHeaders?.[index], exactUnitCase);
    if (!match) continue;
    const { name, part, unit } = match;
    const key = name.toLowerCase();
    if (key === 'meter' || key === '电表') continue;
    const group: Group = groups.get(key) ?? { name, net: [], start: [], end: [] };
    group[part].push({ column, unit });
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function registerFor(group: Group): Register | undefined {
  if (group.start.length !== 1 || group.end.length !== 1 || group.net.length > 1) return;
  return {
    start: group.start[0],
    end: group.end[0],
    source: group.net.length ? 'net' : 'difference',
  };
}

export function deviceColumns(d: Device) {
  return [
    d.column,
    d.register?.start.column,
    d.register?.end.column,
    d.meterColumn,
    d.channelColumn,
  ];
}

export function pendingDeviceGroups(
  table: Table,
  mapping: Mapping,
  devices: Device[] = [],
  legacyCoverage = false,
  exactUnitCase = false,
) {
  const mapped = new Set(
    devices
      .filter((d) => d.scope)
      .flatMap((d) => [d.column, d.register?.start.column, d.register?.end.column]),
  );
  // Before batch meters existed, omitted endpoints appeared in the source text.
  // Reproduce that text for old project hashes only, never for device selection.
  const reserved = legacyCoverage ? new Set<string>() : undefined;
  return deviceGroups(table, mapping, reserved, exactUnitCase).filter((g) =>
    [...g.net, ...g.start, ...g.end].some((c) => !mapped.has(c.column)),
  );
}

export function pendingDevices(...args: Parameters<typeof pendingDeviceGroups>) {
  return pendingDeviceGroups(...args).map((g) => g.name);
}

const warning = { zh: '设备覆盖待核实', en: 'Device coverage pending' };
export function coverageNote(names: string[], lang: Lang) {
  if (!names.length) return '';
  return warning[lang] + ' · ' + names.join(', ');
}

// The existing treatment electricity source travels through both CLI tools.
// Read warnings only, never infer successful coverage from a source string.
export function mappingWarning(
  mapping: { rows: { key: string; source: string }[] } | undefined,
  lang: Lang,
) {
  const source = mapping?.rows.find((r) => r.key === 'activity:treatment-energy')?.source;
  if (!source) return '';
  for (const label of Object.values(warning)) {
    const marker = ' · ' + label + ' · ';
    const at = source.lastIndexOf(marker);
    if (at >= 0)
      return coverageNote([source.slice(at + marker.length).split('; duration:')[0]], lang);
  }
  return '';
}

// Use the existing source field. A warning is advisory; its absence proves nothing.
export const reviewLabels = {
  doseUnit: {
    zh: '催化剂单位冲突，请更正映射并重新核验',
    en: 'Catalyst unit conflict. Correct the mapping and recheck',
  },
  dose: { zh: '催化剂称量与浓度折算不一致', en: 'Weighed dose differs from loading × volume' },
  reuseUpstream: { zh: '上游复用待核对', en: 'Upstream reuse needs review' },
  treatmentWindow: {
    zh: '实际处理时段待核对',
    en: 'Check actual treatment window',
  },
  powerBasis: { en: 'Check power basis against the source', zh: '核对原表功率口径' },
  powerGap: {
    zh: '电表与功率法不一致，核对暂停及计量范围',
    en: 'Meter vs power mismatch. Check pauses and scope',
  },
  durationGap: {
    zh: '处理时长超出投加至回收窗口',
    en: 'Treatment exceeds dosing-to-recovery window',
  },
  recoveryOrder: { zh: '回收完成早于投加', en: 'Recovery completed before dosing' },
  timePending: { zh: '时间待核', en: 'Time pending' },
  reuseOrder: { zh: '复用早于来源实验', en: 'Reuse predates the source run' },
  recoveryLeft: {
    zh: '回收后去向未闭合，请核对剩余量',
    en: 'Unallocated recovery. Check the remaining mass',
  },
  recoveryOver: { zh: '各去向合计超出回收量', en: 'Total allocations exceed recovery' },
  reuseOver: { zh: '复用量超出回收量', en: 'Reuse exceeds recovery' },
  reuseBalance: {
    zh: '投入差额，核对新领量与复用量',
    en: 'Dose discrepancy. Check fresh and reused mass',
  },
  reuseSource: {
    zh: '复用来源缺失、重复或批次不符',
    en: 'Missing, ambiguous or cross-batch reuse source',
  },
  reuseDisposed: { zh: '复用来源已标为处置', en: 'Reuse source marked disposed' },
  reuseCycle: { zh: '复用来源循环引用', en: 'Circular reuse reference' },
  reusePending: { zh: '复用记录待核对', en: 'Check reuse records' },
  withdrawal: { zh: '同批催化剂超量领用', en: 'Batch catalyst overdraw' },
  withdrawalEstimate: {
    zh: '同批催化剂可能超量领用（按每行新领试算）',
    en: 'Possible batch overdraw (fresh charge per row)',
  },
  withdrawalReview: {
    zh: '同批领用待核对，请补充新领量与库存依据',
    en: 'Check withdrawals and available stock for this batch',
  },
  conflict: {
    zh: '用电差异（净值 ≠ 起止差 → 采用值）',
    en: 'Electricity conflict (net ≠ difference → used)',
  },
  preparation: {
    zh: '制备用电差异（每批净值 ≠ 起止差 → 采用值）',
    en: 'Preparation conflict per batch (net ≠ difference → used)',
  },
  batch: { zh: '同批制备用电冲突', en: 'Preparation batch conflict' },
  batchSource: { zh: '同批制备设备来源不一致', en: 'Preparation source differs within batch' },
  stageOverlap: {
    zh: '制备与处理跨阶段读数重叠（请核对是否重复计量）',
    en: 'Preparation and treatment overlap (check for double counting)',
  },
  yield_g: { zh: '同批干产量冲突', en: 'Batch dry yield conflict' },
  precursor_g: { zh: '同批前驱体用量冲突', en: 'Batch precursor conflict' },
  wash_L: { zh: '同批洗水用量冲突', en: 'Batch wash water conflict' },
  batchRepeat: { zh: '制备电表跨批重复计量', en: 'Repeated preparation interval across batches' },
  batchOverlap: {
    zh: '制备电表跨批读数重叠',
    en: 'Overlapping preparation readings across batches',
  },
  prepReading: { zh: '制备电表读数待核对', en: 'Check preparation readings' },
  repeat: { zh: '重复读数区间', en: 'Repeated interval' },
  overlap: { zh: '读数重叠', en: 'Overlapping readings' },
  backward: { zh: '读数回退', en: 'Reading moved backward' },
  gap: { zh: '读数间断', en: 'Gap between readings' },
  id: { zh: '表号缺失，未核查', en: 'Missing meter ID, not screened' },
  channel: { zh: '通道缺失，未核查', en: 'Missing channel, not screened' },
  reading: { zh: '起止读数待核对', en: 'Check meter endpoints' },
};
export type ReviewKind = keyof typeof reviewLabels;
export function meterNote(kind: ReviewKind, detail: string, lang: Lang) {
  return reviewLabels[kind][lang] + ' · ' + detail;
}

export function mappingMeterNote(mapping: Parameters<typeof mappingWarning>[0], lang: Lang) {
  const notes: string[] = [];
  for (const { key, source } of mapping?.rows ?? []) {
    if (key !== 'activity:treatment-energy' && key !== 'activity:prep-energy') continue;
    const fields = source.split(' · ');
    for (const [i, field] of fields.entries()) {
      const kind = (Object.keys(reviewLabels) as ReviewKind[]).find((k) =>
        Object.values(reviewLabels[k]).includes(field),
      );
      if (kind && fields[i + 1]) notes.push(meterNote(kind, fields[i + 1], lang));
    }
  }
  return notes.join('\n');
}
