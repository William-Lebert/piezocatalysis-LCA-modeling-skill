import { decimalIdentity, jsonText, maxBytes, retainsPrecision, type Cell } from '../io/files';
import type { Table } from '../io/table';
import {
  convert,
  electricity,
  numeric,
  removedMass,
  scale,
  units,
  type Unit,
} from '../science/inventory';
import { t, type Lang, type Pair } from '../site';
import { validateSource } from './handoff';

export type TableTask = 'quick' | 'guided';
export type TableInput = { table: Table; name: string };
type Transfer = TableInput & { task: TableTask };
// One navigation, in this tab only. No file contents in URLs or browser storage.
let transfer: Transfer | undefined;
export function sendTable(value: Transfer) {
  transfer = value;
}
export function takeTable() {
  const value = transfer;
  transfer = undefined;
  return value;
}

const mass = ['g', 'mg', 'kg'];
const volume = ['L', 'mL', 'm3'];
const concentrationUnits = ['mg/L', 'µg/L', 'g/L'];
export const fields = [
  ['run', ['Run ID', '实验编号'], []],
  ['volume_L', ['Common water volume', '进出水共同体积'], volume],
  ['in_mg_L', ['Influent concentration', '进水浓度'], concentrationUnits],
  ['out_mg_L', ['Effluent concentration', '出水浓度'], concentrationUnits],
  ['meter_Wh', ['Metered electricity per run', '每次处理的电表用电量'], ['Wh', 'kWh']],
  ['power_W', ['Treatment power', '处理功率'], ['W', 'kW']],
  ['time_min', ['Treatment duration', '处理时间'], ['min', 'h']],
  ['catalyst_g', ['Dry catalyst dose', '催化剂干投加量'], mass],
  ['yield_g', ['Dry yield per batch', '每批干产量'], mass],
  ['precursor_g', ['Precursor per batch', '每批前驱体'], mass],
  ['prep_kWh', ['Preparation electricity per batch', '每批制备用电'], ['kWh', 'Wh', 'MJ']],
  ['effective_uses', ['Effective uses column', '有效使用次数来源列'], []],
  ['wash_L', ['Wash water per batch', '每批洗水'], volume],
] as const satisfies readonly (readonly [string, Pair, readonly string[]])[];
type Key = (typeof fields)[number][0];
export function requiredColumn(key: Key) {
  return ['run', 'volume_L', 'in_mg_L', 'out_mg_L'].includes(key);
}
export type Mapping = Record<Key, { column: string; unit: string }>;
// Only use explicit unit tokens. A column rename does not rescale any observations.
function headerUnit(header: string) {
  const suffix = header
    .trim()
    .match(
      /(?:^|[\s_([·-])(mg[/_]L|[µμu]g[/_]L|g[/_]L|mL|L|m[³3]|kg|mg|g|kWh|Wh|MJ|kW|W|min|h)[)\]]?$/,
    );
  return suffix?.[1].replace('_', '/').replace(/[uμ]/, 'µ').replace('³', '3');
}

export function unitConflict(table: Table, { column, unit }: Mapping[Key]) {
  if (!column || !unit) return;
  const original = table.originalHeaders?.[table.headers.indexOf(column)];
  for (const header of [original, column]) {
    if (!header) continue;
    const hint = headerUnit(header);
    if (hint && hint !== unit) return { header, hint };
  }
}

export function defaultMapping(table: Table): Mapping {
  const { headers, originalHeaders } = table;
  return Object.fromEntries(
    fields.map(([key, , units]) => {
      let index = headers.indexOf(key);
      if (index < 0) index = originalHeaders?.indexOf(key) ?? -1;
      // Only extend canonical names when the alternative is unambiguous.
      if (index < 0 && units.length) {
        const prefix = key.slice(0, key.indexOf('_') + 1);
        const candidates = headers.flatMap((h, i) =>
          [h, originalHeaders?.[i]].some(
            (name) => name && units.some((unit) => name === prefix + unit.replace('/', '_')),
          )
            ? [i]
            : [],
        );
        if (candidates.length === 1) index = candidates[0];
      }
      const column = headers[index] ?? '';
      const hint = headerUnit(originalHeaders?.[index] ?? column);
      return [key, { column, unit: units.find((u) => u === hint) ?? units[0] ?? '' }];
    }),
  ) as Mapping;
}

