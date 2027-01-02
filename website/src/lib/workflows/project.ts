import { basisColumn } from './run-basis';
import { catalystFields, recoveryFields, reuseFields, unsafeDoseUnit } from './catalyst';
import { pendingDevices } from './device-coverage';
import {
  digest,
  jsonText,
  localDocument,
  localText,
  maxBytes,
  object,
  readJson,
} from '../io/files';
import { inspectCsv, mapFields, readTable, type Table } from '../io/table';
import type { Lang } from '../site';
import { linkedAuditRun } from './audit';
import { inspectResult } from './handoff';
import {
  fields,
  meterColumns,
  meterNotes,
  reuseBases,
  scopes,
  rowScopes,
  type Device,
  type ReuseBasis,
  makeTaskInput,
  TaskSizeError,
  type Addition,
  type LimitKind,
  type Mapping,
  type MainSources,
  type Preparation,
  type SourceFormat,
  type ReuseFormat,
  type TableTask,
} from './table-input';

const schema = 'piezolca.research-project/1';
const tasks = ['quick', 'guided'] as const;
type ByTask<T> = Partial<Record<TableTask, T>>;
export type ProjectState = {
  active: TableTask;
  prepared: ByTask<Preparation>;
  drafts: ByTask<string>;
  reports: ByTask<string>;
  review: boolean;
};

export function projectTasks(active: TableTask, prepared: ByTask<Preparation>) {
  const source = prepared[active]?.input.fileSha256;
  return tasks.filter((task) => source && prepared[task]?.input.fileSha256 === source);
}

// The original file stays separate. Rebuild from those bytes rather than trusting
// serialized rows, task inputs or a previously rendered audit summary.
export async function saveProject(state: ProjectState, build: string) {
  const { active, prepared, drafts, reports, review } = state;
  const selected = prepared[active];
  if (!selected?.input.fileSha256) throw Error('project');
  const records: ByTask<unknown> = {};
  for (const task of projectTasks(active, prepared)) {
    const entry = prepared[task];
    const raw = drafts[task];
    if (!entry || !raw) throw Error('project');
    const { input, mapping, study, additions, row, sourceLang } = entry;
    records[task] = {
      name: input.name,
      headers: input.table.headers,
      originals: input.table.originalHeaders,
      mapping,
      row,
      sourceLang,
      study: { ...study, limits: Array.from(study.limits ?? []) },
      additions: Array.from(additions ?? []),
      input_sha256: await digest(raw),
      report: reports[task] ? readJson(reports[task]) : null,
    };
  }
  const project = {
    active,
    build,
    source_sha256: selected.input.fileSha256,
    records,
    review: !!records.guided && review,
  };
  const text = JSON.stringify({ schema, project, sha256: await digest(JSON.stringify(project)) });
  if (new TextEncoder().encode(text).length > maxBytes) throw Error('limit');
  return text;
}

function check(valid: unknown): asserts valid {
  if (!valid) throw Error('project');
}

function rowMap<T>(rows: unknown, count: number, valid: (value: unknown) => boolean) {
  check(Array.isArray(rows));
  const result = new Map<number, T>();
  for (const entry of rows) {
    check(Array.isArray(entry) && entry.length === 2);
    const [index, value] = entry;
    check(
      Number.isInteger(index) && index >= 0 && index < count && !result.has(index) && valid(value),
    );
    result.set(index, value);
  }
  return result;
}

function validAddition(value: unknown) {
  return (
    object(value) &&
    Object.entries(value).every(([key, edit]) => {
      if (key === 'meter' || key === 'recovery')
        return (
          object(edit) &&
          typeof edit.text === 'string' &&
          typeof edit.column === 'string' &&
          (key === 'meter' ? ['Wh', 'kWh'] : ['mg', 'g', 'kg']).some((unit) => edit.unit === unit)
        );
      return (
        ['geography', 'time_scope', 'calibration', 'final_recovered_destination'].includes(key) &&
        typeof edit === 'string'
      );
    })
  );
}

