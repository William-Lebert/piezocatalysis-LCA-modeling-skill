import { mappingWarning, mappingMeterNote } from '../lib/workflows/device-coverage';
import AmountReview from './AmountReview';
import CatalystReview from './CatalystReview';
import type { AuditRun } from '../lib/workflows/audit';
import { useRef, useState } from 'react';
import { download, localText, readJson } from '../lib/io/files';
import { route, t, type Lang } from '../lib/site';
import { mappingCSV, readLinks, type TargetMapping } from '../lib/workflows/foreground-mapping';

export default function BackgroundLinks({
  mapping,
  lang,
  windows,
  auditRun,
}: {
  mapping: TargetMapping;
  lang: Lang;
  windows: boolean;
  auditRun?: AuditRun;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const [report, setReport] = useState<ReturnType<typeof readLinks>>();
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const linked = [...(report?.rows.values() ?? [])].filter((r) => r.status === 'linked').length;
  const count = mapping.rows.length;
  const pending = mappingWarning(mapping, lang);
  const readings = mappingMeterNote(mapping, lang);
  const fmt = (n: number) =>
    new Intl.NumberFormat(lang, { maximumSignificantDigits: 10 }).format(n);
  return (
    <section>
      <h3>{tr('Background exchange connections', '背景交换的实际连接')}</h3>
      <p>
        {tr(
          'Download the mapping sheet for this target. It separates per-batch and per-run quantities from target amounts. The dry catalyst connects the two foreground processes.',
          '下载本次目标的映射表。表内分别记录每批、每次的原始用量和目标用量，干催化剂用于连接两个前景过程。',
        )}
      </p>
      <button
        type="button"
        onClick={() =>
          download('target-mapping.csv', mappingCSV(mapping), 'text/csv;charset=utf-8')
        }
      >
        {tr('Download target mapping CSV', '下载目标映射表 CSV')}
      </button>
      <details>
        <summary>
          {tr('How to check the actual links in openLCA', '如何在 openLCA 中核对实际连接')}
        </summary>
        <p>
          {tr(
            'If your database has no product system, create one from the treatment reference process and link preparation, suppliers and waste treatment. Open the intended database and enable its local IPC server.',
            '如果数据库还没有产品系统，从处理参考过程建立产品系统，连接制备、供应和废物处理过程。在目标数据库开启本地 IPC 服务。',
          )}
        </p>
        <p>
          {tr(
            'Use the consuming process JSON-LD exchanges list to find internalId. In the CSV fill consumer_uuid (consuming process), exchange_internal_id (its local exchange number) and provider_uuid (intended provider) for each row. Leave undecided rows blank. From the Skill directory run the following, replacing SYSTEM_UUID and 8080 with your system ID and IPC port. Use a new output filename for each check.',
            '在消费过程的 JSON-LD exchanges 列表中可查 internalId。在 CSV 逐行填写 consumer_uuid（消费过程 UUID）、exchange_internal_id（该过程内的交换编号）、provider_uuid（预期供应或处理过程 UUID）。待定行可留空。把下方 SYSTEM_UUID 和 8080 换为产品系统 UUID 和 IPC 端口，在 Skill 目录运行；每次核对使用新的输出文件名。',
          )}
        </p>
        <pre>
          {(windows ? 'python' : 'python3') +
            ' -X utf8 scripts/foreground_links.py --mapping target-mapping.csv --system-id SYSTEM_UUID --port 8080 --output background-links.json'}
        </pre>
      </details>
      <label>
        {tr('Open the local connection report', '导入本地连接报告')}
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const id = ++seq.current;
            try {
              const checked = readLinks(readJson(await localText(f)), mapping);
              if (id === seq.current) {
                setReport(checked);
                setError(false);
              }
            } catch {
              if (id === seq.current) setError(true);
            }
          }}
        />
      </label>
      {error && (
        <p role="alert">
          {tr(
            'Cannot use this report. Check the foreground SHA-256, exchange rows and report format. If experimental conditions changed, reverify the model.',
            '无法使用这份报告，请核对前景 SHA-256、交换行与报告格式。实验条件变化时，请重新核验模型。',
          )}
          {report && tr(' The previous report is still shown.', ' 当前仍显示上一份报告。')}
        </p>
      )}
      {report && (
        <p>
          {tr(
            'Connections and quantities are separate checks. Confirm the model service covers this foreground target. Older reports and unsupported scales require manual review.',
            '连接与用量分别核对。请确认模型参考服务与前景目标等价。旧报告或无法折算的用量需人工复核。',
          )}
        </p>
      )}
      {report && (
        <p role="status">
          {report.system} · {report.uuid}
          <br />
          {tr('Connected to intended provider', '已连接到预期过程')} · {linked}/{count}
          <br />
          {report.reference && (
            <>
              {tr('Model reference', '模型参考量')} {report.reference.amount}{' '}
              {report.reference.unit}
              {' · '}
              {tr('Foreground target', '前景目标')} {mapping.target} {mapping.targetUnit}
              <br />
            </>
          )}
          <strong className={report.conflicts.length ? 'amount-conflict' : undefined}>
            {report.checked === 0
              ? tr(
                  'Quantities unchecked. Re-run the current link script or review the model manually.',
                  '用量未核验。请用新版连接脚本重新生成报告，或人工核对模型。',
                )
              : tr('Quantities matched', '用量一致') +
                ' · ' +
                (report.checked - report.conflicts.length) +
                '/' +
                count}
            {report.conflicts.length > 0 &&
              ' · ' + tr('Mismatch', '用量不一致') + ' ' + report.conflicts.length}
            {report.checked > 0 &&
              report.checked < count &&
              ' · ' + tr('Unchecked', '用量未核验') + ' ' + (count - report.checked)}
          </strong>
        </p>
      )}
      {readings && (
        <p className="device-warning meter-notes" role="alert">
          {readings}
          {' · '}
          {tr('Matching the model does not verify the readings.', '模型用量一致仍需核对原始读数。')}
        </p>
      )}
      {pending && (
        <p className="device-warning" role="status">
          {pending} ·{' '}
          {tr(
            'Connection and quantity checks only cover mapped exchanges.',
            '连接与用量核验仅覆盖已映射的交换。',
          )}
        </p>
      )}
      <CatalystReview run={auditRun} lang={lang} />
      {report && (
        <p className="mapping-scope">
          {tr(
            'These counts cover listed exchanges only. Review recovered catalyst and its disposal separately.',
            '以上计数仅覆盖映射表内的交换。请单独核对催化剂回收和处置。',
          )}
          {!auditRun &&
            tr(
              ' Restore the source table and saved project containing both reports to review the audit here.',
              '要在此查看审查记录，请用原表恢复含两份报告的研究项目。',
            )}
        </p>
      )}
      {report && <AmountReview lang={lang} mapping={mapping} conflicts={report.conflicts} />}
      {report && (
        <p>
          <a href={route(lang, 'data/contributions')} target="_blank" rel="noreferrer">
            {tr('Plot and check sources ↗', '绘图并核对来源 ↗')}
          </a>{' '}
          {tr(
            'Use --foreground-mapping target-mapping.csv when calculating with the same mapping. Keep foreground.json, this connection report and the JSON from openlca_readonly.py calculate (with contributions). Select them alongside the result Excel in the new tab.',
            '核算时请用同一份映射表，加上 --foreground-mapping target-mapping.csv。请保留 foreground.json、本次连接报告和 openlca_readonly.py calculate 生成的含贡献明细的 JSON。在新标签页导入结果 Excel 后选择这三份文件。',
          )}
        </p>
      )}
      {report && auditRun?.balance && (
        <p>
          {tr(
            'To include the catalyst note in a contribution figure, save both tasks in a research project. Use that file and the original table after checking the three files above.',
            '如需在贡献图中标注催化剂情况，保存包含两项任务的研究项目。在绘图页核对上述三份文件后，选择该项目和原表。',
          )}
        </p>
      )}
      <ul>
        {mapping.rows.map((r) => {
          const check = report?.rows.get(r.key);
          const status = check?.status;
          const amount =
            r.amount === null ? tr('Unavailable', '不可用') : fmt(r.amount) + ' ' + r.unit;
          const message =
            status === 'linked'
              ? tr('Connected', '已连接')
              : status === 'not_linked'
                ? check?.waste
                  ? r.name === 'effluent water'
                    ? tr('Wastewater not connected to a treatment process', '废水未接处理过程')
                    : tr('Waste not connected to a treatment process', '废物未接处理过程')
                  : tr('No connection', '未连接')
                : status === 'requires_review'
                  ? tr('Check exchange and provider', '需复核交换与供应过程')
                  : tr('Not checked', '尚未核对');
          return (
            <li key={r.key}>
              <strong>
                {r.key === 'internal:dry-catalyst'
                  ? tr('Dry catalyst (internal)', '干催化剂（内部连接）')
                  : r.name}
              </strong>
              {' · ' + amount + ' · ' + message}
              {check && (
                <div className={check.mismatch ? 'amount-conflict' : undefined}>
                  {check.model === undefined || r.amount === null ? (
                    tr('Quantity unchecked', '用量未核验')
                  ) : (
                    <>
                      {check.mismatch
                        ? tr('Quantity mismatch', '用量不一致')
                        : tr('Quantity matches', '用量一致')}
                      {' · '}
                      {tr('Model', '模型')} {fmt(check.model)} {r.unit}
                      {' · '}
                      {tr('Target', '目标')} {amount}
                    </>
                  )}
                </div>
              )}
              {check?.selected && (
                <div>
                  {tr('Intended', '预期过程')} · {check.selected}
                </div>
              )}
              {!!check?.actual.length && (
                <div>
                  {tr('Actual', '实际过程')} · {check.actual.join(', ')}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
