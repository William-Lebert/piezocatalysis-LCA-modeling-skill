import { basisColumn, durationColumns, initialDurations } from '../lib/workflows/run-basis';
import RunBasis from './RunBasis';
import { columnUnit } from '../lib/workflows/table-quantities';
import {
  hasDosingColumn,
  allocationFields,
  reuseFields,
  hasDoseConflict,
  unsafeDoseUnit,
  stockFields,
} from '../lib/workflows/catalyst';
import {
  batchColumn,
  reviewLabels,
  coverageNote,
  deviceColumns,
  pendingDeviceGroups,
  type ReadingSource,
} from '../lib/workflows/device-coverage';
import DeviceCoverage from './DeviceCoverage';
import { ChargeSummary, ReuseReview } from './ReuseReview';
import CatalystReview from './CatalystReview';
import { DosePreview, DoseReview } from './DoseReview';
import { linkedAuditRun } from '../lib/workflows/audit';
import MeterContinuity from './MeterContinuity';
import { targetElectricity } from '../lib/workflows/plan-checks';
import AuditEntry from './AuditEntry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { retainsPrecision } from '../lib/io/files';
import { t, type Lang } from '../lib/site';
import {
  defaultMapping,
  meterColumns,
  scopeLabel,
  rowScopes,
  coverageError,
  reuseBases,
  deviceWarning,
  recoveryState,
  type Device,
  type ReuseBasis,
  conditionColumns,
  conditions,
  activeField,
  energyAt,
  selectedModes,
  type MainSources,
  nameplateRows,
  hasReadings,
  meterWarning,
  type EnergyMode,
  type LimitKind,
  type Limits,
  effectiveUses,
  preparationWarning,
  preparationSource,
  batchDeviceWarning,
  canCompareStages,
  reviewBatches,
  reviewMaterials,
  deviceDetails,
  preparationNote,
  previewBatch,
  previewPrecursor,
  previewRun,
  reviewRows,
  massWarning,
  type Preparation,
  unitConflict,
  type Mapping,
  fields as allFields,
  auditFields,
  taskFields,
  type Additions,
  requiredColumn,
  makeTaskInput,
  type TableInput,
  type TableTask,
} from '../lib/workflows/table-input';

