import { useEffect, useId, useRef, useState } from 'react';
import { route, t, type Lang } from '../lib/site';
import { digest, download, jsonText, localDocument } from '../lib/io/files';
import {
  duplicateColumns,
  inspectCsv,
  type CsvPreview,
  mapFields,
  readTable,
  safeCSV,
  type Table,
} from '../lib/io/table';
import { sendTable, type TableTask } from '../lib/workflows/table-input';
const pageSize = 20;

export default function DataDesk({ lang }: { lang: Lang }) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [table, setTable] = useState<Table>(),
    [page, setPage] = useState(0),
    [names, setNames] = useState<string[]>([]),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(''),
    [rejected, setRejected] = useState<{ name: string; reason: string; raw: string }>(),
    [pending, setPending] = useState<{ name: string; fileSha256: string; choices: CsvPreview[] }>(),
    [fileSha256, setFileSha256] = useState<string>(),
    [activeName, setActiveName] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  async function openTask(task: TableTask) {
    if (!table || !confirmed) return;
    const { navigate } = await import('astro:transitions/client');
    sendTable({
      task,
      fileSha256,
      name: activeName || tr('Workbench table', '工作台表格'),
      table: {
        ...mapFields(table, names),
        originalHeaders: table.originalHeaders ?? table.headers,
      },
    });
    await navigate(route(lang, 'workflows') + '#table-input');
  }
  const revision = useRef(0);
  const lastEdited = useRef(0);
  const mappingId = useId();
  const duplicates = duplicateColumns(names);
  const start = page * pageSize;
  const rowCount = table?.rows.length ?? 0;
  const lastPage = Math.ceil(rowCount / pageSize) - 1;
  const end = Math.min(start + pageSize, rowCount);
  function clear() {
    revision.current++;
    lastEdited.current = 0;
    setRejected(undefined);
    setPending(undefined);
    setActiveName('');
    setFileSha256(undefined);
    setTable(undefined);
    setPage(0);
    setNames([]);
    setConfirmed(false);
    setError('');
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
  function load(value: Table, name = '', hash?: string) {
    clear();
    setFileSha256(hash);
    setActiveName(name);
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
      <p>
        <a download="single-run-example.csv" href={route('en') + 'single-run-example.csv'}>
          {tr('Download a three-run example CSV', '下载三次实验的合成 CSV')}
        </a>
      </p>
      <label>
        {tr('Local data file', '本地数据文件')}
        <input
          type="file"
          disabled={!ready}
          accept=".csv,.json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const id = ++revision.current;
            setPending(undefined);
            setRejected(undefined);
            let original = '';
            try {
              const ext = f.name.split('.').pop()?.toLowerCase();
              if (ext !== 'csv' && ext !== 'json') throw Error('ext');
              const doc = await localDocument(f);
              original = doc.text;
              const hash = await digest(doc.bytes);
              if (id !== revision.current) return;
              const parsed =
                ext === 'csv' ? inspectCsv(original) : { table: readTable(original, ext) };
              if ('choices' in parsed)
                setPending({ name: f.name, fileSha256: hash, choices: parsed.choices });
              else load(parsed.table, f.name, hash);
            } catch (e) {
              if (id === revision.current) {
                setRejected({
                  name: f.name,
                  reason: e instanceof Error ? e.message : 'format',
                  raw: original,
                });
              }
            }
          }}
        />
      </label>
      {!ready && <p role="status">{tr('Preparing file import…', '正在准备文件导入…')}</p>}
      <div className="actions">
        <button
          type="button"
          disabled={!ready}
          onClick={() => {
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
        <button type="button" disabled={!ready} onClick={clear}>
          {tr('Reset', '重置')}
        </button>
      </div>
      {rejected && (
        <>
          <p role="alert">
            {tr('Import failed', '导入失败')} · {rejected.name} · {errorMessage(rejected.reason)}
          </p>
          {rejected.raw && (
            <details>
              <summary>{tr('Inspect original file text', '查看原始文件文本')}</summary>
              <pre>{rejected.raw}</pre>
            </details>
          )}
        </>
      )}
      {pending && (
        <section aria-labelledby="delimiter-title">
          <h2 id="delimiter-title">{tr('Choose the CSV separator', '选择 CSV 分隔符')}</h2>
          <p>
            {pending.name} ·{' '}
            {tr(
              'Compare the header and first data row before importing.',
              '对照表头和首行数据后选择导入方式。',
            )}
          </p>
          {pending.choices.map((choice, i) => {
            const label = i === 0 ? tr('Comma', '逗号') : tr('Semicolon', '分号');
            return (
              <div key={label} className="box">
                <h3>{label}</h3>
                {'table' in choice ? (
                  <>
                    <p>
                      {tr(
                        choice.table.headers.length === 1
                          ? '1 column'
                          : `${choice.table.headers.length} columns`,
                        `${choice.table.headers.length} 列`,
                      )}
                    </p>
                    <div className="scroll">
                      <table aria-label={label}>
                        <thead>
                          <tr>
                            {choice.table.headers.map((h) => (
                              <th scope="col" key={h}>
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            {choice.table.headers.map((h, col) => (
                              <td key={h}>{choice.table.rows[0][col]}</td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <button
                      type="button"
                      onClick={() => load(choice.table, pending.name, pending.fileSha256)}
                    >
                      {i === 0
                        ? tr('Import with comma', '按逗号导入')
                        : tr('Import with semicolon', '按分号导入')}
                    </button>
                  </>
                ) : (
                  <p>{errorMessage(choice.error)}</p>
                )}
              </div>
            );
          })}
          <button type="button" onClick={() => setPending(undefined)}>
            {tr('Cancel import', '取消导入')}
          </button>
        </section>
      )}
      {table && (
        <>
          <h2>{tr('Map columns', '映射列名')}</h2>
          <p>
            {tr('Current table', '当前表格')} · {activeName || tr('Synthetic example', '合成示例')}
          </p>
          <div className="grid">
            {table.headers.map((h, i) => {
              const id = mappingId + '-' + i;
              const target = names[i].trim();
              const group = duplicates.get(target);
              const sources = group
                ?.map((index) => '“' + table.headers[index] + '”')
                .join(tr(', ', '、'));
              return (
                <div key={h}>
                  <label htmlFor={id}>
                    {h}
                    <input
                      id={id}
                      value={names[i]}
                      aria-invalid={group ? true : undefined}
                      aria-describedby={group ? id + '-error' : undefined}
                      onChange={(e) => {
                        lastEdited.current = i;
                        setNames(names.map((n, j) => (j === i ? e.target.value : n)));
                        setConfirmed(false);
                        setError('');
                      }}
                    />
                  </label>
                  {group && (
                    <p className="field-error issue" id={id + '-error'}>
                      {tr(
                        `Source columns ${sources} map to “${target}”.`,
                        `原列${sources}均映射为“${target}”。`,
                      )}
                    </p>
                  )}
                </div>
              );
            })}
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
                  const firstConflict = duplicates.values().next().value;
                  if (firstConflict) {
                    const edited = lastEdited.current;
                    const index = duplicates.has(names[edited].trim()) ? edited : firstConflict[0];
                    document.getElementById(mappingId + '-' + index)?.focus();
                  } else {
                    setError(e instanceof Error ? e.message : 'format');
                  }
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
          {confirmed && (
            <div className="actions">
              <button type="button" onClick={() => openTask('quick')}>
                {tr('Use for Quick Audit', '用于 Quick Audit')}
              </button>
              <button type="button" onClick={() => openTask('guided')}>
                {tr('Use for Guided LCA', '用于 Guided LCA')}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{errorMessage(error)}</p>}
      <p className="muted">
        {tr(
          'File contents stay in this tab’s memory. Hosting providers may log ordinary page visits.',
          '文件内容只在当前标签页内存中处理。托管方可能记录正常网页访问。',
        )}
      </p>
    </section>
  );
}
