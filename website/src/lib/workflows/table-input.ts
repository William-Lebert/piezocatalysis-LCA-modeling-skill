import { jsonText, maxBytes, retainsPrecision, type Cell } from '../io/files';
import type { Table } from '../io/table';
import { convert, numeric, type Unit } from '../science/inventory';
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
const concentration = ['mg/L', 'µg/L', 'g/L'];
export const fields = [
  ['run', ['Run ID', '实验编号'], []],
  ['volume_L', ['Common water volume', '进出水共同体积'], volume],
  ['in_mg_L', ['Influent concentration', '进水浓度'], concentration],
  ['out_mg_L', ['Effluent concentration', '出水浓度'], concentration],
  ['power_W', ['Treatment power', '处理功率'], ['W', 'kW']],
  ['time_min', ['Treatment duration', '处理时间'], ['min', 'h']],
  ['catalyst_g', ['Dry catalyst dose', '催化剂干投加量'], mass],
  ['yield_g', ['Dry yield per batch', '每批干产量'], mass],
  ['precursor_g', ['Precursor per batch', '每批前驱体'], mass],
  ['prep_kWh', ['Preparation electricity per batch', '每批制备用电'], ['kWh', 'Wh', 'MJ']],
  ['wash_L', ['Wash water per batch', '每批洗水'], volume],
] as const satisfies readonly (readonly [string, Pair, readonly string[]])[];
type Key = (typeof fields)[number][0];
export function requiredColumn(key: Key) {
  return ['run', 'volume_L', 'in_mg_L', 'out_mg_L'].includes(key);
}
export type Mapping = Record<Key, { column: string; unit: string }>;
export function defaultMapping(table: Table): Mapping {
  return Object.fromEntries(
    fields.map(([key, , units]) => [
      key,
      {
        column: table.headers.includes(key)
          ? key
          : (table.headers[table.originalHeaders?.indexOf(key) ?? -1] ?? ''),
        unit: units[0] ?? '',
      },
    ]),
  ) as Mapping;
}
type Study = {
  source: string;
  boundary: string;
  evidence: string;
  target: number;
  production: number;
  uses: number;
};
function numericCell(cell: Cell, positive: boolean) {
  if (typeof cell !== 'number' && typeof cell !== 'string') throw Error('number');
  const text = String(cell).trim();
  const value = numeric(text, positive);
  if (!retainsPrecision(text, value)) throw Error('precision');
  return value;
}
export function makeTaskInput(
  input: TableInput,
  task: TableTask,
  rowIndex: number,
  mapping: Mapping,
  study: Study,
  lang: Lang,
) {
  if (!(study.target > 0) || (task === 'guided' && !(study.production > 0)))
    throw Error(t(lang, ['Target quantities must be positive.', '目标量必须大于零。']));
  const { table, name } = input;
  const selected = task === 'quick' && rowIndex === -1 ? table.rows.keys() : [rowIndex];
  const indexes = Object.fromEntries(
    fields.map(([key]) => [key, table.headers.indexOf(mapping[key].column)]),
  ) as Record<Key, number>;
  const used = new Set<number>();
  for (const [key, label] of fields) {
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
    const source = study.source + ' · ' + name + ' · ' + at;
    const declared = (value: number | null, unit: string) => ({
      value,
      unit,
      evidence_class: 'scenario',
      source: study.source,
    });
    const quantity = (key: Exclude<Key, 'run'>, positive = false) => {
      const column = indexes[key];
      const cell = row[column];
      if (
        !requiredColumn(key) &&
        (column < 0 || cell === null || (typeof cell === 'string' && !cell.trim()))
      ) {
        return {
          value: null,
          unit: mapping[key].unit,
          evidence_class: study.evidence,
          source:
            source +
            ' · ' +
            (table.headers[column] ?? key) +
            ' · ' +
            t(lang, ['not recorded', '未记录']),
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
      convert(String(cout.value), cout.unit as Unit, 'mg/L') >
        convert(String(cin.value), cin.unit as Unit, 'mg/L')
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
    const energy = {
      activity_id: 'treatment-energy',
      flow_name: 'treatment electricity',
      kind: 'energy',
      direction: 'input',
      power: quantity('power_W'),
      duration: quantity('time_min'),
    };
    const shared = {
      system: id,
      boundary: study.boundary,
      dry_yield: dry,
      treatment_target: declared(study.target, 'mg'),
    };
    const effluent = { ...cout, qualifier: 'exact' };
    if (task === 'guided') {
      const draft = {
        ...shared,
        production_target: declared(study.production, 'g'),
        treatment: {
          volume: water,
          influent: cin,
          effluent,
          catalyst_dose: dose,
          effective_uses: declared(study.uses, 'uses'),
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