function prepareRecord(
  data: Record<string, unknown>,
  task: TableTask,
  tables: Table[],
  fileSha256: string,
): Preparation {
  const { name, headers, originals, mapping, row, sourceLang, study } = data;
  check(typeof name === 'string' && name && Array.isArray(headers) && object(mapping));
  const original = tables.find(
    (t) => JSON.stringify(t.originalHeaders ?? t.headers) === JSON.stringify(originals ?? headers),
  );
  check(original);
  const table = mapFields(original, headers);
  if (originals) table.originalHeaders = original.originalHeaders ?? original.headers;
  check(
    typeof row === 'number' &&
      Number.isInteger(row) &&
      row >= (task === 'quick' ? -1 : 0) &&
      row < table.rows.length,
  );
  check(sourceLang === 'zh' || sourceLang === 'en');
  // Version 1 projects saved before meter grouping have no explicit selection.
  if (!Object.hasOwn(mapping, 'meter_id')) {
    const ids = meterColumns(table);
    mapping.meter_id = { column: ids.length === 1 ? ids[0] : '', unit: '' };
  }
  if (!Object.hasOwn(mapping, 'meter_channel')) mapping.meter_channel = { column: '', unit: '' };
  // Keep the inputs of version 1 projects unchanged until the user remaps them.
  for (const key of [
    'recovery_completed_at',
    'dosed_at',
    'prep_batch_id',
    'prep_meter_id',
    'prep_meter_channel',
  ])
    if (!Object.hasOwn(mapping, key)) mapping[key] = { column: '', unit: '' };
  for (const key of ['prep_start_kWh', 'prep_end_kWh'])
    if (!Object.hasOwn(mapping, key)) mapping[key] = { column: '', unit: 'kWh' };
  for (const [key, , units] of fields) {
    if (
      (catalystFields.some((k) => k === key) ||
        ['pause_min', 'standby_W', 'treatment_start_at', 'treatment_end_at'].includes(key)) &&
      !Object.hasOwn(mapping, key)
    )
      mapping[key] = { column: '', unit: units[0] ?? '' };

    const field = mapping[key];
    check(
      object(field) &&
        typeof field.column === 'string' &&
        (!field.column || headers.includes(field.column)),
    );
    check(units.length ? units.some((unit) => unit === field.unit) : field.unit === '');
    if (key === 'pause_min' && field.basis !== undefined)
      check(field.column && (field.basis === 'off' || field.basis === 'standby'));
    if (key === 'catalyst_loading_mg_L')
      check(field.basis === undefined || field.basis === 'mass' || field.basis === 'loading');
    if (key === 'fresh_catalyst_g')
      check(field.basis === undefined || field.basis === 'shared' || field.basis === 'fresh');
  }
  check(
    object(study) &&
      typeof study.source === 'string' &&
      study.source.trim() &&
      typeof study.boundary === 'string' &&
      study.boundary.trim() &&
      typeof study.evidence === 'string' &&
      ['measured', 'reported', 'scenario', 'proxy', 'calculated'].includes(study.evidence) &&
      typeof study.target === 'number' &&
      typeof study.production === 'number' &&
      typeof study.uses === 'number',
  );
  const { devices, prepDevices, reuseBasis, prepSource } = study;
  check(prepSource === undefined || prepSource === 'net' || prepSource === 'difference');
  check(study.trackMeterReview === undefined || study.trackMeterReview === true);
  check(study.trackCoverage === undefined || study.trackCoverage === true);
  const endpoint = (v: unknown) =>
    object(v) &&
    typeof v.column === 'string' &&
    headers.includes(v.column) &&
    (v.unit === 'Wh' || v.unit === 'kWh');
  const validOverrides = (v: unknown, allowed: (choice: string) => boolean) =>
    v === undefined ||
    (object(v) &&
      Object.entries(v).every(
        ([key, choice]) =>
          /^(0|[1-9]\d*)$/.test(key) &&
          Number(key) < table.rows.length &&
          typeof choice === 'string' &&
          allowed(choice),
      ));
  const pause = (mapping as Mapping).pause_min;
  if (pause.basisColumn !== undefined)
    check(pause.column && pause.basisColumn === basisColumn(table));
  if (pause.byRow !== undefined)
    check(
      pause.column &&
        validOverrides(pause.byRow, (v) => v === 'average' || v === 'standby' || v === 'off'),
    );
  if (pause.activeByRow !== undefined)
    check(pause.column && validOverrides(pause.activeByRow, (v) => v === 'net'));
  const loading = (mapping as Mapping).catalyst_loading_mg_L;
  if (loading.byRow !== undefined) {
    check(loading.column && (mapping as Mapping).catalyst_g.column);
    check(validOverrides(loading.byRow, (v) => v === 'mass' || v === 'loading'));
  }
  for (const group of [devices, prepDevices])
    if (group !== undefined)
      check(
        Array.isArray(group) &&
          group.length <= headers.length &&
          group.every(
            (item) =>
              object(item) &&
              typeof item.column === 'string' &&
              (item.unit === 'Wh' || item.unit === 'kWh') &&
              typeof item.scope === 'string' &&
              Object.hasOwn(scopes, item.scope) &&
              (item.meterColumn === undefined ||
                (typeof item.meterColumn === 'string' && headers.includes(item.meterColumn))) &&
              (item.channelColumn === undefined ||
                (typeof item.channelColumn === 'string' && headers.includes(item.channelColumn))) &&
              (item.register === undefined ||
                (object(item.register) &&
                  endpoint(item.register.start) &&
                  endpoint(item.register.end) &&
                  (item.register.source === 'net' || item.register.source === 'difference') &&
                  validOverrides(
                    item.register.byRow,
                    (choice) => choice === 'net' || choice === 'difference',
                  ))) &&
              validOverrides(item.byRow, (scope) => Object.hasOwn(rowScopes, scope)),
          ),
      );
  if (reuseBasis !== undefined)
    check(
      task === 'guided' && typeof reuseBasis === 'string' && Object.hasOwn(reuseBases, reuseBasis),
    );
  const energyMode = study.energyMode;
  check(
    energyMode === 'difference' ||
      energyMode === 'meter' ||
      energyMode === 'average' ||
      energyMode === 'nameplate',
  );
  const mainByRow = study.mainByRow;
  if (mainByRow !== undefined) {
    check(
      (energyMode === 'meter' || energyMode === 'difference') &&
        validOverrides(mainByRow, (choice) => choice === 'meter' || choice === 'difference'),
    );
  }
  const limits = rowMap<LimitKind>(
    study.limits,
    table.rows.length,
    (v) => v === 'below_lod' || v === 'below_loq',
  );
  return {
    input: { name, fileSha256, table },
    row,
    sourceLang,
    mapping: mapping as Mapping,
    study: {
      energyMode,
      prepSource,
      mainByRow: mainByRow as MainSources | undefined,
      devices: devices as Device[] | undefined,
      prepDevices: prepDevices as Device[] | undefined,
      trackCoverage: study.trackCoverage,
      trackMeterReview: study.trackMeterReview,
      reuseBasis: reuseBasis as ReuseBasis | undefined,
      limits,
      source: study.source,
      evidence: study.evidence,
      boundary: study.boundary,
      target: study.target,
      production: study.production,
      uses: study.uses,
    },
    additions: rowMap<Addition>(data.additions, table.rows.length, validAddition),
  };
}