export type EnergyMode = 'meter' | 'average' | 'nameplate';
export function activeField(key: Key, mode: EnergyMode | '') {
  if (key === 'meter_Wh') return mode === 'meter';
  if (key === 'time_min' || key === 'power_W') return mode === 'average' || mode === 'nameplate';
  return true;
}
export function nameplateRows(table: Table, mapping: Mapping, row: number) {
  const headers = table.originalHeaders ?? table.headers;
  const power = headers[table.headers.indexOf(mapping.power_W.column)];
  if (!power) return false;
  const rating = /nameplate|(?:^|[ _-])rated(?:$|[ _-])|铭牌|额定/i;
  if (rating.test(power)) return true;
  const basis = headers.indexOf('power_basis');
  if (basis < 0 || !/^power_(k?W)$/.test(power)) return false;
  return table.rows.some((r, i) => (row === -1 || row === i) && rating.test(String(r[basis])));
}
type Study = {
  energyMode?: EnergyMode;
  energyScope?: string;
  source: string;
  boundary: string;
  evidence: string;
  target: number;
  production: number;
  uses: number;
};
export type Preparation = {
  input: TableInput;
  mapping: Mapping;
  study: Study;
  row: number;
  sourceLang: Lang;
};

// Only entries that actually contributed to the applied Quick Audit draft are eligible.
export function sourceRows({ input, mapping, row }: Preparation) {
  const { table } = input;
  const column = table.headers.indexOf(mapping.run.column);
  const rows = new Map<string, number>();
  for (const index of row === -1 ? table.rows.keys() : [row]) {
    const id = String(table.rows[index][column] ?? '').trim();
    if (!id || rows.has(id)) return;
    rows.set(id, index);
  }
  return rows;
}

function missing(cell: Cell | undefined) {
  return cell == null || (typeof cell === 'string' && !cell.trim());
}

function numericCell(cell: Cell, positive: boolean) {
  if (typeof cell !== 'number' && typeof cell !== 'string') throw Error('number');
  const text = String(cell).trim();
  const value = numeric(text, positive);
  if (!retainsPrecision(text, value)) throw Error('precision');
  return value;
}
// Reuse is a scenario assumption. A cycle count alone never establishes effective uses.
export function effectiveUses(table: Table, mapping: Mapping, index: number) {
  const column = table.headers.indexOf(mapping.effective_uses.column);
  const cell = table.rows[index]?.[column];
  if (column < 0 || missing(cell)) return { kind: 'default', value: 1 } as const;
  try {
    const value = numericCell(cell, true);
    if (value >= 1) return { kind: 'table', value } as const;
  } catch {
    // Invalid values must be explicitly corrected, never silently replaced by one.
  }
  return { kind: 'invalid', value: undefined } as const;
}

export function previewPrecursor(
  table: Table,
  mapping: Mapping,
  index: number,
  mass: number | undefined,
  target: string,
  uses: string,
) {
  if (!mass) return;
  const grams = (key: 'catalyst_g' | 'yield_g' | 'precursor_g') => {
    const field = mapping[key];
    const amount = numericCell(
      table.rows[index][table.headers.indexOf(field.column)],
      key !== 'precursor_g',
    );
    return convert(String(amount), field.unit as Unit, 'g');
  };
  try {
    const count = numericCell(uses, true);
    if (count < 1) return;
    const demand = ((numericCell(target, true) / mass) * grams('catalyst_g')) / count;
    return scale(String(grams('yield_g')), String(demand), [
      { name: 'precursor', amount: String(grams('precursor_g')), unit: 'g', linear: true },
    ]).rows[0].value;
  } catch {
    return;
  }
}
// Align decimal places before subtraction. Rounding each side to a Number first can
// turn a true zero into a positive denominator, or erase a small reported change.
function concentration(value: number | null, unit: string) {
  const spec = units[unit as Unit];
  if (value === null || spec?.[0] !== 'concentration') throw Error('concentration');
  const [digits, exponent = '0'] = decimalIdentity(String(value)).split('e');
  // Supported concentration units differ from mg/L by powers of ten.
  const power = Number(exponent) + Math.log10(spec[1]);
  const mgL = Number(digits + 'e' + power);
  if (!Number.isFinite(mgL) || (value !== 0 && mgL === 0)) throw Error('range');
  return { digits: BigInt(digits), power, mgL };
}

