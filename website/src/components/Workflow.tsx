import { allocationFields } from '../lib/workflows/catalyst';
import { coverageNote, pendingDevices, sourceAt } from '../lib/workflows/device-coverage';
import { ChargeSummary } from './ReuseReview';
import CatalystReview from './CatalystReview';
import MeterContinuity from './MeterContinuity';
import { linkedAuditRun } from '../lib/workflows/audit';
import PlanCheck from './PlanCheck';
import { useEffect, useMemo, useRef, useState } from 'react';
import ResearchProject from './ResearchProject';
import ExperimentContext from './ExperimentContext';
import AuditSummary from './AuditSummary';
import BatchWorkspace from './BatchWorkspace';
import quick from '../../../piezocatalysis-lca-modeling/assets/examples/synthetic-quality/synthetic-campaigns.json?raw';
import guided from '../../../piezocatalysis-lca-modeling/assets/examples/synthetic-foreground/case-b.json?raw';
import { base, ref, repo, t, type Lang } from '../lib/site';
import TableWorkflow from './TableWorkflow';
import ForegroundNext from './ForegroundNext';
import { readTable } from '../lib/io/table';
import {
  takeTable,
  meterNotes,
  reviewMaterials,
  rowScopes,
  scopeLabel,
  scopeAt,
  reuseBases,
  type TableInput,
  type Preparation,
  type TableTask,
} from '../lib/workflows/table-input';
import { workflowMessage } from '../lib/workflows/messages';
import {
  digest,
  download,
  jsonText,
  localDocument,
  localText,
  object,
  readJson,
} from '../lib/io/files';
import {
  batchFiles,
  commands,
  inspectResult,
  validateSource,
  workflow,
  type Pathway,
} from '../lib/workflows/handoff';

