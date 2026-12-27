import { useMemo } from 'react';
import { t, type Lang, type Pair } from '../lib/site';
import type { Table } from '../lib/io/table';
import {
  crossMeterIssues,
  meterReview,
  type Mapping,
  type Device,
} from '../lib/workflows/table-input';

const labels = {
  repeat: ['Repeated interval', '重复读数区间'],
  overlap: ['Overlap', '读数重叠'],
  backward: ['Reading moved backward', '读数回退'],
  gap: ['Gap', '读数间断'],
} satisfies Record<string, Pair>;

type Props = {
  lang: Lang;
  table: Table;
  mapping: Mapping;
  row: number;
  inspect?: (index: number) => void;
};

export default function MeterContinuity({ devices, ...props }: Props & { devices?: Device[] }) {
  const { table, mapping, lang, row, inspect } = props;
  const { reviews, cross } = useMemo(() => {
    const reviews = [undefined, ...(devices ?? []).filter((d) => d.register)].map((device) => ({
      device,
      review: meterReview(table, mapping, device),
    }));
    return { reviews, cross: reviews.length > 1 ? crossMeterIssues(reviews) : [] };
  }, [table, mapping, devices]);
  const issues = cross.filter((issue) => row === -1 || issue.first === row || issue.second === row);
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const run = (index: number, column?: string) =>
    (column ?? tr('Main meter', '主表')) +
    ' · ' +
    (index + 1) +
    ' · ' +
    String(table.rows[index][table.headers.indexOf(mapping.run.column)] ?? '');
  return (
    <>
      {issues.length > 0 && (
        <div className="meter-continuity cross-meter" role="alert">
          <strong>
            {tr('Check shared meters across devices', '核对跨设备电表读数')} · {issues.length}
          </strong>
          <ul>
            {issues.map(({ meter, channel, kind, wh, left, right, first, second }) => (
              <li key={JSON.stringify([left, right, first, second])}>
                <bdi>{meter}</bdi>
                {channel && (
                  <>
                    {' '}
                    / <bdi>{channel}</bdi>
                  </>
                )}{' '}
                · {t(lang, labels[kind])} {wh} Wh
                <p>
                  <bdi>{run(first, left)}</bdi> / <bdi>{run(second, right)}</bdi>
                </p>
                {inspect &&
                  row === -1 &&
                  [...new Set([first, second])].map((index) => (
                    <button key={index} type="button" onClick={() => inspect(index)}>
                      {tr('Inspect', '查看')} · {run(index, index === first ? left : right)}
                    </button>
                  ))}
              </li>
            ))}
          </ul>
          <p>
            {tr(
              'Check for copied readings, separate channels or a reset before adding these amounts. No readings were adjusted.',
              '请对照原始记录，核实是否重复抄录、使用独立通道或电表已归零。未自动调整用量。',
            )}
          </p>
        </div>
      )}
      {reviews.map(
        ({ device, review }) =>
          review && (
            <Intervals
              key={device ? 'device:' + device.column : 'main'}
              {...props}
              device={device}
              review={review}
            />
          ),
      )}
    </>
  );
}

function Intervals({
  lang,
  table,
  mapping,
  row,
  inspect,
  device,
  review,
}: Props & { device?: Device; review: NonNullable<ReturnType<typeof meterReview>> }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const issues = review.issues.filter(
    (issue) => row === -1 || issue.first === row || issue.second === row,
  );
  const id = device ? device.meterColumn : mapping.meter_id.column;
  const channelColumn = device ? device.channelColumn : mapping.meter_channel.column;
  const ambiguous = review.ambiguous;
  const skipped = review.skipped;
  const firstSkip = skipped[0];
  const column = table.headers.indexOf(mapping.run.column);
  const run = (index: number) =>
    tr('Row ', '行 ') + (index + 1) + ' · ' + String(table.rows[index][column] ?? '');
  function detail({ first, second, meter, channel, kind, wh }: (typeof issues)[number]) {
    return (
      (meter ? meter + ' · ' : '') +
      (channel ? tr('Channel ', '通道 ') + channel + ' · ' : '') +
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
    <section className="meter-coverage" data-device={device?.column}>
      <p aria-live="polite">
        <strong>
          {device && (
            <>
              <bdi>{device.column}</bdi> ·{' '}
            </>
          )}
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
        {channelColumn && (
          <>
            {' '}
            · {tr('Channel', '通道')} <bdi>{channelColumn}</bdi>
          </>
        )}
      </p>
      {ambiguous && (
        <p role="alert">
          {device
            ? tr(
                'Select a meter ID column to check this device across runs.',
                '请指定分表编号列，才能跨实验核查该设备。',
              )
            : tr(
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
                : reason === 'channel'
                  ? tr(
                      'Missing channel. Check the original meter log.',
                      '通道编号缺失，请核对电表原始记录。',
                    )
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
            <details open={!!device}>
              <summary>
                {tr('Other intervals', '其余区间')} · {issues.length - 1}
              </summary>
              <ul>
                {issues.slice(1).map((issue) => (
                  <li key={issue.first + '-' + issue.second + '-' + issue.kind}>
                    {detail(issue)}{' '}
                    {device && inspect && row === -1 && (
                      <button type="button" onClick={() => inspect(issue.second)}>
                        {tr('Inspect', '查看')} · {run(issue.second)}
                      </button>
                    )}
                  </li>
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