function concentrationChange(
  start: ReturnType<typeof concentration>,
  end: ReturnType<typeof concentration>,
) {
  const power = Math.min(start.power, end.power);
  const delta =
    start.digits * 10n ** BigInt(start.power - power) -
    end.digits * 10n ** BigInt(end.power - power);
  const difference = Number(delta + 'e' + power);
  if (delta !== 0n && difference === 0) throw Error('range');
  return difference;
}

// Never write normalized values back to the table.
export function previewRun(
  table: Table,
  mapping: Mapping,
  rowIndex: number,
  mode: EnergyMode | '' = 'average',
) {
  const row = table.rows[Math.max(rowIndex, 0)];
  const cell = (key: Key) => row[table.headers.indexOf(mapping[key].column)];
  const value = (key: Key, unit: Unit) =>
    convert(String(numericCell(cell(key), key === 'volume_L')), mapping[key].unit as Unit, unit);
  const distinct = (keys: Key[]) =>
    new Set(keys.map((key) => mapping[key].column)).size === keys.length;
  let increase: { start: number; end: number } | undefined;
  function water() {
    if (!distinct(['volume_L', 'in_mg_L', 'out_mg_L'])) return;
    try {
      const volume = value('volume_L', 'L');
      const start = concentration(numericCell(cell('in_mg_L'), false), mapping.in_mg_L.unit);
      const end = concentration(numericCell(cell('out_mg_L'), false), mapping.out_mg_L.unit);
      const difference = concentrationChange(start, end);
      if (difference < 0) {
        increase = { start: start.mgL, end: end.mgL };
        return;
      }
      const mass = removedMass(volume, difference);
      return { volume, start: start.mgL, end: end.mgL, mass };
    } catch {
      return;
    }
  }
  function energy() {
    if (!mode) return;
    if (mode === 'meter') {
      try {
        return { kWh: value('meter_Wh', 'kWh'), reading: cell('meter_Wh') };
      } catch {
        return;
      }
    }
    if (!distinct(['power_W', 'time_min'])) return;
    try {
      const power = numericCell(cell('power_W'), false);
      const watts = mapping.power_W.unit === 'kW' ? power * 1000 : power;
      const hours = value('time_min', 'h');
      const kWh = electricity([{ power: String(watts), hours: String(hours) }], true);
      return { kW: watts / 1000, hours, kWh };
    } catch {
      return;
    }
  }
  return {
    id: cell('run'),
    volume: cell('volume_L'),
    duration: cell('time_min'),
    water: water(),
    increase,
    missingMeter: mode === 'meter' && missing(cell('meter_Wh')),
    missingPower: activeField('power_W', mode) && missing(cell('power_W')),
    missingTime: activeField('time_min', mode) && missing(cell('time_min')),
    energy: energy(),
  };
}

export function reviewRows(
  table: Table,
  mapping: Mapping,
  row: number,
  mode: EnergyMode = 'average',
) {
  const findings = [];
  for (const index of row === -1 ? table.rows.keys() : [row]) {
    const preview = previewRun(table, mapping, index, mode);
    if (!preview.water?.mass || !preview.energy || preview.energy.kWh === 0)
      findings.push({ index, ...preview });
  }
  return findings;
}

