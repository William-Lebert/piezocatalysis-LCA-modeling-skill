import type { contributionBook } from './contributions';
import { digest, maxBytes, object, readJson } from './files';
import { readLinks, targetMapping } from '../workflows/foreground-mapping';

type Book = ReturnType<typeof contributionBook>;
export type Evidence = { value: unknown; hash: string };
export async function evidenceFile(file: File): Promise<Evidence> {
  if (file.size > maxBytes) throw Error('limit');
  const bytes = await file.arrayBuffer();
  const value = readJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  return { value, hash: await digest(bytes) };
}

// Match the native export to the read-only IPC result, including zero rows.
// No absolute tolerance: zero must stay distinguishable from a small result.
function agrees(value: unknown, expected: number) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value - expected) <= 1e-9 * Math.max(Math.abs(value), Math.abs(expected))
  );
}
function matchesImpacts(book: Book, impacts: unknown) {
  // series(id) requires one matching total per direct category. Also exclude extra totals.
  if (
    !Array.isArray(impacts) ||
    impacts.length !== book.categories.length ||
    impacts.length !== book.impactCount
  )
    return false;
  const remaining = new Set(book.categories.map((c) => c.id));
  for (const impact of impacts) {
    if (!object(impact) || !object(impact.category) || !Array.isArray(impact.contributions))
      return false;
    const category = impact.category;
    const id = category['@id'];
    if (typeof id !== 'string' || !remaining.delete(id)) return false;
    const series = book.series(id);
    if (
      category.name !== series.name ||
      category.refUnit !== series.unit ||
      !agrees(impact.amount, series.total) ||
      !object(impact.reconciliation) ||
      impact.reconciliation.within_tolerance !== true
    )
      return false;
    const rows = new Map(series.rows.map((row) => [row.id, row]));
    for (const item of impact.contributions) {
      if (!object(item) || !object(item.techFlow) || !object(item.techFlow.provider)) return false;
      const provider = item.techFlow.provider;
      const key = provider['@id'];
      if (typeof key !== 'string') return false;
      const row = rows.get(key);
      if (!row || row.name !== provider.name || !agrees(item.amount, row.amount)) return false;
      rows.delete(key);
    }
    if (rows.size) return false;
  }
  return true;
}

const uuid = (id: unknown): id is string =>
  typeof id === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

function inspectPlot(book: Book, foreground: Evidence, links: Evidence, calculation: Evidence) {
  const mapping = targetMapping(foreground.value, foreground.hash);
  if (!mapping?.targetUnit.trim() || mapping.target <= 0 || !Number.isFinite(mapping.target))
    throw Error('foreground');
  const report = readLinks(links.value, mapping);
  const result = calculation.value;
  if (
    !object(result) ||
    !object(result.target) ||
    !object(result.setup) ||
    !object(result.setup.target) ||
    result.setup.target['@type'] !== 'ProductSystem' ||
    !uuid(report.uuid) ||
    result.target['@type'] !== 'ProductSystem' ||
    result.target['@id'] !== report.uuid ||
    result.setup.target['@id'] !== report.uuid ||
    result.target.name !== report.system ||
    report.system !== book.system
  )
    throw Error('system');
  const method = result.impact_method;
  if (
    !object(method) ||
    method['@type'] !== 'ImpactMethod' ||
    !uuid(method['@id']) ||
    method.name !== book.method ||
    !object(result.setup.impactMethod) ||
    result.setup.impactMethod['@type'] !== 'ImpactMethod' ||
    result.setup.impactMethod['@id'] !== method['@id']
  )
    throw Error('method');
  const match = /^(\S+)\s+(.+)$/.exec(book.referenceAmount.trim());
  if (
    !match ||
    typeof result.functional_unit_user_asserted !== 'string' ||
    !result.functional_unit_user_asserted.trim() ||
    !Number.isFinite(Number(match[1])) ||
    Number(match[1]) !== result.setup.amount ||
    match[2] !== result.unit_label_user_asserted
  )
    throw Error('amount');
  const ref = report.reference;
  if (
    ref &&
    (ref.amount !== result.setup.amount ||
      ref.unit !== result.unit_label_user_asserted ||
      !object(result.setup.unit) ||
      result.setup.unit['@id'] !== ref.unitId ||
      !object(result.setup.flowProperty) ||
      result.setup.flowProperty['@id'] !== ref.propertyId)
  )
    throw Error('amount');
  if (!matchesImpacts(book, result.impacts)) throw Error('results');
  const missing: string[] = [];
  for (const [key, row] of report.rows) {
    if (row.status !== 'linked') missing.push(key);
    else if (
      row.actual[0] !== row.selected ||
      book.processes.filter((p) => p.name === row.selected).length !== 1
    )
      throw Error('provider');
  }
  // A system UUID survives edits. Only a fresh IPC calculation can bind the exact
  // link report (including its model snapshot) to the checked workbook.
  if (result.foreground_links_sha256 == null) throw Error('unbound');
  if (result.foreground_links_sha256 !== links.hash) throw Error('stale');
  const proof = {
    quantities_checked: report.checked,
    quantity_conflicts: report.conflicts,
    status: report.conflicts.length
      ? ('mismatch' as const)
      : missing.length
        ? ('incomplete' as const)
        : ('matched' as const),
    linked: report.rows.size - missing.length,
    total: report.rows.size,
    unresolved: missing,
    system_uuid: report.uuid,
    method_uuid: method['@id'],
    functional_unit_user_asserted: result.functional_unit_user_asserted,
    foreground_target: { amount: mapping.target, unit: mapping.targetUnit },
    foreground_sha256: foreground.hash,
    links_sha256: links.hash,
    calculation_sha256: calculation.hash,
  };
  return { proof, mapping };
}
export function verifyPlot(...args: Parameters<typeof inspectPlot>) {
  return inspectPlot(...args).proof;
}
export type PlotSource =
  | ReturnType<typeof verifyPlot>
  | { status: 'unverified' | 'mismatch'; snapshot?: 'unbound' | 'stale' };

