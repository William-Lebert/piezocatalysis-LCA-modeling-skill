import type { StockReview } from '../lib/workflows/catalyst';
import { ChargeSummary } from './ReuseReview';
import CatalystReview from './CatalystReview';
import { useState } from 'react';
import { t, type Lang } from '../lib/site';
import {
  previewRun,
  effectiveUses,
  sourceRows,
  type Preparation,
  type TableInput,
} from '../lib/workflows/table-input';
import {
  auditSummary,
  advice,
  groupRunGaps,
  gapName,
  gapStatus,
  warningNote,
  type Gap,
} from '../lib/workflows/audit';

export default function AuditSummary({
  report,
  lang,
  prepared,
  readings,
  materials,
  onContinue,
  onEdit,
}: {
  report: string;
  lang: Lang;
  prepared?: Preparation;
  materials?: ReadonlyMap<number, StockReview>;
  readings?: ReadonlyMap<number, string[]>;
  onEdit: (input: TableInput, row: number, trigger: HTMLButtonElement) => void;
  onContinue: (input: TableInput, row: number, trigger: HTMLButtonElement) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [selected, setSelected] = useState<string>();
  const record = JSON.parse(report);
  const summary = auditSummary(record);
  if (!summary)
    return (
      <p>
        {tr(
          'Cannot group these records reliably. Review the original JSON below.',
          '无法可靠地按实验分组，请核查下方原始 JSON。',
        )}
      </p>
    );
  const rows = prepared && sourceRows(prepared);
  const traceable =
    rows && rows.size === summary.runs.length && summary.runs.every((run) => rows.has(run.id));
  const unequal = new Set<string>();
  if (traceable && prepared?.mapping.effluent_volume_L.column) {
    for (const [id, row] of rows) {
      if (previewRun(prepared.input.table, prepared.mapping, row).unequal) unequal.add(id);
    }
  }
  const meterSources = new Map<string, string>();
  const powerSources = new Map<string, string>();
  for (const gap of summary.shared) {
    if (gap.field === 'cycle/1/activity/treatment-energy/quantity')
      for (const location of gap.locations ?? []) meterSources.set(location.id, location.source);
    if (gap.field !== 'cycle/1/activity/treatment-energy/power') continue;
    for (const location of gap.locations ?? []) powerSources.set(location.id, location.source);
  }
  const details = new Map<string | null, HTMLDetailsElement>();
  const categories = groupRunGaps(summary.runs);
  const category = selected ? categories.get(selected) : undefined;
  function locate(id: string | null) {
    const target = details.get(id);
    if (!target) return;
    target.open = true;
    target.querySelector('summary')?.focus();
  }
  const gaps = (items: Gap[]) =>
    items.length ? (
      <ul>
        {items.map((item, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: identical issues can occur in the same immutable report
            key={i}
            className={
              items !== summary.shared &&
              category?.gap.field === item.field &&
              category.gap.status === item.status
                ? 'current-gap'
                : undefined
            }
          >
            <div>{advice(item, lang)}</div>
            <code>
              {item.field} · {item.status}
            </code>
            {item.detail && <div>{item.detail}</div>}
            {item.locations?.map((location) => (
              <div key={location.id}>
                <button type="button" onClick={() => locate(location.id)}>
                  {tr('Locate run ', '定位实验 ')}
                  <bdi>{location.id}</bdi>
                </button>{' '}
                {item.field.endsWith('/power') &&
                  tr('Check the power record. ', '请核对功率记录。')}
                <bdi>{location.source}</bdi>
              </div>
            ))}
          </li>
        ))}
      </ul>
    ) : (
      <p>
        {tr(
          'No run-specific gaps listed. Check the shared findings too.',
          '报告未列出该实验的单独缺口，请同时核对跨实验事项。',
        )}
      </p>
    );
  const count = (n: number) => tr(n + (n === 1 ? ' gap' : ' gaps'), n + ' 项缺口');
  function chargeFor(id: string) {
    const index = rows?.get(id);
    if (!traceable || !prepared || index == null) return null;
    const charge = materials?.get(index)?.charge;
    if (!charge) return null;
    const scenario = effectiveUses(prepared.input.table, prepared.mapping, index);
    return (
      <ChargeSummary
        report
        lang={lang}
        charge={charge}
        uses={scenario.value}
        fallback={scenario.kind === 'default'}
      />
    );
  }

  return (
    <section className="audit-summary">
      <h3>{tr('Quick Audit by run', 'Quick Audit 逐次实验审查')}</h3>
      <p>
        <strong>{count(record.issues.length)}</strong> · <code>{String(record.status)}</code>
      </p>
      <p>
        {tr(
          'Apparent removal from the local report. Expand a run to review gaps and next steps. Scientific review is still required.',
          '表观去除量取自本地报告。展开实验查看证据缺口与补充建议，仍需科研签审。',
        )}
      </p>
      {record.issues.length > 0 && (
        <section className="gap-index">
          <h4>{tr('Review by issue', '按缺口类型核查')}</h4>
          <div className="gap-options">
            {[...categories].map(([key, group]) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === selected}
                onClick={() => setSelected(key === selected ? undefined : key)}
              >
                <span>
                  {gapName(group.gap, lang)}
                  <small>{gapStatus(group.gap, lang)}</small>
                </span>
                <span>{count(group.count)}</span>
              </button>
            ))}
            {summary.shared.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSelected(undefined);
                  locate(null);
                }}
              >
                {tr('Across runs', '跨实验核查')}
                <span>{count(summary.shared.length)}</span>
              </button>
            )}
          </div>
          {category && (
            <div className="gap-runs">
              <p role="status">
                {advice(category.gap, lang)} {tr('Affected runs', '涉及实验')} · {category.ids.size}
              </p>
              {[...category.ids].map((id) => (
                <button key={id} type="button" onClick={() => locate(id)}>
                  {tr('Locate run ', '定位实验 ')}
                  <bdi>{id}</bdi>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      {!traceable && (
        <p>
          {tr(
            'To continue from a run, prepare Quick Audit from its source table in this tab.',
            '如需从实验继续建模，请在当前标签页从原表准备 Quick Audit。',
          )}
        </p>
      )}
      {summary.runs.map((run) => (
        <details
          key={run.id}
          data-audit-row={traceable ? rows.get(run.id) : undefined}
          ref={(element) => {
            if (element) details.set(run.id, element);
            else details.delete(run.id);
          }}
        >
          <summary>
            <bdi>{run.id}</bdi>
            <strong>
              {run.mass !== null
                ? run.mass + ' mg'
                : run.interval
                  ? tr('Interval ', '区间 ') + run.interval.join(' – ') + ' mg'
                  : tr('Unavailable', '不可用')}
            </strong>
            {count(run.gaps.length)}
          </summary>
          {traceable && readings?.has(rows.get(run.id) ?? -1) && (
            <p className="device-warning meter-notes">
              {readings.get(rows.get(run.id) ?? -1)?.join('\n')}
            </p>
          )}
          {chargeFor(run.id)}
          <CatalystReview lang={lang} run={run} />
          {meterSources.has(run.id) && (
            <p>
              {tr(
                'Missing treatment electricity. Check the per-run reading.',
                '处理用电量缺测，请核对本次读数。',
              )}{' '}
              <bdi>{meterSources.get(run.id)}</bdi>
            </p>
          )}
          {powerSources.has(run.id) && (
            <p>
              {tr(
                'Shared finding · Power missing. Verify the meter record before using electricity totals.',
                '跨实验核查 · 功率缺测。请核对电表记录后再使用用电总量。',
              )}{' '}
              <bdi>{powerSources.get(run.id)}</bdi>
            </p>
          )}
          {unequal.has(run.id) ? (
            <p>
              {tr(
                'Unequal water volumes. This run cannot be scaled in Guided LCA.',
                '进出水体积不同，本条实验不能用于 Guided LCA 等体积折算。',
              )}
            </p>
          ) : run.mass === null || run.mass <= 0 ? (
            <p>
              {tr(
                'Target scaling needs an exact positive removal. Check the water records and units.',
                '按目标折算需要确定的正去除量，请核对水量、浓度和单位。',
              )}
            </p>
          ) : (
            traceable &&
            prepared && (
              <button
                type="button"
                onClick={(event) => {
                  const row = rows.get(run.id);
                  if (row !== undefined) onContinue(prepared.input, row, event.currentTarget);
                }}
              >
                {tr('Continue to Guided LCA', '继续 Guided LCA')} · <bdi>{run.id}</bdi>
              </button>
            )
          )}
          {traceable && prepared && (
            <button
              type="button"
              onClick={(event) => {
                const row = rows.get(run.id);
                if (row !== undefined) onEdit(prepared.input, row, event.currentTarget);
              }}
            >
              {tr('Fill evidence gaps', '补录实验信息')} · <bdi>{run.id}</bdi>
            </button>
          )}
          {gaps(run.gaps)}
          {run.warnings.length > 0 && (
            <p>
              {tr('CLI warnings', '本地程序警告')} ·{' '}
              {lang === 'zh' && run.warnings.map(warningNote).filter(Boolean).join('')}
              <br />
              {run.warnings.join(' ')}
            </p>
          )}
        </details>
      ))}
      {summary.shared.length > 0 && (
        <details
          ref={(element) => {
            if (element) details.set(null, element);
            else details.delete(null);
          }}
        >
          <summary>
            {tr('Across runs', '跨实验核查')} · {count(summary.shared.length)}
          </summary>
          {gaps(summary.shared)}
        </details>
      )}
    </section>
  );
}
