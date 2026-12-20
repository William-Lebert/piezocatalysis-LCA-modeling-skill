import { t, type Lang } from '../lib/site';
import type { Table } from '../lib/io/table';
import { deviceUnit, scopes, type Device, type Mapping } from '../lib/workflows/table-input';

export default function DeviceCoverage({
  table,
  mapping,
  devices,
  lang,
  change,
}: {
  table: Table;
  mapping: Mapping;
  devices: Device[];
  lang: Lang;
  change: (devices: Device[]) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const taken = new Set([...Object.values(mapping), ...devices].map((field) => field.column));
  const ids = table.headers.filter((column) => !taken.has(column) && !deviceUnit(table, column));
  for (const device of devices) if (device.meterColumn) taken.add(device.meterColumn);
  const candidates = table.headers.filter(
    (column) => !taken.has(column) && [undefined, 'Wh', 'kWh'].includes(deviceUnit(table, column)),
  );
  // Prefer unit-labelled readings, retaining manually named columns as alternatives.
  candidates.sort((a, b) => Number(!!deviceUnit(table, b)) - Number(!!deviceUnit(table, a)));
  const update = (column: string, edit: Partial<Device>) =>
    change(devices.map((d) => (d.column === column ? { ...d, ...edit } : d)));
  if (!candidates.length && !devices.length) return null;
  return (
    <div className="device-coverage">
      <strong>{tr('Other equipment per run', '每次处理的其他设备')}</strong>
      <p>
        {tr(
          'Add only separate net readings from the same run. Check that they do not overlap the main meter or each other.',
          '仅追加同一次处理的独立净用电量。请核实各设备之间、设备与主表之间均无重复计量。',
        )}
      </p>
      {devices.map(({ column, unit, scope, meterColumn }) => (
        <div key={column} className="device-row">
          <bdi>{column}</bdi>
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
          <label>
            {tr('Meter ID column', '分表编号列')}
            <select
              name="deviceMeter"
              aria-label={column + tr(' meter ID column', ' 分表编号列')}
              value={meterColumn ?? ''}
              onChange={(e) => update(column, { meterColumn: e.target.value || undefined })}
            >
              <option value="">{tr('Not mapped', '未映射')}</option>
              {ids.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr('Default coverage', '默认计量范围')}
            <select
              name="deviceScope"
              required
              aria-label={column + tr(' coverage', ' 计量范围')}
              value={scope}
              onChange={(e) => update(column, { scope: e.target.value as Device['scope'] })}
            >
              <option value="">{tr('Needs review', '待确认')}</option>
              {Object.entries(scopes).map(([key, label]) => (
                <option key={key} value={key}>
                  {t(lang, label)}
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
        </div>
      ))}
      {devices.length > 0 && (
        <small>
          {tr(
            'Change exceptions in the run preview. Unmapped meters cannot be checked for duplicates.',
            '在计算预览中可单独修改某次实验。未映射表号的设备无法按表号查重。',
          )}
        </small>
      )}
      {candidates.length > 0 && (
        <label>
          {tr('Add a device column', '添加设备用电列')}
          <select
            name="deviceColumn"
            value=""
            onChange={(e) => {
              const column = e.target.value;
              if (!column) return;
              const stem = column.replace(/[_ -]k?Wh$/i, '');
              const matches = ids.filter(
                (id) =>
                  id !== column &&
                  [stem + '_meter_id', stem + '电表编号', stem + '_电表编号'].some(
                    (alias) => alias.toLowerCase() === id.toLowerCase(),
                  ),
              );
              change([
                ...devices,
                {
                  column,
                  meterColumn: matches.length === 1 ? matches[0] : undefined,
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
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
