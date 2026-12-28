import { t, type Lang, type Pair } from '../lib/site';
import { comparePlans } from '../lib/workflows/plan-checks';
import type { EnergyMode, Preparation } from '../lib/workflows/table-input';

const labels: Record<EnergyMode, Pair> = {
  difference: ['Meter difference', '电表起止差值'],
  meter: ['Net meter reading', '电表净用电'],
  average: ['Average power × duration', '平均功率 × 时长'],
  nameplate: ['Nameplate scenario', '铭牌估算情景'],
};

function energy(value: number) {
  const rounded = Number(value.toPrecision(10));
  return Number.isInteger(rounded * 1000) && rounded < 1e12 ? rounded.toFixed(3) : String(rounded);
}

export default function PlanCheck({
  lang,
  quick,
  guided,
  onLocate,
}: {
  lang: Lang;
  quick: Preparation;
  guided: Preparation;
  onLocate?: () => void;
}) {
  const check = comparePlans(quick, guided);
  if (!check) return null;
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  return (
    <section className="plan-check" role="alert">
      <strong>
        {tr('Plans differ', '两份方案不一致')} · <bdi>{check.id}</bdi>
      </strong>
      <p>{tr('Target apparent removal and treatment electricity', '目标表观去除量与处理用电')}</p>
      <dl>
        {(['guided', 'quick'] as const).map((key) => {
          const plan = check[key];
          return (
            <div key={key}>
              <dt>{key === 'quick' ? 'Quick Audit' : 'Guided LCA'}</dt>
              <dd>
                {plan.target} mg · {t(lang, labels[plan.mode])}
              </dd>
              <dd>
                <strong>
                  {plan.kWh === undefined ? tr('Unavailable', '不可用') : energy(plan.kWh) + ' kWh'}
                </strong>
              </dd>
              {check.preparation && (
                <dd>
                  {tr('Preparation per batch', '每批制备')} ·{' '}
                  {t(lang, labels[plan.prepSource === 'difference' ? 'difference' : 'meter'])} ·{' '}
                  <strong>
                    {plan.prepKWh === undefined
                      ? tr('Unavailable', '不可用')
                      : energy(plan.prepKWh) + ' kWh'}
                  </strong>
                  {plan.prepTarget != null && (
                    <>
                      {' '}
                      · {tr('Target preview', '目标预览')} {energy(plan.prepTarget)} kWh
                    </>
                  )}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      {check.boundary && <p>{tr('Study boundaries differ.', '研究边界不同。')}</p>}
      {check.provenance && (
        <p>{tr('Sources or evidence classes differ.', '数据来源或证据类别不同。')}</p>
      )}
      {check.changedFields.length > 0 && (
        <p>
          {tr('Different columns or units', '列映射或单位不同')} ·{' '}
          {check.changedFields.map(([, label]) => t(lang, label)).join(' · ')}
        </p>
      )}
      <p>
        {tr(
          'Guided LCA downloads and any PASS apply only to its own plan. Keep both scenarios or review the run in Quick Audit before replacing the guided input.',
          'Guided LCA 的下载文件和 PASS 状态只对应其自身方案。可保留两个情景，或从 Quick Audit 对应实验重新交接，确认后再替换。',
        )}
      </p>
      {onLocate ? (
        <button type="button" onClick={onLocate}>
          {tr('Review audit run', '查看审查记录')} · <bdi>{check.id}</bdi>
        </button>
      ) : (
        <p>
          {tr(
            'Run Quick Audit locally and import the updated report first.',
            '请先在本地运行 Quick Audit，导回更新后的报告。',
          )}
        </p>
      )}
    </section>
  );
}
