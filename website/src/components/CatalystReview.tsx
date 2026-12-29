import type { AuditRun } from '../lib/workflows/audit';
import { t, type Lang } from '../lib/site';

export function catalystNote(run: AuditRun, lang: Lang) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const mass = run.balance?.unaccounted;
  const notes = [];
  if (mass != null && mass > 0)
    notes.push(tr('Unaccounted catalyst', '催化剂未核清') + ' ' + mass + ' mg');
  if (run.gaps.some((g) => g.field === 'disposal_mapping'))
    notes.push(tr('Disposal mapping unconfirmed', '处置映射未确认'));
  const concerns = notes.join(' · ');
  if (!run.balance) return concerns;
  const { dose, recovered } = run.balance;
  const fmt = (value: number | null) =>
    value === null ? tr('unknown', '不可用') : value + ' mg';
  const label = tr('Single run · dose / recovered', '单次实验 · 投入 / 回收');
  const amounts = label + ' ' + fmt(dose) + ' / ' + fmt(recovered);
  return [amounts, concerns].filter(Boolean).join('\n');
}

export default function CatalystReview({ run, lang }: { run?: AuditRun; lang: Lang }) {
  if (!run) return null;
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const b = run.balance;
  const disposal = run.gaps.some((g) => g.field === 'disposal_mapping');
  if (!b && !disposal) return null;
  const fmt = (value: number | null) =>
    value === null ? tr('Unavailable', '不可用') : value + ' mg';
  return (
    <section className="catalyst-review">
      <strong>
        {tr('Quick Audit · catalyst balance', 'Quick Audit · 催化剂质量平衡')} · <bdi>{run.id}</bdi>
      </strong>
      {b && (
        <>
          <p>
            {tr('Single run · dry basis', '单次实验 · 干基')} · {tr('Dose', '投入')} {fmt(b.dose)} ·{' '}
            {tr('Recovered', '回收')} {fmt(b.recovered)} ·{' '}
            {b.destination === 'disposed'
              ? tr('Disposed', '已处置')
              : b.destination === 'retained'
                ? tr('Retained', '留存')
                : tr('Destination unknown', '去向未知')}
          </p>
          {b.dose !== null && b.dose > 0 && b.recovered !== null && b.recovered <= b.dose && (
            <p>
              {tr('Recovery', '回收率')} {Number(((b.recovered / b.dose) * 100).toPrecision(8))}%
            </p>
          )}
          <p>
            <strong>
              {tr('Unaccounted', '未核清')} {fmt(b.unaccounted)}
            </strong>{' '}
            {b.dose !== null && b.recovered !== null && b.unaccounted !== null &&
              b.dose - b.recovered === b.unaccounted && (
                <span>· {tr('Dose − recovered', '投加量减回收量')} · {fmt(b.dose)} − {fmt(b.recovered)} </span>
              )}
            · {tr('Do not assign this difference to emissions.', '不可将差量推定为排放。')}
          </p>
        </>
      )}
      {disposal && (
        <p className="disposal-gap">
          <strong>{tr('Disposal mapping unconfirmed', '处置映射未确认')}</strong> ·{' '}
          {tr(
            'Document the treatment process for recovered catalyst separately.',
            '请单独补充回收催化剂的处置过程和映射依据。',
          )}
        </p>
      )}
    </section>
  );
}
