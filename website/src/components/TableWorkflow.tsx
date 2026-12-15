import { useEffect, useMemo, useRef, useState } from 'react';
import { retainsPrecision } from '../lib/io/files';
import { t, type Lang } from '../lib/site';
import {
  activeField,
  nameplateRows,
  type EnergyMode,
  defaultMapping,
  effectiveUses,
  previewPrecursor,
  previewRun,
  reviewRows,
  type Preparation,
  unitConflict,
  type Mapping,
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
  initial,
  fromAudit,
  onApply,
  onCancel,
}: {
  input: TableInput;
  task: TableTask;
  lang: Lang;
  replacing: boolean;
  initial?: Preparation;
  fromAudit: boolean;
  onApply: (raw: string, prepared: Preparation) => void;
  onCancel: () => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [mapping, setMapping] = useState(() => initial?.mapping ?? defaultMapping(input.table));
  const [row, setRow] = useState(initial?.row ?? (task === 'quick' ? -1 : 0));
  const [inspect, setInspect] = useState(-1);
  const study = initial?.study;
  const [editedUses, setEditedUses] = useState<string | undefined>(
    study?.uses ? String(study.uses) : undefined,
  );
  const [target, setTarget] = useState(String(study?.target ?? ''));
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const [error, setError] = useState('');
  const [replacementError, setReplacementError] = useState(false);
  const { table } = input;
  const nameplate = useMemo(() => nameplateRows(table, mapping, row), [table, mapping, row]);
  const [mode, setMode] = useState<EnergyMode | ''>(
    () =>
      study?.energyMode ??
      (mapping.meter_Wh.column
        ? mapping.power_W.column
          ? ''
          : 'meter'
        : nameplate
          ? ''
          : 'average'),
  );
  const [scope, setScope] = useState(study?.energyScope ?? '');
  const invalidBasis = mode === 'average' && nameplate;
  const [overrides, setOverrides] = useState<Partial<Record<keyof Mapping, boolean>>>({});
  const conflict = fields.find(
    ([key]) => activeField(key, mode) && !overrides[key] && unitConflict(table, mapping[key]),
  );
  const blocked = !!conflict || fields.some(([key]) => requiredColumn(key) && !mapping[key].column);
  const findings = useMemo(
    () => (blocked || !mode || invalidBasis ? [] : reviewRows(table, mapping, row, mode)),
    [blocked, table, mapping, row, mode, invalidBasis],
  );
  const selected = row === -1 ? inspect : row;
  const { id, water, energy, volume, duration, increase, missingPower, missingTime } = previewRun(
    table,
    mapping,
    selected,
    invalidBasis ? '' : mode,
  );
  const origin = effectiveUses(table, mapping, row);
  const uses = editedUses ?? String(origin.value ?? '');
  const precursor =
    task === 'guided' && !blocked
      ? previewPrecursor(table, mapping, row, water?.mass, target, uses)
      : undefined;
  const column = (key: keyof Mapping) => {
    const name = mapping[key].column;
    return table.originalHeaders?.[table.headers.indexOf(name)] ?? name;
  };
  function reasons(item: ReturnType<typeof previewRun>) {
    const messages = [];
    if (item.increase) messages.push(tr('Effluent exceeds influent', '出水高于进水'));
    else if (!item.water) messages.push(tr('Check water data', '核对水量和浓度'));
    else if (item.water.mass === 0) messages.push(tr('Zero removal', '去除量为零'));
    if (item.missingMeter) messages.push(tr('Meter reading missing', '电表用电量缺测'));
    if (mode === 'meter' && item.energy?.kWh === 0)
      messages.push(tr('Meter reading is 0', '电表用电量为 0'));
    if (item.missingPower) messages.push(tr('Power missing', '功率缺测'));
    if (item.missingTime) messages.push(tr('Duration missing', '时长缺测'));
    if (item.energy?.kW === 0) messages.push(tr('Recorded power is 0', '功率记录为 0'));
    if (!item.energy && !item.missingMeter && !item.missingPower && !item.missingTime)
      messages.push(tr('Check energy data', '核对用电数据'));
    return messages.join(' · ');
  }
  const display = (n: number) => Number(n.toPrecision(10));
  function change(key: keyof Mapping, value: Mapping[keyof Mapping]) {
    setInspect(-1);
    setOverrides({ ...overrides, [key]: false });
    setError('');
    if (key === 'effective_uses') setEditedUses(undefined);
    setMapping({ ...mapping, [key]: value });
  }
  return (
    <form
      className="box table-workflow"
      onSubmit={(event) => {
        event.preventDefault();
        if (!mode || invalidBasis) {
          document.getElementById('energy-mode')?.focus();
          return;
        }
        if (conflict) {
          document.getElementById('unit-' + conflict[0])?.focus();
          return;
        }
        const values = new FormData(event.currentTarget);
        const text = (name: string) => String(values.get(name) ?? '').trim();
        if (!text('source') || !text('boundary')) {
          setError(tr('Enter the source and study boundary.', '请填写来源和研究边界。'));
          return;
        }
        try {
          const parameters = {
            energyMode: mode,
            energyScope: scope.trim(),
            source: text('source'),
            boundary: text('boundary'),
            evidence: text('evidence'),
            target: Number(text('target')),
            production: Number(text('production')),
            uses: Number(text('uses')),
          };
          if (task === 'guided' && !retainsPrecision(text('uses'), parameters.uses)) {
            setError(
              tr('Effective uses exceed supported precision.', '有效使用次数超出可保留的精度。'),
            );
            event.currentTarget.querySelector<HTMLInputElement>('[name=uses]')?.focus();
            return;
          }
          const sourceLang = initial?.sourceLang ?? lang;
          const raw = makeTaskInput(input, task, row, mapping, parameters, lang, sourceLang);
          onApply(raw, { input, mapping, row, study: parameters, sourceLang });
        } catch (err) {
          setError(err instanceof Error ? err.message : tr('Check the table.', '请核对表格。'));
        }
      }}
    >
      <h2 tabIndex={-1} ref={title}>
        {tr('Prepare task from table', '从表格准备任务')}
      </h2>
      <p>
        {input.name} · {table.rows.length} {tr('rows', '行')} ·{' '}
        {task === 'quick' ? 'Quick Audit' : 'Guided LCA'}
      </p>
      {fromAudit && (
        <p role="status">
          {tr(
            'From Quick Audit. Confirm the run, dry production and catalyst uses before applying.',
            '来自 Quick Audit。应用前请确认实验、目标干产量和催化剂使用次数。',
          )}
        </p>
      )}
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
        <select
          value={row}
          onChange={(e) => {
            setEditedUses(undefined);
            setRow(Number(e.target.value));
            setInspect(-1);
            setError('');
          }}
        >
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
        <legend>{tr('Treatment electricity per run', '每次处理用电')}</legend>
        <label>
          {tr('Electricity basis', '用电依据')}
          <select
            id="energy-mode"
            required
            value={mode}
            aria-invalid={invalidBasis || undefined}
            onChange={(e) => {
              setMode(e.target.value as EnergyMode | '');
              setInspect(-1);
              setError('');
              setOverrides((prev) => ({
                ...prev,
                power_W: false,
                time_min: false,
                meter_Wh: false,
              }));
            }}
          >
            <option value="">{tr('Choose one basis', '请选择一种依据')}</option>
            <option value="meter">
              {tr('Metered energy (Wh or kWh)', '电表用电量（Wh 或 kWh）')}
            </option>
            <option value="average">
              {tr('Average electrical input × duration', '平均输入功率 × 时长')}
            </option>
            <option value="nameplate">
              {tr('Nameplate × duration (scenario)', '铭牌功率 × 时长（情景估算）')}
            </option>
          </select>
        </label>
        {!mode && mapping.meter_Wh.column && (
          <p role="status">
            {tr(
              'Both meter and power columns were found. Select one.',
              '同时发现电表用电量与功率列，请选择一种。',
            )}
          </p>
        )}
        {nameplate && mode !== 'meter' && mode !== 'nameplate' && (
          <p role="alert" className="amount-conflict">
            {tr(
              'Power marked as nameplate. Choose the meter, another power column or the nameplate scenario.',
              '功率标注为铭牌值。请选择电表用电量、其他功率列或铭牌估算情景。',
            )}
          </p>
        )}
        {mode === 'nameplate' && (
          <p className="amount-conflict">
            {tr(
              'Power will be recorded as a scenario even if other data are measured.',
              '铭牌功率将标为情景值，即使其他数据是实测值。',
            )}
          </p>
        )}
        {mode === 'meter' && (
          <p>
            {tr(
              'Use the change in the meter reading over one run. Do not add power × time or count the pump twice.',
              '填写单次处理起止读数之差。不要再加功率乘时长或重复计算泵耗电。',
            )}
          </p>
        )}
        <label>
          {tr('Equipment and interval covered', '设备范围和计量时段')}
          <input
            name="energyScope"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            placeholder={tr('e.g. entire system including pump, 30 min', '例如整机含泵，30 分钟')}
          />
        </label>
      </fieldset>
      <fieldset>
        <legend>{tr('Match columns and source units', '匹配来源列和原单位')}</legend>
        <div className="table-source-fields">
          {fields.map(([key, label, units]) => {
            if (!activeField(key, mode)) return null;
            const name = t(lang, label),
              current = mapping[key],
              warning = unitConflict(table, current);
            return (
              <div key={key}>
                <label htmlFor={'source-' + key}>{name}</label>
                <select
                  id={'source-' + key}
                  required={requiredColumn(key)}
                  value={current.column}
                  onChange={(e) => change(key, { ...current, column: e.target.value })}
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
                    id={'unit-' + key}
                    aria-invalid={warning && !overrides[key] ? true : undefined}
                    aria-describedby={warning ? 'warning-' + key : undefined}
                    aria-label={name + ' · ' + tr('unit', '单位')}
                    value={current.unit}
                    onChange={(e) => change(key, { ...current, unit: e.target.value })}
                  >
                    {units.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                )}
                {warning && (
                  <div className="unit-warning">
                    <p id={'warning-' + key} role={overrides[key] ? 'status' : 'alert'}>
                      {tr('Column ', '列 ')}
                      <bdi>{warning.header}</bdi>
                      {tr(' suggests ', ' 提示单位为 ')}
                      {warning.hint}
                      {tr(', but you selected ', '，当前选择 ')}
                      {current.unit}
                      {tr('. Check the original record.', '。请核对原始记录。')}
                    </p>
                    <label>
                      <input
                        type="checkbox"
                        checked={!!overrides[key]}
                        onChange={(e) => setOverrides({ ...overrides, [key]: e.target.checked })}
                      />{' '}
                      {tr('I verified the source and will use ', '我已核对原始记录，仍使用 ')}
                      {current.unit}
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      {findings.length > 0 && (
        <section className="row-review">
          <h3>
            {tr('Rows to review', '待核对记录')} · {findings.length} /{' '}
            {row === -1 ? table.rows.length : 1}
          </h3>
          {row === -1 && findings.length > 5 ? (
            <label>
              {tr(
                'Inspect a row below. All runs remain selected.',
                '选择下方预览记录，仍将使用全部实验。',
              )}
              <select value={inspect} onChange={(e) => setInspect(Number(e.target.value))}>
                <option value={-1}>{tr('First row', '首行')}</option>
                {findings.map((item) => (
                  <option key={item.index} value={item.index}>
                    {item.index + 1} · {String(item.id ?? '')} · {reasons(item)}
                  </option>
                ))}
              </select>
            </label>
          ) : row !== -1 ? (
            <p>{reasons(findings[0])}</p>
          ) : (
            <p>
              {tr(
                'Inspect a row below. All runs remain selected.',
                '选择下方预览记录，仍将使用全部实验。',
              )}
            </p>
          )}
          {row === -1 && findings.length <= 5 && (
            <ul>
              {findings.map((item) => (
                <li key={item.index}>
                  <button type="button" onClick={() => setInspect(item.index)}>
                    {item.index + 1} · <bdi>{String(item.id ?? '')}</bdi> · {reasons(item)}
                  </button>
                </li>
              ))}
              {inspect !== -1 && (
                <li>
                  <button type="button" onClick={() => setInspect(-1)}>
                    {tr('Back to first row', '返回首行')}
                  </button>
                </li>
              )}
            </ul>
          )}
          {task === 'quick' && (
            <p>
              {tr(
                'Quick Audit keeps the observations. Scaling requires positive removal.',
                'Quick Audit 保留原始观测。仅正去除量可按目标折算。',
              )}
            </p>
          )}
        </section>
      )}
      <section className="run-preview" aria-live="polite">
        <h3>
          {tr('Calculation preview', '计算预览')} · {tr('Row ', '行 ')}
          {Math.max(0, selected) + 1} {id != null && <bdi>{String(id)}</bdi>}
        </h3>
        {conflict ? (
          <p>
            {tr(
              'Resolve the unit conflicts above to see the preview.',
              '请先核对上方的单位冲突，再查看预览。',
            )}
          </p>
        ) : (
          <>
            <p>
              {tr('Apparent removal', '表观去除量')} ·{' '}
              {water ? (
                <strong>
                  {mapping.volume_L.unit !== 'L' && (
                    <>
                      {String(volume)} {mapping.volume_L.unit} →{' '}
                    </>
                  )}
                  {water.volume} L × ({water.start} − {water.end}) mg/L = {display(water.mass)} mg
                </strong>
              ) : increase ? (
                <strong>
                  {tr('Effluent exceeds influent', '出水高于进水')} · {increase.end} &gt;{' '}
                  {increase.start} mg/L
                </strong>
              ) : (
                tr(
                  'Check volume, concentrations and column selection.',
                  '请核对体积、进出水浓度和所选列。',
                )
              )}
            </p>
            <p>
              {tr('Treatment electricity', '处理用电')} ·{' '}
              {!mode || invalidBasis ? (
                tr('Choose a valid electricity basis above.', '请先选择有效的用电依据。')
              ) : mode === 'meter' ? (
                energy ? (
                  <strong>
                    {String(energy.reading)} {mapping.meter_Wh.unit} = {display(energy.kWh)} kWh
                    {energy.kWh === 0 && tr(' · recorded zero', ' · 记录为零')}
                  </strong>
                ) : (
                  tr(
                    'Check the meter reading. Missing values are not zero.',
                    '请核对电表用电量，缺测值不按零计算。',
                  )
                )
              ) : energy && energy.kW !== undefined ? (
                <strong>
                  {mapping.time_min.unit !== 'h' && (
                    <>
                      {String(duration)} {mapping.time_min.unit} = {display(energy.hours)} h ·{' '}
                    </>
                  )}
                  {display(energy.kW)} kW × {display(energy.hours)} h = {display(energy.kWh)} kWh
                </strong>
              ) : (
                tr(
                  'Check power and duration. Missing values are not zero.',
                  '请核对功率和时长，缺测值不按零计算。',
                )
              )}
            </p>
            {(increase || water?.mass === 0) && (
              <p>
                {column('in_mg_L')} / {column('out_mg_L')} ·{' '}
                {tr(
                  'No positive removal. Target scaling is unavailable.',
                  '表观去除量非正，无法按目标折算。',
                )}
              </p>
            )}
            {missingPower && (
              <p>
                {tr('Power missing', '功率缺测')} ·{' '}
                {column('power_W') || tr('No column selected', '未选择列')}
              </p>
            )}
            {missingTime && (
              <p>
                {tr('Duration missing', '时长缺测')} ·{' '}
                {column('time_min') || tr('No column selected', '未选择列')}
              </p>
            )}
            {energy?.kW === 0 && (
              <p>
                {tr('Recorded power is 0', '功率记录为 0')} · {column('power_W')}
              </p>
            )}
            <small>
              {mode === 'meter'
                ? tr(
                    'Assumes equal water volumes and exact concentrations.',
                    '按等体积和浓度确值预览。',
                  )
                : mode === 'nameplate'
                  ? tr(
                      'Scenario estimate only. Check actual electricity with a meter.',
                      '仅为情景估算，请用电表核实实际用电。',
                    )
                  : tr(
                      'Assumes equal water volumes, exact concentrations and average electrical input. A nameplate rating alone cannot establish actual use.',
                      '按等体积、浓度确值和平均输入功率预览。仅凭铭牌功率无法确定实际用电。',
                    )}
            </small>
          </>
        )}
      </section>
      <div className="grid">
        <label>
          {tr('Source of table values', '表中数值来源')}
          <input required name="source" defaultValue={study?.source} />
        </label>
        <label>
          {tr('Evidence class for table values', '表中数值的证据类别')}
          <select required name="evidence" defaultValue={study?.evidence ?? ''}>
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
          <input required name="boundary" defaultValue={study?.boundary} />
        </label>
        <label>
          {tr('Target apparent removal (mg)', '目标表观去除量（mg）')}
          <input
            required
            type="number"
            step="any"
            min="0"
            name="target"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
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
                defaultValue={study?.production || 1000}
              />
            </label>
            <label>
              {tr('Effective catalyst uses', '催化剂有效使用次数')}
              <input
                required
                type="number"
                min="1"
                step="any"
                name="uses"
                aria-describedby="uses-source"
                value={uses}
                onChange={(e) => setEditedUses(e.target.value)}
              />
            </label>
          </>
        )}
      </div>
      {task === 'guided' && (
        <div id="uses-source" aria-live="polite">
          <bdi>{String(id ?? '')}</bdi> · {tr('Effective uses', '有效使用次数')} ·{' '}
          {origin.kind === 'default' ? (
            tr('Missing from data, default assumption 1', '未提供，默认假设为 1')
          ) : (
            <>
              <bdi>{column('effective_uses')}</bdi> ·{' '}
              {origin.value ??
                tr(
                  'Invalid value. Enter a value of at least 1.',
                  '原值无效，请填写至少为 1 的数值。',
                )}
            </>
          )}
          {uses && Number(uses) !== origin.value && (
            <strong>
              {' '}
              · {tr('Manual assumption', '手动假设')} {uses}
            </strong>
          )}
          {precursor != null && (
            <p>
              {tr('Estimated precursor for target', '目标前驱体预览')} · {display(precursor)} g
            </p>
          )}
        </div>
      )}
      <p>
        {tr(
          'The input includes the listed water, precursor and electricity. Review any additional flows, catalyst recovery and waste treatment before background mapping.',
          '输入涵盖所列用水、前驱体及用电。背景映射前请补核其他流、催化剂回收和废物处理。',
        )}
      </p>
      <label>
        <input
          key={JSON.stringify([
            task,
            row,
            mode,
            scope,
            mapping.meter_Wh,
            mapping.power_W,
            mapping.time_min,
            mapping.effective_uses.column,
            uses,
          ])}
          type="checkbox"
          required
        />{' '}
        {tr(
          'I confirm each selected row represents one run with equal water volumes, exact concentrations, dry catalyst and no additional dosing. I checked the source units and targets.',
          '已核对来源单位与目标量。每条选中记录为单次实验，进出水等体积、浓度为确值、催化剂为干基且无中途补投。',
        )}
        {task === 'guided' &&
          tr(' I confirm the effective uses assumption.', ' 我已确认有效使用次数假设。')}
      </label>
      {replacing && (
        <p>
          {tr(
            'Applying a different input replaces the current task draft and clears its previous report. Cancel to keep working on it.',
            '应用新输入会替换当前任务草稿并清除对应旧报告。取消可返回原草稿。',
          )}
        </p>
      )}
      {fromAudit && replacing && (
        <>
          <label>
            <input
              type="checkbox"
              required
              aria-invalid={replacementError || undefined}
              aria-describedby={replacementError ? 'replacement-error' : undefined}
              onInvalid={(event) => {
                // Keep the required constraint without a native popup over the action buttons.
                event.preventDefault();
                const box = event.currentTarget;
                if (box.form?.querySelector(':invalid') === box) {
                  setReplacementError(true);
                  box.focus();
                }
              }}
              onChange={() => setReplacementError(false)}
            />{' '}
            {tr(
              'I have reviewed the existing Guided LCA task and agree to replace it if the input changes.',
              '我已核对现有 Guided LCA 任务，同意在输入变化时替换它。',
            )}
          </label>
          {replacementError && (
            <p id="replacement-error" role="alert">
              {tr(
                'Confirm replacement of the Guided LCA draft or cancel to keep it.',
                '请确认替换 Guided LCA 草稿，或点“取消”保留原草稿。',
              )}
            </p>
          )}
        </>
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
