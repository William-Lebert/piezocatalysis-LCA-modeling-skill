import { t, type Lang } from '../lib/site';
import type { Table } from '../lib/io/table';
import type { DoseSource, StockReview } from '../lib/workflows/catalyst';
import { catalystDose, catalystMode } from '../lib/workflows/catalyst';
import type { Mapping } from '../lib/workflows/table-input';

type Props = { lang: Lang; table: Table; mapping: Mapping };

// Keep volume comparisons separate from the material and electricity warnings
// sent to the scientific tools. A difference can be intentional.
export function DoseReview({
  table,
  mapping,
  lang,
  stock,
  row,
  inspect,
}: Props & {
  stock: ReadonlyMap<number, StockReview>;
  row: number;
  inspect: (index: number) => void;
}) {
  const zh = lang === 'zh';
  const run = table.headers.indexOf(mapping.run.column);
  const rows = Array.from(stock).filter(
    ([i, item]) =>
      (row === -1 || row === i) && (item.difference || item.missingDose || item.unresolvedDose),
  );
  if (!rows.length) return null;
  return (
    <div className="dose-check" role="status">
      <strong>
        {zh ? '核对投加记录' : 'Review dosing records'} · {rows.length}
      </strong>
      <ul>
        {rows.map(([i, { difference, missingDose, unresolvedDose }]) => (
          <li key={i}>
            <button type="button" onClick={() => inspect(i)}>
              {zh ? '查看第 ' : 'View row '}
              {i + 1}
              {zh ? ' 行' : ''} · <bdi>{String(table.rows[i][run] ?? '')}</bdi>
            </button>
            {difference && (
              <span>
                {zh ? '配液' : 'At dosing'} {difference.doseL} L · {zh ? '进水' : 'Influent'}{' '}
                {difference.influentL} L{' · '}
                {zh ? '相差' : 'Difference'} {difference.deltaL} L
              </span>
            )}
            {unresolvedDose && (
              <span>
                {zh
                  ? '称量与换算不一致，请选择来源。'
                  : 'Weighed and calculated values disagree. Choose a source.'}
              </span>
            )}
            {missingDose && (
              <span>
                {zh
                  ? '投加量将留空，无法折算制备用量。'
                  : 'The dose will be blank. Preparation amounts cannot be scaled.'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DosePreview({
  table,
  mapping,
  lang,
  index,
  run,
  change,
}: Props & {
  index: number;
  run: string;
  change: (source: DoseSource | '') => void;
}) {
  const zh = lang === 'zh';
  const loading = mapping.catalyst_loading_mg_L;
  const dose = catalystDose(table, mapping, index);
  const { weighed, calculated, difference, error } = dose;
  const both = weighed != null && calculated != null;
  const override = loading.byRow?.[index];
  const pending = both && weighed !== calculated && !override && !loading.basis;
  const massLabel = zh ? '直接称量' : 'Weighed mass';
  const loadingLabel = zh ? '投加浓度 × 配液体积' : 'Loading × volume';
  const used = catalystMode(table, mapping, index) === 'loading' ? loadingLabel : massLabel;
  const volume = mapping.dose_volume_L.column || mapping.volume_L.column;
  return (
    <div className="dose-preview">
      {error ? (
        <p role="alert">{t(lang, error)}</p>
      ) : (
        <>
          {dose.equation && (
            <p>
              {zh ? '投加换算' : 'Calculated dose'} · <bdi>{volume}</bdi>
              {' · '}
              <strong>{dose.equation}</strong>
            </p>
          )}
          {difference && (
            <p className="dose-difference">
              {zh ? '配液体积与进水体积不同' : 'Dosing and influent volumes differ'} ·{' '}
              <span>
                {difference.doseL} L ≠ {difference.influentL} L
              </span>
              {difference.atInfluent != null && (
                <>
                  {' '}
                  · {zh ? '若改用进水体积' : 'With influent volume'}{' '}
                  <span>{difference.atInfluent} mg</span>
                </>
              )}
            </p>
          )}
          {mapping.catalyst_g.column && (
            <label>
              {zh ? '本次投加量来源' : 'Dose source for this run'} · <bdi>{run}</bdi>
              <select
                name="doseRunSource"
                value={override ?? ''}
                onChange={(e) => change(e.target.value as DoseSource | '')}
              >
                <option value="">
                  {pending
                    ? zh
                      ? '请选择来源'
                      : 'Choose a source'
                    : zh
                      ? '按表中设置'
                      : 'Table default'}
                </option>
                <option value="mass" disabled={weighed == null}>
                  {weighed == null ? '—' : weighed + ' mg'} · {zh ? '称量' : 'Weighed'}
                </option>
                <option value="loading" disabled={calculated == null}>
                  {calculated == null ? '—' : calculated + ' mg'} · {zh ? '换算' : 'Calculated'}
                </option>
              </select>
            </label>
          )}
          <p className="dose-used">
            {pending ? (
              zh ? (
                '来源待确认，暂按称量预览。'
              ) : (
                'Source pending. Preview uses weighed mass.'
              )
            ) : dose.mg == null ? (
              zh ? (
                '干质量未记录，导出留空。'
              ) : (
                'Dry mass missing. Exported as blank.'
              )
            ) : (
              <>
                <strong>
                  {zh ? '采用干质量' : 'Dry mass used'} {dose.mg} mg
                </strong>{' '}
                · {used}
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}