type Target = 'source' | 'file' | 'evidence' | 'clipboard';
const templates = { quick, guided, batch: '' };
export default function Workflow({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [path, setPath] = useState<Pathway>('quick');
  const [tableInput, setTableInput] = useState<TableInput>();
  const [applied, setApplied] = useState(false);
  const readyNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (applied) readyNotice.current?.focus();
  }, [applied]);
  const [prepared, setPrepared] = useState<Partial<Record<TableTask, Preparation>>>({});
  const [preparing, setPreparing] = useState<{
    input: TableInput;
    task: TableTask;
    initial?: Preparation;
    fromAudit?: boolean;
    editRow?: number;
  }>();
  const auditTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (preparing) return;
    if (!applied) auditTrigger.current?.focus();
    auditTrigger.current = null;
  }, [preparing, applied]);

  function prepare(input: TableInput, task: TableTask, auditRow?: number) {
    dismiss();
    const same = prepared[task];
    const other = prepared[task === 'quick' ? 'guided' : 'quick'];
    // Reopening a mapped file creates a new object. A filename alone cannot identify its data.
    const matches = (saved: TableInput) =>
      saved === input ||
      (saved.name === input.name &&
        saved.fileSha256 === input.fileSha256 &&
        JSON.stringify(saved.table) === JSON.stringify(input.table));
    let initial: Preparation | undefined;
    if (task === 'guided' && auditRow !== undefined && prepared.quick) initial = {...prepared.quick, row:auditRow};
    else if (same && matches(same.input)) initial = same;
    else if (other && matches(other.input)) {
      initial = {...other, row: task === 'quick' ? -1 : Math.max(0,other.row)};
    }
    setPreparing({ input, task, initial, fromAudit: task === 'guided' && auditRow !== undefined,
      editRow: task === 'quick' ? auditRow : undefined });
  }
  const [ready, setReady] = useState(false);
  const [reading, setReading] = useState(false);
  const [origins, setOrigins] = useState<Partial<Record<Pathway, string>>>({});
  const [recoverTable, setRecoverTable] = useState(false);

  useEffect(() => {
    setReady(true);
    const transfer = takeTable();
    if (!transfer && location.hash === '#table-input') setRecoverTable(true);
    if (transfer && location.hash === '#table-input') {
      setTableInput(transfer);
      setPath(transfer.task);
      setPreparing({ input: transfer, task: transfer.task });
    }
  }, []);
  const [drafts, setDrafts] = useState(templates);
  const [reports, setReports] = useState<Partial<Record<Pathway, string>>>({});
  const [review, setReview] = useState(false);
  const [windows, setWindows] = useState(false);
  const [error, setError] = useState<{ target: Target; reason: string }>();
  const [copied, setCopied] = useState(false);
  const [batchReset, setBatchReset] = useState(0);
  const [batchEdited, setBatchEdited] = useState(false);
  const version = useRef(0);
  const [projectRevision, setProjectRevision] = useState(0);
  const [restored, setRestored] = useState<string>();
  const clearDialog = useRef<HTMLDialogElement>(null);
  const raw = drafts[path];
  const result = reports[path];
  const guidedInput = prepared.guided;
  const auditRun = path === 'guided' && guidedInput
    ? linkedAuditRun(reports.quick, prepared.quick, guidedInput.input, guidedInput.mapping, guidedInput.row)
    : undefined;
  const active = path !== 'batch' ? prepared[path] : undefined;
  const pending = active ? pendingDevices(active.input.table, active.mapping, [...(active.study.devices??[]),...(active.study.prepDevices??[])]) : [];
  const materials = useMemo(() => active
    ? reviewMaterials(active.input.table, active.mapping, lang, active.additions, active.row)
    : undefined, [active,lang]);
  const readings = useMemo(() => active ? meterNotes(active,lang,materials) : undefined,[active,lang,materials]);
  const affectedTasks = (['quick', 'guided'] as const).filter(
    (task) =>
      (drafts[task] !== '' && drafts[task] !== templates[task]) ||
      reports[task] ||
      (task === 'guided' && review),
  );
  function dismiss() {
    setApplied(false);
    setReading(false);
    version.current++;
    setProjectRevision(version.current);
    setRestored(undefined);
    setError(undefined);
    setCopied(false);
  }
  function invalidate() {
    dismiss();
    setReports((previous) => ({ ...previous, [path]: undefined }));
  }
  function setRaw(value: string) {
    setOrigins((prev) => ({ ...prev, [path]: undefined }));
    setPrepared((previous) => ({ ...previous, [path]: undefined }));
    setDrafts((previous) => ({ ...previous, [path]: value }));
  }
  function resetCurrent(input: string) {
    invalidate();
    setRaw(input);
    if (path === 'guided') setReview(false);
  }
  function clearAll() {
    dismiss();
    setOrigins({});
    setDrafts({ quick: '', guided: '', batch: '' });
    setRecoverTable(false);
    setTableInput(undefined);
    setPreparing(undefined);
    setPrepared({});
    setReports({});
    setReview(false);
    setBatchEdited(false);
    setBatchReset((value) => value + 1);
  }
  function fail(target: Target, cause: unknown) {
    setError({ target, reason: cause instanceof Error ? cause.message : 'read' });
  }
  function inputProps(target: Target) {
    return {
      id: 'workflow-' + target,
      disabled: !ready || (reading && target === 'evidence'),
      'aria-invalid': error?.target === target || undefined,
      'aria-describedby': error?.target === target ? 'workflow-error' : undefined,
    };
  }
  function feedback(target: Target) {
    return (
      error?.target === target && (
        <p id="workflow-error" role="alert">
          {workflowMessage(lang, error.reason)}
          {target === 'evidence' &&
            error.reason.startsWith('hash ') &&
            ' ' +
              tr(
                'Check the source and conditions. If changed, reverify with a new report.',
                '请检查原文件和实验条件。如有变化，请生成新报告并重新核验。',
              )}
          {target === 'evidence' &&
            result &&
            ' ' + tr('The previous verified report is still shown.', '仍显示上一份已核验的报告。')}
        </p>
      )
    );
  }
  useEffect(() => {
    if (error) document.getElementById('workflow-' + error.target)?.focus();
  }, [error]);
  const lines = commands(path, windows, review).join('\n');
  const fileName = path === 'quick' ? 'campaigns.json' : 'case.json';
  function preparationForm() {
    if (!preparing) return null;
    const { task, input, initial, fromAudit } = preparing;
    return (
      <TableWorkflow
        lang={lang}
        task={task}
        input={input}
        initial={initial}
        fromAudit={!!fromAudit}
        editRow={preparing.editRow}
        quick={prepared.quick}
        auditReport={reports.quick}
        replacing={affectedTasks.includes(task)}
        onApply={(value, settings) => {
          if (value !== drafts[task]) {
            setReports((previous) => ({ ...previous, [task]: undefined }));
            setDrafts((previous) => ({ ...previous, [task]: value }));
          }
          setOrigins((prev) => ({ ...prev, [task]: undefined }));
          setPrepared((previous) => ({ ...previous, [task]: settings }));
          setTableInput(input);
          setPath(task);
          setPreparing(undefined);
          setApplied(true);
        }}
        onCancel={() => setPreparing(undefined)}
      />
    );
  }
  const workspace = (
    <div hidden={!!preparing}>
      <label className="workflow-task">
        {tr('Research task', '研究任务')}
        <select
          disabled={!ready}
          value={path}
          onChange={(e) => {
            dismiss();
            setPath(e.target.value as Pathway);
          }}
        >
          <option value="quick">Quick Audit · {tr('Evidence quality', '证据质量')}</option>
          <option value="guided">Guided LCA · {tr('Foreground handoff', '前景交接')}</option>
          <option value="batch">{tr('Batch delivery and verification', '批次交付与复验')}</option>
        </select>
      </label>
      {path !== 'batch' && (
        <ResearchProject
          key={projectRevision}
          lang={lang}
          buildSha={buildSha}
          disabled={!ready || reading}
          state={{ active: path, prepared, drafts, reports, review }}
          edited={affectedTasks}
          onRestore={(next) => {
            if (projectRevision !== version.current) return;
            dismiss();
            setPrepared(previous => ({ ...previous, ...next.prepared }));
            setDrafts(previous => ({ ...previous, ...next.drafts }));
            setReports(previous => ({ ...previous, ...next.reports }));
            setOrigins(previous => ({
              ...previous,
              ...(next.prepared.quick && { quick: undefined }),
              ...(next.prepared.guided && { guided: undefined }),
            }));
            if (next.prepared.guided) setReview(next.review);
            setPath(next.active);
            setTableInput(next.prepared[next.active]?.input);
            setRecoverTable(false);
            setRestored(next.build);
          }}
        />
      )}
      {restored && (
        <p role="status">
          {tr('Project restored. Source and task input SHA-256 verified.', '项目已恢复。原表和任务输入的 SHA-256 已核对。')}
          {restored !== buildSha && tr(' Saved on another build. Recheck the results with the current scripts.', ' 项目来自另一构建，请用当前脚本复核结果。')}
        </p>
      )}
      {applied && (
        <p ref={readyNotice} tabIndex={-1} role="status">
          {path === 'quick'
            ? tr(
                'Audit input ready. Download campaigns.json, run the command below, then import quality-result.json here.',
                '审计输入已准备好。下载 campaigns.json，运行下方命令，然后回到此页导入 quality-result.json。',
              )
            : tr(
                'Foreground input ready. Download case.json and workflow.json, run the commands below, then import workflow-state.json here.',
                '前景输入已准备好。下载 case.json 和 workflow.json，运行下方命令，然后回到此页导入 workflow-state.json。',
              )}
        </p>
      )}
      {!preparing && active && (
        <MeterContinuity devices={active.study.devices} lang={lang} table={active.input.table} mapping={active.mapping} row={active.row} />
      )}
      {!preparing && path === 'guided' && active && (
        <ChargeSummary lang={lang} uses={active.study.uses} charge={materials?.get(active.row)?.charge} />
      )}
      {!preparing && readings && readings.size > 0 && (
        <div className="meter-continuity meter-notes" role="alert">
          <strong>{active && allocationFields.some((key) => active.mapping[key].column)
            ? tr('Check batch, reuse and meter records before interpreting results', '解释结果前请核对批次、复用和电表记录')
            : tr('Check batch and meter records before interpreting results','解释结果前请核对批次和电表记录')}</strong>
          <ul>{Array.from(new Set(Array.from(readings.values()).flat()), (note) => <li key={note}>{note}</li>)}</ul>
        </div>
      )}
      {!preparing && active?.study.mainByRow && (active.row === -1 || active.study.mainByRow[active.row]) && (
        <div className="main-sources device-total">
          <strong>{tr('Main meter · run selections', '主表 · 单次读数选择')}</strong>
          {Object.entries(active.study.mainByRow).filter(([i]) => active.row === -1 || Number(i) === active.row).map(([i, choice]) => (
            <p key={i}>{Number(i)+1} · <bdi>{String(active.input.table.rows[Number(i)][active.input.table.headers.indexOf(active.mapping.run.column)] ?? '')}</bdi> · {choice === 'meter' ? tr('Using net reading', '采用净用电') : tr('Using difference', '采用起止差值')}</p>
          ))}
        </div>
      )}
      {!preparing && pending.length > 0 && <p className="device-warning" role="status">
        {coverageNote(pending, lang)} · {tr('Unmapped readings excluded. Review the original table before interpreting results.', '未映射读数未计入，请在解释结果前核对原表。')}
      </p>}
      {!preparing && active?.study.prepDevices?.length ? (
        <div className="device-total">
          <strong>{tr('Preparation devices per batch','每批制备设备')}</strong>
          {active.study.prepDevices.map(device => <p key={device.column}><bdi>{device.column}</bdi> · {device.unit} · {device.scope && t(lang,rowScopes[device.scope])}</p>)}
        </div>
      ) : null}
      {!preparing && active && (active.study.devices?.length || active.study.reuseBasis) && (
        <div className="device-total">
          {active.study.devices?.map(device => {
            const scope = scopeAt(device, active.row);
            const exceptions = Object.entries(device.byRow ?? {});
            const sources = Object.entries(device.register?.byRow ?? {});
            const sourceLabel = (choice: string) => choice === 'net' ? tr('Using net reading', '采用净用电') : tr('Using difference', '采用起止差值');
            return <div key={device.column}>
              <p><bdi>{device.column}</bdi> · {device.unit} · {device.meterColumn && <><bdi>{device.meterColumn}</bdi> · </>}
                {device.channelColumn && <><bdi>{device.channelColumn}</bdi> · </>}
                {device.register && <>{device.register.end.column} − {device.register.start.column} · {active.row === -1 && sources.length > 0 && tr('Default · ', '默认 · ')}{sourceLabel(sourceAt(device, active.row) ?? device.register.source)} · </>}
                {scope && t(lang, scopeLabel(scope, active.study.energyMode === 'average'))}</p>
              {active.row === -1 && sources.length > 0 && <details className="run-sources">
                <summary>{tr('Reading source overrides', '单次读数来源')} · {sources.length}</summary>
                {sources.map(([i, choice]) => <p key={i}>{Number(i)+1} · {String(active.input.table.rows[Number(i)][active.input.table.headers.indexOf(active.mapping.run.column)] ?? '')} · {sourceLabel(choice)}</p>)}
              </details>}
              {active.row === -1 && exceptions.length > 0 && <details>
                <summary>{tr('Run exceptions', '单次实验设置')} · {exceptions.length}</summary>
                {exceptions.map(([i, choice]) => <p key={i}>{Number(i)+1} · {String(active.input.table.rows[Number(i)][active.input.table.headers.indexOf(active.mapping.run.column)] ?? '')} · {t(lang, scopeLabel(choice, active.study.energyMode === 'average'))}</p>)}
              </details>}
            </div>;
          })}
          {active.study.reuseBasis && (
            <p>{tr('Reuse basis', '复用依据')} · {t(lang, reuseBases[active.study.reuseBasis])}</p>
          )}
        </div>
      )}
      {!preparing && auditRun && (!result || JSON.parse(result).status !== 'PASS') && (
        <CatalystReview lang={lang} run={auditRun} />
      )}
      {path !== 'batch' && prepared.quick && prepared.guided && (
        <PlanCheck lang={lang} quick={prepared.quick} guided={prepared.guided}
          onLocate={reports.quick ? () => {
            dismiss();
            setPath('quick');
            requestAnimationFrame(() => {
              const item = document.querySelector<HTMLDetailsElement>(
                '.audit-summary [data-audit-row="' + prepared.guided?.row + '"]',
              );
              if (item) {
                item.open = true;
                item.querySelector('summary')?.focus();
              } else document.getElementById('workflow-evidence')?.focus();
            });
          } : undefined}
        />
      )}
      {recoverTable && !tableInput && (
        <p role="status">
          {tr(
            'To continue after a refresh, select your saved mapped-table.json under “Use a local input instead”, or open the workbench again.',
            '刷新后可在“选用本地输入”中重新选择已保存的 mapped-table.json，也可回到数据工作台重新导入。',
          )}
        </p>
      )}
      {tableInput && path !== 'batch' && (
        <button type="button" onClick={() => prepare(prepared[path]?.input ?? tableInput, path)}>
          {tr('Prepare another input from this table', '用此表准备另一份输入')}
        </button>
      )}
      <p>
        {tr(
          'Create an empty study folder named study inside a local copy of the Skill. Keep original files and use inputs you have permission to process.',
          '在本地 Skill 副本中新建名为 study 的空目录。保留原件，仅处理获准使用的输入。',
        )}{' '}
        <a href={repo + '/archive/' + buildSha + '.zip'}>
          {tr('Download matching source', '下载同版本源码')}
        </a>{' '}
        {tr(
          'Extract it, open the piezocatalysis-lca-modeling folder containing scripts, and save the input files in study/.',
          '解压后打开含 scripts 的 piezocatalysis-lca-modeling 目录，把下载的输入文件放入 study/。',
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
                {raw === templates[path]
                  ? tr('Input JSON · editable synthetic template', '输入 JSON · 可编辑合成模板')
                  : tr('Task input JSON', '任务输入 JSON')}
                <textarea
                  {...inputProps('source')}
                  spellCheck={false}
                  value={raw}
                  onChange={(e) => {
                    invalidate();
                    setRaw(e.target.value);
                  }}
                />
              </label>
              {feedback('source')}
              <label>
                {tr('Use a local input instead', '选用本地输入')}
                <input
                  {...inputProps('file')}
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    dismiss();
                    const id = version.current;
                    setReading(true);
                    try {
                      const { text, bytes } = await localDocument(file);
                      if (id !== version.current) return;
                      const parsed = readJson(text);
                      if (object(parsed) && parsed.schemaVersion === 'piezolca.web-table/1') {
                        const fileSha256 = await digest(bytes);
                        if (id !== version.current) return;
                        prepare(
                          { table: readTable(text, 'json'), name: file.name, fileSha256 },
                          path,
                        );
                        return;
                      }
                      const input = validateSource(path, text, parsed);
                      if (input !== raw) {
                        invalidate();
                        setRaw(input);
                      }
                      const ids = path === 'quick'
                        ? (parsed as { campaigns: { id: string }[] }).campaigns.map((c) => c.id)
                        : [(parsed as { system: string }).system];
                      const summary = ids.slice(0, 6).join(', ') + (ids.length > 6 ? ' …' : '');
                      setOrigins((prev) => ({
                        ...prev,
                        [path]: file.name + ' · ' + ids.length + ' · ' + summary,
                      }));
                    } catch (cause) {
                      if (id === version.current) fail('file', cause);
                    } finally {
                      if (id === version.current) setReading(false);
                    }
                  }}
                />
              </label>
              {feedback('file')}
              {prepared[path] && (
                <ExperimentContext lang={lang} prepared={prepared[path]} raw={raw} task={path} />
              )}
              <div aria-live="polite">
                {reading ? tr('Reading input…', '正在读取输入…') : origins[path] && (
                  <p className="input-origin">
                    {tr('Loaded file · records · IDs', '已导入文件 · 记录数 · 编号')}<br />
                    <bdi>{origins[path]}</bdi>
                  </p>
                )}
              </div>
              {path === 'guided' && (
                <label>
                  <input
                    type="checkbox"
                    checked={review}
                    onChange={(e) => {
                      invalidate();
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
                    disabled={!ready || reading}
                    onClick={() => {
                      try {
                        validateSource(path, raw);
                        setError(undefined);
                        download(n, n === fileName ? raw : jsonText(workflow(review)));
                      } catch (cause) {
                        fail('source', cause);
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
            id="workflow-clipboard"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(lines);
                setCopied(true);
              } catch {
                setError({ target: 'clipboard', reason: 'clipboard' });
              }
            }}
          >
            {copied ? tr('Copied', '已复制') : tr('Copy commands', '复制命令')}
          </button>
          {feedback('clipboard')}
          {path === 'guided' && (
            <p>
              {tr(
                'Plan may exit 2 (pending). After reviewing the inputs, resume creates runs/foreground-1. Import its workflow-state.json. With a gate, save the reviewer ID, stage and exact approval_request hash in study/approval.json first.',
                'plan 待执行时退出 2。审核输入后，resume 创建 runs/foreground-1，请导入其中的 workflow-state.json。若设置审批门槛，先在 study/approval.json 填入审查者、阶段和本次 approval_request 摘要。',
              )}{' '}
              <a href={ref('workflow-portability', buildSha)}>
                {tr('Approval format', '审批格式')} ↗
              </a>
            </p>
          )}
        </section>
      </div>
      <div hidden={path !== 'batch'}>
        <BatchWorkspace key={batchReset} lang={lang} onEditedChange={setBatchEdited} />
      </div>
      {path === 'batch' && (
        <p>{tr(
          'Preflight checks input bytes. Exit 2 records case failures while retaining other cases. After restoring missing files, reuse batch.json with a fresh output directory and new evidence filenames.',
          '预检核对输入字节。退出 2 会记录失败案例，保留其他案例。补回缺件后可用原 batch.json 换新输出目录，并保存为新的证据文件名。',
        )}</p>
      )}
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
              {...inputProps('evidence')}
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                dismiss();
                const id = version.current;
                try {
                  validateSource(path, raw);
                } catch (cause) {
                  fail('source', cause);
                  return;
                }
                try {
                  const record = inspectResult(
                    path,
                    await localText(file),
                    await digest(raw),
                    review,
                  );
                  if (id === version.current)
                    setReports((previous) => ({ ...previous, [path]: jsonText(record) }));
                } catch (cause) {
                  if (id === version.current) fail('evidence', cause);
                }
              }}
            />
          </label>
          {feedback('evidence')}
          <p>
            {result
              ? tr(
                  'Imported file · reported local status. Check artifacts locally before reuse.',
                  '已导入文件中的本地状态。复用前请在本地核对产物。',
                )
              : tr('Local execution evidence: NOT_EVALUATED', '本地执行证据：NOT_EVALUATED')}{' '}
            · {tr('Scientific review', '科研签审')} NOT_EVALUATED
          </p>
          {result && path === 'quick' && (
            <AuditSummary
              key={result}
              report={result}
              lang={lang}
              prepared={prepared.quick}
              readings={readings}
              materials={materials}
              onEdit={(input, row, trigger) => {
                auditTrigger.current = trigger;
                prepare(input, 'quick', row);
              }}
              onContinue={(input, row, trigger) => {
                auditTrigger.current = trigger;
                prepare(input, 'guided', row);
              }}
            />
          )}
          {result && path === 'guided' && JSON.parse(result).status === 'PASS' && (
            <ForegroundNext
              auditRun={auditRun}
              key={result}
              report={result}
              raw={raw}
              lang={lang}
              buildSha={buildSha}
              windows={windows}
            />
          )}
          {result && (
            <details open>
              <summary>
                {tr('Local result', '本地报告')}
                {path === 'quick' && tr(' · Original JSON', ' · 原始 JSON')}
              </summary>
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
      <div className="actions">
        {path !== 'batch' && (
          <>
            <button type="button" onClick={() => resetCurrent('')}>
              {tr('Clear current task', '清空当前任务')}
            </button>
            <button type="button" onClick={() => resetCurrent(templates[path])}>
              {tr('Load synthetic example', '载入合成示例')}
            </button>
          </>
        )}
        <button
          type="button"
          className="clear-all-tasks"
          onClick={() => {
            if (affectedTasks.length || batchEdited) clearDialog.current?.showModal();
            else clearAll();
          }}
        >
          {tr('Clear all tasks', '清空全部任务')}
        </button>
      </div>
      <dialog
        ref={clearDialog}
        className="workflow-clear-dialog"
        aria-labelledby="clear-tasks-title"
        aria-describedby="clear-tasks-description clear-tasks-list"
      >
        <h2 id="clear-tasks-title">{tr('Clear all tasks?', '清空全部任务？')}</h2>
        <p id="clear-tasks-description">
          {tr(
            'This clears all task inputs, imported reports and the approval setting. The following tasks contain edited or imported work.',
            '将清空全部任务的输入、已导入的报告和审批选项。以下任务有已修改或导入的内容。',
          )}
        </p>
        <ul id="clear-tasks-list">
          {affectedTasks.map((task) => (
            <li key={task}>{task === 'quick' ? 'Quick Audit' : 'Guided LCA'}</li>
          ))}
          {batchEdited && <li>{tr('Batch delivery and verification', '批次交付与复验')}</li>}
        </ul>
        <div className="actions">
          <button type="button" onClick={() => clearDialog.current?.close()}>
            {tr('Cancel', '取消')}
          </button>
          <button
            type="button"
            onClick={() => {
              clearDialog.current?.close();
              clearAll();
            }}
          >
            {tr('Confirm clearing all tasks', '确认清空全部任务')}
          </button>
        </div>
      </dialog>
    </div>
  );
  return (
    <section id="table-input">
      {preparationForm()}
      {workspace}
    </section>
  );
}
