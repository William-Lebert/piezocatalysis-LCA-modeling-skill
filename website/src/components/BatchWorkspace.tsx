import { useEffect, useRef, useState } from 'react';
import { download, jsonText, localText } from '../lib/io/files';
import { t, type Lang } from '../lib/site';
import {
  caseFilename,
  inspectBatchEvidence,
  makeBatch,
  readBatchCases,
  type BatchCase,
  type BatchEvidence,
  type Pair,
} from '../lib/workflows/batches';
import { workflowMessage } from '../lib/workflows/messages';

export default function BatchWorkspace({
  lang,
  onEditedChange,
}: {
  lang: Lang;
  onEditedChange: (edited: boolean) => void;
}) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [cases, setCases] = useState<BatchCase[]>([]);
  const [water, setWater] = useState(true);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [reports, setReports] = useState<Partial<Record<BatchEvidence['kind'], BatchEvidence>>>({});
  const [error, setError] = useState('');
  const revision = useRef(0);
  const fileRequest = useRef(0);
  const nextPair = useRef(0);
  const edited = cases.length > 0 || !water;

  useEffect(() => {
    onEditedChange(edited);
  }, [edited, onEditedChange]);

  function invalidate() {
    revision.current++;
    setReports({});
    setError('');
  }

  function fail(cause: unknown) {
    setError(cause instanceof Error ? cause.message : 'read');
  }

  return (
    <div className="box">
      <h3>{tr('Use your own cases', '使用自有案例')}</h3>
      <label>
        {tr('Batch format', '批次格式')}
        <select
          value={water ? '2' : '1'}
          onChange={(event) => {
            invalidate();
            setWater(event.target.value === '2');
          }}
        >
          <option value="2">{tr('Treated-water foregrounds (/2)', '处理水前景（/2）')}</option>
          <option value="1">{tr('Cyclic foregrounds (/1)', '循环前景（/1）')}</option>
        </select>
      </label>
      <label>
        {tr('Choose local case JSON files', '选择本地案例 JSON')}
        <input
          type="file"
          multiple
          accept=".json"
          onChange={async (event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (!files.length) return;
            const request = ++fileRequest.current;
            setError('');
            try {
              const loaded = await readBatchCases(files);
              if (request !== fileRequest.current) return;
              invalidate();
              nextPair.current = 0;
              setCases(loaded);
              setPairs([]);
            } catch (cause) {
              if (request === fileRequest.current) fail(cause);
            }
          }}
        />
      </label>
      {cases.length > 0 && (
        <p>
          {tr(
            'Save the inputs under the names shown below beside batch.json in study/. The browser preserves the original bytes.',
            '将下方下载的输入与 batch.json 一起保存到 study/。下载保留原始文件字节。',
          )}
        </p>
      )}
      {cases.map(({ id, file, note }) => (
        <fieldset key={id}>
          <legend>
            {id} · {file.name}
          </legend>
          <label>
            {tr('Source and permission for', '来源与使用说明')} {id}
            <input
              type="text"
              value={note}
              onChange={(event) => {
                invalidate();
                const value = event.target.value;
                setCases((current) =>
                  current.map((item) => (item.id === id ? { ...item, note: value } : item)),
                );
              }}
            />
          </label>
          <button type="button" onClick={() => download(caseFilename(id), file)}>
            {tr('Download', '下载')} {caseFilename(id)}
          </button>
        </fieldset>
      ))}
      {water && cases.length > 0 && (
        <>
          {pairs.map((pair) => (
            <fieldset key={pair.id}>
              <legend>{pair.id}</legend>
              {(['pc', 'ppc'] as const).map((role) => (
                <label key={role}>
                  {role.toUpperCase()} · {pair.id}
                  <select
                    value={pair[role]}
                    onChange={(event) => {
                      invalidate();
                      const value = event.target.value;
                      setPairs((current) =>
                        current.map((item) =>
                          item.id === pair.id ? { ...item, [role]: value } : item,
                        ),
                      );
                    }}
                  >
                    <option value="">{tr('Missing route', '缺少路线')}</option>
                    {cases.map(({ id, file }) => (
                      <option key={id} value={id}>
                        {id} · {file.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                type="button"
                onClick={() => {
                  invalidate();
                  setPairs((current) => current.filter(({ id }) => id !== pair.id));
                }}
              >
                {tr('Remove pair', '移除配对')} {pair.id}
              </button>
            </fieldset>
          ))}
          <button
            type="button"
            onClick={() => {
              invalidate();
              const id = 'pair-' + ++nextPair.current;
              setPairs((current) => [...current, { id, pc: '', ppc: '' }]);
            }}
          >
            {tr('Add a PC/PPC pair', '添加 PC／PPC 配对')}
          </button>
        </>
      )}
      {cases.length > 0 && (
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              try {
                download('batch.json', jsonText(makeBatch(cases, water, pairs)));
                setError('');
              } catch (cause) {
                fail(cause);
              }
            }}
          >
            {tr('Download batch.json', '下载 batch.json')}
          </button>
        </div>
      )}
      <label>
        {tr('Import batch preflight or verification JSON', '导入批次预检或核验 JSON')}
        <input
          type="file"
          accept=".json"
          disabled={!cases.length}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            const request = ++revision.current;
            setError('');
            // On a rejected import, do not keep showing a verification result as current.
            setReports((current) => ({ preflight: current.preflight }));
            try {
              const report = await inspectBatchEvidence(
                await localText(file),
                makeBatch(cases, water, pairs),
              );
              if (request === revision.current)
                setReports((current) => ({ ...current, [report.kind]: report }));
            } catch (cause) {
              if (request === revision.current) fail(cause);
            }
          }}
        />
      </label>
      {error && <p role="alert">{workflowMessage(lang, error)}</p>}
      {Object.values(reports).map(
        (report) =>
          report && (
            <section key={report.kind}>
              <h4>
                {report.kind === 'preflight'
                  ? tr('Imported input preflight', '已导入输入预检')
                  : tr('Imported local verification', '已导入本地核验')}
              </h4>
              <ul>
                {report.cases.map(({ id, passed, reason }) => (
                  <li key={id}>
                    {id} · {passed ? tr('Passed', '通过') : tr('Failed', '失败')} {reason}
                  </li>
                ))}
              </ul>
              {report.kind === 'verification' && (
                <>
                  <p>
                    {tr('LCIA and scientific review', 'LCIA 与科研签审')} · NOT_RUN / NOT_EVALUATED
                  </p>
                  {report.pairs.map(({ id, status, delta }) => (
                    <p key={id}>
                      {id} · {status}
                      {delta !== null && (
                        <>
                          {' '}
                          · {tr('PPC minus PC', 'PPC 减 PC')} {Number(delta.toPrecision(12))} kWh/m³
                        </>
                      )}
                    </p>
                  ))}
                  <details>
                    <summary>
                      {tr('Reported comparability and reasons', '已报告的可比性与原因')}
                    </summary>
                    <pre>{jsonText(report.comparability)}</pre>
                  </details>
                </>
              )}
            </section>
          ),
      )}
    </div>
  );
}
