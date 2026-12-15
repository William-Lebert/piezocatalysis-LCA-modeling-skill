import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { removalExample } from '../content/removal-example';
import { instruments, t, type Instrument, type Lang, type Pair } from '../lib/site';
import {
  InputError,
  type InputReason,
  convert,
  electricity,
  removal,
  scale,
  units,
  type Unit,
  type Segment,
  type Flow,
} from '../lib/science/inventory';
import { download, jsonText } from '../lib/io/files';
import { safeCSV } from '../lib/io/table';

const values = {
  ...removalExample,
  energy: '0.1',
  goal: '150',
  yield: '10',
  target: '100',
  value: '1',
};
const formula = {
  removal: 'm = V × (Cᵢₙ − Cₒᵤₜ); η = 100 × ΔC / Cᵢₙ; runs = target / m',
  energy: 'E = Σ (Pᵢ × tᵢ / 1000)',
  preparation: 's = target / dry yield; qFU = qbatch × s',
  conversion: 'q₂ = q₁ × f₁ / f₂',
};
const keys = {
  mass: ['Apparent removed mass', '表观去除量'],
  runs: ['Runs for target apparent removal', '目标表观去除量所需运行次数'],
  serviceEnergy: ['Electricity for target service', '目标服务用电'],
  percent: ['Apparent removal', '表观去除率'],
  intensity: ['Electricity per removed mass', '单位表观去除量电耗'],
  electricity: ['Batch electricity', '批次电耗'],
  factor: ['Batch scaling factor', '批次缩放因子'],
  quantity: ['Converted quantity', '换算量'],
} satisfies Record<string, Pair>;
type Row = {
  id?: number;
  quantity: string;
  value: number | null;
  unit: string;
  unavailableReasons?: Pair[];
};
type Calculation = { rows: Row[]; substitution?: string };
function displayValue(value: number) {
  return Number(value.toPrecision(9)).toString();
}
function removalCalculation(
  input: typeof values,
  volumeUnit: Unit,
  concentrationUnit: Unit,
  basis: string,
): Calculation {
  const volume = convert(input.volume, volumeUnit, 'L', 'volume');
  const cin = convert(input.cin, concentrationUnit, 'mg/L', 'cin');
  const cout = convert(input.cout, concentrationUnit, 'mg/L', 'cout');
  const r = removal(
    String(volume),
    String(cin),
    String(cout),
    input.energy,
    basis === 'exact',
    input.goal,
  );
  const electricityReasons: Pair[] = input.energy.trim()
    ? []
    : [['Electricity use was not entered.', '未填写用电量。']];
  const intensityReasons = [...electricityReasons];
  const runReasons: Pair[] = input.goal.trim()
    ? []
    : [['Target apparent removal was not entered.', '未填写目标表观去除量。']];
  if (r.mass === 0) {
    intensityReasons.push([
      'Apparent removed mass is zero, so electricity cannot be normalized by mass.',
      '表观去除量为零，无法按质量归一化。',
    ]);
    runReasons.push([
      'Apparent removed mass per batch is zero, so the runs needed to reach the target cannot be calculated.',
      '每批表观去除量为零，无法折算达到目标所需的运行次数。',
    ]);
  }
  const massText = displayValue(r.mass);
  const sign = Number(massText) === r.mass ? '=' : '≈';
  return {
    substitution: `${volume} L × (${cin} − ${cout}) mg/L ${sign} ${massText} mg`,
    rows: [
      { quantity: 'mass', value: r.mass, unit: 'mg' },
      {
        quantity: 'percent',
        value: r.percent,
        unit: '%',
        unavailableReasons: [
          [
            'Influent concentration is zero, so the apparent removal percentage is undefined.',
            '进水浓度为零，无法计算表观去除率。',
          ],
        ],
      },
      {
        quantity: 'intensity',
        value: r.intensity,
        unit: 'kWh/g',
        unavailableReasons: intensityReasons,
      },
      { quantity: 'runs', value: r.runs, unit: '1', unavailableReasons: runReasons },
      {
        quantity: 'serviceEnergy',
        value: r.serviceEnergy,
        unit: 'kWh/FU',
        unavailableReasons: [...electricityReasons, ...runReasons],
      },
    ],
  };
}
const messages: Record<InputReason, Pair> = {
  required: ['Enter a value for this field.', '请填写此项。'],
  nonnegative: ['{field} cannot be negative.', '{field}不能为负。'],
  positive: ['Enter a number greater than zero.', '请输入大于零的数值。'],
  decimal: ['Enter a decimal number, for example 0.5 or 2e3.', '请输入十进制数，例如 0.5 或 2e3。'],
  range: [
    'The value or calculation is outside the numeric range. Check the magnitude and units.',
    '数值或计算结果超出可表示范围，请核对数量级和单位。',
  ],
  basis: [
    'Use exact observations at equal volume. Use the local CLI for corrections or censoring.',
    '此处限相同体积的精确观测；校正或删失数据请使用本地 CLI。',
  ],
  reverse: [
    'Effluent exceeds influent. Check both concentrations.',
    '出水浓度高于进水浓度，请复核两项观测。',
  ],
  meter: ['Use measured electrical input for each segment.', '各时段须使用实测输入电功率。'],
  dimension: [
    'Choose a unit of the same dimension as the other unit.',
    '请选择与另一单位同量纲的单位。',
  ],
  flowUnit: ['Select a mass, volume or energy unit.', '请选择质量、体积或能量单位。'],
};
function Field({
  id,
  label,
  value,
  change,
  error,
  children,
}: {
  id: string;
  label: string;
  value: string;
  change: (value: string) => void;
  error?: string;
  children?: ReactNode;
}) {
  const attrs = {
    id,
    value,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? id + '-error' : undefined,
  };
  return (
    <div>
      <label htmlFor={id}>
        {label}
        {children ? (
          <select {...attrs} onChange={(e) => change(e.target.value)}>
            {children}
          </select>
        ) : (
          <input {...attrs} onChange={(e) => change(e.target.value)} />
        )}
      </label>
      {error && (
        <p className="field-error" id={id + '-error'} role="alert">
          BLOCKED · {error.replace('{field}', label)}
        </p>
      )}
    </div>
  );
}
export default function Calculator({
  lang,
  tool,
  buildSha,
}: {
  lang: Lang;
  tool: Instrument;
  buildSha: string;
}) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const [volumeUnit, setVolumeUnit] = useState<Unit>('L'),
    [concentrationUnit, setConcentrationUnit] = useState<Unit>('mg/L');
  const [v, setV] = useState({ ...values }),
    [from, setFrom] = useState<Unit>('g'),
    [to, setTo] = useState<Unit>('mg');
  const nextId = useRef(1);
  const [segments, setSegments] = useState<(Segment & { id: number })[]>([
      { id: 0, power: '100', hours: '1' },
    ]),
    [flows, setFlows] = useState<(Flow & { id: number })[]>([
      { id: 0, name: 'precursor', amount: '20', unit: 'g', linear: true },
    ]);
  const [basis, setBasis] = useState('exact'),
    [sourceInput, setSource] = useState<string>(),
    [boundaryInput, setBoundary] = useState<string>();
  const source = sourceInput ?? tr('Synthetic example', '合成示例');
  const boundary = boundaryInput ?? tr('Laboratory batch', '实验室单批次');
  const form = useRef<HTMLFormElement>(null);
  // Editing hides the report, but the next successful submission still compares with it.
  const lastRows = useRef<Row[]>([]);
  const [calculation, setCalculation] = useState<
      Calculation & { changed?: Set<string | number> }
    >(),
    [invalid, setInvalid] = useState<InputError>(),
    [notice, setNotice] = useState<Pair>(),
    [copied, setCopied] = useState(false);
  const rows = calculation?.rows;
  const adoptDraft = useEffectEvent(() => {
    const controls = form.current?.elements;
    if (!controls) return;
    const control = (name: string) => controls.namedItem('calc-' + name);
    const read = (name: string, fallback: string) => {
      const element = control(name);
      return element instanceof HTMLInputElement || element instanceof HTMLSelectElement
        ? element.value
        : fallback;
    };

    const draftSource = read('source', source);
    const draftBoundary = read('boundary', boundary);
    if (draftSource !== source) setSource(draftSource);
    if (draftBoundary !== boundary) setBoundary(draftBoundary);

    // Adopt only fields present on this page, including deliberately cleared values.
    const draft = { ...v };
    let valuesChanged = false;
    for (const key of Object.keys(v) as (keyof typeof v)[]) {
      draft[key] = read(key, v[key]);
      if (draft[key] !== v[key]) valuesChanged = true;
    }
    if (valuesChanged) setV(draft);

    if (tool === 'conversion') {
      setFrom(read('from', from) as Unit);
      setTo(read('to', to) as Unit);
      return;
    }

    const draftBasis = read('basis', basis);
    if (draftBasis !== basis) setBasis(draftBasis);
    if (tool === 'energy') {
      const [segment, ...rest] = segments;
      const power = read('segment-0-power', segment.power);
      const hours = read('segment-0-hours', segment.hours);
      if (power !== segment.power || hours !== segment.hours)
        setSegments([{ ...segment, power, hours }, ...rest]);
      return;
    }
    if (tool === 'removal') {
      const draftVolumeUnit = read('volumeUnit', volumeUnit) as Unit;
      const draftConcentrationUnit = read('concentrationUnit', concentrationUnit) as Unit;
      setVolumeUnit(draftVolumeUnit);
      setConcentrationUnit(draftConcentrationUnit);
      // The automatic example must never replace an edited draft or imply confirmation.
      if (
        !valuesChanged &&
        draftSource === source &&
        draftBoundary === boundary &&
        draftVolumeUnit === volumeUnit &&
        draftConcentrationUnit === concentrationUnit &&
        draftBasis === basis &&
        new URLSearchParams(window.location.search).get('example') === 'removal'
      ) {
        const example = removalCalculation(values, 'L', 'mg/L', 'exact');
        lastRows.current = example.rows;
        setCalculation(example);
      }
      return;
    }

    const [first, ...rest] = flows;
    const name = read('flow-0-name', first.name);
    const amount = read('flow-0-amount', first.amount);
    const unit = read('flow-0-unit', first.unit) as Unit;
    const checkbox = control('flow-0-linear');
    const linear = checkbox instanceof HTMLInputElement ? checkbox.checked : first.linear;
    if (
      name !== first.name ||
      amount !== first.amount ||
      unit !== first.unit ||
      linear !== first.linear
    ) {
      setFlows([{ ...first, name, amount, unit, linear }, ...rest]);
    }
  });
  useLayoutEffect(() => {
    // Native controls can take edits before the calculator's script attaches.
    adoptDraft();
  }, []);
  useEffect(() => {
    if (invalid) document.getElementById('calc-' + invalid.field)?.focus();
  }, [invalid]);
  function fieldProps(name: string) {
    return {
      id: 'calc-' + name,
      error: invalid?.field === name ? t(lang, messages[invalid.reason]) : undefined,
    };
  }
  function invalidate() {
    setCalculation(undefined);
    setInvalid(undefined);
    setNotice(undefined);
    setCopied(false);
  }
  function field(key: keyof typeof values, label: string) {
    return (
      <Field
        {...fieldProps(key)}
        label={label}
        value={v[key]}
        change={(s) => setV({ ...v, [key]: s })}
      />
    );
  }
  function reset(sample: boolean) {
    invalidate();
    lastRows.current = [];
    const empty = { ...values };
    if (!sample) for (const k of Object.keys(empty) as (keyof typeof values)[]) empty[k] = '';
    setV(empty);
    setVolumeUnit('L');
    setConcentrationUnit('mg/L');
    setFrom('g');
    setTo('mg');
    setBasis(sample ? 'exact' : 'unconfirmed');
    setSource(sample ? undefined : '');
    setBoundary(sample ? undefined : '');
    setSegments([{ id: 0, power: sample ? '100' : '', hours: sample ? '1' : '' }]);
    setFlows([
      {
        id: 0,
        name: sample ? 'precursor' : '',
        amount: sample ? '20' : '',
        unit: 'g',
        linear: sample,
      },
    ]);
  }
  function compute() {
    invalidate();
    try {
      let result: Calculation;
      if (tool === 'removal') {
        result = removalCalculation(v, volumeUnit, concentrationUnit, basis);
      } else if (tool === 'energy') {
        result = {
          rows: [
            {
              quantity: 'electricity',
              value: electricity(segments, basis === 'exact'),
              unit: 'kWh',
            },
          ],
        };
      } else if (tool === 'preparation') {
        const r = scale(v.yield, v.target, flows);
        result = {
          rows: [
            { quantity: 'factor', value: r.factor, unit: '1' },
            ...r.rows.map((f, i) => ({
              id: flows[i].id,
              quantity: f.name,
              value: f.value,
              unit: f.unit,
            })),
          ],
        };
      } else
        result = { rows: [{ quantity: 'quantity', value: convert(v.value, from, to), unit: to }] };
      if (!source.trim()) throw new InputError('source', 'required');
      if (!boundary.trim()) throw new InputError('boundary', 'required');
      const previous = new Map(lastRows.current.map((row) => [row.id ?? row.quantity, row.value]));
      const changed = new Set<string | number>();
      for (const row of result.rows) {
        const key = row.id ?? row.quantity;
        const before = previous.get(key);
        if (
          before !== undefined &&
          row.value !== null &&
          (before === null || displayValue(before) !== displayValue(row.value))
        ) {
          changed.add(key);
        }
      }
      lastRows.current = result.rows;
      setCalculation({ ...result, changed });
    } catch (e) {
      if (e instanceof InputError) setInvalid(e);
      else throw e;
    }
  }
  const fu =
    tool === 'preparation'
      ? v.target + ' g'
      : tool === 'removal'
        ? v.goal.trim()
          ? v.goal + ' mg ' + tr('apparent removal', '表观去除')
          : v.volume + ' ' + volumeUnit
        : tool === 'energy'
          ? tr('One declared batch', '一个声明批次')
          : tr('Stated input quantity', '所填输入量');
  const inputs =
    tool === 'removal'
      ? {
          volume: v.volume,
          volume_unit: volumeUnit,
          cin: v.cin,
          cout: v.cout,
          concentration_unit: concentrationUnit,
          electricity_kWh: v.energy,
          target_removed_mg: v.goal,
          basis,
        }
      : tool === 'energy'
        ? {
            segments: segments.map(({ power, hours }) => ({ power, hours })),
            power_unit: 'W',
            time_unit: 'h',
            basis,
          }
        : tool === 'preparation'
          ? {
              dry_yield_g: v.yield,
              target_g: v.target,
              flows: flows.map(({ name, amount, unit, linear }) => ({
                name,
                amount,
                unit,
                linear,
              })),
            }
          : { value: v.value, from, to };
  const warning =
    tool === 'removal'
      ? tr(
          'Apparent removal includes possible adsorption. Mineralization requires separate evidence. Zero removal prevents mass normalization.',
          '表观去除可能包含吸附。矿化需独立证据；零去除量无法按质量归一化。',
        )
      : tool === 'preparation'
        ? tr(
            'Unknown or unconfirmed linear flows remain null. Document losses, wastes and exclusions separately.',
            '未知或未确认线性缩放的流保留 null。损耗、废物及排除项分别记录。',
          )
        : tr(
            'Foreground inventory only. Review source and measurement basis.',
            '仅前景清单，请核对来源与计量依据。',
          );
  const report = {
    schemaVersion: 'piezolca.web-calculation/1',
    version: '0.1.0',
    tool,
    inputs,
    source,
    boundary,
    functional_unit: fu,
    formula: formula[tool],
    warning,
    rows: rows?.map(({ quantity, value, unit }) => ({ quantity, value, unit })),
    build_git_sha: buildSha,
  };
  const unitSelect = (
    name: string,
    label: string,
    value: Unit,
    change: (u: Unit) => void,
    choices = Object.keys(units),
  ) => (
    <Field
      {...fieldProps(name)}
      label={label}
      value={value}
      change={(unit) => change(unit as Unit)}
    >
      {choices.map((u) => (
        <option key={u}>{u}</option>
      ))}
    </Field>
  );
  return (
    <>
      <p className="formula">
        <span>{tr('Equation', '计算式')}</span>
        <code>{formula[tool]}</code>
      </p>
      {calculation?.substitution && (
        <p className="formula">
          <span>{t(lang, keys.mass)}</span>
          <code>{calculation.substitution}</code>
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={() => reset(true)}>
          {tr('Load synthetic example', '载入合成示例')}
        </button>
        <button type="button" onClick={() => reset(false)}>
          {tr('Reset', '重置')}
        </button>
      </div>
      <form
        ref={form}
        className="parameter-sheet"
        onChange={invalidate}
        onSubmit={(e) => {
          e.preventDefault();
          compute();
        }}
      >
        {tool === 'removal' && (
          <>
            <div className="grid">
              {field('volume', tr('Common volume', '进出水共同体积'))}
              {unitSelect('volumeUnit', tr('Volume unit', '体积单位'), volumeUnit, setVolumeUnit, [
                'mL',
                'L',
                'm3',
              ])}
              {unitSelect(
                'concentrationUnit',
                tr('Concentration unit', '浓度单位'),
                concentrationUnit,
                setConcentrationUnit,
                ['µg/L', 'mg/L', 'g/L'],
              )}
              {field('cin', tr('Influent concentration', '进水浓度'))}
              {field('cout', tr('Effluent concentration', '出水浓度'))}
              {field(
                'goal',
                tr('Target apparent removal (mg, optional)', '目标表观去除量（mg，可留空）'),
              )}
              {field('energy', tr('Optional measured electricity (kWh)', '实测用电，可留空 (kWh)'))}
            </div>
            <Field
              {...fieldProps('basis')}
              label={tr('Observation basis', '观测依据')}
              value={basis}
              change={setBasis}
            >
              <option value="exact">
                {tr(
                  'Equal volumes, exact concentrations, no corrections',
                  '同体积、精确浓度、无校正',
                )}
              </option>
              <option value="unconfirmed">
                {tr('Variable volume, censoring or adjustments', '体积变化、删失或需校正')}
              </option>
            </Field>
          </>
        )}
        {tool === 'energy' && (
          <>
            <Field
              {...fieldProps('basis')}
              label={tr('Power basis', '功率依据')}
              value={basis}
              change={setBasis}
            >
              <option value="exact">{tr('Measured electrical input', '实测输入电功率')}</option>
              <option value="unconfirmed">
                {tr('Rated, acoustic or unknown', '额定、声学输出或未知')}
              </option>
            </Field>
            {segments.map((s, i) => (
              <fieldset key={s.id}>
                <legend>
                  {tr('Segment', '时段')} {i + 1}
                </legend>
                <div className="grid">
                  {(['power', 'hours'] as const).map((k) => (
                    <Field
                      {...fieldProps(`segment-${i}-${k}`)}
                      key={k}
                      label={
                        k === 'power'
                          ? tr('Input power (W)', '输入功率 (W)')
                          : tr('Duration (h)', '运行时长 (h)')
                      }
                      value={s[k]}
                      change={(value) =>
                        setSegments(segments.map((x, j) => (i === j ? { ...x, [k]: value } : x)))
                      }
                    />
                  ))}
                </div>
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      invalidate();
                      setSegments(segments.filter((_, j) => i !== j));
                    }}
                  >
                    {tr('Remove segment', '移除此时段')}
                  </button>
                )}
              </fieldset>
            ))}
            <button
              type="button"
              onClick={() => {
                invalidate();
                setSegments([...segments, { id: nextId.current++, power: '', hours: '' }]);
              }}
            >
              {tr('Add segment', '添加时段')}
            </button>
          </>
        )}
        {tool === 'preparation' && (
          <>
            <div className="grid">
              {field('yield', tr('Effective dry yield (g)', '有效干产量 (g)'))}
              {field('target', tr('Target catalyst mass (g)', '目标催化剂质量 (g)'))}
            </div>
            {flows.map((f, i) => {
              const upd = (patch: Partial<Flow>) =>
                setFlows(flows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <fieldset key={f.id}>
                  <legend>
                    {tr('Batch input', '批次投入')} {i + 1}
                  </legend>
                  <div className="grid">
                    <Field
                      {...fieldProps(`flow-${i}-name`)}
                      label={tr('Flow name', '流名称')}
                      value={f.name}
                      change={(name) => upd({ name })}
                    />
                    <Field
                      {...fieldProps(`flow-${i}-amount`)}
                      label={tr('Amount (blank = unknown)', '用量（空白为未知）')}
                      value={f.amount}
                      change={(amount) => upd({ amount })}
                    />
                    {unitSelect(
                      `flow-${i}-unit`,
                      tr('Flow unit', '流单位'),
                      f.unit,
                      (unit) => upd({ unit }),
                      Object.keys(units).filter((k) =>
                        ['mass', 'volume', 'energy'].includes(units[k as Unit][0]),
                      ),
                    )}
                  </div>
                  <label>
                    <input
                      id={`calc-flow-${i}-linear`}
                      type="checkbox"
                      checked={f.linear}
                      onChange={(e) => upd({ linear: e.target.checked })}
                    />{' '}
                    {tr('Linear scaling supported', '已确认可线性缩放')}
                  </label>
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        invalidate();
                        setFlows(flows.filter((_, j) => j !== i));
                      }}
                    >
                      {tr('Remove flow', '移除此流')}
                    </button>
                  )}
                </fieldset>
              );
            })}
            <button
              type="button"
              onClick={() => {
                invalidate();
                setFlows([
                  ...flows,
                  { id: nextId.current++, name: '', amount: '', unit: 'g', linear: false },
                ]);
              }}
            >
              {tr('Add flow', '添加投入')}
            </button>
          </>
        )}
        {tool === 'conversion' && (
          <div className="grid">
            {field('value', tr('Quantity', '数量'))}
            {unitSelect('from', tr('From unit', '原始单位'), from, setFrom)}
            {unitSelect('to', tr('To unit', '目标单位'), to, setTo)}
          </div>
        )}
        <div className="grid">
          <Field
            {...fieldProps('source')}
            label={tr('Source and assumptions', '来源与假设')}
            value={source}
            change={setSource}
          />
          <Field
            {...fieldProps('boundary')}
            label={tr('System boundary', '系统边界')}
            value={boundary}
            change={setBoundary}
          />
        </div>
        <button type="submit">{tr('Calculate', '计算')}</button>
      </form>
      {notice && <p role="alert">{t(lang, notice)}</p>}
      {rows && (
        <section className="box result-sheet" aria-live="polite">
          <h2>{tr('Result', '结果')}</h2>
          <p>
            {t(lang, instruments[tool])} · {fu} · web 0.1.0
          </p>
          <table>
            <thead>
              <tr>
                {[tr('Quantity', '指标'), tr('Amount', '数值'), tr('Unit', '单位')].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id ?? r.quantity}>
                  <td>
                    {r.id === undefined && Object.hasOwn(keys, r.quantity)
                      ? t(lang, keys[r.quantity as keyof typeof keys])
                      : r.quantity}
                  </td>
                  <td>
                    <span
                      className={
                        calculation?.changed?.has(r.id ?? r.quantity)
                          ? 'result-value changed'
                          : 'result-value'
                      }
                    >
                      {r.value === null ? tr('Unavailable', '不可用') : displayValue(r.value)}
                    </span>
                    {r.value === null &&
                      r.unavailableReasons?.map((reason) => (
                        <small className="result-reason" key={reason[0]}>
                          {t(lang, reason)}
                        </small>
                      ))}
                  </td>
                  <td>{r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{warning}</p>
          <p>
            {tr(
              'Display: 9 significant digits. Exports retain the calculated precision.',
              '显示 9 位有效数字，导出保留计算精度。',
            )}
          </p>
          <div className="actions">
            <button type="button" onClick={() => download(tool + '.json', jsonText(report))}>
              JSON ↓
            </button>
            <button
              type="button"
              onClick={() =>
                download(
                  tool + '.csv',
                  safeCSV({
                    headers: [
                      'quantity',
                      'value',
                      'unit',
                      'tool',
                      'version',
                      'source',
                      'boundary',
                      'functional_unit',
                      'formula',
                      'warning',
                      'inputs',
                      'build_git_sha',
                    ],
                    rows: rows.map((r) => [
                      r.quantity,
                      r.value,
                      r.unit,
                      tool,
                      report.version,
                      source,
                      boundary,
                      fu,
                      formula[tool],
                      warning,
                      JSON.stringify(inputs),
                      report.build_git_sha,
                    ]),
                  }),
                  'text/csv;charset=utf-8',
                )
              }
            >
              CSV ↓
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(jsonText(report));
                  setCopied(true);
                } catch {
                  setNotice(['Use the JSON download.', '请使用 JSON 下载。']);
                }
              }}
            >
              {copied ? tr('Copied', '已复制') : tr('Copy result', '复制结果')}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
