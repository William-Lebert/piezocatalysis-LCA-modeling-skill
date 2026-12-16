import AmountReview from './AmountReview';
import { useRef } from 'react';
import type { contributionBook } from '../lib/io/contributions';
import {
  evidenceFile,
  sourceLabel,
  type EvidenceSet,
  type PlotSource,
  type reviewSource,
} from '../lib/io/plot-source';
import { t, type Lang } from '../lib/site';

type Props = Pick<ReturnType<typeof reviewSource>, 'mapping' | 'digests'> & {
  book: ReturnType<typeof contributionBook>;
  lang: Lang;
  source: PlotSource;
  reason?: string;
  onChange: (files: EvidenceSet) => void;
};

export default function PlotEvidence({
  book,
  lang,
  source,
  reason,
  mapping,
  digests,
  onChange,
}: Props) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);

  const sequence = useRef(0);
  const labels = [
    tr('Foreground · foreground.json', '前景清单 · foreground.json'),
    tr('Connection report · background-links.json', '连接报告 · background-links.json'),
    tr(
      'Calculation · openlca_readonly.py calculate JSON',
      '核算结果 · openlca_readonly.py calculate JSON',
    ),
  ];
  const errors: Record<string, string> = {
    stale: tr(
      'The connection report does not match this calculation. Check the model and regenerate both files using the same mapping CSV.',
      '连接报告与本次核算不匹配。请核对模型，用同一份映射 CSV 重新生成连接报告和核算结果。',
    ),
    unbound: tr(
      'This calculation has no connection report digest. Recalculate with --foreground-mapping using the same CSV as the connection check.',
      '本次核算缺少连接报告摘要。请使用核对连接时的同一份 CSV，加上 --foreground-mapping 重新核算。',
    ),
    file: tr(
      'Use UTF-8 JSON files up to 1 MiB each.',
      '请使用每份不超过 1 MiB 的 UTF-8 JSON 文件。',
    ),
    system: tr('Check the product system UUID and name.', '请核对产品系统 UUID 和名称。'),
    method: tr('Check the impact method.', '请核对影响评价方法。'),
    amount: tr('Check the reference amount and unit.', '请核对参考量和单位。'),
    results: tr(
      'Check category IDs, units, totals and direct process contributions.',
      '请核对指标编号、单位、合计和各过程直接贡献。',
    ),
    provider: tr(
      'A linked provider is missing, ambiguous or inconsistent.',
      '已连接的供应或处理过程缺失、重名或不一致。',
    ),
  };
  async function check(form: HTMLFormElement) {
    const id = ++sequence.current;
    const files = Array.from(form.querySelectorAll('input'), (input) => input.files?.[0]);
    if (!files.every((file): file is File => !!file)) {
      onChange([]);
      return;
    }
    onChange('reading');
    try {
      const loaded = await Promise.all(files.map(evidenceFile));
      if (id === sequence.current) onChange(loaded);
    } catch {
      if (id === sequence.current) onChange('invalid');
    }
  }
  return (
    <section className="plot-evidence" data-state={source.status}>
      <div aria-live="polite">
        <strong>{sourceLabel(source, lang)}</strong>
        {reason && (
          <p role="alert">
            {errors[reason] ??
              tr(
                'Check the foreground SHA-256 and matching exchange rows.',
                '请核对前景 SHA-256 和交换行。',
              )}
          </p>
        )}
        {'linked' in source && (
          <>
            <p className="amount-counts">
              {tr('Amounts matched', '用量一致')}{' '}
              {source.quantities_checked - source.quantity_conflicts.length}/{source.total}
              {' · '}
              {tr('Mismatch', '用量不一致')} {source.quantity_conflicts.length}
              {' · '}
              {tr('Unchecked', '未核验')} {source.total - source.quantities_checked}
            </p>
            {mapping && (
              <AmountReview lang={lang} mapping={mapping} conflicts={source.quantity_conflicts} />
            )}
            {source.unresolved.length > 0 && (
              <p>
                {tr('Review before use', '使用前请复核')} ·{' '}
                {source.unresolved
                  .map((key) =>
                    key === 'activity:effluent'
                      ? tr('Wastewater treatment', '废水处理') + ' (' + key + ')'
                      : key,
                  )
                  .join(', ')}
              </p>
            )}
            <p>
              {tr('Foreground target', '前景目标')} · {source.foreground_target.amount}{' '}
              {source.foreground_target.unit}
              {' · '}
              {tr('Model reference', '模型参考量')} · {book.referenceAmount}
            </p>
            <p>
              {tr('Declared functional unit', '核算时声明的功能单位')} ·{' '}
              <bdi>{source.functional_unit_user_asserted}</bdi>
            </p>
            <p>
              {tr(
                'Review service equivalence, unchecked quantities and scientific suitability separately.',
                '请人工审核服务等价性、未核验的用量及科研适用性。',
              )}
            </p>
          </>
        )}
      </div>
      {digests && (
        <details className="report-digests">
          <summary>
            {tr('Connection report SHA-256', '连接报告 SHA-256')} ·{' '}
            {digests.expected === digests.selected
              ? tr('Digests match', '摘要一致')
              : tr('Digests differ', '摘要不一致')}
          </summary>
          <p>
            {tr('Referenced by the calculation', '核算记录引用')}
            <br />
            <code>{digests.expected}</code>
          </p>
          <p>
            {tr('Selected report', '本次选中')}
            <br />
            <code>{digests.selected}</code>
          </p>
        </details>
      )}
      <details>
        <summary>{tr('Check background links (optional)', '核对背景连接（可选）')}</summary>
        <p>
          {tr(
            'Excel alone can be plotted. For a check, select all three JSON files for this calculation, up to 1 MiB each. Files stay in this tab.',
            '单独导入 Excel 即可绘图。如需核对，请选择同次核算的三份 JSON，每份不超过 1 MiB。文件仅在当前标签页读取。',
          )}
        </p>
        <p>
          {tr(
            'Add this to the calculate command, using the same completed mapping CSV as foreground_links.py.',
            '在 calculate 命令末尾加上以下参数，文件名换成 foreground_links.py 使用的已填写映射表。',
          )}{' '}
          <code>--foreground-mapping target-mapping.csv</code>
        </p>
        <form
          onSubmit={(e) => e.preventDefault()}
          onChange={(e) => void check(e.currentTarget)}
          onReset={() => {
            sequence.current++;
            onChange([]);
          }}
        >
          {labels.map((label) => (
            <label key={label}>
              {label}
              <input type="file" accept=".json" />
            </label>
          ))}
          <button type="reset">{tr('Clear evidence', '清除核验文件')}</button>
        </form>
        {'linked' in source && (
          <p>
            {tr('Product system', '产品系统')} · <code>{source.system_uuid}</code>
            <br />
            {tr('Foreground', '前景清单')} SHA-256 · <code>{source.foreground_sha256}</code>
          </p>
        )}
      </details>
    </section>
  );
}
