import { useRef, useState } from 'react';
import quick from '../../../piezocatalysis-lca-modeling/assets/examples/synthetic-quality/synthetic-campaigns.json?raw';
import guided from '../../../piezocatalysis-lca-modeling/assets/examples/synthetic-foreground/case-b.json?raw';
import { base, ref, t, type Lang } from '../lib/site';
import { digest, download, jsonText, localText } from '../lib/io/files';
import {
  batchFiles,
  commands,
  inspectResult,
  validateSource,
  workflow,
  type Pathway,
} from '../lib/workflows/handoff';

export default function Workflow({ lang }: { lang: Lang }) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [path, setPath] = useState<Pathway>('quick'),
    [raw, setRaw] = useState(quick),
    [review, setReview] = useState(false);
  const [windows, setWindows] = useState(false),
    [result, setResult] = useState(''),
    [error, setError] = useState(''),
    [copied, setCopied] = useState(false);
  const version = useRef(0);
  function clear() {
    version.current++;
    setError('');
    setResult('');
    setCopied(false);
  }
  function select(p: Pathway) {
    clear();
    setPath(p);
    setReview(false);
    setRaw(p === 'quick' ? quick : p === 'guided' ? guided : '');
  }
  function fail() {
    setError(
      tr(
        'BLOCKED · Check file size (1 MiB), UTF-8, required fields, schema version and matching input bytes.',
        'BLOCKED · 请核对文件大小（1 MiB）、UTF-8、必填字段、格式版本与输入字节。',
      ),
    );
  }
  const lines = commands(path, windows, review).join('\n');
  const fileName = path === 'quick' ? 'campaigns.json' : 'case.json';
  return (
    <section>
      <label className="workflow-task">
        {tr('Research task', '研究任务')}
        <select value={path} onChange={(e) => select(e.target.value as Pathway)}>
          <option value="quick">Quick Audit · {tr('Evidence quality', '证据质量')}</option>
          <option value="guided">Guided LCA · {tr('Foreground handoff', '前景交接')}</option>
          <option value="batch">{tr('Batch delivery and verification', '批次交付与复验')}</option>
        </select>
      </label>
      <p>
        {tr(
          'Create an empty study folder named study inside a local copy of the Skill. Keep original files and use inputs you have permission to process.',
          '在本地 Skill 副本中新建名为 study 的空目录。保留原件，仅处理获准使用的输入。',
        )}
      </p>
      <div className="workflow-columns">
        <section>
          <h2>{tr('Prepare inputs', '准备输入文件')}</h2>
          {path === 'batch' ? (
            <div className="box">
              <h3>{tr('Public batch files', '公开批次文件')}</h3>
              <p>
                {tr(
                  'Extract the ZIP into study/ or save all four files there under their original names. The manifest records each case’s SHA-256. Choose a fresh output directory.',
                  '将 ZIP 解压到 study/，也可把四份文件按原名分别保存到该目录。清单记录每个案例的 SHA-256，输出须选新目录。',
                )}
              </p>
              <p>
                <a
                  className="button"
                  href={base + '/examples/synthetic-batch.zip'}
                  download="synthetic-batch.zip"
                >
                  {tr('Download complete example (ZIP)', '下载完整示例（ZIP）')}
                </a>
              </p>
              {batchFiles.map((name) => (
                <p key={name}>
                  <a download={name} href={base + '/examples/' + name}>
                    {name}
                  </a>
                </p>
              ))}
            </div>
          ) : (
            <>
              <label>
                {tr('Input JSON · editable synthetic template', '输入 JSON · 可编辑合成模板')}
                <textarea
                  spellCheck={false}
                  value={raw}
                  onChange={(e) => {
                    clear();
                    setRaw(e.target.value);
                  }}
                />
              </label>
              <label>
                {tr('Use a local input instead', '选用本地输入')}
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    clear();
                    const id = version.current;
                    try {
                      const s = validateSource(path, await localText(file));
                      if (id === version.current) setRaw(s);
                    } catch {
                      if (id === version.current) fail();
                    }
                  }}
                />
              </label>
              {path === 'guided' && (
                <label>
                  <input
                    type="checkbox"
                    checked={review}
                    onChange={(e) => {
                      clear();
                      setReview(e.target.checked);
                    }}
                  />{' '}
                  {tr(
                    'Require a local human workflow approval before resume',
                    '离线继续前要求人工流程审批',
                  )}
                </label>
              )}
              <div className="actions">
                {[fileName, ...(path === 'guided' ? ['workflow.json'] : [])].map((n) => (
                  <button
                    type="button"
                    key={n}
                    onClick={() => {
                      try {
                        validateSource(path, raw);
                        setError('');
                        download(n, n === fileName ? raw : jsonText(workflow(review)));
                      } catch {
                        fail();
                      }
                    }}
                  >
                    {tr('Download', '下载')} {n}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
        <section>
          <h2>{tr('Run from the local Skill directory', '在本地 Skill 目录运行')}</h2>
          <label>
            {tr('Shell', '本地终端')}
            <select
              value={windows ? 'windows' : 'posix'}
              onChange={(e) => {
                setWindows(e.target.value === 'windows');
                setCopied(false);
              }}
            >
              <option value="posix">macOS / Linux</option>
              <option value="windows">Windows PowerShell</option>
            </select>
          </label>
          <pre>{lines}</pre>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lines);
                setCopied(true);
              } catch {
                setError(tr('Select and copy the commands above.', '请选中并复制上方命令。'));
              }
            }}
          >
            {copied ? tr('Copied', '已复制') : tr('Copy commands', '复制命令')}
          </button>
          {path === 'guided' && (
            <p>
              {tr(
                'Plan may exit 2 (pending). After reviewing the inputs, resume creates runs/foreground-1. Import its workflow-state.json. With a gate, save the reviewer ID, stage and exact approval_request hash in study/approval.json first.',
                'plan 待执行时退出 2。审核输入后，resume 创建 runs/foreground-1，请导入其中的 workflow-state.json。若设置审批门槛，先在 study/approval.json 填入审查者、阶段和本次 approval_request 摘要。',
              )}{' '}
              <a href={ref('workflow-portability')}>{tr('Approval format', '审批格式')} ↗</a>
            </p>
          )}
        </section>
      </div>
      {path !== 'batch' && (
        <>
          <p className="muted">
            {tr(
              'The result must reference the SHA-256 of the exported UTF-8 input. Keep the original file separately.',
              '结果须绑定本页导出的 UTF-8 输入字节的 SHA-256。请另存原文件。',
            )}
          </p>
          <label>
            {tr('Import local execution evidence', '导入本地执行证据')}
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                clear();
                const id = version.current;
                try {
                  validateSource(path, raw);
                  const record = inspectResult(
                    path,
                    await localText(file),
                    await digest(raw),
                    review,
                  );
                  if (id === version.current) setResult(jsonText(record));
                } catch {
                  if (id === version.current) fail();
                }
              }}
            />
          </label>
          <p>
            {result
              ? tr(
                  'Imported file · reported local status. Check artifacts locally before reuse.',
                  '已导入文件中的本地状态。复用前请在本地核对产物。',
                )
              : tr('Local execution evidence: NOT_EVALUATED', '本地执行证据：NOT_EVALUATED')}{' '}
            · {tr('Scientific review', '科研签审')} NOT_EVALUATED
          </p>
          {result && (
            <details open>
              <summary>{tr('Local result', '本地报告')}</summary>
              <p>
                {path === 'quick'
                  ? tr(
                      'Resolve each evidence gap against the original observation, then choose the next applicable stage.',
                      '请对照原始观测逐项复核证据缺口，再选择适用阶段。',
                    )
                  : tr(
                      'Check inventory.csv and its declared boundary before reviewing background mapping.',
                      '请核查 inventory.csv 及其边界，再审查背景映射。',
                    )}{' '}
                <a href="#research-stages">{tr('Research stages', '研究阶段')}</a>
              </p>
              <pre>{result}</pre>
            </details>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            clear();
            setRaw('');
            setReview(false);
          }}
        >
          {tr('Clear workspace', '清空工作台')}
        </button>
        {path !== 'batch' && (
          <button type="button" onClick={() => select(path)}>
            {tr('Load synthetic example', '载入合成示例')}
          </button>
        )}
      </div>
    </section>
  );
}
