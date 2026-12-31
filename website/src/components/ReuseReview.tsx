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
      {charge.uncertainOrder && (
        <small>
          <bdi>{from}</bdi> → <bdi>{charge.id}</bdi> ·{' '}
          {tr(
            'Check recovery and dosing times. Use explicit UTC offsets for timestamps. Equal or incomplete records cannot establish order.',
            '这一步的记录不足以判断先后。请核对回收与投加时间，并为时刻注明时区。',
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
  return (
    <div className="reuse-review" role="alert">
      <strong>
        {tr('Check catalyst reuse', '核对催化剂复用记录')} · {warnings.size}
      </strong>
      <p>
        {tr(
          'Check fresh + reused against the dose if all withdrawn material was used and there were no other inputs. Confirm the source and batch before allocating a recovery.',
          '若新领全部投用且无其他投入，请核对新领量与复用量之和是否等于投加量。分配回收料前请核对来源实验和批号。',
        )}
      </p>
      <ul>
        {Array.from(warnings, ([note, indices]) => (
          <li key={note}>
            <span>{note}</span>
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
