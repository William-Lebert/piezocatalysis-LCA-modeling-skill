import { useState } from 'react';
import { download } from '../lib/io/files';
import { t, type Lang } from '../lib/site';
import {
  projectTasks,
  restoreProject,
  saveProject,
  type ProjectState,
} from '../lib/workflows/project';

export default function ResearchProject({
  lang,
  buildSha,
  state,
  disabled,
  edited,
  onRestore,
}: {
  lang: Lang;
  buildSha: string;
  state: ProjectState;
  disabled: boolean;
  edited: string[];
  onRestore: (project: Awaited<ReturnType<typeof restoreProject>>) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const names = (tasks: string[]) =>
    tasks.map((task) => (task === 'quick' ? 'Quick Audit' : 'Guided LCA')).join(' · ');
  const included = projectTasks(state.active, state.prepared);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      const code = cause instanceof Error && cause.message;
      setError(
        code === 'sourceChanged'
          ? tr(
              'Source or regenerated input SHA-256 differs. Select the original file or reverify the changed data in the workbench. No tasks were replaced.',
              '原表或重建输入的 SHA-256 不一致。请重选原文件，或回到数据工作台重新核验变更后的数据。未替换现有任务。',
            )
          : code === 'limit'
            ? tr(
                'Each file must fit within 1 MiB. Split large studies before saving.',
                '每个文件不能超过 1 MiB。请拆分大型研究后再保存。',
              )
            : tr(
                'Check the project version, original file and report. Reverify before continuing. No tasks were replaced.',
                '请检查项目版本、原文件和报告，重新核验后再继续。未替换现有任务。',
              ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="research-project">
      <summary>{tr('Save or restore a research project', '保存或恢复研究项目')}</summary>
      <p>
        {tr(
          'Keep the original table. The project file contains settings, manual entries and imported reports. Store it privately. Files stay on this device.',
          '请保留原表。项目文件含设置、补录和已导入的报告，请妥善保管。文件仅在本机处理。',
        )}
      </p>
      {included.length ? (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() =>
            run(async () => download('piezolca-project.json', await saveProject(state, buildSha)))
          }
        >
          {tr('Save project', '保存项目')} · {names(included)}
        </button>
      ) : (
        <p>
          {tr(
            'Apply a table input to enable saving. Standalone JSON drafts and batch tasks are excluded.',
            '应用表格输入后可保存项目。独立 JSON 草稿和批次任务不包含在内。',
          )}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const project = data.get('project'),
            source = data.get('original');
          if (!(project instanceof File && source instanceof File)) return;
          run(async () => {
            const next = await restoreProject(project, source, lang);
            const replace = edited.filter((task) => Object.hasOwn(next.prepared, task));
            if (
              replace.length &&
              !window.confirm(
                tr('Replace the edited tasks? ', '确认替换已编辑的任务吗？') + names(replace),
              )
            )
              return;
            onRestore(next);
          });
        }}
      >
        <label>
          {tr('Project file (.json)', '项目文件 (.json)')}
          <input
            name="project"
            type="file"
            required
            accept=".json"
            disabled={disabled || busy}
            onChange={() => setError('')}
          />
        </label>
        <label>
          {tr('Original table (.csv or .json)', '原始表格 (.csv 或 .json)')}
          <input
            name="original"
            type="file"
            required
            accept=".csv,.json"
            disabled={disabled || busy}
            onChange={() => setError('')}
          />
        </label>
        <button type="submit" disabled={disabled || busy}>
          {tr('Verify and restore', '核验并恢复')}
        </button>
        <button type="reset" disabled={busy} onClick={() => setError('')}>
          {tr('Clear files', '清除所选文件')}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
