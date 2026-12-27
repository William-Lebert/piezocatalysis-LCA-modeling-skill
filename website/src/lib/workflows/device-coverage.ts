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

// A name identifies candidate columns only. Neither a name nor a meter ID
// establishes whether a device belongs inside the experimental boundary.
export function deviceGroups(table: Table, mapping: Mapping) {
  const groups = new Map<string, Group>();
  const parse = (s?: string) => s?.trim().match(/^(.+?)[\s_([·-]+(kWh|Wh)[)\]]?$/);
  const reserved = new Set(Object.values(mapping).map((m) => m.column));
  for (const [index, column] of table.headers.entries()) {
    if (reserved.has(column)) continue;
    const match = parse(column) ?? parse(table.originalHeaders?.[index]);
    if (!match) continue;
    const [, stem, unit] = match;
    const endpoint = stem.match(
      /^(.+?)(?:[ _-]+(?:meter[ _-]+)?(start|initial|end|final)|[ _-]?(?:电表)?(起始|结束|期初|期末)(?:读数)?)$/i,
    );
    const name = endpoint?.[1] ?? stem;
    const key = name.toLowerCase();
    if (key === 'meter' || key === '电表') continue;
    const part = !endpoint
      ? 'net'
      : /^(start|initial|起始|期初)$/i.test(endpoint[2] ?? endpoint[3])
        ? 'start'
        : 'end';
    const group: Group = groups.get(key) ?? { name, net: [], start: [], end: [] };
    group[part].push({ column, unit: unit as Column['unit'] });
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

export function pendingDevices(table: Table, mapping: Mapping, devices: Device[] = []) {
  const mapped = new Set(
    devices
      .filter((d) => d.scope)
      .flatMap((d) => [d.column, d.register?.start.column, d.register?.end.column]),
  );
  return deviceGroups(table, mapping)
    .filter((g) => [...g.net, ...g.start, ...g.end].some((c) => !mapped.has(c.column)))
    .map((g) => g.name);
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
  conflict: {
    zh: '用电差异（净值 ≠ 起止差 → 采用值）',
    en: 'Electricity conflict (net ≠ difference → used)',
  },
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
  const source = mapping?.rows.find((r) => r.key === 'activity:treatment-energy')?.source;
  if (!source) return '';
  const notes: string[] = [];
  const fields = source.split(' · ');
  for (const [i, field] of fields.entries()) {
    const kind = (Object.keys(reviewLabels) as ReviewKind[]).find((k) =>
      Object.values(reviewLabels[k]).includes(field),
    );
    if (kind && fields[i + 1]) notes.push(meterNote(kind, fields[i + 1], lang));
  }
  return notes.join('\n');
}
