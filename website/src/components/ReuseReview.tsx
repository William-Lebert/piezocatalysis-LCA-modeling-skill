import { reviewLabels } from '../lib/workflows/device-coverage';
import { t, type Lang } from '../lib/site';
import type { StockReview } from '../lib/workflows/catalyst';
import type { Charge } from '../lib/workflows/reuse';

// These are source-table observations, independent of the CLI's single-campaign
// fresh_catalyst_g. Never infer an actual transfer from the scenario divisor.
export function ChargeSummary({
  charge,
  uses,
  lang,
  fallback = false,
  report = false,
  preview = false,
}: {
  charge?: Charge;
  uses?: number;
  lang: Lang;
  fallback?: boolean;
  report?: boolean;
  preview?: boolean;
}) {
  if (!charge) return null;
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const fmt = (n?: number) =>
    n == null || !Number.isFinite(n) ? tr('Unknown', '缺测') : Number(n.toPrecision(12)) + ' mg';
  const { fresh, dose, reused, from, allocation } = charge;
  const divisor = uses != null && Number.isFinite(uses) && uses >= 1 ? uses : undefined;
  const share = dose != null && divisor ? dose / divisor : undefined;
  return (
    <section className="charge-summary">
      <strong>
        {tr('Dry catalyst per run', '每次实验的催化剂干质量')} · <bdi>{charge.id}</bdi>
      </strong>
      <dl>
        <div>
          <dt>{tr('Actual fresh withdrawal', '实际新领')}</dt>
          <dd>{fmt(fresh)}</dd>
        </div>
        <div>
          <dt>{tr('Dose', '投加量')}</dt>
          <dd>{fmt(dose)}</dd>
        </div>
        <div>
          <dt>{tr('Scenario allocation', '情景分摊')}</dt>
          <dd>{share != null && Number.isFinite(share) ? fmt(share) : '—'}</dd>
        </div>
      </dl>
      {charge.tracked && (
        <p>
          {tr('Reused dry mass', '实际复用')} <b>{fmt(reused)}</b>
          {from && (
            <>
              {' '}
              · {tr('From', '来自')} <bdi>{from}</bdi>
            </>
          )}
        </p>
      )}
      {allocation && (
        <p>
          <bdi>{allocation.source}</bdi> · {tr('Recovered', '回收')} {fmt(allocation.recovered)} ·{' '}
          {tr('Assigned', '已分配')} {allocation.assigned ?? fmt()}
          {allocation.disposed != null && (
            <>
              {' '}
              · {tr('Disposed', '处置')} {fmt(allocation.disposed)}
            </>
          )}
          {allocation.reserved != null && (
            <>
              {' '}
              · {tr('Reserved', '留样')} {fmt(allocation.reserved)}
            </>
          )}
          {' · '}
          {tr('Balance after mapped uses', '扣除已映射去向后差额')}{' '}
          {allocation.left ?? tr('Unknown', '待核实')}
        </p>
      )}
      <small>
        {tr('Dose ÷ effective uses', '投加量 ÷ 有效使用次数')}
        {share != null && divisor && (
          <>
            {' '}
            · {fmt(dose)} ÷ {divisor} = {fmt(share)}
          </>
        )}
        {fallback && tr(' (default)', '（默认）')}
        {tr('. This does not change stock.', '。情景分摊不扣减实际库存。')}
      </small>
      {report && (
        <small>
          {tr(
            'Quick Audit treats each row independently. Do not sum fresh_catalyst_g as withdrawals.',
            'Quick Audit 逐行独立审查。请勿将 fresh_catalyst_g 相加作为实际新领量。',
          )}
        </small>
      )}
      {preview &&
        [...charge.warnings, ...(charge.upstream?.values() ?? [])].map((w) => (
          <p className="device-warning" key={w}>
            {w}
          </p>
        ))}
    </section>
  );
}

export function ReuseReview({
  stock,
  row,
  lang,
  inspect,
}: {
  stock: ReadonlyMap<number, StockReview>;
  row: number;
  lang: Lang;
  inspect: (index: number) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const warnings = new Map<string, number[]>();
  for (const [index, { charge }] of stock) {
    if (!charge || (row >= 0 && index !== row)) continue;
    const notes = row < 0 ? charge.upstream?.keys() : charge.upstream?.values();
    for (const note of [...charge.warnings, ...(notes ?? [])]) {
      const runs = warnings.get(note) ?? [];
      runs.push(index);
      warnings.set(note, runs);
    }
  }
  if (!warnings.size) return null;
  const issues = [...warnings.keys()];
  const pending = issues.filter((note) => note.includes(reviewLabels.timePending[lang])).length;
  const hasMassIssue = issues.some(
    (note) =>
      ![
        reviewLabels.timePending,
        reviewLabels.recoveryOrder,
        reviewLabels.reuseOrder,
        reviewLabels.treatmentWindow,
        reviewLabels.durationGap,
      ].some((label) => note.includes(label[lang])),
  );
  return (
    <div className="reuse-review" role="alert">
      <strong>
        {tr('Check catalyst reuse', '核对催化剂复用记录')} · {warnings.size}
      </strong>
      {pending > 0 && (
        <p>
          <b>
            {tr('Time pending', '时间待核')} · {pending}
          </b>{' '}
          {tr(
            'Check the source records. Include Z or an offset such as +08:00. No time zone is assumed.',
            '请核对原始记录，时刻需注明 Z 或 +08:00 等偏移。不会自动推断时区。',
          )}
        </p>
      )}
      {issues.some((note) => note.includes(reviewLabels.durationGap[lang])) && (
        <p>
          {tr(
            'Check whether the full treatment ran between dosing and recovery. The recorded duration is unchanged.',
            '请确认处理是否全程位于投加和回收之间。仍按原记录时长计算。',
          )}
        </p>
      )}
      {hasMassIssue && (
        <p>
          {tr(
            'Check fresh + reused against the dose if all withdrawn material was used and there were no other inputs. Confirm the source and batch before allocating a recovery.',
            '若新领全部投用且无其他投入，请核对新领量与复用量之和是否等于投加量。分配回收料前请核对来源实验和批号。',
          )}
        </p>
      )}
      <ul>
        {Array.from(warnings, ([note, indices]) => (
          <li key={note}>
            <span>
              {note}
              {indices.some((i) => stock.get(i)?.charge?.possibleNetNote === note) &&
                tr(
                  ' · Difference equals pause. Check for net running time.',
                  ' · 时长差等于暂停时间，请核对是否已填净运行时长。',
                )}
            </span>
            {indices
              .sort((a, b) => a - b)
              .map((i) => (
                <button type="button" key={i} onClick={() => inspect(i)}>
                  {stock.get(i)?.charge?.upstream?.has(note) && tr('Downstream · ', '下游 · ')}
                  {tr('View', '查看')} <bdi>{stock.get(i)?.charge?.id}</bdi>
                </button>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
