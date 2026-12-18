import { useMemo } from 'react';
import { t, type Lang, type Pair } from '../lib/site';
import type { Table } from '../lib/io/table';
import { meterReview, type Mapping } from '../lib/workflows/table-input';

const labels = {
  repeat: ['Repeated interval', '重复读数区间'],
  overlap: ['Overlap', '读数重叠'],
  backward: ['Reading moved backward', '读数回退'],
  gap: ['Gap', '读数间断'],
} satisfies Record<string, Pair>;

export default function MeterContinuity({
  lang,
  table,
  mapping,
  row,
  inspect,
}: {
  lang: Lang;
  table: Table;
  mapping: Mapping;
  row: number;
  inspect?: (index: number) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const review = useMemo(() => meterReview(table, mapping), [table, mapping]);
  if (!review) return null;
  const issues = review.issues.filter(
    (issue) => row === -1 || issue.first === row || issue.second === row,
  );
  const id = mapping.meter_id.column;
  const ambiguous = review.ambiguous;
  const skipped = review.skipped;
  const firstSkip = skipped[0];
  const column = table.headers.indexOf(mapping.run.column);
  const run = (index: number) =>
    tr('Row ', '行 ') + (index + 1) + ' · ' + String(table.rows[index][column] ?? '');
  function detail({ first, second, meter, kind, wh }: (typeof issues)[number]) {
    return (
      (meter ? meter + ' · ' : '') +
      run(first) +
      ' / ' +
      run(second) +
      ' · ' +
      t(lang, labels[kind]) +
      ' ' +
      wh +
      ' Wh'
    );
  }
  const first = issues[0];
  return (
    <section className="meter-coverage">
      <p aria-live="polite">
        <strong>
          {tr('Meter intervals screened', '电表区间已核查')} · {review.checked}/{table.rows.length}
        </strong>
        {' · '}
        {ambiguous
          ? tr('Grouping pending', '待指定分组列')
          : id
            ? tr('Grouped by ', '分组列 ') + id
            : tr(
                'Single meter assumed. For multiple meters, select the Meter ID column.',
                '按单表核查。多块电表请指定电表编号列。',
              )}
      </p>
      {ambiguous && (
        <p role="alert">
          {tr(
            'Multiple ID columns found. Select one to avoid comparing different meters.',
            '检测到多个编号列，请指定一列，避免跨表比较。',
          )}
        </p>
      )}
      {firstSkip && (
        <div className="meter-skipped" aria-live="polite">
          <strong>
            {tr('Not screened', '未核查')} · {skipped.length}
          </strong>
          {skipped.map(({ index, reason }) => (
            <p key={index}>
              <bdi>{run(index)}</bdi> ·{' '}
              {reason === 'id'
                ? tr('Missing meter ID. Check the source table.', '缺少电表编号，请核对原表。')
                : tr('Check both readings and their order.', '请核对起止读数和顺序。')}
              {inspect && row === -1 && (
                <button type="button" onClick={() => inspect(index)}>
                  {tr('Inspect', '查看')} · {run(index)}
                </button>
              )}
            </p>
          ))}
        </div>
      )}
      {first && (
        <div className="meter-continuity" role="alert">
          <strong>
            {tr('Check meter continuity', '核对跨实验电表读数')} · {issues.length}
          </strong>
          <p>{detail(first)}</p>
          {issues.length > 1 && (
            <details>
              <summary>
                {tr('Other intervals', '其余区间')} · {issues.length - 1}
              </summary>
              <ul>
                {issues.slice(1).map((issue) => (
                  <li key={issue.first + '-' + issue.second + '-' + issue.kind}>{detail(issue)}</li>
                ))}
              </ul>
            </details>
          )}
          <p>
            {tr(
              'Compare runs in table order on the same meter. Check copied readings, resets, meter changes and use between runs. No readings were adjusted.',
              '按表中顺序对照同一电表。请核对读数是否复制、归零、换表或存在实验间用电。未自动调整用量。',
            )}
          </p>
          {inspect &&
            row === -1 &&
            [first.first, first.second].map((index) => (
              <button key={index} type="button" onClick={() => inspect(index)}>
                {tr('Inspect', '查看')} · {run(index)}
              </button>
            ))}
        </div>
      )}
    </section>
  );
}
