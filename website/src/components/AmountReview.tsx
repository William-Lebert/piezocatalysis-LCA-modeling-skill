import { t, type Lang, type Pair } from '../lib/site';
import {
  amountDifference,
  type TargetMapping,
  type readLinks,
} from '../lib/workflows/foreground-mapping';

const labels = new Map<string, Pair>([
  ['precursor', ['Precursor', '前驱体']],
  ['preparation electricity', ['Preparation electricity', '制备用电']],
  ['wash water', ['Wash water', '洗涤用水']],
  ['treatment electricity', ['Treatment electricity', '处理用电']],
  ['feed water', ['Feed water', '进水']],
  ['effluent water', ['Effluent water', '出水']],
  ['Dry catalyst (internal)', ['Dry catalyst (internal)', '干催化剂（内部连接）']],
]);
const number = (n: number) => Number(n.toPrecision(10)).toString();
const signed = (n: number) => (n > 0 ? '+' : '') + number(n);

export default function AmountReview({
  lang,
  conflicts,
  mapping,
}: {
  lang: Lang;
  conflicts: ReturnType<typeof readLinks>['conflicts'];
  mapping: TargetMapping;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  if (!conflicts.length) return null;
  const rows = new Map(mapping.rows.map((row) => [row.key, row]));
  return (
    <div className="amount-review">
      {conflicts.map(({ key, model, target, unit }) => {
        const row = rows.get(key);
        if (!row)
          return (
            <p key={key}>
              {key} · {tr('Review the mapping', '请核对映射表')}
            </p>
          );
        const label = labels.get(row.name);
        const { delta, percent } = amountDifference(model, target);
        const electricity =
          row.name === 'treatment electricity' || row.name === 'preparation electricity';
        return (
          <section key={key} className="amount-card">
            <div className="amount-heading">
              <h4>
                <bdi>{label ? t(lang, label) : row.name || key}</bdi>
              </h4>
              <span>{tr('Model − target', '模型 − 目标')}</span>
            </div>
            <dl>
              <div>
                <dt>{tr('Target', '目标')}</dt>
                <dd>
                  {number(target)} {unit}
                </dd>
              </div>
              <div>
                <dt>{tr('Model', '模型')}</dt>
                <dd>
                  {number(model)} {unit}
                </dd>
              </div>
              <div>
                <dt>{tr('Difference', '差值')}</dt>
                <dd>
                  {signed(delta)} {unit}
                </dd>
              </div>
              <div>
                <dt>{tr('Relative to target', '相对目标偏差')}</dt>
                <dd>
                  {percent === undefined ? tr('Unavailable', '不可用') : signed(percent) + '%'}
                </dd>
              </div>
            </dl>
            {percent === undefined && (
              <p>
                {target <= 0
                  ? tr(
                      'A percentage requires a positive target.',
                      '目标为零或负数，不计算相对偏差。',
                    )
                  : tr('Percentage outside the display range.', '偏差百分比超出显示范围。')}
              </p>
            )}
            <p>
              {row.basis === 'per_run' ? tr('Per run', '每次处理') : tr('Per batch', '每批制备')}
              {' · '}
              {row.original === null
                ? tr('Unknown', '未知')
                : number(row.original) + ' ' + row.originalUnit}
              {' · '}
              {tr('Scale factor', '折算倍数')}{' '}
              {row.factor === null ? tr('Unknown', '未知') : number(row.factor)}
            </p>
            <p>
              {electricity
                ? tr(
                    'Check the meter reading or the input power and duration. Then check the electricity exchange and unit in openLCA.',
                    '先查电表读数，或核对输入功率和时长，再查 openLCA 中对应的电力交换和单位。',
                  )
                : tr(
                    'Check the original quantity, its basis and the exchange unit in openLCA.',
                    '核对原始用量、折算依据和 openLCA 中对应交换的单位。',
                  )}
            </p>
            <details>
              <summary>{tr('Trace the exchange', '查看交换和原始记录')}</summary>
              <code>{key}</code>
              <p>
                <bdi>{row.source || tr('Source not recorded', '未记录来源')}</bdi>
              </p>
            </details>
          </section>
        );
      })}
      <p>
        {tr(
          'Check the flagged rows in the mapping CSV. After correcting the source or model, regenerate the connection report, calculation JSON and Excel workbook together.',
          '在映射 CSV 中核对上述交换行。查明差异并修正数据或模型后，重新生成配套的连接报告、核算 JSON 和 Excel 工作簿。',
        )}
      </p>
    </div>
  );
}
