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
      {devices.map(({ column, unit, scope }) => (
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
            {tr('Coverage', '计量范围')}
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
      {candidates.length > 0 && (
        <label>
          {tr('Add a device column', '添加设备用电列')}
          <select
            name="deviceColumn"
            value=""
            onChange={(e) => {
              const column = e.target.value;
              if (column)
                change([
                  ...devices,
                  { column, unit: deviceUnit(table, column) === 'kWh' ? 'kWh' : 'Wh', scope: '' },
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
