import { useEffect, useRef } from 'react';
import { t, type Lang } from '../lib/site';
import type { Table } from '../lib/io/table';
import {
  auditFields,
  auditCell,
  destination,
  massWarning,
  meterState,
  recoveryState,
  type Mapping,
  type AuditKey,
  type Addition,
  type Additions,
} from '../lib/workflows/table-input';

// Index by immutable source row. Editing a gap must not narrow an all-runs audit.
export default function AuditEntry({
  lang,
  table,
  mapping,
  row,
  editRow,
  editing,
  showMeter,
  invalidMeter,
  setEditIndex,
  additions,
  onChange,
}: {
  lang: Lang;
  table: Table;
  mapping: Mapping;
  row: number;
  editRow?: number;
  editing: number;
  showMeter: boolean;
  invalidMeter: boolean;
  setEditIndex: (index: number) => void;
  additions: Additions;
  onChange: (next: Additions) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const meter = meterState(table, mapping, editing, additions.get(editing));
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (editRow !== undefined && panel.current) {
      panel.current.open = true;
      (
        panel.current.querySelector<HTMLElement>('input, select:not([data-row])') ??
        panel.current.querySelector('summary')
      )?.focus();
      panel.current.scrollIntoView({ block: 'center' });
    }
  }, [editRow]);
  const mass = recoveryState(table, mapping, editing, additions.get(editing));
  const entryUnit = mass.edit?.unit ?? mass.target;
  const entryText = mass.edit?.text ?? '';
  function updateRow(edits: Addition) {
    const next = new Map(additions);
    if (Object.keys(edits).length) next.set(editing, edits);
    else next.delete(editing);
    onChange(next);
  }
  function editMeter(text: string) {
    const edits = { ...additions.get(editing) };
    if (text.trim()) edits.meter = { ...mapping.meter_Wh, text };
    else delete edits.meter;
    updateRow(edits);
  }
  function editMass(text: string, unit: string) {
    const edits = { ...additions.get(editing) };
    edits.recovery = { text, unit, column: mapping.catalyst_recovered_mg.column };
    if (!text && unit === mass.target) delete edits.recovery;
    updateRow(edits);
  }
  function supplement(key: Exclude<AuditKey, 'catalyst_recovered_mg'>, value: string) {
    const edits = { ...additions.get(editing) };
    if (!value) delete edits[key];
    else edits[key] = value;
    updateRow(edits);
  }
  return (
    <details className="audit-entry" ref={panel}>
      <summary>
        {tr('Review and fill evidence gaps', '核对与补录实验信息')}
        {additions.size > 0 && ' · ' + tr('Rows edited ', '已补录 ') + additions.size}
      </summary>
      <p>
        {tr(
          'Fill blanks or correct excess recovery from your records. Original values stay in the table. A calibration ID does not verify calibration. Re-export the input and run Quick Audit again after changes.',
          '请按记录补齐缺测或修正超量回收值，原表保留不变。校准编号不代表校准已核实。修改后请重新下载输入，在本地运行 Quick Audit 并导回新报告。',
        )}
      </p>
      {row < 0 && (
        <label>
          {tr('Run to review (all rows stay selected)', '补录实验（仍使用全部行）')}
          <select
            data-row=""
            value={editing}
            onChange={(e) => setEditIndex(Number(e.target.value))}
          >
            {table.rows.map((r, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: immutable source index
              <option key={i} value={i}>
                {i + 1} · {String(r[table.headers.indexOf(mapping.run.column)] ?? '')}
                {additions.has(i) ? ' *' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="audit-values">
        {showMeter && (
          <div>
            {meter.editable ? (
              <>
                <label htmlFor="add-meter_Wh">
                  {tr('Meter reading for this run', '本次处理电表用量')} ({mapping.meter_Wh.unit})
                </label>
                <input
                  id="add-meter_Wh"
                  inputMode="decimal"
                  value={meter.text}
                  aria-invalid={invalidMeter}
                  aria-describedby="meter-feedback"
                  onChange={(e) => editMeter(e.target.value)}
                />
                <div id="meter-feedback" aria-live="polite">
                  {invalidMeter ? (
                    <strong className="field-error">
                      {tr('Enter a nonnegative number within supported precision.', '请填写精度范围内的非负数。')}
                    </strong>
                  ) : (
                    <small>
                      {tr('Leave blank if missing. Enter 0 only for a recorded zero.', '缺测留空，实测为零才填 0。')}
                    </small>
                  )}
                </div>
              </>
            ) : (
              <>
                <strong>{tr('Meter reading for this run', '本次处理电表用量')}</strong>
                <div>
                  {tr('Source', '原表')} · <bdi>{String(meter.original)}</bdi> {mapping.meter_Wh.unit}
                </div>
              </>
            )}
          </div>
        )}
        {auditFields.map(([key, label, options]) => {
          if (key === 'catalyst_recovered_mg') {
            const warning = mass.excess
              ? massWarning(mass.excess, lang)
              : mass.invalid
                ? tr('Check the mass and unit.', '请核对质量和单位。')
                : undefined;
            return (
              <div key={key}>
                <strong>{t(lang, label)}</strong>
                {mass.original != null && (
                  <div>
                    {tr('Source', '原表')} · <bdi>{String(mass.original)}</bdi> {mass.target}
                  </div>
                )}
                {mass.editable && (
                  <>
                    <label htmlFor={'add-' + key}>
                      {mass.original != null
                        ? tr('Corrected dry mass', '修正干质量')
                        : tr('Recorded dry mass', '补录干质量')}
                    </label>
                    <div className="recovery-input">
                      <input
                        id={'add-' + key}
                        inputMode="decimal"
                        value={entryText}
                        aria-invalid={!!warning}
                        aria-describedby="recovery-feedback"
                        onChange={(e) => editMass(e.target.value, entryUnit)}
                      />
                      <select
                        aria-label={tr('Recovery entry unit', '回收量录入单位')}
                        value={entryUnit}
                        onChange={(e) => editMass(entryText, e.target.value)}
                      >
                        {options.map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </select>
                    </div>
                    <div id="recovery-feedback" aria-live="polite">
                      {warning && <strong className="field-error">{warning}</strong>}
                      {mass.value !== undefined && !warning && (
                        <div>
                          {tr('Export', '导出')} · {mass.value} {mass.target}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          }
          const original = auditCell(
            table.rows[editing][table.headers.indexOf(mapping[key].column)],
            key,
          );
          const value = additions.get(editing)?.[key] ?? '';
          const fate = key === 'final_recovered_destination';
          return (
            <div key={key}>
              {original != null ? (
                <>
                  <strong>{t(lang, label)}</strong>
                  <div>
                    <bdi>{String(original)}</bdi>
                    {fate && ' → ' + (destination(original) ?? tr('Check mapping', '核对映射'))}
                  </div>
                </>
              ) : (
                <label htmlFor={'add-' + key}>
                  {t(lang, label)}
                  {fate ? (
                    <select
                      value={value}
                      id={'add-' + key}
                      onChange={(e) => supplement(key, e.target.value)}
                    >
                      <option value="">{tr('Unknown', '未知')}</option>
                      <option value="retained">{tr('Retained', '留存')}</option>
                      <option value="disposed">{tr('Disposed', '已处置')}</option>
                    </select>
                  ) : (
                    <input
                      id={'add-' + key}
                      value={value}
                      onChange={(e) => supplement(key, e.target.value)}
                    />
                  )}
                </label>
              )}
            </div>
          );
        })}
      </div>
      {additions.has(editing) && (
        <button type="button" onClick={() => updateRow({})}>
          {tr('Clear additions for this row', '清除此行补录')}
        </button>
      )}
    </details>
  );
}
