import {
  batchColumn,
  deviceGroups,
  preparationColumns,
  deviceColumns,
  registerFor,
  coverageNote,
} from '../lib/workflows/device-coverage';
import { t, type Lang } from '../lib/site';
import type { Table } from '../lib/io/table';
import {
  channelColumn as detectChannel,
  deviceUnit,
  scopes,
  scopeLabel,
  type Device,
  type Mapping,
} from '../lib/workflows/table-input';

export default function DeviceCoverage({
  table,
  mapping,
  devices,
  pending,
  other,
  batch = false,
  average = false,
  lang,
  change,
}: {
  table: Table;
  mapping: Mapping;
  devices: Device[];
  pending: string[];
  other: Device[];
  batch?: boolean;
  average?: boolean;
  lang: Lang;
  change: (devices: Device[]) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const taken = preparationColumns(table, mapping);
  for (const field of [...Object.values(mapping), ...devices]) taken.add(field.column);
  for (const column of other.flatMap(deviceColumns)) if (column) taken.add(column);
  const ids = table.headers.filter((column) => !taken.has(column) && !deviceUnit(table, column));
  for (const column of devices.flatMap(deviceColumns)) if (column) taken.add(column);
  const groups = deviceGroups(table, mapping);
  const pairs = new Map<string, { register: NonNullable<Device['register']>; name: string }>();
  for (const group of groups) {
    const register = registerFor(group);
    if (!register) continue;
    const anchor = group.net[0] ?? register.start;
    pairs.set(anchor.column, { register, name: group.name });
    if (anchor !== register.start) taken.add(register.start.column);
    taken.add(register.end.column);
  }
  const candidates = table.headers.filter(
    (column) =>
      !taken.has(column) &&
      (batch || !batchColumn(table, column)) &&
      [undefined, 'Wh', 'kWh'].includes(deviceUnit(table, column)),
  );
  // Prefer unit-labelled readings, retaining manually named columns as alternatives.
  const priority = (column: string) =>
    batch && batchColumn(table, column) ? 2 : Number(!!deviceUnit(table, column));
  candidates.sort((a, b) => priority(b) - priority(a));
  const update = (column: string, edit: Partial<Device>) =>
    change(devices.map((d) => (d.column === column ? { ...d, ...edit } : d)));
  if (!candidates.length && !devices.length) return null;
  return (
    <div className={batch ? 'batch-devices' : 'device-coverage'}>
      {batch ? (
        <p>
          {tr(
            'Add each preparation device once per batch. If its energy is already in the batch meter, choose “Already in main meter”.',
            '每台制备设备按批计入一次。若制备总表已包含该设备，请选“总表已含”。',
          )}
        </p>
      ) : (
        <>
          <strong>{tr('Other equipment per run', '每次处理的其他设备')}</strong>
          <p>
            {tr(
              'Add only independent readings from this run. Pair columns such as pump_start_kWh and pump_end_kWh by using the same device name.',
              '仅追加本次实验独立计量的用电。起止读数列请使用相同的设备名，例如 pump_start_kWh 和 pump_end_kWh。',
            )}
          </p>
        </>
      )}
      {pending.length > 0 && (
        <p className="device-warning" role="status">
          {coverageNote(pending, lang)} ·{' '}
          {tr(
            'Map each candidate below or review why it is excluded. Unmapped columns do not contribute to the total.',
            '请在下方逐台核对。未映射的列不会计入合计。',
          )}
        </p>
      )}
      {devices.map(({ column, unit, scope, meterColumn, channelColumn, register }) => (
        <div key={column} className="device-row">
          <bdi>{pairs.get(column)?.name ?? column}</bdi>
          {register?.start.column === column ? (
            <span>{tr('Meter pair', '起止读数')}</span>
          ) : (
            <label>
              {tr('Unit', '单位')}
              <select
                aria-label={column + tr(' unit', ' 单位')}
                value={unit}
                onChange={(e) => update(column, { unit: e.target.value as Device['unit'] })}
              >
                <option>Wh</option>
                <option>kWh</option>
              </select>
            </label>
          )}
          <label>
            {tr('Meter ID column', '分表编号列')}
            <select
              name={batch ? 'prepDeviceMeter' : 'deviceMeter'}
              aria-label={column + tr(' meter ID column', ' 分表编号列')}
              value={meterColumn ?? ''}
              onChange={(e) =>
                update(column, {
                  meterColumn: e.target.value || undefined,
                  channelColumn: undefined,
                  byRow: undefined,
                })
              }
            >
              <option value="">{tr('Not mapped', '未映射')}</option>
              {!batch &&
                mapping.meter_id.column &&
                (mapping.meter_channel.column || meterColumn === mapping.meter_id.column) && (
                  <option value={mapping.meter_id.column}>
                    {mapping.meter_id.column} · {tr('Shared meter ID', '共用主表编号')}
                  </option>
                )}
              {ids.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Channel column', '通道编号列')}
            <select
              name={batch ? 'prepDeviceChannel' : 'deviceChannel'}
              aria-label={column + tr(' channel column', ' 通道编号列')}
              disabled={!meterColumn}
              value={channelColumn ?? ''}
              onChange={(e) =>
                update(column, { channelColumn: e.target.value || undefined, byRow: undefined })
              }
            >
              <option value="">{tr('Not mapped', '未映射')}</option>
              {ids
                .filter((name) => name !== meterColumn)
                .map((name) => (
                  <option key={name}>{name}</option>
                ))}
            </select>
          </label>
          <label>
            {batch ? tr('Batch coverage', '每批计量范围') : tr('Default coverage', '默认计量范围')}
            <select
              name={batch ? 'prepDeviceScope' : 'deviceScope'}
              required
              aria-label={column + tr(' coverage', ' 计量范围')}
              value={scope}
              onChange={(e) => update(column, { scope: e.target.value as Device['scope'] })}
            >
              <option value="">{tr('Needs review', '待确认')}</option>
              {Object.entries(scopes).map(([key, label]) => (
                <option key={key} value={key}>
                  {batch && key === 'add'
                    ? tr('Independent · add per batch', '独立计量 · 按批追加')
                    : t(lang, key === 'included' ? scopeLabel(key, average) : label)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            aria-label={tr('Remove ', '移除 ') + column}
            onClick={() => change(devices.filter((d) => d.column !== column))}
          >
            {tr('Remove', '移除')}
          </button>
          {register && (
            <div className="device-register">
              <span>
                {register.end.column} − {register.start.column}
              </span>
              {register.start.column !== column && (
                <label>
                  {tr('Default reading source', '默认读数来源')}
                  <select
                    name={batch ? 'prepDeviceSource' : 'deviceSource'}
                    aria-label={column + tr(' source', ' 用电来源')}
                    value={register.source}
                    onChange={(e) =>
                      update(column, {
                        register: { ...register, source: e.target.value as typeof register.source },
                      })
                    }
                  >
                    <option value="net">
                      {tr('Net use', '净用电')} · {column}
                    </option>
                    <option value="difference">{tr('Final minus initial', '起止差值')}</option>
                  </select>
                </label>
              )}
              <small>
                {tr('Check the meter and interval.', '请核对表号和计量时段。')}
                {!batch &&
                  register.start.column !== column &&
                  tr(
                    ' Choose a different source for individual runs in the preview. Run choices override the default.',
                    '可在计算预览中逐次选择读数来源，单次设置优先于默认值。',
                  )}
              </small>
            </div>
          )}
        </div>
      ))}
      {devices.length > 0 && (
        <small>
          {tr(
            'Map independent registers by meter ID and channel (e.g. pump_channel). Check channel names against the instrument. Without a channel, only meter IDs are compared.',
            '多通道电表请映射表号和独立通道列（如 pump_channel），并按仪器记录核实通道。未指定通道时仅按表号查重。',
          )}
        </small>
      )}
      {candidates.length > 0 && (
        <label>
          {batch
            ? tr('Add preparation device · per batch', '添加制备设备 · 每批')
            : tr('Add a device column', '添加设备用电列')}
          <select
            name={batch ? 'prepDeviceColumn' : 'deviceColumn'}
            value=""
            onChange={(e) => {
              const column = e.target.value;
              if (!column) return;
              const pair = pairs.get(column);
              const stem = pair?.name ?? column.replace(/[_ -]k?Wh$/i, '');
              const matches = ids.filter(
                (id) =>
                  id !== column &&
                  [stem + '_meter_id', stem + '电表编号', stem + '_电表编号'].some(
                    (alias) => alias.toLowerCase() === id.toLowerCase(),
                  ),
              );
              const channel = detectChannel(table, stem);
              change([
                ...devices,
                {
                  column,
                  register: pair?.register,
                  meterColumn: matches.length === 1 ? matches[0] : undefined,
                  channelColumn:
                    matches.length === 1 && ids.includes(channel) ? channel : undefined,
                  unit: deviceUnit(table, column) === 'kWh' ? 'kWh' : 'Wh',
                  scope: '',
                },
              ]);
            }}
          >
            <option value="">{tr('Select a column…', '选择用电列…')}</option>
            {candidates.map((column) => (
              <option key={column} value={column}>
                {column}
                {pairs.has(column) ? ' · ' + tr('Initial and final readings', '起止读数') : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
