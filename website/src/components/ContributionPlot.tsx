import { useEffect, useRef, useState } from 'react';
import { contributionBook, directSheet, type Series } from '../lib/io/contributions';
import { downloadBlob, digest, maxBytes } from '../lib/io/files';
import { route, t, type Lang } from '../lib/site';
import ContributionChart, { displayNumber } from './ContributionChart';

async function renderPng(blob: Blob, width: number, height: number) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2.5, 8192 / height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error())), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export default function ContributionPlot({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [book, setBook] = useState<ReturnType<typeof contributionBook>>();
  const [source, setSource] = useState({ file: '', hash: '' });
  const [sheet, setSheet] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const seq = useRef(0);
  const svg = useRef<SVGSVGElement>(null);
  async function open(file: File) {
    const version = ++seq.current;
    setError('');
    setImageError(false);
    setLoading(true);
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > maxBytes) throw Error('file');
      const { default: read } = await import('read-excel-file/browser');
      const [sheets, hash] = await Promise.all([read(file), file.arrayBuffer().then(digest)]);
      const parsed = contributionBook(sheets);
      if (version === seq.current) {
        setBook(parsed);
        setSource({ file: file.name, hash });
        setSheet(directSheet);
        setCategory(parsed.categories[0].id);
      }
    } catch (e) {
      if (version === seq.current) setError(e instanceof Error ? e.message : 'format');
    } finally {
      if (version === seq.current) setLoading(false);
    }
  }
  let series: Series | undefined;
  let issue = error;
  if (book && sheet === directSheet) {
    try {
      series = book.series(category);
    } catch (e) {
      issue = e instanceof Error ? e.message : 'format';
    }
  }
  const errors: Record<string, string> = {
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
      const blob = new Blob([new XMLSerializer().serializeToString(chart)], {
        type: 'image/svg+xml;charset=utf-8',
      });
      downloadBlob(
        'direct-contributions.' + format,
        format === 'svg'
          ? blob
          : await renderPng(blob, chart.viewBox.baseVal.width, chart.viewBox.baseVal.height),
      );
    } catch {
      setImageError(true);
    }
  }
  return (
    <section className="contribution-plot">
      <p>
        {tr(
          'Open an openLCA 2.7 results workbook to compare direct process contributions to one impact category. Choose an .xlsx up to 1 MiB with up to 80 processes. The file stays in this tab.',
          '打开 openLCA 2.7 核算结果工作簿，比较各过程对同一影响指标的直接贡献。支持不超过 1 MiB、至多 80 个过程的工作簿。文件仅在当前标签页处理。',
        )}
      </p>
      <div className="box">
        <label>
          {tr('Results workbook (.xlsx)', '核算结果工作簿（.xlsx）')}
          <input
            type="file"
            accept=".xlsx"
            disabled={!ready}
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
            {sheet === directSheet ? (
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
            {errors[issue] ||
              tr(
                'Cannot read this openLCA results layout. Check the original workbook.',
                '无法读取此 openLCA 结果表结构，请核对原始工作簿。',
              )}
            {error &&
              book &&
              tr(' Still showing the previous workbook: ', ' 当前仍显示上一份工作簿：') +
                source.file}
          </p>
        )}
      </div>
      {series && book && (
        <>
          <div className="plot-frame">
            <ContributionChart
              series={series}
              {...source}
              {...{ lang, buildSha }}
              system={book.system}
              method={book.method}
              referenceAmount={book.referenceAmount}
              svgRef={svg}
            />
          </div>
          <div className="actions">
            {(['png', 'svg'] as const).map((f) => (
              <button type="button" key={f} onClick={() => void save(f)}>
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
            <table>
              <thead>
                <tr>
                  <th>{tr('Process', '过程')}</th>
                  <th>{series.unit}</th>
                </tr>
              </thead>
              <tbody>
                {series.rows.map((r) => (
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
          </details>
        </>
      )}
    </section>
  );
}