async function verifiedInput(item: Preparation, task: TableTask, lang: Lang, expected: unknown) {
  const { input, row, mapping, study, sourceLang, additions } = item;
  // Earlier v1 projects kept the mappings but omitted identifiers from net-only
  // preparation sources. Rebuild both formats from the same validated columns.
  const legacyNet =
    study.prepDevices === undefined &&
    mapping.prep_kWh.column &&
    !mapping.prep_start_kWh.column &&
    !mapping.prep_end_kWh.column &&
    study.prepSource !== 'difference' &&
    (mapping.prep_meter_id.column || mapping.prep_batch_id.column);
  // Recreate earlier annotations only to verify the exact saved digest.
  // Some projects already had material and cross-batch checks, others had neither.
  const usesDoseFields =
    catalystFields.some((k) => mapping[k].column) || !!mapping.fresh_catalyst_g.basis;
  const archivedUnit =
    !usesDoseFields &&
    (['catalyst_g', 'catalyst_recovered_mg', 'yield_g'] as const).some((k) =>
      unsafeDoseUnit(input.table, mapping, k),
    );
  const formats: (SourceFormat | ReuseFormat | 'beforeRunBasis')[] = archivedUnit
    ? ['beforeDose']
    : ['current'];
  if (
    !archivedUnit &&
    !mapping.pause_min.basisColumn &&
    !mapping.pause_min.byRow &&
    !mapping.pause_min.activeByRow &&
    (mapping.treatment_start_at.column ||
      mapping.treatment_end_at.column ||
      mapping.dosed_at.column)
  )
    formats.push('beforeRunBasis');
  // Prior time-zone-aware projects only annotated proven cross-run reversals.
  if (
    !archivedUnit &&
    (mapping.dosed_at.column ||
      mapping.recovery_completed_at.column ||
      reuseFields.some((k) => mapping[k].column))
  ) {
    if (mapping.dosed_at.column && mapping.recovery_completed_at.column && mapping.time_min.column)
      formats.push('beforeDuration');
    formats.push('offsetReuse');
  }
  if (!archivedUnit && !mapping.recovery_completed_at.column && !mapping.dosed_at.column) {
    const tracked = reuseFields.some((k) => mapping[k].column);
    const destinations = recoveryFields.some((k) => mapping[k].column);
    if (tracked || destinations) formats.push('calendarReuse');
    if (tracked && !destinations) formats.push('adjacentReuse', 'directReuse');
  }
  // Prior projects have no stock annotations. Accept the earlier text only
  // on an exact digest match. A newly mapped loading must never be ignored.
  if (!archivedUnit && !usesDoseFields && mapping.prep_batch_id.column) formats.push('beforeDose');
  if (!usesDoseFields && study.prepDevices && !mapping.prep_meter_channel.column) {
    formats.push('batches');
    if (mapping.prep_batch_id.column) formats.push('legacy');
  } else if (!usesDoseFields && legacyNet) formats.push('legacy');
  for (const format of formats) {
    let raw: string;
    try {
      raw = makeTaskInput(input, task, row, mapping, study, lang, sourceLang, additions, format);
    } catch (error) {
      // Extra identifiers can push a previously valid batch over the size limit.
      if (format !== formats.at(-1) && error instanceof TaskSizeError) continue;
      throw error;
    }
    const inputHash = await digest(raw);
    if (inputHash === expected) return { raw, inputHash };
  }
  throw Error('sourceChanged');
}

