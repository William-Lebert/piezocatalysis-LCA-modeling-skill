import { useEffect, useRef, useState } from 'react';
import { t, type Lang } from '../lib/site';
import type { Table } from '../lib/io/table';
import {
  auditFields,
  auditCell,
  destination,
  type Mapping,
  type AuditKey,
  type Additions,
} from '../lib/workflows/table-input';

// Index by immutable source row. Editing a gap must not narrow an all-runs audit.
export default function AuditEntry({
  lang,
  table,
  mapping,
  row,
  editRow,
  additions,
  onChange,
}: {
  lang: Lang;
  table: Table;
  mapping: Mapping;
  row: number;
  editRow?: number;
  additions: Additions;
  onChange: (next: Additions) => void;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [editIndex, setEditIndex] = useState(editRow ?? 0);
  const editing = row < 0 ? editIndex : row;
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
  function supplement(key: AuditKey, value: string) {
    const next = new Map(additions);
    const edits = { ...next.get(editing), [key]: value };
    if (!value) delete edits[key];
    if (Object.keys(edits).length) next.set(editing, edits);
    else next.delete(editing);
    onChange(next);
  }
  return (
    <details className="audit-entry" ref={panel}>
      <summary>
        {tr('Review and fill evidence gaps', '核对与补录实验信息')}
        {additions.size > 0 && ' · ' + tr('Rows edited ', '已补录 ') + additions.size}
      </summary>
      <p>
        {tr(
          'Fill blanks from your records. Mapped observations take priority. A calibration ID does not verify calibration. Re-export the input and run Quick Audit again after changes.',
          '请按原始记录补录，已有来源值优先。校准编号不代表校准已核实。修改后请重新下载输入，在本地运行 Quick Audit 并导回新报告。',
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
        {auditFields.map(([key, label]) => {
          const original = auditCell(
            table.rows[editing][table.headers.indexOf(mapping[key].column)],
            key,
          );
          const value = additions.get(editing)?.[key] ?? '';
          const mass = key === 'catalyst_recovered_mg';
          const fate = key === 'final_recovered_destination';
          return (
            <div key={key}>
              {original != null ? (
                <>
                  <strong>{t(lang, label)}</strong>
                  <div>
                    <bdi>{String(original)}</bdi>
                    {mass && ' ' + mapping[key].unit}
                    {fate && ' → ' + (destination(original) ?? tr('Check mapping', '核对映射'))}
                  </div>
                </>
              ) : (
                <label htmlFor={'add-' + key}>
                  {t(lang, label)}
                  {mass && ' (mg)'}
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
                      inputMode={mass ? 'decimal' : 'text'}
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
        <button
          type="button"
          onClick={() => {
            const next = new Map(additions);
            next.delete(editing);
            onChange(next);
          }}
        >
          {tr('Clear additions for this row', '清除此行补录')}
        </button>
      )}
    </details>
  );
}
