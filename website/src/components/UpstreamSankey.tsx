import { useEffect, useRef, useState } from 'react';
import { route, t, type Lang } from '../lib/site';
import { digest, maxBytes } from '../lib/io/files';
import { saveChart } from '../lib/io/figure';
import { breakdown, upstreamBook } from '../lib/io/upstream';
import { displayNumber } from './ContributionChart';
import UpstreamSankeyChart, { partName, type TreeBook } from './UpstreamSankeyChart';
export default function UpstreamSankey({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [data, setData] = useState<{ book: TreeBook; file: string; hash: string }>();
  const [focus, setFocus] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const sample = route('en') + 'n17-upstream.xlsx';
  async function open(input?: File) {
    setError('');
    setBusy(true);
    try {
      let file = input;
      if (!file) {
        const response = await fetch(sample);
        if (!response.ok) throw Error('example');
        file = new File([await response.blob()], 'n17-upstream.xlsx');
      }
      if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > maxBytes) throw Error('file');
      const { default: read } = await import('read-excel-file/browser');
      const bytes = await file.arrayBuffer();
      const [sheets, hash] = await Promise.all([read(new Uint8Array(bytes)), digest(bytes)]);
      const book = upstreamBook(sheets);
      setData({ book, file: file.name, hash });
      setFocus(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'format');
    } finally {
      setBusy(false);
    }
  }
  const errors: Record<string, string> = {
    file: tr('Choose an .xlsx file up to 1 MiB.', '请选择不超过 1 MiB 的 .xlsx 文件。'),
    number: tr(
      'A result or reference amount contains non-numeric text.',
      '结果或参考数量中含有非数值文本。',
    ),
    unit: tr(
      'Check the result and direct contribution headers and units.',
      '请核对结果、直接贡献的表头及单位。',
    ),
    path: tr(
      'The process hierarchy has a missing or ambiguous parent row.',
      '过程层级中存在缺失或无法确定的父行。',
    ),
    image: tr(
      'Could not save this image. Try the other format.',
      '图片保存失败，请尝试另一种格式。',
    ),
  };
  const book = data?.book,
    node = book?.nodes[focus];
  const branch = book ? breakdown(book.nodes, focus) : undefined;
  const nonzero = branch?.parts.filter((p) => p.value !== null && p.value !== 0).length ?? 0;
  async function save(format: 'png' | 'svg') {
    if (!svgRef.current) return;
    try {
      await saveChart(svgRef.current, 'upstream-sankey', format);
    } catch {
      setError('image');
    }
  }
  const fmt = (v: number | null) =>
    v === null ? tr('Blank in workbook', '原表空白') : displayNumber(v, lang);
  const trail: number[] = [];
  if (book) {
    let id: number | null = focus;
    while (id !== null) {
      trail.unshift(id);
      id = book.nodes[id].parent;
    }
  }
  return (
    <section className="contribution-plot">
      <p>
        {tr(
          'In the openLCA 2.7 calculation results, select an indicator in the contribution tree and export the upstream tree to Excel. Ribbons show the selected indicator in one unit. The table also lists each upstream process’s required amount and its own unit.',
          '在 openLCA 2.7 的核算结果中，打开贡献树，选择指标，将上游树导出为 Excel。带宽表示同一单位下的指标贡献。下表另列各上游过程的需求量及其单位。',
        )}
      </p>
      <div className="box">
        <label>
          {tr('Upstream tree workbook (.xlsx)', '上游树工作簿（.xlsx）')}
          <input
            type="file"
            accept=".xlsx"
            disabled={!ready || busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void open(f);
            }}
          />
        </label>
        <div className="actions">
          <button type="button" disabled={!ready || busy} onClick={() => void open()}>
            {tr('Load the N17 example', '载入 N17 示例')}
          </button>
          <a href={sample} download="n17-upstream.xlsx">
            {tr('Download example workbook', '下载示例工作簿')}
          </a>
        </div>
        {busy && <p role="status">{tr('Reading workbook…', '正在读取工作簿…')}</p>}
        {error && (
          <p role="alert">
            {errors[error] ??
              tr(
                'Choose the native Excel export containing the Upstream tree sheet.',
                '请选择含 Upstream tree 工作表的原生 Excel 导出文件。',
              )}
            {data &&
              error !== 'image' &&
              tr(' Showing the previous workbook.', ' 当前仍显示上一份工作簿。')}
          </p>
        )}
      </div>
      {data && book && node && branch && (
        <>
          <p>
            {tr('Current workbook', '当前工作簿')} · <strong>{data.file}</strong>
          </p>
          <nav aria-label={tr('Selected process path', '所选过程路径')}>
            {trail.map((id, i) => (
              <span key={id}>
                {i > 0 ? ' › ' : ''}
                {id === focus ? (
                  <strong>{book.nodes[id].name}</strong>
                ) : (
                  <button type="button" onClick={() => setFocus(id)}>
                    {book.nodes[id].name}
                  </button>
                )}
              </span>
            ))}
          </nav>
          {branch.complete && nonzero > 0 && nonzero <= 80 ? (
            <>
              <div className="plot-frame">
                <UpstreamSankeyChart
                  {...{ book, focus, lang, buildSha, svgRef }}
                  file={data.file}
                  hash={data.hash}
                  parts={branch.parts}
                />
              </div>
              <div className="actions">
                {(['png', 'svg'] as const).map((f) => (
                  <button type="button" key={f} disabled={busy} onClick={() => void save(f)}>
                    {tr('Download ', '下载 ') + f.toUpperCase()}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p role="status">
              {!branch.complete
                ? tr(
                    'The selected result or an upstream value is unavailable. Check the source rows below.',
                    '当前结果或上游数值不可用，请核对下方源数据。',
                  )
                : nonzero > 80
                  ? tr(
                      'More than 80 ribbons. Explore an individual branch below.',
                      '本层超过 80 条流带，请从下表进入单个分支。',
                    )
                  : tr('There are no nonzero contributions to draw.', '本层没有可绘制的非零贡献。')}
            </p>
          )}
          {branch.parts.some((p) => p.kind === 'balance') && (
            <p>
              {tr(
                'The unresolved balance is the net result less the reported direct and visible upstream contributions. Check export depth and cutoffs in openLCA.',
                '未分解余额等于净结果减去已报告的直接贡献和可见上游贡献。可在 openLCA 核对导出深度和截断条件。',
              )}
            </p>
          )}
          <table>
            <caption>
              {book.indicator} · {tr('Net result', '净结果')} {fmt(node.result)} {book.unit}
            </caption>
            <thead>
              <tr>
                <th>{tr('Source', '来源')}</th>
                <th>{tr('Required amount', '需求量')}</th>
                <th>
                  {tr('Contribution', '贡献')} ({book.unit})
                </th>
              </tr>
            </thead>
            <tbody>
              {branch.parts.map((p) => {
                const source = book.nodes[p.node];
                const name = partName(p, book, lang);
                return (
                  <tr key={p.kind + p.node}>
                    <th scope="row">
                      {p.kind === 'upstream' && source.children.length > 0 ? (
                        <button type="button" onClick={() => setFocus(p.node)}>
                          {name} →
                        </button>
                      ) : (
                        name
                      )}
                    </th>
                    <td>
                      {p.kind === 'upstream'
                        ? fmt(source.amount) + ' ' + (source.amountUnit ?? '')
                        : '—'}
                    </td>
                    <td>{fmt(p.value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <details>
            <summary>{tr('Source workbook and SHA-256', '源工作簿与 SHA-256')}</summary>
            <p>
              {data.file} · <code>{data.hash}</code>
            </p>
            <p>
              {tr('Selected workbook row', '所选工作簿行号')} {node.row} ·{' '}
              {tr('Required amount', '需求量')} {fmt(node.amount)} {node.amountUnit}
            </p>
          </details>
        </>
      )}
    </section>
  );
}
