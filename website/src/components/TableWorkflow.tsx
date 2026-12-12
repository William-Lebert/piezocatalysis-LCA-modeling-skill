import { useState } from 'react';
import { t, type Lang } from '../lib/site';
import {
  defaultMapping,
  fields,
  requiredColumn,
  makeTaskInput,
  type TableInput,
  type TableTask,
} from '../lib/workflows/table-input';

export default function TableWorkflow({
  input,
  task,
  lang,
  replacing,
  onApply,
  onCancel,
}: {
  input: TableInput;
  task: TableTask;
  lang: Lang;
  replacing: boolean;
  onApply: (raw: string) => void;
  onCancel: () => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [mapping, setMapping] = useState(() => defaultMapping(input.table));
  const [row, setRow] = useState(task === 'quick' ? -1 : 0);
  const [error, setError] = useState('');
  const { table } = input;
  return (
    <form
      className="box table-workflow"
      onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const text = (name: string) => String(values.get(name) ?? '').trim();
        if (!text('source') || !text('boundary')) {
          setError(tr('Enter the source and study boundary.', '请填写来源和研究边界。'));
          return;
        }
        try {
          const raw = makeTaskInput(
            input,
            task,
            row,
            mapping,
            {
              source: text('source'),
              boundary: text('boundary'),
              evidence: text('evidence'),
              target: Number(text('target')),
              production: Number(text('production')),
              uses: Number(text('uses')),
            },
            lang,
          );
          onApply(raw);
        } catch (err) {
          setError(err instanceof Error ? err.message : tr('Check the table.', '请核对表格。'));
        }
      }}
    >
      <h2>{tr('Prepare task from table', '从表格准备任务')}</h2>
      <p>
        {input.name} · {table.rows.length} {tr('rows', '行')} ·{' '}
        {task === 'quick' ? 'Quick Audit' : 'Guided LCA'}
      </p>
      <details>
        <summary>{tr('Trying the three-run example?', '正在试用三次实验的合成 CSV？')}</summary>
        <p>
          {tr(
            'Use “synthetic example” as the source, Scenario as the evidence class, and “laboratory preparation and treatment” as the boundary. Try a target of 72 mg. For Guided LCA, select R01, 1,000 g dry production and one catalyst use.',
            '来源填写“合成示例”，证据类别选择“情景”，研究边界填写“实验室制备与处理”，目标表观去除量填写 72 mg。Guided LCA 选择 R01、目标干产量 1000 g、有效使用 1 次。',
          )}
        </p>
      </details>
      <label>
        {tr('Records to use', '使用记录')}
        <select value={row} onChange={(e) => setRow(Number(e.target.value))}>
          {task === 'quick' && (
            <option value={-1}>{tr('All rows as independent runs', '全部行，各为独立实验')}</option>
          )}
          {table.rows.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the immutable source row number identifies each selectable record.
            <option key={i} value={i}>
              {i + 1} · {String(r[table.headers.indexOf(mapping.run.column)] ?? '')}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>{tr('Match columns and source units', '匹配来源列和原单位')}</legend>
        <div className="table-source-fields">
          {fields.map(([key, label, units]) => {
            const name = t(lang, label),
              current = mapping[key];
            return (
              <div key={key}>
                <label htmlFor={'source-' + key}>{name}</label>
                <select
                  id={'source-' + key}
                  required={requiredColumn(key)}
                  value={current.column}
                  onChange={(e) =>
                    setMapping({ ...mapping, [key]: { ...current, column: e.target.value } })
                  }
                >
                  <option value="">
                    {requiredColumn(key)
                      ? tr('Choose a column', '选择来源列')
                      : tr('Not recorded', '未记录')}
                  </option>
                  {table.headers.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
                {units.length > 0 && (
                  <select
                    aria-label={name + ' · ' + tr('unit', '单位')}
                    value={current.unit}
                    onChange={(e) =>
                      setMapping({ ...mapping, [key]: { ...current, unit: e.target.value } })
                    }
                  >
                    {units.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <div className="grid">
        <label>
          {tr('Source of table values', '表中数值来源')}
          <input required name="source" />
        </label>
        <label>
          {tr('Evidence class for table values', '表中数值的证据类别')}
          <select required name="evidence" defaultValue="">
            <option value="">{tr('Choose evidence class', '选择证据类别')}</option>
            {Object.entries({
              measured: tr('Measured', '实测'),
              reported: tr('Reported', '文献报告'),
              scenario: tr('Scenario', '情景'),
              proxy: tr('Proxy', '替代'),
              calculated: tr('Calculated', '计算'),
            }).map(([v, label]) => (
              <option value={v} key={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr('Study boundary', '研究边界')}
          <input required name="boundary" />
        </label>
        <label>
          {tr('Target apparent removal (mg)', '目标表观去除量（mg）')}
          <input required type="number" step="any" min="0" name="target" />
        </label>
        {task === 'guided' && (
          <>
            <label>
              {tr('Target dry production (g)', '目标干产量（g）')}
              <input
                required
                type="number"
                min="0"
                step="any"
                name="production"
                defaultValue="1000"
              />
            </label>
            <label>
              {tr('Effective catalyst uses', '催化剂有效使用次数')}
              <input required type="number" min="1" step="any" name="uses" defaultValue="1" />
            </label>
          </>
        )}
      </div>
      <p>
        {tr(
          'The input includes the listed water, precursor and electricity. Review any additional flows, catalyst recovery and waste treatment before background mapping.',
          '输入涵盖所列用水、前驱体及用电。背景映射前请补核其他流、催化剂回收和废物处理。',
        )}
      </p>
      <label>
        <input type="checkbox" required />{' '}
        {tr(
          'I confirm each selected row represents one run with equal water volumes, exact concentrations, dry catalyst and no additional dosing. I checked the source units and targets.',
          '已核对来源单位与目标量。每条选中记录为单次实验，进出水等体积、浓度为确值、催化剂为干基且无中途补投。',
        )}
      </label>
      {replacing && (
        <p>
          {tr(
            'Applying a different input replaces the current task draft and clears its previous report. Cancel to keep working on it.',
            '应用新输入会替换当前任务草稿并清除对应旧报告。取消可返回原草稿。',
          )}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">{tr('Use as task input', '用作任务输入')}</button>
        <button type="button" onClick={onCancel}>
          {tr('Cancel', '取消')}
        </button>
      </div>
    </form>
  );
}