export function makeTaskInput(
  input: TableInput,
  task: TableTask,
  rowIndex: number,
  mapping: Mapping,
  study: Study,
  lang: Lang,
  // Keep the source annotations of the applied input independent of the current UI.
  sourceLang: Lang = lang,
) {
  if (!(study.target > 0) || (task === 'guided' && !(study.production > 0)))
    throw Error(t(lang, ['Target quantities must be positive.', '目标量必须大于零。']));
  const { table, name } = input;
  const selected = task === 'quick' && rowIndex === -1 ? table.rows.keys() : [rowIndex];
  const mode = study.energyMode ?? 'average';
  if (mode === 'average' && nameplateRows(table, mapping, rowIndex))
    throw Error(
      t(lang, [
        'Use the nameplate scenario or choose a measured column.',
        '请使用铭牌估算情景或改选实测列。',
      ]),
    );
  const indexes = Object.fromEntries(
    fields.map(([key]) => [key, table.headers.indexOf(mapping[key].column)]),
  ) as Record<Key, number>;
  const used = new Set<number>();
  for (const [key, label] of fields) {
    if (!activeField(key, mode)) continue;
    if (task === 'quick' && key === 'effective_uses') continue;
    const index = indexes[key];
    if (index < 0 && !requiredColumn(key)) continue;
    if (index < 0 || used.has(index))
      throw Error(
        t(lang, label) + ' · ' + t(lang, ['Choose a distinct column.', '请选择独立的来源列。']),
      );
    used.add(index);
  }
  const ids = new Set<string>();
  const campaigns = [];
  let size = 0;
  for (const index of selected) {
    const row = table.rows[index];
    const at = t(lang, ['Row ', '行 ']) + (index + 1);
    const idCell = row[indexes.run];
    const id =
      typeof idCell === 'number' || typeof idCell === 'string' ? String(idCell).trim() : '';
    if (!id || ids.has(id) || id.toLowerCase().includes('replace-me'))
      throw Error(at + ' · ' + t(lang, ['Enter a unique run ID.', '请填写唯一的实验编号。']));
    ids.add(id);
    const source =
      study.source + ' · ' + name + ' · ' + t(sourceLang, ['Row ', '行 ']) + (index + 1);
    const declared = (value: number | null, unit: string) => ({
      value,
      unit,
      evidence_class: 'scenario',
      source: study.source,
    });
    const quantity = (key: Exclude<Key, 'run'>, positive = false) => {
      const column = indexes[key];
      const cell = row[column];
      if (!requiredColumn(key) && missing(cell)) {
        return {
          value: null,
          unit: mapping[key].unit,
          evidence_class: study.evidence,
          source:
            source +
            ' · ' +
            (table.headers[column] ?? key) +
            ' · ' +
            t(sourceLang, ['not recorded', '未记录']),
        };
      }
      let value: number;
      try {
        value = numericCell(cell, positive);
      } catch (cause) {
        if (cause instanceof Error && cause.message === 'precision')
          throw Error(
            at +
              ' · ' +
              table.headers[column] +
              ' · ' +
              t(lang, ['Value exceeds supported precision.', '数值超出可保留的精度。']),
          );
        throw Error(
          at +
            ' · ' +
            table.headers[column] +
            ' · ' +
            t(
              lang,
              positive
                ? ['A positive number is required.', '需要正数。']
                : ['A nonnegative number is required.', '需要非负数。'],
            ),
        );
      }
      return {
        value,
        unit: mapping[key].unit,
        evidence_class: study.evidence,
        source: source + ' · ' + (table.originalHeaders ?? table.headers)[column],
      };
    };
    const water = quantity('volume_L', true),
      cin = quantity('in_mg_L'),
      cout = quantity('out_mg_L');
    if (
      task === 'guided' &&
      concentrationChange(
        concentration(cin.value, cin.unit),
        concentration(cout.value, cout.unit),
      ) < 0
    )
      throw Error(
        at +
          ' · ' +
          t(lang, [
            'Effluent exceeds influent. Check concentrations and units.',
            '出水浓度高于进水，请核对浓度与单位。',
          ]),
      );
    const dose = quantity('catalyst_g', true),
      dry = quantity('yield_g', true);
    const prep = [
      {
        activity_id: 'precursor',
        flow_name: 'precursor',
        kind: 'material',
        direction: 'input',
        quantity: quantity('precursor_g'),
      },
      {
        activity_id: 'prep-energy',
        flow_name: 'preparation electricity',
        kind: 'energy',
        direction: 'input',
        quantity: quantity('prep_kWh'),
      },
      {
        activity_id: 'wash',
        flow_name: 'wash water',
        kind: 'material',
        direction: 'input',
        quantity: quantity('wash_L'),
      },
    ];
    const energyInput = (key: 'meter_Wh' | 'power_W') => {
      const q = quantity(key);
      const basis =
        mode === 'nameplate'
          ? t(sourceLang, ['nameplate estimate', '铭牌估算'])
          : mode === 'meter'
            ? t(sourceLang, ['meter per run', '每次电表用电量'])
            : '';
      return {
        ...q,
        evidence_class: mode === 'nameplate' ? 'scenario' : q.evidence_class,
        source: [q.source, basis, study.energyScope].filter(Boolean).join(' · '),
      };
    };
    const energy = {
      activity_id: 'treatment-energy',
      flow_name: 'treatment electricity',
      kind: 'energy',
      direction: 'input',
      ...(mode === 'meter'
        ? { quantity: energyInput('meter_Wh') }
        : { power: energyInput('power_W'), duration: quantity('time_min') }),
    };
    const shared = {
      system: id,
      boundary: study.boundary,
      dry_yield: dry,
      treatment_target: declared(study.target, 'mg'),
    };
    const effluent = { ...cout, qualifier: 'exact' };
    if (task === 'guided') {
      if (!Number.isFinite(study.uses) || study.uses < 1)
        throw Error(t(lang, ['Effective uses must be at least 1.', '有效使用次数至少为 1。']));
      const origin = effectiveUses(table, mapping, index);
      const usesSource =
        origin.kind === 'table' && origin.value === study.uses
          ? source + ' · ' + (table.originalHeaders ?? table.headers)[indexes.effective_uses]
          : origin.kind === 'default' && study.uses === 1
            ? study.source
            : source + ' · ' + t(sourceLang, ['manual effective uses', '手动设定有效使用次数']);
      const draft = {
        ...shared,
        production_target: declared(study.production, 'g'),
        treatment: {
          volume: water,
          influent: cin,
          effluent,
          catalyst_dose: dose,
          effective_uses: {
            ...declared(study.uses, 'uses'),
            source: usesSource,
          },
        },
        flows: [
          ...prep.map((flow) => ({ ...flow, stage: 'preparation', included: true })),
          { ...energy, stage: 'treatment', included: true },
          ...(['input', 'output'] as const).map((direction) => ({
            activity_id: direction === 'input' ? 'feed' : 'effluent',
            flow_name: direction === 'input' ? 'feed water' : 'effluent water',
            direction,
            stage: 'treatment',
            included: true,
            quantity: water,
          })),
        ],
      };
      return validateSource(task, jsonText(draft));
    }
    const campaign = {
      id,
      record: {
        ...shared,
        catalyst_mass_basis: 'dry',
        initial_catalyst: dose,
        final_recovered_destination: 'unknown',
        preparation_activities: prep,
        cycles: [
          {
            cycle_id: '1',
            catalyst_added: declared(0, dose.unit),
            catalyst_loaded: dose,
            catalyst_recovered: declared(null, dose.unit),
            influent_volume: water,
            effluent_volume: water,
            influent_concentration: cin,
            effluent_concentration: effluent,
            activities: [energy],
          },
        ],
      },
    };
    size += JSON.stringify(campaign).length;
    if (size > maxBytes)
      throw Error(
        t(lang, [
          'Task exceeds 1 MiB. Choose one record or split the table.',
          '任务超过 1 MiB。请选择一条记录或拆分表格。',
        ]),
      );
    campaigns.push(campaign);
  }
  const raw = jsonText({ campaigns });
  if (new TextEncoder().encode(raw).length > maxBytes)
    throw Error(
      t(lang, [
        'Task exceeds 1 MiB. Choose one record or split the table.',
        '任务超过 1 MiB。请选择一条记录或拆分表格。',
      ]),
    );
  return validateSource(task, raw);
}
