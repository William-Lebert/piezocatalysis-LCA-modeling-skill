import type { Table } from '../lib/io/table';
import { t, type Lang } from '../lib/site';
import {
  canConfirmOff,
  durationColumns,
  runBasis,
  type PowerBasis,
} from '../lib/workflows/run-basis';
import type { Mapping } from '../lib/workflows/table-input';

export default function RunBasis({
  table,
  mapping,
  index,
  lang,
  possibleNet,
  change,
}: {
  table: Table;
  mapping: Mapping;
  index: number;
  lang: Lang;
  possibleNet?: boolean;
  change: (pause: Mapping['pause_min']) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const pause = mapping.pause_min;
  const { basis, elapsed } = durationColumns(table);
  const { override, detected, raw, conflict, net } = runBasis(table, mapping, index);
  const sources = [raw && pause.basisColumn, basis, elapsed].filter(
    (column): column is string => !!column,
  );
  const labels = {
    average: tr('Full-period avg.', '全程平均功率'),
    off: tr('Run · off on pause', '开机功率 · 暂停断电'),
    standby: tr('Run + standby', '开机 + 待机'),
  };
  return (
    <fieldset className="input-evidence">
      <legend>
        {tr('This run only', '仅本次实验')} ·{' '}
        <bdi>
          {String(table.rows[index][table.headers.indexOf(mapping.run.column)] ?? index + 1)}
        </bdi>
      </legend>
      {sources.length > 0 && (
        <small>
          {sources.map((column, position) => (
            <span key={column}>
              {position > 0 && ' · '}
              <bdi>
                {column} = {String(table.rows[index][table.headers.indexOf(column)] ?? '').trim() || '—'}
              </bdi>
            </span>
          ))}
        </small>
      )}
      {conflict && (
        <p role="alert">
          {tr(
            'Check the selected power basis against the original record.',
            '请核对选用的功率口径与原表记录是否一致。',
          )}
        </p>
      )}
      {possibleNet && (
        <p role="alert">
          {tr(
            'The difference equals the pause. If the recorded duration already excludes pauses, select net running time below.',
            '时长差恰好等于暂停时间。若记录已扣除暂停，请在下方选择净运行时长，避免重复扣减。',
          )}
        </p>
      )}
      <div className="grid">
        <label>
          {tr('Power basis', '功率口径')}
          <select
            name="runPowerBasis"
            value={override ?? ''}
            onChange={(e) => {
              const byRow = { ...pause.byRow };
              if (e.target.value) byRow[index] = e.target.value as PowerBasis;
              else delete byRow[index];
              change({ ...pause, byRow });
            }}
          >
            <option value="">
              {detected ? tr('Column', '按原列') : tr('Default', '默认')} ·{' '}
              {labels[detected ?? pause.basis ?? 'average']}
            </option>
            <option value="average">{labels.average}</option>
            <option value="off" disabled={!canConfirmOff(table, mapping, index)}>
              {labels.off}
            </option>
            <option value="standby" disabled={!mapping.standby_W.column}>
              {labels.standby}
            </option>
          </select>
        </label>
        <label>
          {tr('Recorded duration', '原表时长口径')}
          <select
            name="runDurationBasis"
            value={net ? 'net' : 'elapsed'}
            onChange={(e) => {
              const activeByRow = { ...pause.activeByRow };
              if (e.target.value === 'net') activeByRow[index] = 'net';
              else delete activeByRow[index];
              change({ ...pause, activeByRow });
            }}
          >
            <option value="elapsed">
              {tr('Elapsed (incl. pauses)', '总时长（含暂停）')}
            </option>
            <option value="net">
              {tr('Net (excl. pauses)', '净运行时长（已扣暂停）')}
            </option>
          </select>
        </label>
      </div>
    </fieldset>
  );
}
