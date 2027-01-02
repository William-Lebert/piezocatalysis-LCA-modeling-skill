import { runBasis } from './run-basis';
import { catalystMode } from './catalyst';
import { sourceAt } from './device-coverage';
import {
  activeField,
  energyAt,
  scopeAt,
  effectiveUses,
  previewBatch,
  previewRun,
  batchReading,
  taskFields,
  type EnergyMode,
  type Preparation,
} from './table-input';

export function targetElectricity(
  run: ReturnType<typeof previewRun>,
  mode: EnergyMode | '',
  target: number,
) {
  const source =
    mode === 'meter' || mode === 'difference' ? run.meter : mode ? run.energy : undefined;
  if (!source || !run.water || run.unequal || run.water.mass <= 0 || !(target > 0)) return;
  const perRun = run.combined ? run.combined.kWh : source.kWh;
  if (perRun == null) return;
  const kWh = (target / run.water.mass) * perRun;
  return Number.isFinite(kWh) ? kWh : undefined;
}

function plan(entry: Preparation, row: number, audit: boolean) {
  const { input, mapping, study, additions } = entry;
  const mode = energyAt(study.energyMode ?? 'average', row, study.mainByRow);
  const run = previewRun(input.table, mapping, row, additions?.get(row), mode, study.devices);
  const batch = batchReading(input.table, mapping, row, study.prepSource, study.prepDevices);
  const uses = audit ? effectiveUses(input.table, mapping, row).value : study.uses;
  const scaled =
    !run.unequal && batch.kWh !== undefined && uses !== undefined
      ? previewBatch(
          input.table,
          mapping,
          row,
          run.water?.mass,
          String(study.target),
          String(uses),
          batch.kWh,
        )
      : undefined;
  return {
    uses,
    prepTarget: scaled?.rows[0].value,
    prepSource: batch.primary.source,
    prepKWh: batch.kWh,
    id: String(run.id ?? '').trim(),
    target: study.target,
    mode,
    kWh: targetElectricity(run, mode, study.target),
  };
}

// Compare applied configurations only. Neither task owns the other's report.
export function comparePlans(audit: Preparation, foreground: Preparation) {
  const row = foreground.row;
  if (row < 0 || (audit.row !== -1 && audit.row !== row) || !audit.input.table.rows[row]) return;
  if (
    audit.input !== foreground.input &&
    (!audit.input.fileSha256 || audit.input.fileSha256 !== foreground.input.fileSha256)
  )
    return;
  const quick = plan(audit, row, true);
  const guided = plan(foreground, row, false);
  if (!quick.id || quick.id !== guided.id) return;

  // Compare the underlying column positions, not localized header aliases.
  const changedFields = taskFields('guided', foreground.mapping).filter(([key]) => {
    if (key === 'effective_uses' || !activeField(key, quick.mode) || !activeField(key, guided.mode))
      return false;
    if (
      key === 'catalyst_loading_mg_L' &&
      catalystMode(audit.input.table, audit.mapping, row) !==
        catalystMode(foreground.input.table, foreground.mapping, row)
    )
      return true;
    if (
      key === 'fresh_catalyst_g' &&
      audit.mapping.fresh_catalyst_g.basis !== foreground.mapping.fresh_catalyst_g.basis
    )
      return true;
    if (key === 'pause_min') {
      const a = runBasis(audit.input.table, audit.mapping, row);
      const b = runBasis(foreground.input.table, foreground.mapping, row);
      if (a.basis !== b.basis || a.net !== b.net) return true;
    }
    const a = audit.mapping[key],
      b = foreground.mapping[key];
    const i = audit.input.table.headers.indexOf(a.column);
    const j = foreground.input.table.headers.indexOf(b.column);
    return i !== j || (i >= 0 && a.unit !== b.unit);
  });
  const coverage = (entry: Preparation, stage: 'devices' | 'prepDevices') =>
    (entry.study[stage] ?? [])
      .map((d) => [
        entry.input.table.headers.indexOf(d.column),
        d.unit,
        scopeAt(d, row),
        sourceAt(d, row),
        ...[d.register?.start, d.register?.end].map(
          (c) => c && [entry.input.table.headers.indexOf(c.column), c.unit],
        ),
        entry.input.table.headers.indexOf(d.meterColumn ?? ''),
        entry.input.table.headers.indexOf(d.channelColumn ?? ''),
      ])
      .sort();
  const boundary =
    audit.study.boundary !== foreground.study.boundary ||
    JSON.stringify(coverage(audit, 'devices')) !== JSON.stringify(coverage(foreground, 'devices'));
  const provenance =
    audit.study.evidence !== foreground.study.evidence ||
    audit.study.source !== foreground.study.source;
  const preparation =
    JSON.stringify(coverage(audit, 'prepDevices')) !==
      JSON.stringify(coverage(foreground, 'prepDevices')) ||
    quick.prepSource !== guided.prepSource ||
    quick.prepKWh !== guided.prepKWh ||
    quick.prepTarget !== guided.prepTarget;
  if (
    !preparation &&
    quick.mode === guided.mode &&
    quick.target === guided.target &&
    quick.kWh === guided.kWh &&
    !changedFields.length &&
    !boundary &&
    !provenance
  )
    return;
  return { id: quick.id, quick, guided, preparation, boundary, provenance, changedFields };
}
