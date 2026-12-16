import { useEffect, useRef, useState } from 'react';
import { digest, maxBytes } from '../lib/io/files';
import { saveChart } from '../lib/io/figure';
import { compareScenarios, scenarioBook, trendPoints } from '../lib/io/target-trend';
import { route, t, type Lang } from '../lib/site';
import { displayNumber } from './ContributionChart';
import TargetTrendChart from './TargetTrendChart';

const examples = ['n17-180mg.xlsx', 'n17-openlca.xlsx', 'n17-45mg.xlsx'];
export default function TargetTrend({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<ReturnType<typeof compareScenarios>>();
  const [categoryId, setCategory] = useState('');
  const [scale, setScale] = useState('');
  const [issue, setIssue] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  async function open(selection?: File[]) {
    setBusy(true);
    setIssue('');
    try {
      const files =
        selection ??
        (await Promise.all(
          examples.map(async (name) => {
            const response = await fetch(route('en') + name);
            if (!response.ok) throw Error('example');
            return new File([await response.blob()], name);
          }),
        ));
      if (files.length < 2 || files.length > 20) throw Error('count');
      if (files.some((f) => !f.name.toLowerCase().endsWith('.xlsx') || f.size > maxBytes))
        throw Error('file');
      const { default: read } = await import('read-excel-file/browser');
      const books = [];
      for (const f of files) {
        const bytes = await f.arrayBuffer();
        books.push({
          ...scenarioBook(await read(new Uint8Array(bytes))),
          file: f.name,
          hash: await digest(bytes),
        });
      }
      const next = compareScenarios(books);
      setData(next);
      setCategory(next.categories[0].id);
      setScale(selection ? '' : '90');
    } catch (e) {
      setIssue(e instanceof Error ? e.message : 'format');
    } finally {
      setBusy(false);
    }
  }
  const errors: Record<string, string> = {
    count: tr('Choose 2–20 workbooks together.', '请同时选择 2–20 份工作簿。'),
    file: tr(
      'Each workbook must be an .xlsx file up to 1 MiB.',
      '每份工作簿须为不超过 1 MiB 的 .xlsx 文件。',
    ),
    amount: tr(
      'Check the positive reference amount and its unit in Calculation setup.',
      '请核对 Calculation setup 中的正参考数量及其单位。',
    ),
    duplicate: tr(
      'Two workbooks have the same reference amount. Choose one result per target.',
      '两份工作簿的参考数量相同，请为每个目标选择一份结果。',
    ),
    context: tr(
      'The calculation settings or reference units differ. Check the exports before comparing.',
      '计算设置或参考单位不同，请核对导出表后再比较。',
    ),
    duplicateSetting: tr(
      'A label appears more than once in the same row of Calculation setup. Check the original export.',
      'Calculation setup 工作表的同一行有重复标签，请核对原始导出表。',
    ),
    duplicateColumn: tr(
      'A required column appears more than once. Check the headers in Impacts.',
      '必需列重复，请核对 Impacts 工作表的表头。',
    ),
    identity: tr(
      'Impact category identifiers, labels or units conflict.',
      '影响指标标识、名称或单位存在冲突。',
    ),
    example: tr('Could not read the example workbooks.', '无法读取示例工作簿。'),
    image: tr(
      'Could not save the image. Try the other format.',
      '图片保存失败，请尝试另一种格式。',
    ),
  };
  const category = data?.categories.find((c) => c.id === categoryId);
  let points: ReturnType<typeof trendPoints> = [];
  let invalidScale = false;
  if (data && scale) {
    try {
      points = trendPoints(data.sorted, categoryId, Number(scale));
    } catch {
      invalidScale = true;
    }
  }
  async function download(format: 'png' | 'svg') {
    if (!svg.current) return;
    try {
      await saveChart(svg.current, 'impact-by-target', format);
    } catch {
      setIssue('image');
    }
  }
  return (
    <section className="contribution-plot">
      <p>
        {tr(
          'Compare totals from openLCA 2.7 results. Export one Excel workbook per reference amount, with Calculation setup and Impacts. Use the same database version and model connections for every run.',
          '比较 openLCA 2.7 的核算总值。每个参考数量导出一份含 Calculation setup 和 Impacts 的 Excel 工作簿。各次核算应使用同一数据库版本和相同的模型连接。',
        )}
      </p>
      <div className="box">
        <label>
          {tr('Results workbooks (.xlsx)', '核算结果工作簿（.xlsx）')}
          <input
            type="file"
            accept=".xlsx"
            multiple
            disabled={!ready || busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) void open(files);
            }}
          />
        </label>
        <p>
          {tr(
            'Select 2–20 files together, up to 1 MiB each. Files are read in this tab.',
            '请同时选择 2–20 个文件，每份上限 1 MiB。文件在当前标签页读取。',
          )}
        </p>
        <button type="button" disabled={!ready || busy} onClick={() => void open()}>
          {tr('Load the N17 example', '载入 N17 示例')}
        </button>
        {busy && <p role="status">{tr('Reading workbooks…', '正在读取工作簿…')}</p>}
        {issue && (
          <p role="alert">
            {errors[issue] ??
              tr(
                'Check the workbook layout and numeric Impacts results.',
                '请核对工作表布局及 Impacts 数值。',
              )}
            {data &&
              issue !== 'image' &&
              tr(' Showing the previous selection.', ' 当前仍显示上一次选择的数据。')}
          </p>
        )}
        {data && (
          <>
            <p>
              {data.sorted[0].context['Product:']} · {data.sorted[0].context['Impact method:']}
            </p>
            <label>
              {tr('Apparent removal per reference unit', '每参考单位的表观去除量')} (mg/
              {data.sorted[0].referenceUnit})
              <input
                type="number"
                min="0"
                step="any"
                value={scale}
                onChange={(e) => setScale(e.target.value)}
                aria-invalid={invalidScale}
              />
            </label>
            {(!scale || invalidScale) && (
              <p role="status">
                {tr(
                  'Enter the positive mg per reference unit from your functional unit definition. N17 uses 90 mg/service.',
                  '请按功能单位定义填写每参考单位对应的正毫克数。N17 的换算为 90 mg/service。',
                )}
              </p>
            )}
            <label>
              {tr('Impact category', '影响指标')}
              <select value={categoryId} onChange={(e) => setCategory(e.target.value)}>
                {data.categories.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name} ({c.unit})
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {data && category && points.length > 0 && (
        <>
          {points.some((p) => p.value !== null) ? (
            <>
              <div className="plot-frame">
                <TargetTrendChart
                  {...{ lang, buildSha, data, category, points }}
                  mg={Number(scale)}
                  svgRef={svg}
                />
              </div>
              <div className="actions">
                {(['png', 'svg'] as const).map((f) => (
                  <button type="button" key={f} disabled={busy} onClick={() => void download(f)}>
                    {tr('Download ', '下载 ') + f.toUpperCase()}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p role="status">
              {tr('This category has no numeric results.', '该指标没有可绘制的数值。')}
            </p>
          )}
          <table>
            <caption>{tr('Scenario results', '各处理目标的核算结果')}</caption>
            <thead>
              <tr>
                <th>
                  {tr('Reference amount', '参考数量')} ({data.sorted[0].referenceUnit})
                </th>
                <th>{tr('Target', '处理目标')} (mg)</th>
                <th>
                  {category.name} ({category.unit})
                </th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.target}>
                  <td>{p.amount}</td>
                  <th scope="row">{displayNumber(p.target, lang)}</th>
                  <td>{p.value === null ? tr('Missing', '缺测') : displayNumber(p.value, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>{tr('Source workbooks and SHA-256', '源工作簿与 SHA-256')}</summary>
            <ul>
              {points.map((p) => (
                <li key={p.target}>
                  {p.file} · {displayNumber(p.target, lang)} mg · <code>{p.hash}</code>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
