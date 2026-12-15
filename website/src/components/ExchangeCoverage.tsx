import { useState } from 'react';
import { t, type Lang } from '../lib/site';
import type { Coverage } from '../lib/workflows/foreground-mapping';

function OverlapReview({ lang }: { lang: Lang }) {
  const [choice, setChoice] = useState('');
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  return (
    <>
      <label>
        {tr('Is this already counted? Local review only', '是否已计入？仅供本页自查')}
        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">{tr('To review', '待核对')}</option>
          <option value="included">{tr('Already included', '已包含在表内')}</option>
          <option value="separate">{tr('Separate input or output', '独立投入或产出')}</option>
        </select>
      </label>
      {choice && (
        <p role="status">
          {choice === 'included'
            ? tr(
                'Correct the local model and recalculate before using the results.',
                '请先在本地修正模型并重新核算，再使用结果。',
              )
            : tr(
                'Document the additional boundary in your study. The mapping still excludes this exchange.',
                '请在研究记录中说明额外边界。此项仍在映射表外。',
              )}
        </p>
      )}
    </>
  );
}
export default function ExchangeCoverage({
  coverage,
  lang,
  review = false,
}: {
  coverage: Coverage;
  lang: Lang;
  review?: boolean;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const { extras, status } = coverage;
  return (
    <aside className="exchange-coverage">
      <p>
        {tr(
          'Scope · non-reference exchanges in mapped foreground processes only.',
          '范围 · 仅检查已映射前景过程中的非参考交换。',
        )}
      </p>
      {status !== 'checked' && (
        <p className="amount-conflict">
          {status === 'unchecked'
            ? tr(
                'Extra exchanges unchecked. Run the current link script again.',
                '表外交换未检查，请用新版连接脚本重新生成报告。',
              )
            : tr(
                'Coverage incomplete. Check unresolved rows and process IDs.',
                '覆盖不完整，请核对待审行和过程编号。',
              )}
        </p>
      )}
      {extras.length ? (
        <>
          <p className="amount-conflict">
            {tr('Outside the mapping', '映射表外交换')} · {extras.length}
          </p>
          <p>
            {tr(
              'Amounts are per process as recorded. Check for double counting against the meter boundary. No flows were removed.',
              '以下为过程原始用量。请对照电表计量范围和清单边界，确认有无重复计入。未自动扣除任何流。',
            )}
          </p>
          <ul>
            {extras.map((x) => (
              <li key={x.consumer_uuid + '/' + x.exchange_id}>
                <bdi>{x.consumer}</bdi> · #{x.exchange_id} ·{' '}
                {x.direction === 'input' ? tr('Input', '输入') : tr('Output', '输出')} ·{' '}
                <bdi>{x.flow}</bdi> ·{' '}
                {x.amount === null ? tr('Check amount', '用量待核对') : x.amount} {x.unit}
                <br />
                {tr('Provider', '供应或处理过程')} ·{' '}
                {x.providers.join(', ') || tr('No link recorded', '无连接记录')}
                {x.same_flow && (
                  <div className="amount-conflict">
                    {tr(
                      'Same flow and direction as a mapped exchange. Check for overlap.',
                      '与表内交换同流同方向，请确认是否重复。',
                    )}
                  </div>
                )}
                {review && x.same_flow && <OverlapReview lang={lang} />}
              </li>
            ))}
          </ul>
        </>
      ) : (
        status === 'checked' && (
          <p>
            {tr('No extra exchanges found in these processes.', '在这些过程中未发现表外交换。')}
          </p>
        )
      )}
    </aside>
  );
}