export default function TableWorkflow({
  input,
  task,
  lang,
  replacing,
  initial,
  fromAudit,
  editRow,
  quick,
  auditReport,
  onApply,
  onCancel,
}: {
  input: TableInput;
  task: TableTask;
  lang: Lang;
  replacing: boolean;
  initial?: Preparation;
  fromAudit: boolean;
  editRow?: number;
  quick?: Preparation;
  auditReport?: string;
  onApply: (raw: string, prepared: Preparation) => void;
  onCancel: () => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [mapping, setMapping] = useState(() => initial?.mapping ?? defaultMapping(input.table));
  const [row, setRow] = useState(initial?.row ?? (task === 'quick' ? -1 : 0));
  // One cursor for the review panel and the preview, independent of export scope.
  const [inspect, setInspect] = useState(editRow ?? -1);
  const study = initial?.study;
  const [prepChoice, setPrepChoice] = useState(study?.prepSource);
  const canSelectPrep = !!(
    mapping.prep_kWh.column &&
    mapping.prep_start_kWh.column &&
    mapping.prep_end_kWh.column
  );
  const prepSource = canSelectPrep && prepChoice ? prepChoice : preparationSource(mapping);
  const hasPrepReadings = !!(mapping.prep_start_kWh.column || mapping.prep_end_kWh.column);
  const [prepDevices, setPrepDevices] = useState<Device[]>(study?.prepDevices ?? []);
  const [devices, setDevices] = useState<Device[]>(study?.devices ?? []);
  const [basis, setBasis] = useState<ReuseBasis | ''>(study?.reuseBasis ?? '');
  function resetScopes() {
    setDevices((previous) => previous.map((d) => ({ ...d, scope: '', byRow: undefined })));
  }
  const [choice, setChoice] = useState<EnergyMode | ''>(study?.energyMode ?? '');
  const [mainByRow, setMainByRow] = useState<MainSources>(study?.mainByRow ?? {});
  const [limits, setLimits] = useState<Limits>(() => study?.limits ?? new Map());
  const paired = hasReadings(mapping);
  const hasMeter = !!mapping.meter_Wh.column || paired;
  const rated = nameplateRows(input.table, mapping, row);
  const mode = rated && choice === 'average' ? '' : choice || (hasMeter || rated ? '' : 'average');
  const byMeter = mode === 'meter' || mode === 'difference';
  const canSelectMain =
    byMeter &&
    !!mapping.meter_Wh.column &&
    !!mapping.meter_start_kWh.column &&
    !!mapping.meter_end_kWh.column;
  const sources = canSelectMain && Object.keys(mainByRow).length ? mainByRow : undefined;
  const modes = selectedModes(mode, row, input.table.rows.length, sources);
  const meterIssue =
    modes.map((m) => meterWarning(input.table, mapping, m, lang)).find(Boolean) ??
    deviceWarning(input.table, mapping, devices, mode, lang);
  const [editedUses, setEditedUses] = useState<string | undefined>(
    study?.uses ? String(study.uses) : undefined,
  );
  const [target, setTarget] = useState(String(study?.target ?? ''));
  const [additions, setAdditions] = useState<Additions>(() => initial?.additions ?? new Map());
  const confirmation = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (editRow === undefined) title.current?.focus();
  }, [editRow]);
  const [error, setError] = useState('');
  const [replacementError, setReplacementError] = useState(false);
  const { table } = input;
  const [overrides, setOverrides] = useState<Partial<Record<keyof Mapping, boolean>>>({});
  const [moreStock, setMoreStock] = useState(false);
  const loading = mapping.catalyst_loading_mg_L;
  const requireVolume = !!loading.column && hasDosingColumn(table);
  const pendingVolume = requireVolume && !mapping.dose_volume_L.column;
  const fresh = mapping.fresh_catalyst_g;
  const tracking = reuseFields.some((k) => mapping[k].column);
  const eventColumns =
    !!mapping.treatment_start_at.column ||
    !!mapping.treatment_end_at.column ||
    !!mapping.dosed_at.column ||
    !!mapping.recovery_completed_at.column;
  const allocations = allocationFields.some((k) => mapping[k].column);
  const ledger =
    !!mapping.prep_batch_id.column || allocations || stockFields.some((k) => mapping[k].column);
  const showStock = moreStock || allocations || stockFields.some((k) => mapping[k].column);
  const fields = taskFields(task, mapping);
  const context = conditionColumns(table);
  const prepWarning = preparationWarning(table, mapping, lang);
  const batchIssue = batchDeviceWarning(table, mapping, prepDevices, devices, lang);
  const batchStudy = useMemo(
    () => ({ prepSource, prepDevices, devices, energyMode: mode || undefined }),
    [prepSource, prepDevices, devices, mode],
  );
  // Keep the full review cached when switching runs that share batch or meter checks.
  const batchRow = mapping.prep_batch_id.column || canCompareStages(mapping, batchStudy) ? -1 : row;
  const materialRow = allocations || loading.column ? -1 : batchRow;
  const stock = useMemo(
    () => reviewMaterials(table, mapping, lang, additions, materialRow),
    [table, mapping, lang, additions, materialRow],
  );
  const doseConflict = useMemo(() => hasDoseConflict(stock), [stock]);
  const batches = useMemo(
    () => reviewBatches(table, mapping, batchStudy, lang, 'current', batchRow, stock),
    [table, mapping, batchStudy, lang, batchRow, stock],
  );
  const prepReview = useMemo(() => {
    const notes = new Map<string, string[]>();
    let count = 0;
    let invalid = false;
    const idColumn = table.headers.indexOf(mapping.run.column);
    for (const i of row === -1 ? table.rows.keys() : [row]) {
      const reading = batches[i];
      const charge = reading.stock?.charge;
      const reuse = charge ? [...charge.warnings, ...(charge.upstream?.values() ?? [])] : [];
      const warnings = [
        preparationNote('', reading.primary, lang),
        ...reading.notes.filter((note) => !reuse.includes(note)),
      ];
      if (reading.error) {
        invalid = true;
        if (!reading.primary.error) warnings.push(t(lang, reading.error));
      }
      if (warnings.some(Boolean)) count++;
      for (const note of warnings) {
        if (!note) continue;
        const runs = notes.get(note) ?? [];
        runs.push(String(table.rows[i][idColumn] ?? '').trim() || String(i + 1));
        notes.set(note, runs);
      }
    }
    return { notes, invalid, count };
  }, [batches, table, mapping.run.column, row, lang]);
  const allDevices = [...devices, ...prepDevices];
  const pending = pendingDeviceGroups(table, mapping, allDevices);
  const batchPending: string[] = [],
    treatmentPending: string[] = [];
  for (const group of pending) {
    const batch = [...group.net, ...group.start, ...group.end].some((c) =>
      batchColumn(table, c.column),
    );
    if (batch) batchPending.push(group.name);
    else treatmentPending.push(group.name);
  }
  const durations = durationColumns(table);
  const unused = table.headers.filter(
    (name) =>
      (mode === 'nameplate' || name !== mapping.pause_min.basisColumn) &&
      (name !== durations.elapsed || (!mapping.time_min.column && !mapping.pause_min.column)) &&
      (name !== durations.basis || !mapping.time_min.column) &&
      !allDevices.some((device) => deviceColumns(device).includes(name)) &&
      !context.some((c) => c.column === name) &&
      !fields.some(
        ([key]) =>
          (key !== 'dose_volume_L' || loading.column) &&
          modes.some((m) => activeField(key, m)) &&
          mapping[key].column === name,
      ),
  );
  const conflict = fields.find(
    ([key]) =>
      (unsafeDoseUnit(table, mapping, key) || !overrides[key]) && unitConflict(table, mapping[key]),
  );
  const blocked =
    !!meterIssue ||
    !!conflict ||
    fields.some(([key]) => requiredColumn(key) && !mapping[key].column);
  const findings = useMemo(
    () => (blocked ? [] : reviewRows(table, mapping, row, additions, task, mode, devices, sources)),
    [blocked, table, mapping, row, additions, task, mode, devices, sources],
  );
  const registerIssues = findings.flatMap(({ id, index, combined }) =>
    (combined?.parts ?? [])
      .filter((p) => p.comparison || p.pairError)
      .map((part) => ({ id, index, part })),
  );
  const conflicts = findings.filter((item) => item.meterConflict);
  const firstConflict = conflicts[0];
  const deviceError = findings.find((item) => item.combined?.error);
  const unresolved = findings.find((item) => item.combined?.repeat || item.combined?.orphan);
  const badPair = findings.find((item) => item.pair?.error);
  const censored = findings.filter((item) => item.limit);
  const imbalance = findings.find((item) => item.excess);
  function correct(index: number) {
    setInspect(index);
    const panel = document.querySelector<HTMLDetailsElement>('.table-workflow .audit-entry');
    if (panel) panel.open = true;
    requestAnimationFrame(() => document.getElementById('add-catalyst_recovered_mg')?.focus());
  }
  const selected = row === -1 ? Math.max(0, inspect) : row;
  function inspectRun(i: number) {
    setInspect(i);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.table-workflow .run-preview')?.focus(),
    );
  }
  const invalidTime = findings.find((item) => item.timing?.invalid);
  const timing = findings.find((item) => item.index === selected)?.timing;
  const selectedMode = energyAt(mode, selected, sources);
  const auditRun = useMemo(
    () => (task === 'guided' ? linkedAuditRun(auditReport, quick, input, mapping, row) : undefined),
    [task, auditReport, quick, input, mapping, row],
  );
  const preview = previewRun(
    table,
    mapping,
    selected,
    additions.get(selected),
    selectedMode,
    meterIssue ? undefined : devices,
  );
  const {
    id,
    water,
    energy,
    meter,
    pair,
    meterConflict,
    missingMeter,
    limit,
    interval,
    unequal,
    volume,
    duration,
    increase,
    missingPower,
    missingTime,
  } = preview;
  const split = !!mapping.effluent_volume_L.column;
  // Check the reported difference without inferring which equipment a meter covers.
  const gap =
    meterConflict && meter ? meter.kWh - Math.min(meterConflict.net, meterConflict.difference) : 0;
  const coversGap = (scope: 'included' | 'add') => {
    const parts = preview.combined?.parts?.filter((part) => part.scope === scope);
    if (!gap || !parts?.length || parts.some((part) => part.value === null)) return false;
    const sum = parts.reduce(
      (total, part) => total + (part.value ?? 0) / (part.unit === 'Wh' ? 1000 : 1),
      0,
    );
    return Math.abs(gap - sum) <= Number.EPSILON * 8 * Math.max(meter?.kWh ?? 0, sum);
  };
  const matching = preview.combined?.parts?.filter(
    (p) =>
      p.scope === 'add' &&
      gap > 0 &&
      p.kWh &&
      Math.abs(gap - p.kWh) <= Number.EPSILON * 8 * Math.max(meter?.kWh ?? 0, p.kWh),
  );
  function withSource(column: string, choice: ReadingSource | '') {
    return devices.map((device) => {
      const register = device.register;
      if (device.column !== column || !register) return device;
      const byRow = { ...register.byRow };
      if (choice) byRow[selected] = choice;
      else delete byRow[selected];
      return {
        ...device,
        register: { ...register, byRow: Object.keys(byRow).length ? byRow : undefined },
      };
    });
  }
  function alternateTarget(column: string, source: ReadingSource) {
    const run = previewRun(
      table,
      mapping,
      selected,
      additions.get(selected),
      selectedMode,
      withSource(column, source),
    );
    return targetElectricity(run, selectedMode, Number(target));
  }
  function withScope(column: string, choice: keyof typeof rowScopes | '') {
    return devices.map((device) => {
      if (device.column !== column) return device;
      const byRow = { ...device.byRow };
      if (choice) byRow[selected] = choice;
      else delete byRow[selected];
      return { ...device, byRow: Object.keys(byRow).length ? byRow : undefined };
    });
  }
  const targetEnergy = targetElectricity(preview, selectedMode, Number(target));
  const repeated = preview.combined?.repeat;
  const countedOnce =
    repeated &&
    targetElectricity(
      previewRun(
        table,
        mapping,
        selected,
        additions.get(selected),
        selectedMode,
        withScope(repeated.part.column, 'duplicate'),
      ),
      selectedMode,
      Number(target),
    );
  const formatEnergy = (v: number) =>
    devices.length && Number.isInteger(v * 1000) ? v.toFixed(3) : display(v);
  const origin = effectiveUses(table, mapping, row);
  const uses = editedUses ?? String(origin.value ?? '');
  const batch = batches[selected];
  const primary = batch.primary;
  const batchDetails = deviceDetails(batch.parts, prepDevices, lang);
  const formatBatch = (n: number) =>
    prepDevices.length && Number.isInteger(Number((n * 1000).toPrecision(12)))
      ? n.toFixed(3)
      : display(n);
  const scenario = task === 'quick' ? effectiveUses(table, mapping, selected) : origin;
  const batchUses = task === 'quick' ? String(scenario.value ?? '') : uses;
  const scaledPrep =
    !blocked && !pendingVolume && !prepWarning && !batchIssue && !unequal && batch.kWh !== undefined
      ? previewBatch(table, mapping, selected, water?.mass, target, batchUses, batch.kWh)
      : undefined;
  const precursor =
    task === 'guided' && !blocked && !pendingVolume && !unequal
      ? previewPrecursor(table, mapping, row, water?.mass, target, uses)
      : undefined;
  const recovery = recoveryState(table, mapping, selected, additions.get(selected));
  const recorded = recovery.value ?? recovery.original;
  const recovered = auditRun?.balance
    ? auditRun.balance.recovered
    : recovery.invalid || recorded == null || typeof recorded === 'boolean'
      ? null
      : Number(recorded);
  const checkReuse = task === 'guided' && Number(uses) > 1 && recovered === 0;
  const once =
    checkReuse && precursor != null
      ? previewPrecursor(table, mapping, row, water?.mass, target, '1')
      : undefined;
  const column = (key: keyof Mapping) => {
    const name = mapping[key].column;
    return table.originalHeaders?.[table.headers.indexOf(name)] ?? name;
  };
  function comparison({ net, difference }: { net: number; difference: number }) {
    const ratio = Math.max(net, difference) / Math.min(net, difference);
    return (
      tr('Net use ', '净用电 ') +
      display(net) +
      ' kWh · ' +
      tr('Final minus initial ', '起止差值 ') +
      display(difference) +
      ' kWh' +
      (Number.isFinite(ratio) && display(ratio) > 1 ? ' · ' + display(ratio) + '×' : '')
    );
  }
  function registerMessage(part: (typeof registerIssues)[number]['part']) {
    const pair = part.comparison;
    const prefix = [part.column, part.meter, part.channel].filter(Boolean).join(' · ') + ' · ';
    if (part.pairError) return prefix + t(lang, part.pairError);
    if (!pair) return '';
    return (
      prefix +
      tr('Net use ', '净用电 ') +
      display(pair.net * 1000) +
      ' Wh · ' +
      tr('Final minus initial ', '起止差值 ') +
      display(pair.difference * 1000) +
      ' Wh · ' +
      tr('Difference ', '相差 ') +
      display(Math.abs(pair.difference - pair.net) * 1000) +
      ' Wh'
    );
  }
  function deviceNotice(item: typeof preview) {
    const { repeat, orphan, missingId } = item.combined ?? {};
    if (orphan)
      return (
        orphan.column +
        tr(
          ' · No matching reading is still counted. Review this exception.',
          ' · 没有仍在计入的匹配读数，请核对本行设置。',
        )
      );
    if (repeat)
      return (
        tr('Possible double count', '疑似重复计量') +
        ' · ' +
        repeat.part.meter +
        ' · ' +
        repeat.other +
        ' / ' +
        repeat.part.column +
        ' · ' +
        repeat.part.value +
        ' ' +
        repeat.part.unit
      );
    if (missingId)
      return missingId.column + tr(' · Missing meter ID, not checked', ' · 分表编号缺失，未查重');
  }
  function reasons(item: (typeof findings)[number]) {
    const messages = [];
    const notice = deviceNotice(item);
    if (notice) messages.push(notice);
    if (item.excess) messages.push(tr('Recovered mass exceeds dose', '回收量超过投加量'));
    if (item.water?.outlet !== undefined)
      messages.push(
        tr('Unequal volumes', '进出水体积不同') +
          ' · ' +
          item.water.volume +
          ' L → ' +
          item.water.outlet +
          ' L',
      );
    if (item.limit && item.unequal) messages.push(tr('Unequal volumes', '进出水体积不同'));
    if (item.limit)
      messages.push(
        tr('Effluent limit', '出水限值') + ' ' + item.limit.raw + ' ' + mapping.out_mg_L.unit,
      );
    else if (item.increase) messages.push(tr('Effluent exceeds influent', '出水高于进水'));
    else if (!item.water) messages.push(tr('Check water data', '核对水量和浓度'));
    else if (item.water.mass === 0) messages.push(tr('Zero removal', '去除量为零'));
    if (item.combined?.error === 'coverage') messages.push(t(lang, coverageError));
    else if (item.combined?.error)
      messages.push(
        item.combined.error + tr(' · check device reading or precision', ' · 核对设备读数或精度'),
      );
    if (item.combined?.kWh === null)
      messages.push(tr('Incomplete meter total', '设备用电合计缺测'));
    for (const part of item.combined?.parts ?? []) {
      if (part.comparison || part.pairError) messages.push(registerMessage(part));
    }
    if (item.meterConflict) messages.push(comparison(item.meterConflict));
    if (item.timing) messages.push(t(lang, item.timing.message));
    if (item.basisConflict) messages.push(tr('Check power basis', '核对功率口径'));
    if (item.cycle?.error) messages.push(t(lang, item.cycle.error));
    if (item.discrepancy)
      messages.push(
        tr('Meter vs power difference', '电表与功率法相差') +
          ' ' +
          display(item.discrepancy) +
          ' kWh',
      );
    if (byMeter) {
      if (item.pair?.error) messages.push(t(lang, item.pair.error));
      else if (!item.meter)
        messages.push(
          item.missingMeter
            ? tr('Meter reading missing', '电表用量缺测')
            : tr('Check meter reading', '核对电表用量'),
        );
      else if (item.meter.kWh === 0) messages.push(tr('Recorded meter use is 0', '电表用量为 0'));
    } else {
      if (item.missingPower) messages.push(tr('Power missing', '功率缺测'));
      if (item.missingTime) messages.push(tr('Duration missing', '时长缺测'));
      if (item.energy?.kW === 0) messages.push(tr('Recorded power is 0', '功率记录为 0'));
      if (!item.energy && !item.missingPower && !item.missingTime)
        messages.push(tr('Check energy data', '核对功率与时长'));
      if (item.energy?.kWh === 0 && item.energy.kW !== 0)
        messages.push(tr('Zero duration', '时长为零'));
    }
    return messages.join(' · ');
  }
  const display = (n: number) => Number(n.toPrecision(10));
  const grams = (n: number) => (n > 0 && n < 0.001 ? display(n) : n.toFixed(3));
  function setDoseSources(selection: Mapping['catalyst_loading_mg_L']) {
    setError('');
    setBasis('');
    setMapping({ ...mapping, catalyst_loading_mg_L: selection });
  }
  function change(key: keyof Mapping, value: Mapping[keyof Mapping]) {
    setOverrides({ ...overrides, [key]: false });
    setError('');
    if (key === 'out_mg_L') setLimits(new Map());
    if (['meter_start_kWh', 'meter_end_kWh', 'meter_Wh', 'power_W', 'time_min'].includes(key)) {
      setChoice('');
      setMainByRow({});
      resetScopes();
    }
    if (key === 'meter_id' || key === 'meter_channel') resetScopes();
    if (key === 'run' || key === 'meter_id') setMainByRow({});
    if (
      [
        'run',
        'catalyst_g',
        'catalyst_loading_mg_L',
        'dose_volume_L',
        'volume_L',
        'effective_uses',
      ].includes(key)
    )
      setBasis('');
    if (key === 'effective_uses') setEditedUses(undefined);
    const next = { ...mapping, [key]: value };
    // A unit change does not change the identity of any run or its timing convention.
    if (
      value.column !== mapping[key].column &&
      ['run', 'power_W', 'time_min', 'pause_min', 'standby_W'].includes(key)
    ) {
      next.pause_min = {
        column: next.pause_min.column,
        unit: next.pause_min.unit,
        activeByRow:
          key === 'power_W' || key === 'standby_W'
            ? mapping.pause_min.activeByRow
            : next.pause_min.column && next.time_min.column
              ? initialDurations(table)
              : undefined,
        basisColumn: next.pause_min.column && next.power_W.column ? basisColumn(table) : undefined,
      };
    }
    if (key === 'catalyst_loading_mg_L' && !value.column)
      next.dose_volume_L = { column: '', unit: 'L' };
    if (['run', 'catalyst_g', 'catalyst_loading_mg_L', 'dose_volume_L', 'volume_L'].includes(key)) {
      // A choice belongs to the original source columns and units.
      const { column, unit } = next.catalyst_loading_mg_L;
      next.catalyst_loading_mg_L =
        column && next.catalyst_g.column ? { column, unit, byRow: {} } : { column, unit };
    }
    setMapping(next);
  }
  return (
    <form
      className="box table-workflow"
      onSubmit={(event) => {
        event.preventDefault();
        if (conflict) {
          document.getElementById('unit-' + conflict[0])?.focus();
          return;
        }
        const values = new FormData(event.currentTarget);
        const text = (name: string) => String(values.get(name) ?? '').trim();
        if (!text('source') || !text('boundary')) {
          setError(tr('Enter the source and study boundary.', '请填写来源和研究边界。'));
          return;
        }
        try {
          if (!mode) return;
          const parameters = {
            energyMode: mode,
            prepSource,
            prepDevices,
            ...(sources ? { mainByRow: sources } : {}),
            trackCoverage: true as const,
            trackMeterReview: true as const,
            ...(devices.length ? { devices } : {}),
            ...(checkReuse && basis ? { reuseBasis: basis } : {}),
            limits,
            source: text('source'),
            boundary: text('boundary'),
            evidence: text('evidence'),
            target: Number(text('target')),
            production: Number(text('production')),
            uses: Number(text('uses')),
          };
          if (task === 'guided' && !retainsPrecision(text('uses'), parameters.uses)) {
            setError(
              tr('Effective uses exceed supported precision.', '有效使用次数超出可保留的精度。'),
            );
            event.currentTarget.querySelector<HTMLInputElement>('[name=uses]')?.focus();
            return;
          }
          const sourceLang = initial?.sourceLang ?? lang;
          const raw = makeTaskInput(
            input,
            task,
            row,
            mapping,
            parameters,
            lang,
            sourceLang,
            additions,
          );
          onApply(raw, { input, mapping, row, study: parameters, sourceLang, additions });
        } catch (err) {
          setError(err instanceof Error ? err.message : tr('Check the table.', '请核对表格。'));
        }
      }}
    >
      <h2 tabIndex={-1} ref={title}>
        {tr('Prepare task from table', '从表格准备任务')}
      </h2>
      <p>
        {input.name} · {table.rows.length} {tr('rows', '行')} ·{' '}
        {task === 'quick' ? 'Quick Audit' : 'Guided LCA'}
      </p>
      {fromAudit && (
        <p role="status">
          {tr(
            'From Quick Audit. Confirm the run, dry production and catalyst uses before applying.',
            '来自 Quick Audit。应用前请确认实验、目标干产量和催化剂使用次数。',
          )}
        </p>
      )}
      <details>
        <summary>{tr('Trying the three-run example?', '正在试用三次实验的合成 CSV？')}</summary>
        <p>
          {tr(
            'Use “synthetic example” as the source, Scenario as the evidence class, and “laboratory preparation and treatment” as the boundary. Try a target of 72 mg. For Guided LCA, select R01, 1,000 g dry production and one catalyst use.',
            '来源填写“合成示例”，证据类别选择“情景”，研究边界填写“实验室制备与处理”，目标表观去除量填写 72 mg。Guided LCA 选择 R01、目标干产量 1000 g、有效使用 1 次。',
          )}
        </p>
      </details>
      <label>
        {tr('Records to use', '使用记录')}
        <select
          value={row}
          onChange={(e) => {
            setEditedUses(undefined);
            setBasis('');
            setRow(Number(e.target.value));
            setInspect(-1);
            setError('');
          }}
        >
          {task === 'quick' && (
            <option value={-1}>{tr('All rows as independent runs', '全部行，各为独立实验')}</option>
          )}
          {table.rows.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the immutable source row number identifies each selectable record.
            <option key={i} value={i}>
              {i + 1} · {String(r[table.headers.indexOf(mapping.run.column)] ?? '')}
            </option>
          ))}
        </select>
      </label>
      <CatalystReview lang={lang} run={auditRun} />
      <fieldset>
        <legend>{tr('Match columns and source units', '匹配来源列和原单位')}</legend>
        <div className="table-source-fields">
          {(task === 'quick' ? allFields : fields).map(([key, label, units]) => {
            if (
              (key === 'recovery_completed_at' || key === 'dosed_at') &&
              !eventColumns &&
              !showStock
            )
              return null;
            if (key === 'dose_volume_L' && !loading.column) return null;
            if ([...stockFields, ...allocationFields].some((k) => k === key) && !showStock)
              return null;
            const name =
                key === 'volume_L' && split ? tr('Influent volume', '进水体积') : t(lang, label),
              current = mapping[key],
              warning = unitConflict(table, current);
            return (
              <div key={key}>
                <label htmlFor={'source-' + key}>
                  {name}
                  {task === 'quick' && key === 'effective_uses' && (
                    <small>
                      {' '}
                      ·{' '}
                      {tracking || fresh.column
                        ? tr('Scenario preview and Guided LCA', '情景预览与 Guided LCA')
                        : tr('Guided LCA only', '仅 Guided LCA')}
                    </small>
                  )}
                </label>
                <select
                  id={'source-' + key}
                  aria-invalid={
                    key === prepWarning?.key ||
                    (key === 'dose_volume_L' && pendingVolume) ||
                    undefined
                  }
                  aria-describedby={
                    key === prepWarning?.key
                      ? 'prep-warning'
                      : key === 'dose_volume_L' && pendingVolume
                        ? 'dose-volume-needed'
                        : undefined
                  }
                  required={requiredColumn(key) || (key === 'dose_volume_L' && requireVolume)}
                  value={current.column}
                  onChange={(e) => {
                    const column = e.target.value;
                    const hint =
                      key === 'catalyst_loading_mg_L' ||
                      key === 'pause_min' ||
                      key === 'standby_W' ||
                      key === 'dose_volume_L' ||
                      allocationFields.some((k) => k === key) ||
                      stockFields.some((k) => k === key)
                        ? columnUnit(table, column)
                        : undefined;
                    change(key, { column, unit: units.find((u) => u === hint) ?? current.unit });
                  }}
                >
                  <option value="">
                    {requiredColumn(key) || (key === 'dose_volume_L' && requireVolume)
                      ? tr('Choose a column', '选择来源列')
                      : key === 'dose_volume_L'
                        ? tr('Use influent volume', '采用进水体积')
                        : key === 'meter_id'
                          ? meterColumns(table).length > 1
                            ? tr('Choose a grouping column', '选择分组列')
                            : tr('Single meter · no ID column', '单表核查 · 不分组')
                          : key === 'effluent_volume_L'
                            ? tr('Same as influent', '与进水相同')
                            : tr('Not recorded', '未记录')}
                  </option>
                  {table.headers.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
                {units.length > 0 && (
                  <select
                    id={'unit-' + key}
                    aria-invalid={warning && !overrides[key] ? true : undefined}
                    aria-describedby={warning ? 'warning-' + key : undefined}
                    aria-label={name + ' · ' + tr('unit', '单位')}
                    value={current.unit}
                    onChange={(e) => change(key, { ...current, unit: e.target.value })}
                  >
                    {units.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                )}
                {key === 'catalyst_loading_mg_L' && loading.column && (
                  <div className="dose-basis">
                    <small>
                      <bdi>
                        {table.originalHeaders?.[table.headers.indexOf(loading.column)] ??
                          loading.column}
                      </bdi>{' '}
                      ·{' '}
                      {tr(
                        'Check the liquid volume at dosing.',
                        '请确认加入催化剂时的实际配液体积。',
                      )}
                    </small>
                    {mapping.catalyst_g.column && (
                      <label>
                        {tr('Default when both sources are recorded', '两种来源均有记录时默认采用')}
                        <select
                          name="doseSource"
                          required={doseConflict}
                          value={
                            loading.basis ?? (doseConflict ? '' : loading.byRow ? 'auto' : 'mass')
                          }
                          onChange={(e) =>
                            setDoseSources({
                              ...loading,
                              byRow: loading.byRow ?? {},
                              basis:
                                e.target.value === 'auto'
                                  ? undefined
                                  : e.target.value === 'loading'
                                    ? 'loading'
                                    : 'mass',
                            })
                          }
                        >
                          {doseConflict && (
                            <option disabled value="">
                              {tr(
                                'Choose a source · preview uses weighed mass',
                                '请选择来源，暂按称量预览',
                              )}
                            </option>
                          )}
                          <option value="auto">
                            {tr('Match per run · review disagreements', '逐行匹配，差异逐项确认')}
                          </option>
                          <option value="mass">{tr('Weighed mass', '直接称量')}</option>
                          <option value="loading">
                            {tr('Loading × volume', '投加浓度 × 配液体积')}
                          </option>
                        </select>
                        <small>
                          {loading.byRow
                            ? tr(
                                'Single readings are used directly. Choose exceptions in the run preview.',
                                '仅有一项记录时直接采用。可在计算预览中单独指定每次实验的来源。',
                              )
                            : tr(
                                'Saved column-wide choice. Select per-run matching to use mixed records.',
                                '沿用旧项目的整列选择。混合记录可改为逐行匹配。',
                              )}
                        </small>
                      </label>
                    )}
                  </div>
                )}
                {key === 'dose_volume_L' &&
                  (pendingVolume ? (
                    <p className="unit-warning" id="dose-volume-needed" role="alert">
                      {tr(
                        'Select the actual dosing volume column. To use the influent, select its column explicitly.',
                        '请选择实际配液体积列。如按进水体积配制，请明确选择进水体积列。',
                      )}
                    </p>
                  ) : (
                    !conflict && (
                      <DoseReview
                        table={table}
                        mapping={mapping}
                        lang={lang}
                        stock={stock}
                        row={row}
                        inspect={inspectRun}
                      />
                    )
                  ))}
                {key === 'yield_g' && !ledger && !showStock && (
                  <button className="secondary" type="button" onClick={() => setMoreStock(true)}>
                    {tr('Map withdrawals and reuse', '映射新领量与复用记录')}
                  </button>
                )}
                {key === 'reused_dry_mg' && (
                  <small>
                    {tr(
                      'Use one source run ID per row. Enter 0 for measured zero and leave missing mass blank.',
                      '每行填写一个复用来源实验编号。实测为零填 0，缺测留空。',
                    )}
                  </small>
                )}
                {key === 'treatment_end_at' && eventColumns && (
                  <small>
                    {tr(
                      'Use times with UTC offsets. If the catalyst must be present throughout, check dosing ≤ start ≤ end ≤ recovery. Duration includes pauses.',
                      '请填写带时区的时刻。若催化剂须全程在场，请核对投加 ≤ 开始 ≤ 结束 ≤ 回收。处理时长含暂停。',
                    )}
                  </small>
                )}
                {key === 'dosed_at' && (
                  <small>
                    {tr(
                      'Use ISO timestamps with offsets, e.g. 2026-12-18T14:35+08:00. Without an event column we check the experiment record only. Confirm actual recovery before reuse.',
                      '请带时区填写，如 2026-12-18T14:35+08:00。未映射事件列时仅比较实验记录时间，复用前请核实回收已完成。',
                    )}
                  </small>
                )}
                {key === 'reserved_from_recovery_mg' && (
                  <small>
                    {tr(
                      'Map separate dry amounts from this recovery only. Exclude reused material and unrecovered losses. Enter 0 for measured zero and leave unknowns blank.',
                      '只填本次回收后分别处置和留样的干质量。不要重复计入已复用或未回收的部分。实测零填 0，缺测留空。',
                    )}
                  </small>
                )}
                {key === 'yield_g' && ledger && (
                  <div className="dose-basis">
                    {fresh.column ? (
                      <small>
                        {tr('Withdrawals from ', '按实际新领量列核对 ')}
                        <bdi>{fresh.column}</bdi>
                      </small>
                    ) : tracking ? (
                      <small>
                        {tr(
                          'Map the fresh withdrawals to check stock. Reused material does not count as a new withdrawal.',
                          '请映射实际新领量以核对库存。复用料不计入新领。',
                        )}
                      </small>
                    ) : (
                      <label>
                        {tr('Batch withdrawals', '同批实际领用')}
                        <select
                          name="drawBasis"
                          value={fresh.basis ?? 'screen'}
                          onChange={(e) => {
                            const basis = e.target.value;
                            change('fresh_catalyst_g', {
                              column: '',
                              unit: fresh.unit,
                              basis: basis === 'fresh' || basis === 'shared' ? basis : undefined,
                            });
                          }}
                        >
                          <option value="screen">
                            {tr('Screen as fresh per row', '按每行新领试算')}
                          </option>
                          <option value="fresh">
                            {tr('Confirmed independent charges', '确认每行独立新领')}
                          </option>
                          <option value="shared">
                            {tr('Shared or reused · pending records', '共享或复用，待补领用记录')}
                          </option>
                        </select>
                      </label>
                    )}
                    <small>
                      {tr(
                        'Each dry yield, opening stock and additional supply counts once per batch. Only experimental rows count. Report zero for full reuse.',
                        '干产量、期初库存和外来补料按批各计一次。仅核对原表实验，完全复用时实际新领填 0。',
                      )}
                    </small>
                    {!showStock && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setMoreStock(true)}
                      >
                        {tr('Map withdrawals and stock', '映射领用与库存')}
                      </button>
                    )}
                  </div>
                )}
                {key === prepWarning?.key && (
                  <div className="unit-warning">
                    <p id="prep-warning" role="alert">
                      {prepWarning.message}
                    </p>
                  </div>
                )}
                {warning && (
                  <div className="unit-warning">
                    <p id={'warning-' + key} role={overrides[key] ? 'status' : 'alert'}>
                      {tr('Column ', '列 ')}
                      <bdi>{warning.header}</bdi>
                      {tr(' suggests ', ' 提示单位为 ')}
                      {warning.hint}
                      {tr(', but you selected ', '，当前选择 ')}
                      {current.unit}
                      {tr('. Check the original record.', '。请核对原始记录。')}
                    </p>
                    {unsafeDoseUnit(table, mapping, key) ? (
                      <p>
                        {tr(
                          'Match the original unit. Map dry mass, loading and volume separately.',
                          '请按原始单位分别映射干质量、投加浓度和体积。',
                        )}
                      </p>
                    ) : (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!overrides[key]}
                          onChange={(e) => setOverrides({ ...overrides, [key]: e.target.checked })}
                        />{' '}
                        {tr('I verified the source and will use ', '我已核对原始记录，仍使用 ')}
                        {current.unit}
                      </label>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {task === 'quick' && (
          <p>
            {tr(
              'Use dry mass. Enter 0 only for an observed zero, and leave missing values blank. Destination accepts retained (including stored), disposed or unknown. Recovery does not determine reuse.',
              '回收量按干基填写，实测为零填 0，缺测留空。去向支持留存（retained 或 stored）、已处置（disposed）和未知（unknown）。回收量不决定有效使用次数。',
            )}
          </p>
        )}
        <small>
          {tr(
            'Enter the reported effluent threshold (e.g. <0.05) and choose the detection limit (LOD) or quantification limit (LOQ) for each affected row.',
            '出水低于检出限或定量限时，在出水浓度列填写实际限值（如 <0.05），再逐行选择 LOD 或 LOQ。',
          )}
        </small>
      </fieldset>
      {(allocations || eventColumns) && !conflict && !pendingVolume && (
        <ReuseReview lang={lang} stock={stock} row={row} inspect={inspectRun} />
      )}
      {(prepReview.count > 0 ||
        mapping.prep_batch_id.column ||
        hasPrepReadings ||
        mapping.prep_kWh.column ||
        prepDevices.length > 0 ||
        pending.length > 0) &&
        !prepWarning && (
          <fieldset className="input-evidence preparation-meter">
            <legend>{tr('Preparation records per batch', '每批制备记录')}</legend>
            <p>
              {tr(
                'Use one ID per batch. Check dry yield, precursor, wash water and each device log. Map independent channels on shared meters. For overlaps across batches or between preparation and treatment, verify resets, meter changes and allocation. No electricity is deducted.',
                '同批实验请填相同批号，核对干产量、前驱体、洗水和各设备的原始读数。共用电表请映射独立通道。跨批或跨阶段读数重叠时，请核实换表、归零和分摊记录。系统不自动扣减用电。',
              )}
            </p>
            {canSelectPrep && (
              <label>
                {tr('Preparation source for selected runs', '选中实验的制备用电来源')}
                <select
                  name="prepSource"
                  value={prepSource}
                  onChange={(event) => {
                    setPrepChoice(event.target.value as ReadingSource);
                    setError('');
                  }}
                >
                  <option value="net">
                    {tr('Batch net use', '每批净用电')} · {column('prep_kWh')}
                  </option>
                  <option value="difference">
                    {tr('Final minus initial', '起止差值')} · {column('prep_end_kWh')} −{' '}
                    {column('prep_start_kWh')}
                  </option>
                </select>
              </label>
            )}
            <DeviceCoverage
              table={table}
              mapping={mapping}
              lang={lang}
              batch
              devices={prepDevices}
              other={devices}
              pending={batchPending}
              change={(next) => {
                setPrepDevices(next);
                setError('');
              }}
            />
            {batchIssue && <p role="alert">{batchIssue}</p>}
            {prepReview.count > 0 && (
              <div role="alert" className="meter-conflict">
                <strong>
                  {tr('Runs to review against the batch records', '请核对制备记录，涉及实验数')} ·{' '}
                  {prepReview.count}
                </strong>
                <ul>
                  {Array.from(prepReview.notes, ([note, runs]) => (
                    <li key={note}>
                      {![
                        reviewLabels.batch,
                        reviewLabels.batchSource,
                        reviewLabels.doseUnit,
                        reviewLabels.withdrawal,
                        reviewLabels.withdrawalEstimate,
                        reviewLabels.withdrawalReview,
                        reviewLabels.dose,
                        reviewLabels.yield_g,
                        reviewLabels.precursor_g,
                        reviewLabels.wash_L,
                      ].some((label) => note.startsWith(label[lang])) && (
                        <>
                          <bdi>{runs.join(', ')}</bdi> ·{' '}
                        </>
                      )}
                      {note}
                    </li>
                  ))}
                </ul>
                {prepReview.invalid && batches.some((b) => b.primary.error) && (
                  <p>
                    {tr(
                      'Correct the chosen readings or unmap the incomplete pair. A final reading alone cannot give consumption.',
                      '请修正所选读数或取消映射不完整的起止列。只有终值无法计算用电量。',
                    )}
                  </p>
                )}
              </div>
            )}
            <p aria-live="polite">
              <bdi>{String(id ?? selected + 1)}</bdi> ·{' '}
              {primary.identity && (
                <>
                  <bdi>{primary.identity}</bdi> ·{' '}
                </>
              )}
              {primary.pair?.equation && <>{primary.pair.equation} · </>}
              {(mapping.prep_kWh.column || hasPrepReadings) && (
                <>
                  {' '}
                  {prepSource === 'difference'
                    ? tr('Using difference', '采用起止差值')
                    : tr('Using net reading', '采用净用电')}{' '}
                  ·{' '}
                  <strong>
                    {primary.kWh === undefined
                      ? tr('Unavailable', '不可用')
                      : display(primary.kWh * 1000) + ' Wh'}
                  </strong>
                </>
              )}
            </p>
            {batchDetails.map((detail, i) => (
              <p key={batch.parts[i].column}>{detail}</p>
            ))}
            {prepDevices.length > 0 && !batchIssue && (
              <p className="batch-total" aria-live="polite">
                {tr('Total per batch', '每批制备用电合计')} ·{' '}
                <strong>
                  {batch.kWh == null
                    ? tr('Unavailable', '不可用')
                    : display(batch.kWh * 1000) + ' Wh'}
                </strong>
              </p>
            )}
          </fieldset>
        )}
      <fieldset className="input-evidence">
        <legend>{tr('Treatment electricity source', '处理用电来源')}</legend>
        <label>
          {tr('Main source for the selected runs', '选中实验的主要用电来源')}
          <select
            name="energyMode"
            required
            value={mode}
            onChange={(e) => {
              resetScopes();
              if (e.target.value !== 'meter' && e.target.value !== 'difference') setMainByRow({});
              if (e.target.value === 'nameplate' && mapping.pause_min.activeByRow)
                setMapping({
                  ...mapping,
                  pause_min: { ...mapping.pause_min, activeByRow: undefined },
                });
              setChoice(e.target.value as EnergyMode | '');
              setError('');
            }}
          >
            {(hasMeter || rated) && <option value="">{tr('Choose a source', '请选择来源')}</option>}
            {paired && (
              <option value="difference">
                {tr('Meter · final minus initial', '电表 · 起止差值')}
              </option>
            )}
            {mapping.meter_Wh.column && (
              <option value="meter">
                {tr('Meter · electricity per run', '电表 · 每次处理用电量')}
              </option>
            )}
            {!rated && (
              <option value="average">
                {mapping.pause_min.basisColumn || Object.keys(mapping.pause_min.byRow ?? {}).length
                  ? tr('Power × time by run', '逐实验功率与时长')
                  : mapping.pause_min.basis
                    ? tr('Operating power and pauses', '运行功率与暂停用电')
                    : tr('Average input power × duration', '平均输入功率 × 时长')}
              </option>
            )}
            <option value="nameplate">
              {tr('Nameplate × duration · scenario only', '铭牌功率 × 时长 · 仅作情景估算')}
            </option>
          </select>
        </label>
        {mapping.pause_min.column && mode !== 'nameplate' && (
          <label>
            {tr('Default power basis', '默认主设备功率口径')}
            <select
              name="pauseBasis"
              value={mapping.pause_min.basis ?? ''}
              onChange={(e) => {
                const basis = e.target.value as Mapping['pause_min']['basis'] | '';
                setMapping({
                  ...mapping,
                  pause_min: { ...mapping.pause_min, basis: basis || undefined },
                });
                setError('');
              }}
            >
              <option value="">
                {tr('Full-period average · includes pauses', '全程平均功率 · 已含暂停')}
              </option>
              <option value="off" disabled={!!mapping.standby_W.column}>
                {tr(
                  'Operating power · confirmed off during pauses (0 W)',
                  '开机功率 · 确认暂停时断电（0 W）',
                )}
              </option>
              <option value="standby" disabled={!mapping.standby_W.column}>
                {tr('Operating power + mapped standby power', '开机功率 + 已映射的待机功率')}
              </option>
            </select>
            <small>
              {tr(
                'Elapsed time includes pauses. Adjust power and duration for each run in the preview. Meter readings are never reduced.',
                '默认时长含暂停。可在计算预览中逐实验调整功率和时长口径。电表读数不扣暂停。',
              )}
            </small>
          </label>
        )}
        {mapping.pause_min.basisColumn && mode !== 'nameplate' && (
          <p>
            <bdi>{mapping.pause_min.basisColumn}</bdi> ·{' '}
            {tr(
              'Detected run values take precedence over the default. Review mixed power records in the preview.',
              '识别到的逐行口径优先于默认值。混合记录请在预览中逐行核对。',
            )}
          </p>
        )}
        {canSelectMain && (
          <small>
            {tr(
              'This is the default. In the calculation preview, choose a different main meter source for any run with incomplete records.',
              '此处为默认来源。若个别实验记录不全，可在下方计算预览中单独选择主表读数来源。',
            )}
          </small>
        )}
        {mode === 'average' && (devices.length > 0 || treatmentPending.length > 0) && (
          <p>
            {tr(
              'Add only separately metered loads outside the main power measurement.',
              '仅追加主设备功率测量范围之外的独立分表用电。',
            )}
          </p>
        )}
        {!byMeter && mode !== 'average' && !devices.length && treatmentPending.length > 0 && (
          <p role="status" className="device-warning">
            {coverageNote(treatmentPending, lang)} ·{' '}
            {tr(
              'Choose a main meter or average input power to review separate readings.',
              '请选择主表或平均输入功率后核对分表。',
            )}
          </p>
        )}
        {(byMeter || mode === 'average' || devices.length > 0) && (
          <DeviceCoverage
            {...{ table, mapping, devices, lang }}
            average={mode === 'average'}
            pending={treatmentPending}
            other={prepDevices}
            change={(next) => {
              setDevices(next);
              setError('');
            }}
          />
        )}
        {meterIssue && <p role="alert">{meterIssue}</p>}
        {registerIssues.length > 0 && (
          <div className="meter-conflict" role="alert">
            <strong>
              {tr('Check device readings', '分表读数待核实')} · {registerIssues.length}
            </strong>
            {registerIssues.slice(0, 5).map(({ id, index, part }) => (
              <p key={index + '-' + part.column}>
                {String(id)} · {registerMessage(part)}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setInspect(index);
                    document.querySelector<HTMLElement>('.table-workflow .run-preview')?.focus();
                  }}
                >
                  {tr('Inspect', '查看')} · {String(id)}
                </button>
              </p>
            ))}
            {tr(
              'Check the selected source for each device. The two readings are never added together.',
              '请核对每台设备选用的来源。净用电与起止差值不会相加。',
            )}
          </div>
        )}
        {unresolved && (
          <div role="alert" className="meter-conflict">
            <strong>
              {tr('Row ', '行 ')}
              {unresolved.index + 1} · {String(unresolved.id)} · {deviceNotice(unresolved)}
            </strong>
            <button
              type="button"
              onClick={() => {
                setInspect(unresolved.index);
                document.querySelector<HTMLElement>('.table-workflow .run-preview')?.focus();
              }}
            >
              {tr('Review meter readings', '核对分表读数')} · {String(unresolved.id)}
            </button>
          </div>
        )}
        {deviceError?.combined?.error && (
          <p role="alert">
            {tr('Row ', '行 ')}
            {deviceError.index + 1} · {String(deviceError.id)} ·{' '}
            {deviceError.combined.error === 'coverage'
              ? t(lang, coverageError)
              : deviceError.combined.error +
                tr(' · check device readings and precision', ' · 请核对设备读数及精度')}
          </p>
        )}
        {badPair?.pair?.error && (
          <p role="alert">
            {tr('Row ', '行 ')}
            {badPair.index + 1} · {badPair.id} · {t(lang, badPair.pair.error)}
          </p>
        )}
        {!blocked && (paired || devices.some((d) => d.register)) && (
          <MeterContinuity
            devices={devices}
            lang={lang}
            table={table}
            mapping={mapping}
            row={row}
            inspect={(index) => {
              setInspect(index);
              document.querySelector<HTMLElement>('.table-workflow .run-preview')?.focus();
            }}
          />
        )}
        {firstConflict?.meterConflict && (
          <div className="meter-conflict" role="alert">
            <strong>
              {tr('Meter readings disagree', '电表记录不一致')} · {conflicts.length}
            </strong>
            <p>
              {tr('Row ', '行 ')}
              {firstConflict.index + 1} · <bdi>{String(firstConflict.id)}</bdi> ·{' '}
              {comparison(firstConflict.meterConflict)}
            </p>
            <p>
              {devices.length
                ? tr(
                    'The net and difference columns may cover different equipment. Check both time windows and use only independent readings in addition to the main meter.',
                    '净用电与起止读数可能覆盖不同设备。请核对计量时段和范围，仅追加主表未包含的独立读数。',
                  )
                : tr(
                    'Check the decimal point, meter resolution and time window. Only the selected source counts.',
                    '请核对小数点、仪表精度和计量时段。只计入选中的来源。',
                  )}
            </p>
            {row === -1 && (
              <button
                type="button"
                onClick={() => {
                  setInspect(firstConflict.index);
                  document.querySelector<HTMLElement>('.table-workflow .run-preview')?.focus();
                }}
              >
                {tr('Inspect run', '查看实验')} · {String(firstConflict.id)}
              </button>
            )}
          </div>
        )}
        {paired && (
          <p>
            {tr(
              'Subtract only readings from the same meter for one treatment run. Check resets, rollover and meter changes separately.',
              '仅对同一电表、同一次处理时段的起止读数求差。归零、回卷或换表需单独核实。',
            )}
          </p>
        )}
        {hasMeter && (
          <p>
            {tr(
              'Check the equipment and time window. Use consumption per run, excluding preparation. Missing readings stay missing.',
              '请核对设备和计量时段，填每次处理的耗电量，扣除制备用电。电表缺测时不自动改用功率。',
            )}
          </p>
        )}
      </fieldset>
      {censored.length > 0 && (
        <fieldset className="input-evidence">
          <legend>{tr('Effluent limits', '出水浓度限值')}</legend>
          <p>
            {tr(
              'Check the laboratory record for each threshold. Only an interval is available. Target scaling requires an exact positive removal.',
              '按原始检测记录逐行确认限值类型。仅报告区间，按目标折算需要确定的正去除量。',
            )}
          </p>
          {censored.map(
            ({ index, id, limit }) =>
              limit && (
                <div key={index}>
                  {limit.value !== undefined ? (
                    <label htmlFor={'limit-' + index}>
                      {index + 1} · <bdi>{String(id ?? '')}</bdi> · {limit.raw}{' '}
                      {mapping.out_mg_L.unit}
                      <select
                        required
                        id={'limit-' + index}
                        name={'limit-' + index}
                        value={limits.get(index) ?? ''}
                        onChange={(e) => {
                          const next = new Map(limits);
                          if (e.target.value) next.set(index, e.target.value as LimitKind);
                          else next.delete(index);
                          setLimits(next);
                          setInspect(index);
                          setError('');
                          if (confirmation.current) confirmation.current.checked = false;
                        }}
                      >
                        <option value="">{tr('Select LOD or LOQ', '选择 LOD 或 LOQ')}</option>
                        <option value="below_lod">
                          {tr('LOD · Detection limit', '低于检出限（LOD）')}
                        </option>
                        <option value="below_loq">
                          {tr('LOQ · Quantification limit', '低于定量限（LOQ）')}
                        </option>
                      </select>
                    </label>
                  ) : (
                    <p role="alert">
                      {index + 1} · <bdi>{String(id ?? '')}</bdi> · {limit.raw} ·{' '}
                      {tr(
                        'Use < followed by a positive number, e.g. <0.05.',
                        '请在 < 后填写正数，例如 <0.05。',
                      )}
                    </p>
                  )}
                </div>
              ),
          )}
        </fieldset>
      )}
      {input.fileSha256 && (
        <p className="source-digest">
          {tr('Original file', '原始文件')} · <bdi>{input.name}</bdi> · SHA-256{' '}
          <code>{input.fileSha256}</code>
        </p>
      )}
      {context.length > 0 && (
        <p>
          {tr(
            'The listed conditions and file digest travel with the input as provenance. Recheck service equivalence and rerun verification if conditions change.',
            '实验背景与文件摘要随输入保留，仅用于溯源。条件变化时，请重新核验处理服务是否等价并重跑报告。',
          )}
        </p>
      )}
      {unused.length > 0 && (
        <p className="unused-columns" role="status">
          <strong>
            {tr('Columns excluded from this input', '本次输入未使用的列')} · {unused.length}
          </strong>
          <br />
          {unused.join(' · ')}
          {task === 'quick' && unused.includes(mapping.effective_uses.column) && (
            <small>
              {tracking || fresh.column
                ? tr(
                    'Effective uses inform the preview and Guided LCA. Quick Audit checks the full dose.',
                    '有效使用次数用于预览和 Guided LCA。Quick Audit 按完整投加量审查。',
                  )
                : tr(
                    'Effective uses are checked separately in Guided LCA.',
                    '有效使用次数在 Guided LCA 中单独核对。',
                  )}
            </small>
          )}
        </p>
      )}
      {task === 'quick' && (
        <AuditEntry
          {...{ lang, table, row, mapping, editRow, additions }}
          editing={selected}
          setEditIndex={setInspect}
          showMeter={selectedMode === 'meter'}
          invalidMeter={!missingMeter && !meter}
          onChange={(next) => {
            setAdditions(next);
            if (confirmation.current) confirmation.current.checked = false;
            setError('');
          }}
        />
      )}
      {findings.length > 0 && (
        <section className="row-review">
          {imbalance?.excess && (
            <div role="alert">
              <strong>
                {tr('Dry catalyst balance', '催化剂干基质量守恒')} ·{' '}
                <bdi>{String(imbalance.id)}</bdi>
              </strong>
              <p>{massWarning(imbalance.excess, lang)}</p>
              <button type="button" onClick={() => correct(imbalance.index)}>
                {tr('Review recovered mass', '核对回收量')} · {String(imbalance.id)}
              </button>
            </div>
          )}
          <h3>
            {tr('Rows to review', '待核对记录')} · {findings.length} /{' '}
            {row === -1 ? table.rows.length : 1}
          </h3>
          {row === -1 && findings.length > 5 ? (
            <label>
              {tr(
                'Inspect a row below. All runs remain selected.',
                '选择下方预览记录，仍将使用全部实验。',
              )}
              <select value={inspect} onChange={(e) => setInspect(Number(e.target.value))}>
                <option value={-1}>{tr('First row', '首行')}</option>
                {inspect >= 0 && !findings.some((item) => item.index === inspect) && (
                  <option value={inspect}>
                    {inspect + 1} · {String(id ?? '')}
                  </option>
                )}
                {findings.map((item) => (
                  <option key={item.index} value={item.index}>
                    {item.index + 1} · {String(item.id ?? '')} · {reasons(item)}
                  </option>
                ))}
              </select>
            </label>
          ) : row !== -1 ? (
            <p>{reasons(findings[0])}</p>
          ) : (
            <p>
              {tr(
                'Inspect a row below. All runs remain selected.',
                '选择下方预览记录，仍将使用全部实验。',
              )}
            </p>
          )}
          {row === -1 && findings.length <= 5 && (
            <ul>
              {findings.map((item) => (
                <li key={item.index}>
                  <button
                    type="button"
                    onClick={() => {
                      if (item.excess) correct(item.index);
                      else if (item.timing) inspectRun(item.index);
                      else setInspect(item.index);
                    }}
                  >
                    {item.index + 1} · <bdi>{String(item.id ?? '')}</bdi> · {reasons(item)}
                  </button>
                </li>
              ))}
              {inspect !== -1 && (
                <li>
                  <button type="button" onClick={() => setInspect(-1)}>
                    {tr('Back to first row', '返回首行')}
                  </button>
                </li>
              )}
            </ul>
          )}
          {task === 'quick' && (
            <p>
              {tr(
                'Quick Audit keeps the observations. Scaling requires positive removal.',
                'Quick Audit 保留原始观测。仅正去除量可按目标折算。',
              )}
            </p>
          )}
        </section>
      )}
      {row === -1 &&
        (loading.column ||
          mapping.pause_min.column ||
          devices.length > 0 ||
          canSelectMain ||
          hasPrepReadings ||
          prepDevices.length > 0 ||
          mapping.prep_batch_id.column) && (
          <label>
            {tr(
              'Preview one run and edit its sources (all rows remain selected)',
              '预览并调整单次实验的来源（仍使用全部行）',
            )}
            <select
              name="deviceRun"
              value={selected}
              onChange={(e) => setInspect(Number(e.target.value))}
            >
              {table.rows.map((r, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: exceptions use immutable source row positions.
                <option key={i} value={i}>
                  {i + 1} · {String(r[table.headers.indexOf(mapping.run.column)] ?? '')}
                </option>
              ))}
            </select>
          </label>
        )}
      <section className="run-preview" tabIndex={-1} aria-live="polite">
        <h3>
          {tr('Calculation preview', '计算预览')} · {tr('Row ', '行 ')}
          {selected + 1} {id != null && <bdi>{String(id)}</bdi>}
        </h3>
        {context.length > 0 && (
          <p className="experiment-conditions">
            {tr('Experimental context', '实验背景')} ·{' '}
            {Object.entries(conditions(table, context, selected))
              .map(
                ([key, value]) =>
                  key + ' = ' + (value === null || value === '' ? '—' : String(value)),
              )
              .join(' · ')}
          </p>
        )}
        {canSelectMain && (
          <label>
            {tr('Main meter source for this run', '本次主表读数来源')} ·{' '}
            <bdi>{String(id ?? '')}</bdi>
            <select
              name="mainRunSource"
              value={mainByRow[selected] ?? ''}
              onChange={(event) => {
                const next = { ...mainByRow };
                const value = event.target.value;
                if (value === 'meter' || value === 'difference') next[selected] = value;
                else delete next[selected];
                setMainByRow(next);
                setError('');
              }}
            >
              <option value="">
                {tr('Default', '默认')} ·{' '}
                {mode === 'meter' ? tr('Net reading', '净用电') : tr('Difference', '起止差值')}
              </option>
              <option value="meter">
                {tr('Net reading', '净用电')} · {mapping.meter_Wh.column}
              </option>
              <option value="difference">
                {tr('Difference', '起止差值')} · {mapping.meter_end_kWh.column} −{' '}
                {mapping.meter_start_kWh.column}
              </option>
            </select>
          </label>
        )}
        {meterIssue ? (
          <p>{meterIssue}</p>
        ) : conflict ? (
          <p>
            {tr(
              'Resolve the unit conflicts above to see the preview.',
              '请先核对上方的单位冲突，再查看预览。',
            )}
          </p>
        ) : (
          <>
            {loading.column && !pendingVolume && (
              <DosePreview
                table={table}
                mapping={mapping}
                lang={lang}
                index={selected}
                run={String(id ?? '')}
                change={(source) => {
                  const byRow = { ...loading.byRow };
                  if (source) byRow[selected] = source;
                  else delete byRow[selected];
                  setDoseSources({ ...loading, byRow });
                }}
              />
            )}
            {!pendingVolume && (
              <ChargeSummary
                preview
                lang={lang}
                charge={batch.stock?.charge}
                uses={Number(batchUses)}
                fallback={scenario.kind === 'default' && (task === 'quick' || editedUses == null)}
              />
            )}
            {batch.stock?.balance && (
              <p className="stock-preview">
                {fresh.column || fresh.basis === 'fresh'
                  ? tr('Withdrawn / available', '实际领用 / 可用量')
                  : tr('Per-row screen / available', '每行新领试算 / 可用量')}{' '}
                · {batch.stock.balance}
              </p>
            )}
            <p>
              {tr('Apparent removal', '表观去除量')} ·{' '}
              {interval ? (
                <strong>
                  {tr('Interval', '区间')}{' '}
                  {task === 'guided' ? Math.max(0, interval[0]) : interval[0]} – {interval[1]} mg
                </strong>
              ) : water ? (
                <strong>
                  {unequal ? (
                    <>
                      {water.volume} L × {water.start} mg/L − {water.outlet} L × {water.end} mg/L ={' '}
                      {display(water.mass)} mg
                    </>
                  ) : (
                    <>
                      {mapping.volume_L.unit !== 'L' && (
                        <>
                          {String(volume)} {mapping.volume_L.unit} →{' '}
                        </>
                      )}
                      {water.volume} L × ({water.start} − {water.end}) mg/L = {display(water.mass)}{' '}
                      mg
                    </>
                  )}
                </strong>
              ) : increase ? (
                <strong>
                  {tr('Effluent exceeds influent', '出水高于进水')} · {increase.end} &gt;{' '}
                  {increase.start} mg/L
                </strong>
              ) : (
                tr(
                  'Check volume, concentrations and column selection.',
                  '请核对体积、进出水浓度和所选列。',
                )
              )}
            </p>
            {timing && <p role="alert">{t(lang, timing.message)}</p>}
            {mapping.pause_min.column && mode !== 'nameplate' && (
              <RunBasis
                table={table}
                mapping={mapping}
                index={selected}
                lang={lang}
                possibleNet={!!batch.stock?.charge?.possibleNetNote}
                change={(pause) => {
                  setMapping({ ...mapping, pause_min: pause });
                  setError('');
                }}
              />
            )}
            <p>
              {devices.length
                ? mode === 'average'
                  ? tr('Main equipment', '主设备用电')
                  : tr('Main meter', '主表用电')
                : tr('Treatment electricity', '处理用电')}
              {mode === 'nameplate' && tr(' (nameplate scenario)', '（铭牌情景）')} ·{' '}
              {!mode ? (
                tr('Select a source above.', '请在上方选择来源。')
              ) : pair ? (
                pair.error ? (
                  t(lang, pair.error)
                ) : (
                  <strong>
                    {pair.equation}
                    {canSelectMain &&
                      Number.isFinite(pair.kWh * 1000) &&
                      ` · ${display(pair.kWh * 1000)} Wh`}
                  </strong>
                )
              ) : selectedMode === 'meter' ? (
                meter ? (
                  <strong>
                    {meter.supplemented && tr('Manual entry · ', '补录 · ')}
                    {String(meter.reading)} {mapping.meter_Wh.unit} → {display(meter.kWh)} kWh
                  </strong>
                ) : missingMeter ? (
                  tr(
                    'Meter reading missing. No power estimate substituted.',
                    '电表用量缺测，未使用功率估算替代。',
                  )
                ) : (
                  tr('Check the meter reading.', '请核对电表用量。')
                )
              ) : energy ? (
                <strong>
                  {preview.cycle && !preview.cycle.error ? (
                    <>
                      {preview.cycle.net ? (
                        <>
                          {display(preview.cycle.active)} + {display(preview.cycle.minutes)} ={' '}
                          {display(preview.cycle.elapsed)} min {tr('elapsed', '总时长')}
                        </>
                      ) : (
                        <>
                          {display(preview.cycle.elapsed)} − {display(preview.cycle.minutes)} ={' '}
                          {display(preview.cycle.active)} min
                        </>
                      )}
                      {' · '}
                      {display(energy.kW * 1000)} W ×{' '}
                      {preview.cycle.average ? (
                        <>{display(preview.cycle.elapsed)} min</>
                      ) : (
                        <>
                          {display(preview.cycle.active)} min + {display(preview.cycle.watts)} W ×{' '}
                          {display(preview.cycle.minutes)} min
                        </>
                      )}{' '}
                      → {display(energy.kWh)} kWh
                    </>
                  ) : (
                    <>
                      {mapping.time_min.unit !== 'h' && (
                        <>
                          {String(duration)} {mapping.time_min.unit} = {display(energy.hours)} h
                          ·{' '}
                        </>
                      )}
                      {display(energy.kW)} kW × {display(energy.hours)} h = {display(energy.kWh)}{' '}
                      kWh
                    </>
                  )}
                </strong>
              ) : (
                tr(
                  'Check power and duration. Missing values are not zero.',
                  '请核对功率和时长，缺测值不按零计算。',
                )
              )}
            </p>
            {preview.cycle?.error && <p role="alert">{t(lang, preview.cycle.error)}</p>}
            {preview.discrepancy && mode !== 'nameplate' && (
              <p className="power-gap" role="status">
                {tr(
                  'Check meter scope and pauses. Difference per run',
                  '核对计量范围和暂停。每次相差',
                )}{' '}
                {display(preview.discrepancy * 1000)} Wh
                {water && !unequal && water.mass > 0 && Number(target) > 0 && (
                  <>
                    {' '}
                    · {tr('Target difference', '目标相差')}{' '}
                    {display((preview.discrepancy * Number(target)) / water.mass)} kWh
                  </>
                )}
              </p>
            )}
            {preview.combined && (
              <div className="device-total">
                {deviceNotice(preview) && <p className="device-warning">{deviceNotice(preview)}</p>}
                {preview.combined.repeat && (
                  <p>
                    {tr(
                      'Check the channel and interval. For a shared reading, mark one copy as already counted. Otherwise confirm a separate reading.',
                      '请核对通道与时段。共享同一笔读数时，选一列标为已在其他列计入；若为不同通道或时段，请确认独立计量。',
                    )}
                  </p>
                )}
                {countedOnce !== undefined && targetEnergy !== undefined && (
                  <p>
                    {tr(
                      'If counted once, electricity for target',
                      '若该笔只计一次，目标处理用电量',
                    )}{' '}
                    ·
                    <strong>
                      {' '}
                      {formatEnergy(targetEnergy)} → {formatEnergy(countedOnce)} kWh
                    </strong>
                  </p>
                )}
                {devices.map((device, i) => {
                  const part = preview.combined?.parts?.[i];
                  const local = device.byRow?.[selected];
                  const alternate =
                    part?.comparison && part.added && targetEnergy !== undefined
                      ? alternateTarget(
                          device.column,
                          part.readingSource === 'net' ? 'difference' : 'net',
                        )
                      : undefined;
                  const register = device.register;
                  return (
                    <div className="device-exception" key={device.column}>
                      <div>
                        <bdi>{device.column}</bdi>{' '}
                        {part?.meter && (
                          <>
                            · <bdi>{part.meter}</bdi>{' '}
                          </>
                        )}
                        {part?.channel && (
                          <>
                            · {tr('Channel ', '通道 ')}
                            <bdi>{part.channel}</bdi>{' '}
                          </>
                        )}
                        {part?.scope && (
                          <>· {t(lang, scopeLabel(part.scope, mode === 'average'))}</>
                        )}
                        {part &&
                          part.scope !== 'outside' &&
                          (part.value === null
                            ? tr(' · missing', ' · 缺测')
                            : (part.added ? ' · +' : ' · ') + part.value + ' ' + part.unit)}
                        {part?.equation && (
                          <p>
                            {part.equation} ·{' '}
                            {part.readingSource === 'net'
                              ? tr('Using net reading', '采用净用电')
                              : tr('Using difference', '采用起止差值')}
                          </p>
                        )}
                        {part && (part.comparison || part.pairError) && (
                          <p className="device-warning">
                            {registerMessage(part)}
                            {alternate !== undefined && targetEnergy !== undefined && (
                              <span className="meter-alternatives">
                                <br />
                                {tr(
                                  'Target using net / difference',
                                  '目标处理用电量（净值 / 起止差值）',
                                )}{' '}
                                ·{' '}
                                {formatEnergy(
                                  part.readingSource === 'net' ? targetEnergy : alternate,
                                )}{' '}
                                kWh /{' '}
                                {formatEnergy(
                                  part.readingSource === 'net' ? alternate : targetEnergy,
                                )}{' '}
                                kWh
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                      {register && register.start.column !== device.column && (
                        <label>
                          {tr('Reading for this run', '本次读数来源')} ·{' '}
                          <bdi>{String(id ?? selected + 1)}</bdi>
                          <select
                            name="runSource"
                            aria-label={
                              device.column + tr(' reading for this run', ' 本次读数来源')
                            }
                            value={register.byRow?.[selected] ?? ''}
                            onChange={(e) => {
                              setDevices(
                                withSource(device.column, e.target.value as ReadingSource | ''),
                              );
                              setError('');
                            }}
                          >
                            <option value="">
                              {tr('Default', '默认')} ·{' '}
                              {register.source === 'net'
                                ? tr('Net use', '净用电')
                                : tr('Final minus initial', '起止差值')}
                            </option>
                            <option value="net">
                              {tr('Net use', '净用电')} · {device.column}
                            </option>
                            <option value="difference">
                              {tr('Final minus initial', '起止差值')}
                            </option>
                          </select>
                        </label>
                      )}
                      <label>
                        {tr('This run only', '仅本次实验')} ·{' '}
                        <bdi>{String(id ?? selected + 1)}</bdi>
                        <select
                          name="runScope"
                          aria-label={device.column + tr(' this run only', ' 仅本次实验')}
                          value={local ?? ''}
                          onChange={(e) => {
                            setDevices(
                              withScope(
                                device.column,
                                e.target.value as keyof typeof rowScopes | '',
                              ),
                            );
                            setError('');
                          }}
                        >
                          <option value="">
                            {tr('Default', '默认')} ·{' '}
                            {device.scope && t(lang, scopeLabel(device.scope, mode === 'average'))}
                          </option>
                          {Object.entries(rowScopes).map(([key, label]) => (
                            <option
                              key={key}
                              value={key}
                              disabled={
                                !device.meterColumn && (key === 'duplicate' || key === 'separate')
                              }
                            >
                              {t(
                                lang,
                                key === 'included' ? scopeLabel(key, mode === 'average') : label,
                              )}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  );
                })}
                <strong>
                  {tr('Total per run', '单次处理用电合计')} ·{' '}
                  {preview.combined.kWh == null
                    ? tr('Unavailable', '不可用')
                    : display(preview.combined.kWh) + ' kWh'}
                </strong>
              </div>
            )}
            {meterConflict && (
              <p className="meter-conflict">
                {comparison(meterConflict)}
                {coversGap('included') && (
                  <strong>
                    {' '}
                    ·{' '}
                    {tr(
                      'The difference matches the included equipment. No second addition.',
                      '差值与总表已含设备用电一致，不再追加。',
                    )}
                  </strong>
                )}
                {!!matching?.length && !coversGap('add') && (
                  <strong>
                    {' '}
                    ·{' '}
                    {tr(
                      'Possible double count. The gap matches an individual device. Check whether it is included',
                      '疑似重复计量。差值与单台设备用电一致，请核实总表是否已含',
                    )}{' '}
                    · {matching.map((p) => p.column + ' ' + p.value + ' ' + p.unit).join(' / ')}
                  </strong>
                )}
                {coversGap('add') && (
                  <strong>
                    {' '}
                    ·{' '}
                    {tr(
                      'Possible double count. The difference matches the added devices. Check whether they are already metered.',
                      '差值与追加设备用电一致，可能重复计入，请核对总表是否已含。',
                    )}
                  </strong>
                )}
                {!devices.length &&
                  water &&
                  water.mass > 0 &&
                  !unequal &&
                  Number(target) > 0 &&
                  Number.isFinite(
                    (Number(target) / water.mass) *
                      Math.max(meterConflict.net, meterConflict.difference),
                  ) && (
                    <>
                      <br />
                      {tr(
                        'For target · net vs difference',
                        '目标用电 · 净用电与起止差值分别折算',
                      )}{' '}
                      · {display((Number(target) / water.mass) * meterConflict.net)} kWh /{' '}
                      {display((Number(target) / water.mass) * meterConflict.difference)} kWh
                    </>
                  )}
              </p>
            )}
            {meter && energy && (
              <p>
                {devices.length ? tr('Main meter', '主表') : tr('Meter', '电表')}{' '}
                {display(meter.kWh)} kWh · {tr('Power × time', '功率 × 时长')} {display(energy.kWh)}{' '}
                kWh
              </p>
            )}
            {(task === 'guided' || devices.length > 0 || prepDevices.length > 0) &&
              targetEnergy !== undefined &&
              Number.isFinite(targetEnergy) && (
                <p>
                  {tr('Treatment electricity for target', '目标处理用电量')} ·{' '}
                  <strong>{formatEnergy(targetEnergy)} kWh</strong>
                </p>
              )}
            {scaledPrep && scaledPrep.rows[0].value != null && batch.kWh !== undefined && (
              <p className="prep-target">
                {task === 'quick' && <>Guided LCA {tr('preview', '预览')} · </>}
                {tr('Effective uses', '有效使用次数')} {batchUses} ·{' '}
                {tr('Preparation electricity for target', '目标制备用电量')} ·{' '}
                {display(batch.kWh * 1000)} {tr('Wh/batch', 'Wh/批')} × {display(scaledPrep.factor)}{' '}
                {tr('batches', '批')} · <strong>{formatBatch(scaledPrep.rows[0].value)} kWh</strong>
              </p>
            )}
            {scaledPrep?.rows[0].value != null &&
              targetEnergy !== undefined &&
              Number.isFinite(targetEnergy + scaledPrep.rows[0].value) && (
                <p className="target-total">
                  {tr('Target electricity · treatment + preparation', '目标用电合计 · 处理 + 制备')}{' '}
                  · <strong>{formatBatch(targetEnergy + scaledPrep.rows[0].value)} kWh</strong>
                </p>
              )}
            {unequal && (
              <p role="alert">
                {tr(
                  'Different volumes. Check sampling and make-up water. Guided LCA requires equal volumes.',
                  '进出水体积不同，请核对取样和补水记录。Guided LCA 仅支持等体积。',
                )}
              </p>
            )}
            {(increase || (water && water.mass <= 0)) && (
              <p>
                {column('in_mg_L')} / {column('out_mg_L')} ·{' '}
                {tr(
                  'No positive removal. Target scaling is unavailable.',
                  '表观去除量非正，无法按目标折算。',
                )}
              </p>
            )}
            {!byMeter && missingPower && (
              <p>
                {tr('Power missing', '功率缺测')} ·{' '}
                {column('power_W') || tr('No column selected', '未选择列')}
              </p>
            )}
            {!byMeter && missingTime && (
              <p>
                {tr('Duration missing', '时长缺测')} ·{' '}
                {column('time_min') || tr('No column selected', '未选择列')}
              </p>
            )}
            {!byMeter && energy?.kW === 0 && (
              <p>
                {tr('Recorded power is 0', '功率记录为 0')} · {column('power_W')}
              </p>
            )}
            <small>
              {limit
                ? tr('A limit is not a measured zero.', '限值不能作为实测零值。')
                : byMeter
                  ? devices.length
                    ? tr(
                        'The total includes the main meter and independent readings only.',
                        '合计仅包含主表及独立追加读数。',
                      )
                    : tr('Only the selected meter reading is counted.', '仅计入选中的电表读数。')
                  : mode === 'nameplate'
                    ? tr('Nameplate power is a scenario estimate.', '铭牌功率仅作情景估算。')
                    : preview.cycle && !preview.cycle.average
                      ? tr(
                          'Only the main estimate uses operating and standby intervals.',
                          '仅主设备功率估算按运行和暂停分段。',
                        )
                      : split
                        ? tr(
                            'Uses the two recorded volumes, exact concentrations and average input power. A nameplate rating alone cannot establish actual use.',
                            '按两列体积、浓度确值和平均输入功率预览。仅凭铭牌功率无法确定实际用电。',
                          )
                        : tr(
                            'Assumes equal water volumes, exact concentrations and average electrical input. A nameplate rating alone cannot establish actual use.',
                            '按等体积、浓度确值和平均输入功率预览。仅凭铭牌功率无法确定实际用电。',
                          )}
            </small>
          </>
        )}
      </section>
      <div className="grid">
        <label>
          {tr('Source of table values', '表中数值来源')}
          <input required name="source" defaultValue={study?.source} />
        </label>
        <label>
          {tr('Evidence class for table values', '表中数值的证据类别')}
          <select required name="evidence" defaultValue={study?.evidence ?? ''}>
            <option value="">{tr('Choose evidence class', '选择证据类别')}</option>
            {Object.entries({
              measured: tr('Measured', '实测'),
              reported: tr('Reported', '文献报告'),
              scenario: tr('Scenario', '情景'),
              proxy: tr('Proxy', '替代'),
              calculated: tr('Calculated', '计算'),
            }).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('Study boundary', '研究边界')}
          <input required name="boundary" defaultValue={study?.boundary} />
        </label>
        <label>
          {tr('Target apparent removal (mg)', '目标表观去除量（mg）')}
          <input
            required
            type="number"
            step="any"
            min="0"
            name="target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        {task === 'guided' && (
          <>
            <label>
              {tr('Target dry production (g)', '目标干产量（g）')}
              <input
                required
                type="number"
                min="0"
                step="any"
                name="production"
                defaultValue={study?.production || 1000}
              />
            </label>
            <label>
              {tr('Effective catalyst uses', '催化剂有效使用次数')}
              <input
                required
                type="number"
                min="1"
                step="any"
                name="uses"
                aria-describedby="uses-source"
                value={uses}
                onChange={(e) => {
                  setEditedUses(e.target.value);
                  setBasis('');
                }}
              />
            </label>
          </>
        )}
      </div>
      {task === 'guided' && (
        <div id="uses-source" aria-live="polite">
          <bdi>{String(id ?? '')}</bdi> · {tr('Effective uses', '有效使用次数')} ·{' '}
          {origin.kind === 'default' ? (
            tr('Missing from data, default assumption 1', '未提供，默认假设为 1')
          ) : (
            <>
              <bdi>{column('effective_uses')}</bdi> ·{' '}
              {origin.value ??
                tr(
                  'Invalid value. Enter a value of at least 1.',
                  '原值无效，请填写至少为 1 的数值。',
                )}
            </>
          )}
          {uses && Number(uses) !== origin.value && (
            <strong>
              {' '}
              · {tr('Manual assumption', '手动假设')} {uses}
            </strong>
          )}
          {checkReuse && (
            <section className="reuse-check">
              <strong>
                {tr('Recovered 0 mg · verify reuse evidence', '回收 0 mg · 请核验复用依据')}
              </strong>
              <p>
                {tr(
                  'Zero recovery may be the last cycle. Check prior uses or label the count as a scenario. The count is not adjusted automatically.',
                  '零回收可能对应末次循环。请核对往次记录，或标明仅作情景假设。系统不会自动修改次数。',
                )}
              </p>
              {once != null && precursor != null && (
                <p>
                  {tr('Precursor at the same target', '同一目标下的前驱体')} · {uses}{' '}
                  {tr('uses', '次')} ≈ {grams(precursor)} g · {tr('1 use', '1 次')} ≈ {grams(once)}{' '}
                  g
                </p>
              )}
              <label>
                {tr('Basis for reuse', '复用依据')}
                <select
                  required
                  name="reuseBasis"
                  value={basis}
                  onChange={(e) => setBasis(e.target.value as ReuseBasis)}
                >
                  <option value="">{tr('Choose a basis', '请选择依据')}</option>
                  {Object.entries(reuseBases).map(([key, label]) => (
                    <option key={key} value={key}>
                      {t(lang, label)}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}
          {Number(uses) > 1 && recovered === null && (
            <p>
              {tr(
                'Recovery not recorded. Verify reuse separately.',
                '回收量缺测，请单独核验复用次数。',
              )}
            </p>
          )}
          {precursor != null && (
            <p>
              {tr('Estimated precursor for target', '目标前驱体预览')} · {display(precursor)} g
            </p>
          )}
        </div>
      )}
      <p>
        {tr(
          'The input includes the listed water, precursor and electricity. Review any additional flows, catalyst recovery and waste treatment before background mapping.',
          '输入涵盖所列用水、前驱体及用电。背景映射前请补核其他流、催化剂回收和废物处理。',
        )}
      </p>
      <label>
        <input
          ref={confirmation}
          key={JSON.stringify([
            row,
            mode,
            sources,
            prepSource,
            prepDevices,
            mapping.prep_meter_id,
            mapping.prep_meter_channel,
            mapping.prep_batch_id,
            mapping.prep_kWh,
            mapping.prep_start_kWh,
            mapping.prep_end_kWh,
            devices,
            basis,
            conflicts.map(({ index, meterConflict }) => [index, meterConflict]),
            mapping.pause_min,
            mapping.time_min,
            mapping.standby_W,
            mapping.treatment_start_at,
            mapping.treatment_end_at,
            hasMeter && [
              mapping.meter_id,
              mapping.meter_channel,
              mapping.meter_start_kWh,
              mapping.meter_end_kWh,
              mapping.meter_Wh,
              mapping.power_W,
            ],
            censored.length > 0 && [mapping.in_mg_L, mapping.out_mg_L],
            loading.column ? mapping.volume_L : mapping.volume_L.column,
            mapping.yield_g,
            mapping.catalyst_g,
            loading,
            mapping.dose_volume_L,
            ...stockFields.map((k) => mapping[k]),
            ...allocationFields.map((k) => mapping[k]),
            (allocations || eventColumns) && [
              mapping.run,
              mapping.catalyst_recovered_mg,
              mapping.final_recovered_destination,
              mapping.recovery_completed_at,
              mapping.dosed_at,
              Array.from(additions),
            ],
            mapping.effluent_volume_L.column,
            task === 'quick' && auditFields.map(([key]) => mapping[key]),
            task === 'guided' && [mapping.effective_uses.column, uses],
          ])}
          type="checkbox"
          required
        />{' '}
        {loading.column &&
          tr('I checked the dosing volume and dry mass source. ', '已核对配液体积和干质量来源。 ')}
        {(mapping.meter_channel.column ||
          mapping.prep_meter_channel.column ||
          allDevices.some((d) => d.channelColumn)) &&
          tr('I checked the meter IDs and independent channels. ', '已核实电表编号和各独立通道。 ')}
        {tracking &&
          tr('I checked the dry mass sources and reuse records. ', '已核对干质量来源与复用记录。 ')}
        {prepReview.count > 0 &&
          tr(
            'I checked the batch records and the selected source. ',
            '已核对制备批次记录和选用的来源。 ',
          )}
        {registerIssues.length > 0 &&
          tr(
            'I checked the conflicting device readings and selected the source. ',
            '已核对分表差异及所选读数来源。 ',
          )}
        {pending.length > 0 &&
          tr(
            'Unmapped device readings are excluded and remain pending. ',
            '未映射的设备读数暂不计入，保留待核实提示。 ',
          )}
        {conflicts.length > 0 &&
          tr(
            'I checked the conflicting meter records and confirmed my source. ',
            '已核对冲突的电表记录并确认采用的来源。 ',
          )}
        {censored.length
          ? tr(
              'I checked the volumes, thresholds, units and targets. Each row is one dry-basis run without additional dosing.',
              '已核对水量、限值、单位及目标量。每行为单次实验，催化剂为干基且无中途补投。',
            )
          : split
            ? tr(
                'I checked both water volumes, source units and targets. Each row is one run with exact concentrations, dry catalyst and no additional dosing.',
                '已核对进出水两列体积、来源单位与目标量。每条记录为单次实验，浓度为确值、催化剂为干基且无中途补投。',
              )
            : tr(
                'I confirm each selected row represents one run with equal water volumes, exact concentrations, dry catalyst and no additional dosing. I checked the source units and targets.',
                '已核对来源单位与目标量。每条选中记录为单次实验，进出水等体积、浓度为确值、催化剂为干基且无中途补投。',
              )}
        {context.length > 0 &&
          tr(
            ' I checked the conditions and will verify service equivalence before comparing runs.',
            ' 已核对实验背景，跨实验比较前将独立核验服务等价性。',
          )}
        {modes.includes('difference') &&
          tr(
            ' For each difference I verified the meter and the reading interval.',
            ' 已核对采用差值的实验，起止读数来自同一块表，计量时段无误。',
          )}
        {hasMeter &&
          tr(' I checked the electricity source and coverage.', ' 已核对用电来源和计量范围。')}
        {task === 'guided' &&
          tr(' I confirm the effective uses assumption.', ' 我已确认有效使用次数假设。')}
      </label>
      {replacing && (
        <p>
          {tr(
            'Applying a different input replaces the current task draft and clears its previous report. Cancel to keep working on it.',
            '应用新输入会替换当前任务草稿并清除对应旧报告。取消可返回原草稿。',
          )}
        </p>
      )}
      {fromAudit && replacing && (
        <>
          <label>
            <input
              type="checkbox"
              required
              aria-invalid={replacementError || undefined}
              aria-describedby={replacementError ? 'replacement-error' : undefined}
              onInvalid={(event) => {
                // Keep the required constraint without a native popup over the action buttons.
                event.preventDefault();
                const box = event.currentTarget;
                if (box.form?.querySelector(':invalid') === box) {
                  setReplacementError(true);
                  box.focus();
                }
              }}
              onChange={() => setReplacementError(false)}
            />{' '}
            {tr(
              'I have reviewed the existing Guided LCA task and agree to replace it if the input changes.',
              '我已核对现有 Guided LCA 任务，同意在输入变化时替换它。',
            )}
          </label>
          {replacementError && (
            <p id="replacement-error" role="alert">
              {tr(
                'Confirm replacement of the Guided LCA draft or cancel to keep it.',
                '请确认替换 Guided LCA 草稿，或点“取消”保留原草稿。',
              )}
            </p>
          )}
        </>
      )}
      {invalidTime?.timing && (
        <p role="alert">
          <bdi>{String(invalidTime.id ?? invalidTime.index + 1)}</bdi> · {t(lang, invalidTime.timing.message)} ·{' '}
          {tr('Correct the time record or its mapping before continuing.', '请更正时间记录或映射后再继续。')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button
          type="submit"
          disabled={
            !!prepWarning ||
            !!batchIssue ||
            prepReview.invalid ||
            !!unresolved ||
            !!deviceError ||
            !!invalidTime ||
            !!badPair ||
            !!meterIssue ||
            !!imbalance ||
            (task === 'guided' && unequal)
          }
        >
          {tr('Use as task input', '用作任务输入')}
        </button>
        <button type="button" onClick={onCancel}>
          {tr('Cancel', '取消')}
        </button>
      </div>
    </form>
  );
}