export async function restoreProject(file: File, source: File, lang: Lang) {
  const saved = readJson(await localText(file));
  check(object(saved) && saved.schema === schema && object(saved.project));
  const { project } = saved;
  check(saved.sha256 === (await digest(JSON.stringify(project))));
  const { records, active, review, build } = project;
  check(
    object(records) &&
      (active === 'quick' || active === 'guided') &&
      object(records[active]) &&
      typeof review === 'boolean' &&
      typeof build === 'string',
  );
  const { text, bytes } = await localDocument(source);
  const hash = await digest(bytes);
  if (hash !== project.source_sha256) throw Error('sourceChanged');
  const parsed = source.name.toLowerCase().endsWith('.json')
    ? { table: readTable(text, 'json') }
    : inspectCsv(text);
  const tables =
    'choices' in parsed
      ? parsed.choices.flatMap((c) => ('table' in c ? [c.table] : []))
      : [parsed.table];
  const prepared: ByTask<Preparation> = {};
  const drafts: ByTask<string> = {};
  const reports: ByTask<string | undefined> = {};
  for (const task of tasks) {
    if (!(task in records)) continue;
    const data = records[task];
    check(object(data));
    const item = prepareRecord(data, task, tables, hash);
    const { raw, inputHash } = await verifiedInput(item, task, lang, data.input_sha256);
    prepared[task] = item;
    drafts[task] = raw;
    reports[task] =
      data.report === null
        ? undefined
        : jsonText(inspectResult(task, jsonText(data.report), inputHash, review));
  }
  return { active, build, prepared, drafts, reports, review } as const;
}

// An independently uploaded workbook has no audit association. Reconstruct both tasks
// and bind the checked foreground bytes before annotating a contribution figure.
export async function projectAudit(
  project: File,
  original: File,
  lang: Lang,
  foregroundHash: string,
) {
  const { prepared, reports } = await restoreProject(project, original, lang);
  const guided = prepared.guided;
  check(guided && reports.guided);
  const state = JSON.parse(reports.guided);
  const outputs = state.outputs.filter(
    (o: unknown) => object(o) && o.ref === 'runs/foreground-1/foreground.json',
  );
  check(state.status === 'PASS' && outputs.length === 1 && outputs[0].sha256 === foregroundHash);
  const run = linkedAuditRun(
    reports.quick,
    prepared.quick,
    guided.input,
    guided.mapping,
    guided.row,
  );
  check(run?.balance);
  return {
    ...run,
    readings: meterNotes(guided, lang).get(guided.row)?.join('\n'),
    pending: pendingDevices(guided.input.table, guided.mapping, [
      ...(guided.study.devices ?? []),
      ...(guided.study.prepDevices ?? []),
    ]),
  };
}
