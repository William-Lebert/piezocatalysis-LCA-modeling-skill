import { useRef, useState } from 'react';
import { t, type Lang } from '../lib/site';
import { download, jsonText, localText } from '../lib/io/files';
import { mapFields, readTable, safeCSV, type Table } from '../lib/io/table';
const pageSize = 20;

export default function DataDesk({ lang }: { lang: Lang }) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [table, setTable] = useState<Table>(),
    [page, setPage] = useState(0),
    [names, setNames] = useState<string[]>([]),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(''),
    [rejected, setRejected] = useState('');
  const revision = useRef(0);
  const start = page * pageSize;
  const rowCount = table?.rows.length ?? 0;
  const lastPage = Math.ceil(rowCount / pageSize) - 1;
  const end = Math.min(start + pageSize, rowCount);
  function clear() {
    revision.current++;
    setRejected('');
    setTable(undefined);
    setPage(0);
    setNames([]);
    setConfirmed(false);
    setError('');
  }
  function problem(e: unknown) {
    setError(e instanceof Error && e.message ? e.message : 'format');
  }
  function errorMessage(reason: string) {
    const [key, row, col] = reason.split(' ');
    const messages: Record<string, string> = {
      limit: tr('File or row limit exceeded, or table is empty.', '文件或行数超限，或表为空。'),
      headers: tr(
        'Column names must be safe, nonempty and distinct (maximum 128).',
        '列名须安全、非空且唯一，最多 128 列。',
      ),
      key: tr('Duplicate or unsafe JSON key', 'JSON 键重复或不安全'),
      precision: tr(
        'Value cannot round-trip at its original precision; keep it as text.',
        '数值无法按原精度往返保留，请用文本表示。',
      ),
      schema: tr(
        'Expected piezolca.web-table/1 JSON with headers and rows.',
        '需要含 headers、rows 的 piezolca.web-table/1 JSON。',
      ),
      csv: tr('Malformed CSV quoting', 'CSV 引号格式错误'),
      width: tr('Incorrect column count', '列数不一致'),
      cell: tr('Expected a scalar value', '字段须为标量'),
      ext: tr('Choose a CSV or JSON file.', '请选择 CSV 或 JSON 文件。'),
    };
    return (
      (messages[key] || tr('Invalid UTF-8 or JSON.', 'UTF-8 或 JSON 格式错误。')) +
      (row ? ' · ' + tr('row ', '行 ') + row : '') +
      (col ? ' · ' + tr('column ', '列 ') + col : '')
    );
  }
  function load(value: Table) {
    setTable(value);
    setNames([...value.headers]);
  }
  return (
    <section>
      <p>
        {tr(
          'Open UTF-8 CSV or web-table JSON locally. Limit: 1 MiB, 10,000 data rows, 128 columns. For larger records use the local CLI. Save Excel sheets as UTF-8 CSV first.',
          '本机打开 UTF-8 CSV 或 web-table JSON。上限 1 MiB、10,000 行、128 列。大表使用本地 CLI；Excel 请先另存为 UTF-8 CSV。',
        )}
      </p>
      <label>
        {tr('Local data file', '本地数据文件')}
        <input
          type="file"
          accept=".csv,.json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            clear();
            const id = revision.current;
            let original = '';
            try {
              const ext = f.name.split('.').pop()?.toLowerCase();
              if (ext !== 'csv' && ext !== 'json') throw Error('ext');
              original = await localText(f);
              const parsed = readTable(original, ext);
              if (id === revision.current) load(parsed);
            } catch (e) {
              if (id === revision.current) {
                problem(e);
                setRejected(original);
              }
            }
          }}
        />
      </label>
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            clear();
            load(
              readTable(
                'flow,amount,unit,source,qualifier\nwash,12,mL,synthetic,exact\neffluent,,mg/L,synthetic,below_loq',
                'csv',
              ),
            );
          }}
        >
          {tr('Load synthetic example', '载入合成示例')}
        </button>
        <button type="button" onClick={clear}>
          {tr('Reset', '重置')}
        </button>
      </div>
      {table && (
        <>
          <h2>{tr('Map columns', '映射列名')}</h2>
          <div className="grid">
            {table.headers.map((h, i) => (
              <label key={h}>
                {h}
                <input
                  value={names[i]}
                  onChange={(e) => {
                    setNames(names.map((n, j) => (j === i ? e.target.value : n)));
                    setConfirmed(false);
                    setError('');
                  }}
                />
              </label>
            ))}
          </div>
          <h2>{tr('Mapped preview', '映射预览')}</h2>
          <div className="preview-controls">
            <p role="status">
              {tr(
                `Rows ${start + 1}–${end} of ${rowCount}`,
                `第 ${start + 1}–${end} 行，共 ${rowCount} 行`,
              )}
            </p>
            {lastPage > 0 && (
              <nav className="actions" aria-label={tr('Preview pages', '预览分页')}>
                <button type="button" disabled={page === 0} onClick={() => setPage(0)}>
                  {tr('First page', '第一页')}
                </button>
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  {tr('Previous page', '上一页')}
                </button>
                <button
                  type="button"
                  disabled={page === lastPage}
                  onClick={() => setPage(page + 1)}
                >
                  {tr('Next page', '下一页')}
                </button>
                <button
                  type="button"
                  disabled={page === lastPage}
                  onClick={() => setPage(lastPage)}
                >
                  {tr('Last page', '最后一页')}
                </button>
              </nav>
            )}
          </div>
          <section
            className="scroll"
            aria-label={tr('Data preview', '数据预览')}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: this wide table supports keyboard scrolling.
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">{tr('Row', '行号')}</th>
                  {names.map((h, i) => (
                    <th scope="col" key={table.headers[i]}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.slice(start, end).map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: immutable source row order identifies records even when values repeat.
                  <tr key={start + i}>
                    <th scope="row">{start + i + 1}</th>
                    {r.map((v, j) => (
                      <td key={table.headers[j]}>{v === null ? 'null' : String(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p>
            {tr(
              'CSV prefixes formula-like text with an apostrophe. JSON retains original cell types, missing values, qualifiers and column mapping.',
              'CSV 对类似公式的文本添加单引号前缀。JSON 保留单元格类型、缺测值、删失标记和列映射。',
            )}
          </p>
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                try {
                  mapFields(table, names);
                  setConfirmed(true);
                  setError('');
                } catch (e) {
                  problem(e);
                }
              }}
            >
              {tr('Confirm mapping', '确认映射')}
            </button>
            <button
              type="button"
              disabled={!confirmed}
              onClick={() =>
                download(
                  'mapped-table.csv',
                  safeCSV(mapFields(table, names)),
                  'text/csv;charset=utf-8',
                )
              }
            >
              CSV ↓
            </button>
            <button
              type="button"
              disabled={!confirmed}
              onClick={() =>
                download(
                  'mapped-table.json',
                  jsonText({
                    schemaVersion: 'piezolca.web-table/1',
                    ...mapFields(table, names),
                    originalHeaders: table.originalHeaders ?? table.headers,
                  }),
                )
              }
            >
              JSON ↓
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{errorMessage(error)}</p>}
      {rejected && (
        <details>
          <summary>{tr('Inspect original file text', '查看原始文件文本')}</summary>
          <pre>{rejected}</pre>
        </details>
      )}
      <p className="muted">
        {tr(
          'File contents stay in this tab’s memory. Hosting providers may log ordinary page visits.',
          '文件内容只在当前标签页内存中处理。托管方可能记录正常网页访问。',
        )}
      </p>
    </section>
  );
}