export type EvidenceSet = Evidence[] | 'reading' | 'invalid';
export function reviewSource(
  book: Book | undefined,
  files: EvidenceSet,
): {
  proof: PlotSource;
  reason?: string;
  mapping?: ReturnType<typeof targetMapping>;
  digests?: { expected: string; selected: string };
} {
  if (!book || files === 'reading' || files.length === 0)
    return { proof: { status: 'unverified' } };
  if (files === 'invalid') return { proof: { status: 'mismatch' }, reason: 'file' };
  // Keep display-only provenance out of the exported plot evidence.
  const [foreground, links, calculation] = files;
  const expected = object(calculation?.value) ? calculation.value.foreground_links_sha256 : null;
  const digests =
    typeof expected === 'string' && /^[a-f0-9]{64}$/.test(expected)
      ? { expected, selected: links.hash }
      : undefined;
  try {
    const { proof, mapping } = inspectPlot(book, foreground, links, calculation);
    return { proof, digests, mapping };
  } catch (e) {
    if (e instanceof Error && (e.message === 'unbound' || e.message === 'stale'))
      return {
        proof: { status: e.message === 'stale' ? 'mismatch' : 'unverified', snapshot: e.message },
        reason: e.message,
        digests: e.message === 'stale' ? digests : undefined,
      };
    return {
      proof: { status: 'mismatch' },
      reason: (e instanceof Error && e.message) || 'foreground',
    };
  }
}

export function sourceLabel(source: PlotSource, lang: 'en' | 'zh') {
  const zh = lang === 'zh';
  if ('snapshot' in source && source.snapshot)
    return source.snapshot === 'stale'
      ? zh
        ? '连接报告不匹配 · 用量未核验'
        : 'Connection report mismatch · amounts unverified'
      : zh
        ? '缺少模型核验记录 · 用量未核验'
        : 'Model snapshot missing · amounts unverified';
  if (source.status === 'unverified') return zh ? '背景连接未核验' : 'Background links unverified';
  if (!('linked' in source))
    return zh ? '来源不匹配 · 背景连接未核验' : 'Source mismatch · background links unverified';
  const count = source.linked + '/' + source.total;
  if (source.quantity_conflicts.length)
    return (zh ? '用量不一致 · 背景连接 ' : 'Quantity mismatch · background links ') + count;
  const quantities =
    source.quantities_checked === source.total
      ? zh
        ? ' · 用量一致'
        : ' · amounts match'
      : zh
        ? ' · 用量未全部核验'
        : ' · amounts not fully checked';
  return (
    (source.status === 'matched'
      ? zh
        ? '核算文件相符 · 背景连接 '
        : 'Calculation files agree · background links '
      : zh
        ? '背景连接不完整 '
        : 'Incomplete background links ') +
    count +
    quantities
  );
}
