import { useRef, useState } from 'react';
import { digest, download, jsonText, localText, object, readJson } from '../lib/io/files';
import { t, type Lang } from '../lib/site';
import {
  conditionColumns,
  conditions,
  sourceRows,
  type Preparation,
  type TableTask,
} from '../lib/workflows/table-input';

const schema = 'piezolca.experiment-context/1';

export default function ExperimentContext({
  prepared,
  raw,
  task,
  lang,
}: {
  prepared: Preparation;
  raw: string;
  task: TableTask;
  lang: Lang;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const { table, name, fileSha256 } = prepared.input;
  const [comparison, setComparison] = useState<{
    prepared: Preparation;
    state: 'same' | 'changed' | 'invalid';
    run?: string;
  }>();
  const revision = useRef(0);
  if (!fileSha256) return null;
  const columns = conditionColumns(table);
  function records() {
    return Array.from(sourceRows(prepared) ?? [], ([run, index]) => ({
      run,
      row: index + 1,
      conditions: conditions(table, columns, index),
    }));
  }

  async function compare(file: File) {
    const id = ++revision.current;
    setComparison(undefined);
    try {
      const prior = readJson(await localText(file));
      const hash = await digest(raw);
      if (id !== revision.current) return;
      if (
        !object(prior) ||
        prior.schema_version !== schema ||
        prior.task !== task ||
        !Array.isArray(prior.rows) ||
        typeof prior.source_sha256 !== 'string' ||
        typeof prior.input_sha256 !== 'string'
      )
        throw Error('context');
      const rows = records();
      const previous = new Map<string, unknown>();
      for (const entry of prior.rows) {
        if (
          !object(entry) ||
          typeof entry.run !== 'string' ||
          previous.has(entry.run) ||
          !object(entry.conditions)
        )
          throw Error('row');
        previous.set(entry.run, entry.conditions);
      }
      const changed = rows.find(
        (row) => JSON.stringify(previous.get(row.run)) !== JSON.stringify(row.conditions),
      );
      const same =
        !changed &&
        rows.length === previous.size &&
        prior.source_sha256 === fileSha256 &&
        prior.input_sha256 === hash;
      setComparison({ prepared, state: same ? 'same' : 'changed', run: changed?.run });
    } catch {
      if (id === revision.current) setComparison({ prepared, state: 'invalid' });
    }
  }

  return (
    <section className="experiment-context">
      <h3>{tr('Experimental context', '实验背景')}</h3>
      <p>
        <bdi>{name}</bdi> · SHA-256 <code>{fileSha256}</code>
      </p>
      <button
        type="button"
        onClick={async () => {
          download(
            'experiment-context.json',
            jsonText({
              schema_version: schema,
              task,
              source_file: name,
              source_sha256: fileSha256,
              input_sha256: await digest(raw),
              columns,
              rows: records(),
            }),
          );
        }}
      >
        {tr('Download', '下载')} experiment-context.json
      </button>
      <details>
        <summary>{tr('Compare a saved context', '对照已保存的实验背景')}</summary>
        <label>
          {tr(
            'Previous experiment-context.json for this task',
            '本任务上一份 experiment-context.json',
          )}
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void compare(file);
            }}
          />
        </label>
        {comparison?.prepared === prepared && (
          <p role={comparison.state === 'same' ? 'status' : 'alert'}>
            {comparison.state === 'same'
              ? tr(
                  'Digests and conditions match. Independent review is still required.',
                  '摘要与实验背景一致，仍需独立核验。',
                )
              : comparison.state === 'invalid'
                ? tr(
                    'Choose a context exported for this task (max 1 MiB).',
                    '请选择同一任务导出的背景文件（上限 1 MiB）。',
                  )
                : (comparison.run ? comparison.run + ' · ' : '') +
                  tr(
                    'Source, conditions or input changed. Reverify service equivalence and rerun the workflow.',
                    '原文件、实验条件或输入有变化，请重新核验服务等价性并重跑工作流。',
                  )}
          </p>
        )}
      </details>
    </section>
  );
}
