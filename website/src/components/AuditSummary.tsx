import { t, type Lang } from '../lib/site';
import { auditSummary, advice, type Gap } from '../lib/workflows/audit';

export default function AuditSummary({ report, lang }: { report: string; lang: Lang }) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const record = JSON.parse(report);
  const summary = auditSummary(record);
  if (!summary)
    return (
      <p>
        {tr(
          'Cannot group these records reliably. Review the original JSON below.',
          '无法可靠地按实验分组，请核查下方原始 JSON。',
        )}
      </p>
    );
  const gaps = (items: Gap[]) =>
    items.length ? (
      <ul>
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical issues can occur in the same immutable report
          <li key={i}>
            <div>{advice(item, lang)}</div>
            <code>
              {item.field} · {item.status}
            </code>
            {item.detail && <div>{item.detail}</div>}
          </li>
        ))}
      </ul>
    ) : (
      <p>
        {tr(
          'No run-specific gaps listed. Check the shared findings too.',
          '报告未列出该实验的单独缺口，请同时核对跨实验事项。',
        )}
      </p>
    );
  const count = (n: number) => tr(n + (n === 1 ? ' gap' : ' gaps'), n + ' 项缺口');
  return (
    <section className="audit-summary">
      <h3>{tr('Quick Audit by run', 'Quick Audit 逐次实验审查')}</h3>
      <p>
        <strong>{count(record.issues.length)}</strong> · <code>{String(record.status)}</code>
      </p>
      <p>
        {tr(
          'Apparent removal from the local report. Expand a run to review gaps and next steps. Scientific review is still required.',
          '表观去除量取自本地报告。展开实验查看证据缺口与补充建议，仍需科研签审。',
        )}
      </p>
      {summary.runs.map((run) => (
        <details key={run.id}>
          <summary>
            <bdi>{run.id}</bdi>
            <strong>
              {run.mass !== null
                ? run.mass + ' mg'
                : run.interval
                  ? tr('Interval ', '区间 ') + run.interval.join(' – ') + ' mg'
                  : tr('Unavailable', '不可用')}
            </strong>
            {count(run.gaps.length)}
          </summary>
          {gaps(run.gaps)}
          {run.warnings.length > 0 && (
            <p>
              {tr('CLI warnings', '本地程序警告')} · {run.warnings.join(' ')}
            </p>
          )}
        </details>
      ))}
      {summary.shared.length > 0 && (
        <details>
          <summary>
            {tr('Across runs', '跨实验核查')} · {count(summary.shared.length)}
          </summary>
          {gaps(summary.shared)}
        </details>
      )}
    </section>
  );
}
