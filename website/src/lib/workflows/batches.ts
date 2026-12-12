import { digest, jsonText, maxBytes, object, readJson } from '../io/files';

export interface BatchCase {
  id: string;
  file: File;
  sha256: string;
  note: string;
}

export interface Pair {
  id: string;
  pc: string;
  ppc: string;
}

export async function readBatchCases(files: File[]) {
  const cases: BatchCase[] = [];
  for (const [index, file] of files.entries()) {
    if (file.size > maxBytes) throw Error('limit');
    const id = 'case-' + (index + 1);
    cases.push({ id, file, sha256: await digest(await file.arrayBuffer()), note: '' });
  }
  return cases;
}

export const caseFilename = (id: string) => id + '-input.json';

export function makeBatch(cases: BatchCase[], water: boolean, pairs: Pair[]) {
  if (!cases.length || cases.some(({ note }) => !note.trim())) throw Error('caseNotes');
  const manifest = {
    schema_version: 'piezolca.foreground-batch/' + (water ? '2' : '1'),
    cases: cases.map(({ id, sha256, note }) => ({
      id,
      input: caseFilename(id),
      sha256,
      license_note: note.trim(),
    })),
  };
  if (!water) return manifest;
  return {
    ...manifest,
    pairs: pairs.map(({ id, pc, ppc }) => {
      if (pc && pc === ppc) throw Error('pairCases');
      return { id, pc: pc || null, ppc: ppc || null };
    }),
  };
}

export type BatchManifest = ReturnType<typeof makeBatch>;
export type BatchEvidence = Awaited<ReturnType<typeof inspectBatchEvidence>>;

export async function inspectBatchEvidence(raw: string, manifest: BatchManifest) {
  const record = readJson(raw);
  if (!object(record)) throw Error('report');
  const hash = await digest(jsonText(manifest));
  if (record.manifest_sha256 !== hash) throw Error('hash manifest_sha256');

  const preflight = record.schema_version === 'piezolca.foreground-batch-preflight/1';
  const summary = preflight ? record : record.summary;
  if (!object(summary) || summary.manifest_sha256 !== hash) throw Error('report');
  const rows = summary.cases;
  const expected = manifest.cases;
  if (
    !Array.isArray(rows) ||
    rows.length !== expected.length ||
    record.case_count !== expected.length
  )
    throw Error('report');
  const cases = rows.map((row, index) => {
    if (!object(row) || row.id !== expected[index].id) throw Error('report');
    const sha = expected[index].sha256;
    if (row.status === 'pass' && row.input_sha256 === sha)
      return { id: expected[index].id, passed: true, reason: '' };
    if (
      row.status === 'failed' &&
      row.expected_input_sha256 === sha &&
      typeof row.reason === 'string'
    )
      return { id: expected[index].id, passed: false, reason: row.reason };
    throw Error('report');
  });
  const failures = cases.filter(({ passed }) => !passed).length;
  if (record.failure_count !== failures || summary.failure_count !== failures)
    throw Error('report');

  if (preflight) return { kind: 'preflight' as const, cases, failures };
  if (
    record.status !== (failures ? 'complete_with_failures' : 'complete') ||
    summary.schema_version !== manifest.schema_version.replace('batch/', 'batch-result/') ||
    summary.lcia_status !== 'NOT_RUN' ||
    !object(summary.comparability)
  )
    throw Error('report');
  const comparisons = summary.comparability;
  const pairs = 'pairs' in manifest ? manifest.pairs : [];
  if (
    'pairs' in manifest &&
    (!Array.isArray(comparisons.pairs) || comparisons.pairs.length !== pairs.length)
  )
    throw Error('report');
  const pairRows = pairs.map((pair, index) => {
    const row = (comparisons.pairs as unknown[])[index];
    if (!object(row) || row.id !== pair.id || row.pc !== pair.pc || row.ppc !== pair.ppc)
      throw Error('report');
    const delta = row.ppc_minus_pc_kwh_per_m3;
    const status = row.status;
    if (
      status === 'operating_difference_evaluated'
        ? typeof delta !== 'number'
        : !['not_evaluated', 'not_comparable'].includes(String(status)) || delta !== null
    )
      throw Error('report');
    return { id: pair.id, status: String(status), delta: typeof delta === 'number' ? delta : null };
  });
  return {
    kind: 'verification' as const,
    cases,
    failures,
    comparability: comparisons,
    pairs: pairRows,
  };
}
