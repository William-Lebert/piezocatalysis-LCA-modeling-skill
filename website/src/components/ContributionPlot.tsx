import { coverageNote, mappingWarning, mappingMeterNote } from '../lib/workflows/device-coverage';
import CatalystReview, { catalystNote } from './CatalystReview';
import type { AuditRun } from '../lib/workflows/audit';
import { projectAudit } from '../lib/workflows/project';
import PlotEvidence from './PlotEvidence';
import { reviewSource, type EvidenceSet } from '../lib/io/plot-source';
import { useEffect, useRef, useState, useMemo } from 'react';
import { contributionBook, directSheet, type Series } from '../lib/io/contributions';
import { digest, maxBytes } from '../lib/io/files';
import { route, t, type Lang } from '../lib/site';
import { saveChart } from '../lib/io/figure';
import { radarData, roseData, type PolarData } from '../lib/io/polar';
import PolarFigure from './PolarFigure';
import ContributionChart, { displayNumber } from './ContributionChart';

export default function ContributionPlot({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [book, setBook] = useState<ReturnType<typeof contributionBook>>();
  const [source, setSource] = useState({ file: '', hash: '' });
  const [evidence, setEvidence] = useState<EvidenceSet>([]);
  const { proof, reason, mapping, digests } = useMemo(
    () => reviewSource(book, evidence),
    [book, evidence],
  );
  const [review, setReview] = useState<AuditRun & { pending: string[]; readings?: string }>();
  const [reviewError, setReviewError] = useState(false);
  const reviewSeq = useRef(0);
  function clearReview() {
    reviewSeq.current++;
    setReview(undefined);
    setReviewError(false);
  }
  const devices = mappingWarning(mapping, lang) || coverageNote(review?.pending ?? [], lang);
  // A verified older project can reveal issues absent from its original foreground.
  const readings = [
    ...new Set(
      [mappingMeterNote(mapping, lang), review?.readings]
        .flatMap((text) => text?.split('\n') ?? [])
        .filter(Boolean),
    ),
  ].join('\n');
  const auditNote = [readings, devices, review ? catalystNote(review, lang) : '']
    .filter(Boolean)
    .join('\n');
  const [sheet, setSheet] = useState('');
  const [category, setCategory] = useState('');
  const [mode, setMode] = useState('bar');
  const [axes, setAxes] = useState<string[]>([]);
  const [primary, setPrimary] = useState('');
  const [secondary, setSecondary] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const seq = useRef(0);
  const svg = useRef<SVGSVGElement>(null);
  async function open(input?: File) {
    const version = ++seq.current;
    setError('');
    setImageError(false);
    setLoading(true);
    try {
      let file = input;
      if (!file) {
        const response = await fetch(route('en') + 'n17-polar.xlsx');
        if (!response.ok) throw Error('sample');
        file = new File([await response.blob()], 'n17-polar.xlsx');
      }
      if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > maxBytes) throw Error('file');
      const { default: read } = await import('read-excel-file/browser');
      const [sheets, hash] = await Promise.all([read(file), file.arrayBuffer().then(digest)]);
      const parsed = contributionBook(sheets);
      // Validate the initially displayed data before discarding the previous plot.
      const initial = parsed.categories[0];
      const active = !input || mode === 'radar' ? parsed.categories.slice(0, 8) : [initial];
      for (const c of active) parsed.series(c.id);
      if (version === seq.current) {
        clearReview();
        setBook(parsed);
        if (!input) setMode('radar');
        setAxes(parsed.categories.slice(0, 8).map((c) => c.id));
        setPrimary('');
        setSecondary('');
        setSource({ file: file.name, hash });
        setSheet(directSheet);
        setCategory(initial.id);
      }
    } catch (e) {
      if (version === seq.current) setError(e instanceof Error ? e.message : 'format');
    } finally {
      if (version === seq.current) setLoading(false);
    }
  }
  let series: Series | undefined;
  let polar: PolarData | undefined;
  let profiles: string[] = [];
  let axisIssue = '';
  let axisName = '';
  let issue = error;
  if (book && sheet === directSheet) {
    try {
      if (mode === 'radar') {
        if (axes.length < 3) throw Error('axes');
        axisName = book.categories.find((c) => c.id === axes[0])?.name ?? '';
        const rows = book.series(axes[0]).rows;
        axisName = '';
        const first = primary || rows[0].id;
        const second = secondary || rows.find((r) => r.id !== first)?.id;
        profiles = second && second !== 'none' && second !== first ? [first, second] : [first];
        polar = radarData(book, axes, profiles);
      } else {
        series = book.series(category);
        if (mode === 'rose') polar = roseData(series, book.processes);
      }
    } catch (e) {
      axisIssue = e instanceof Error ? e.message : 'format';
      issue = axisIssue;
      if (e instanceof Error && typeof e.cause === 'string') axisName = e.cause;
    }
  }
  const errors: Record<string, string> = {
    axes: tr(
      'Choose 3–8 impact categories for a radar chart. With one or two categories, choose a rose or bar chart.',
      '雷达图需要选择 3–8 项指标。只有一两项指标时可选玫瑰图或柱状图。',
    ),
    signed: tr(
      'Shares require a positive total and nonnegative contributions on each axis. Deselect the affected category or use the rose chart to see signed values.',
      '每条轴需要正总值和非负的各过程贡献。请取消勾选相应指标，或用玫瑰图查看带符号的原值。',
    ),
    sample: tr('Could not load the sample workbook.', '示例工作簿载入失败。'),
    file: tr('Choose an .xlsx file up to 1 MiB.', '请选择不超过 1 MiB 的 .xlsx 文件。'),
    sheets: tr(
      'Export Calculation setup, Impacts and Direct impact contributions from openLCA.',
      '请从 openLCA 导出 Calculation setup、Impacts 和 Direct impact contributions 工作表。',
    ),
    processes: tr(
      'Choose an export containing 1–80 processes.',
      '请选择包含 1–80 个过程的导出表。',
    ),
    missing: tr(
      'A contribution or result is blank or non-numeric. Check the original export.',
      '贡献值或总值存在空白或非数值，请核对原始导出表。',
    ),
    total: tr(
      'The direct contributions do not add up to the Impacts result. Check the workbook.',
      '直接贡献之和与 Impacts 总值不符，请核对原始工作簿。',
    ),
    duplicateSetting: tr(
      'A label appears more than once in the same row of Calculation setup. Check the original export.',
      'Calculation setup 工作表的同一行有重复标签，请核对原始导出表。',
    ),
    duplicateColumn: tr(
      'A required column appears more than once. Check the headers in Impacts or Direct impact contributions.',
      '必需列重复，请核对 Impacts 或 Direct impact contributions 工作表的表头。',
    ),
    identity: tr(
      'The category identity or unit differs between sheets.',
      '两张工作表的指标身份或单位不一致。',
    ),
  };
  async function save(format: 'svg' | 'png') {
    const chart = svg.current;
    if (!chart) return;
    setImageError(false);
    try {
      await saveChart(
        chart,
        mode === 'bar' ? 'direct-contributions' : 'contribution-' + mode,
        format,
      );
    } catch {
      setImageError(true);
    }
  }
  return (
    <section className="contribution-plot">
      <p>
        {tr(
          'Export Calculation setup, Impacts and Direct impact contributions from openLCA 2.7. Select one .xlsx file up to 1 MiB with up to 80 processes. The file stays in this tab.',
          '从 openLCA 2.7 导出含 Calculation setup、Impacts 和 Direct impact contributions 的 .xlsx 工作簿。支持至多 80 个过程，单文件上限 1 MiB。文件仅在当前标签页处理。',
        )}
      </p>
      <div className="box">
        <label>
          {tr('Chart type', '图型')}
          <select
            value={mode}
            disabled={!ready || loading}
            onChange={(e) => {
              setMode(e.target.value);
              setImageError(false);
            }}
          >
            <option value="bar">{tr('Bar chart', '柱状图')}</option>
            <option value="radar">{tr('Radar chart', '雷达图')}</option>
            <option value="rose">{tr('Rose chart', '玫瑰图')}</option>
          </select>
        </label>
        <div className="actions">
          <button type="button" disabled={!ready || loading} onClick={() => void open()}>
            {tr('Load N17 radar example', '载入 N17 雷达图示例')}
          </button>
          <a href={route('en') + 'n17-polar.xlsx'} download="n17-polar.xlsx">
            {tr('Download four-category workbook', '下载四指标工作簿')}
          </a>
        </div>
        <label>
          {tr('Results workbook (.xlsx)', '核算结果工作簿（.xlsx）')}
          <input
            type="file"
            accept=".xlsx"
            disabled={!ready || loading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void open(f);
            }}
          />
        </label>
        <a href={route('en') + 'n17-openlca.xlsx'} download="N17-openLCA.xlsx">
          {tr('Download the synthetic N17 workbook', '下载 N17 合成核算工作簿')}
        </a>
        {loading && <p role="status">{tr('Reading workbook…', '正在读取工作簿…')}</p>}
        {book && (
          <>
            <p>
              {tr('Current workbook', '当前工作簿')} · <strong>{source.file}</strong>
            </p>
            <PlotEvidence
              book={book}
              lang={lang}
              source={proof}
              mapping={mapping}
              digests={digests}
              reason={reason}
              onChange={(next) => {
                clearReview();
                setEvidence(next);
              }}
            />
            {'foreground_sha256' in proof && (
              <>
                <details key={proof.foreground_sha256} className="plot-audit">
                  <summary>
                    {tr(
                      'Add device and catalyst review to the figure (optional)',
                      '在图中附上设备与催化剂核查提示（可选）',
                    )}
                  </summary>
                  <p>
                    {tr(
                      'Use a saved project with both local reports and its original table. Only a matching foreground can carry the audit note.',
                      '选择含两份本地报告的研究项目和原表。前景清单摘要匹配后才会在图中附上审查提示。',
                    )}
                  </p>
                  <form
                    onChange={clearReview}
                    onReset={clearReview}
                    onSubmit={async (event) => {
                      event.preventDefault();
                      clearReview();
                      const id = reviewSeq.current;
                      const files = new FormData(event.currentTarget);
                      try {
                        const project = files.get('project'),
                          original = files.get('original');
                        if (!(project instanceof File && original instanceof File)) throw Error();
                        const run = await projectAudit(
                          project,
                          original,
                          lang,
                          proof.foreground_sha256,
                        );
                        if (id === reviewSeq.current) setReview(run);
                      } catch {
                        if (id === reviewSeq.current) setReviewError(true);
                      }
                    }}
                  >
                    <label>
                      {tr('Research project', '研究项目')}
                      <input required name="project" type="file" accept=".json" />
                    </label>
                    <label>
                      {tr('Original table', '原始表格')}
                      <input required name="original" type="file" accept=".csv,.json" />
                    </label>
                    <button type="submit">{tr('Check catalyst evidence', '核对催化剂证据')}</button>
                    <button type="reset">{tr('Remove note', '移除提示')}</button>
                  </form>
                  {reviewError && (
                    <p role="alert">
                      {tr(
                        'Cannot match the catalyst record. Check the project, original table and foreground SHA-256.',
                        '无法匹配催化剂记录，请核对研究项目、原表和前景清单 SHA-256。',
                      )}
                    </p>
                  )}
                </details>
                <CatalystReview run={review} lang={lang} />
              </>
            )}
            <label>
              {tr('Worksheet', '工作表')}
              <select
                value={sheet}
                onChange={(e) => {
                  setSheet(e.target.value);
                  setImageError(false);
                }}
              >
                {book.sheets.map((s) => (
                  <option key={s} value={s}>
                    {s === directSheet ? tr(s, '直接过程贡献 · ' + s) : s}
                  </option>
                ))}
              </select>
            </label>
            {sheet === directSheet && mode === 'radar' ? (
              <>
                <fieldset className="radar-axes">
                  <legend>
                    {tr('Impact categories', '影响指标')} · {axes.length}/8
                  </legend>
                  {book.categories.map((c) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={axes.includes(c.id)}
                        disabled={axes.length === 8 && !axes.includes(c.id)}
                        onChange={(e) => {
                          const selected = e.target.checked
                            ? [...axes, c.id]
                            : axes.filter((id) => id !== c.id);
                          if (profiles.length) {
                            setPrimary(profiles[0]);
                            setSecondary(profiles[1] ?? 'none');
                          }
                          setAxes(
                            book.categories
                              .filter((item) => selected.includes(item.id))
                              .map((item) => item.id),
                          );
                        }}
                      />{' '}
                      {c.name}
                    </label>
                  ))}
                </fieldset>
                {profiles.length > 0 && (
                  <>
                    <label>
                      {tr('First process', '过程一')}
                      <select
                        value={profiles[0]}
                        onChange={(e) => {
                          setPrimary(e.target.value);
                          setSecondary(
                            profiles[1] === e.target.value ? profiles[0] : (profiles[1] ?? 'none'),
                          );
                        }}
                      >
                        {book.processes.map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {tr('Second process', '过程二')}
                      <select
                        value={profiles[1] ?? 'none'}
                        onChange={(e) => {
                          setPrimary(profiles[0]);
                          setSecondary(e.target.value);
                        }}
                      >
                        <option value="none">{tr('Show one process', '仅显示过程一')}</option>
                        {book.processes
                          .filter((p) => p.id !== profiles[0])
                          .map((p) => (
                            <option value={p.id} key={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  </>
                )}
              </>
            ) : sheet === directSheet ? (
              <label>
                {tr('Impact category', '影响指标')}
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {book.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p role="status">
                {tr(
                  'Choose Direct impact contributions to plot additive values. Total upstream impacts overlap across processes.',
                  '请选择 Direct impact contributions 绘制可加总的直接贡献。Total upstream impacts 的累计上游影响在过程之间有重叠。',
                )}
              </p>
            )}
          </>
        )}
        {issue && (
          <p role="alert">
            {axisName && axisName + ' · '}
            {errors[issue] ||
              tr(
                'Cannot read this openLCA results layout. Check the original workbook.',
                '无法读取此 openLCA 结果表结构，请核对原始工作簿。',
              )}
            {!axisIssue &&
              error &&
              book &&
              tr(' Still showing the previous workbook: ', ' 当前仍显示上一份工作簿：') +
                source.file}
          </p>
        )}
      </div>
      {(series || polar) && book && (
        <>
          {readings && (
            <p className="device-warning meter-notes" role="alert">
              {readings}
            </p>
          )}
          {devices && (
            <p role="status" className="device-warning">
              {devices} ·{' '}
              {tr('The model checks do not cover omitted devices.', '模型核验不覆盖遗漏设备。')}
            </p>
          )}
          <div className="plot-frame">
            {polar ? (
              <PolarFigure
                data={polar}
                book={book}
                {...source}
                {...{ lang, buildSha }}
                proof={proof}
                auditNote={auditNote}
                svgRef={svg}
              />
            ) : (
              series && (
                <ContributionChart
                  series={series}
                  processes={book.processes}
                  {...source}
                  {...{ lang, buildSha }}
                  system={book.system}
                  method={book.method}
                  referenceAmount={book.referenceAmount}
                  proof={proof}
                  auditNote={auditNote}
                  svgRef={svg}
                />
              )
            )}
          </div>
          <div className="actions">
            {(['png', 'svg'] as const).map((f) => (
              <button
                type="button"
                key={f}
                disabled={loading || evidence === 'reading'}
                onClick={() => void save(f)}
              >
                {tr('Download ', '下载 ') + f.toUpperCase()}
              </button>
            ))}
          </div>
          {imageError && (
            <p role="alert">
              {tr(
                'Could not export the image. Try the other format.',
                '图片导出失败，请尝试另一种格式。',
              )}
            </p>
          )}
          <details>
            <summary>{tr('Plot data and source', '绘图数据与来源')}</summary>
            <p>
              {source.file} · SHA-256 <code>{source.hash}</code>
            </p>
            {polar?.kind === 'radar' ? (
              <table>
                <thead>
                  <tr>
                    <th>{tr('Indicator', '指标')}</th>
                    <th>{tr('Total', '合计')}</th>
                    {polar.profiles.map((p) => (
                      <th key={p.id}>{p.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {polar.axes.map((axis, i) => (
                    <tr key={axis.id}>
                      <th scope="row">
                        {axis.name} ({axis.unit})
                      </th>
                      <td>{axis.total}</td>
                      {polar.profiles.map((p) => (
                        <td key={p.id}>
                          {p.values[i].amount} ({displayNumber(p.values[i].share * 100, lang)}%)
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              series && (
                <table>
                  <thead>
                    <tr>
                      <th>{tr('Process', '过程')}</th>
                      <th>{series.unit}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(polar?.kind === 'rose' ? polar.sectors : series.rows).map((r) => (
                      <tr key={r.id}>
                        <th scope="row">{r.name}</th>
                        <td>{r.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th>{tr('Total', '合计')}</th>
                      <td>{displayNumber(series.total, lang)}</td>
                    </tr>
                  </tfoot>
                </table>
              )
            )}
          </details>
        </>
      )}
    </section>
  );
}
