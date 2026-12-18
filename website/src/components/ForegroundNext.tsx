import CatalystReview from './CatalystReview';
import type { AuditRun } from '../lib/workflows/audit';
import { useRef, useState } from 'react';
import { digest, maxBytes, object, readJson } from '../lib/io/files';
import { ref, t, type Lang } from '../lib/site';

import BackgroundLinks from './BackgroundLinks';
import { targetMapping } from '../lib/workflows/foreground-mapping';

function treatmentSummary(value: unknown, hash: string) {
  if (!object(value) || !object(value.treatment)) throw Error();
  const { treatment_runs: runs, flows } = value.treatment;
  if (!(typeof runs === 'number' || runs === null) || !Array.isArray(flows)) throw Error();
  const range = object(value.removal) ? value.removal.range_mg_per_run : undefined;
  return {
    interval:
      runs === null &&
      Array.isArray(range) &&
      range.length === 2 &&
      range.every(Number.isFinite) &&
      range[0] <= range[1]
        ? range
        : undefined,
    runs,
    mapping: targetMapping(value, hash),
    flows: flows.map((flow) => {
      if (
        !object(flow) ||
        typeof flow.flow_name !== 'string' ||
        typeof flow.unit !== 'string' ||
        !(typeof flow.amount === 'number' || flow.amount === null)
      )
        throw Error();
      const missing = [];
      if (
        flow.activity_id === 'treatment-energy' &&
        flow.included === true &&
        flow.original_value === null &&
        flow.derivation === null
      )
        missing.push({
          key: 'quantity',
          source: typeof flow.source === 'string' ? flow.source : '',
        });
      if (flow.included === true && flow.amount === null && object(flow.derivation)) {
        for (const key of ['power', 'duration'] as const) {
          const observation = flow.derivation[key];
          if (object(observation) && observation.value === null)
            missing.push({
              key,
              source: typeof observation.source === 'string' ? observation.source : '',
            });
        }
      }
      return {
        activity: typeof flow.activity_id === 'string' ? flow.activity_id : flow.flow_name,
        name: flow.flow_name,
        amount: flow.amount,
        unit: flow.unit,
        missing,
      };
    }),
  };
}
export default function ForegroundNext({
  report,
  raw,
  lang,
  windows,
  auditRun,
  buildSha,
}: {
  report: string;
  raw: string;
  lang: Lang;
  windows: boolean;
  auditRun?: AuditRun;
  buildSha: string;
}) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const target = JSON.parse(raw).treatment_target;
  const [summary, setSummary] = useState<ReturnType<typeof treatmentSummary>>();
  const [error, setError] = useState<'hash' | 'file'>();
  const seq = useRef(0);
  const unavailable = tr('Unavailable', '不可用');
  const format = (value: number | null) =>
    value === null
      ? unavailable
      : new Intl.NumberFormat(lang, { maximumSignificantDigits: 8 }).format(value);
  return (
    <section className="box">
      <h2>
        {tr('Foreground complete · prepare for openLCA', '前景清单已生成 · 准备对接 openLCA')}
      </h2>
      {!summary?.mapping && <CatalystReview run={auditRun} lang={lang} />}
      {typeof target.value === 'number' && typeof target.unit === 'string' && (
        <p>
          {tr('Target apparent removal', '目标表观去除量')} · {target.value} {target.unit}
        </p>
      )}
      <label>
        {tr('View amounts from foreground.json', '从 foreground.json 查看折算用量')}
        <input
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const id = ++seq.current;
            try {
              if (file.size > maxBytes) throw Error();
              const bytes = await file.arrayBuffer();
              const hash = await digest(bytes);
              if (id !== seq.current) return;
              const output = JSON.parse(report).outputs.find(
                (o: unknown) => object(o) && o.ref === 'runs/foreground-1/foreground.json',
              );
              if (hash !== output?.sha256) {
                setError('hash');
                return;
              }
              setSummary(
                treatmentSummary(
                  readJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
                  hash,
                ),
              );
              setError(undefined);
            } catch {
              if (id === seq.current) setError('file');
            }
          }}
        />
      </label>
      {error && (
        <p role="alert">
          {error === 'hash'
            ? tr(
                'SHA-256 differs from the imported report. Select foreground.json from the same run.',
                'SHA-256 与已导入报告不符。请选择同一次运行的 foreground.json。',
              )
            : tr('Cannot read this foreground inventory.', '无法读取此前景清单。')}
        </p>
      )}
      {summary && (
        <>
          <p>
            {tr('Runs per treatment target', '达到处理目标的运行次数')} · {format(summary.runs)}
          </p>
          {summary.interval && (
            <p className="missing-energy">
              {tr('Apparent removal interval per run', '每次表观去除量区间')} ·{' '}
              {summary.interval.join(' – ')} mg.{' '}
              {tr(
                'An interval cannot determine a single run count.',
                '区间不能确定唯一的目标运行次数。',
              )}
            </p>
          )}
          {summary.flows.map((flow) =>
            flow.missing.map(({ key, source }) => (
              <p key={flow.activity + key} className="missing-energy">
                <bdi>{flow.name}</bdi> · {unavailable} ·{' '}
                {key === 'quantity'
                  ? tr('Electricity missing', '用电量缺测')
                  : key === 'power'
                    ? tr('Power missing', '功率缺测')
                    : tr('Duration missing', '时长缺测')}{' '}
                · <bdi>{source}</bdi>
              </p>
            )),
          )}
          {summary.mapping ? (
            <BackgroundLinks
              key={summary.mapping.hash}
              auditRun={auditRun}
              mapping={summary.mapping}
              lang={lang}
              windows={windows}
            />
          ) : (
            <ul>
              {summary.flows.map((f, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: immutable CLI inventory order.
                <li key={i}>
                  {f.name} · {format(f.amount)} {f.unit}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p>
        {tr(
          'Before LCIA, match foreground flows to providers in your licensed database. Check the product system, reference flow, flow property, unit and impact method against this service and amount.',
          '进行 LCIA 前，先将前景流映射至获准使用的数据库。逐项核对产品系统、参考流、流属性、单位和影响评价方法是否对应本次服务与目标量。',
        )}
      </p>
      <p>
        {tr(
          'Start the local IPC server for the intended database, then list its product systems and methods from the Skill directory.',
          '在目标数据库启动本地 IPC 服务后，从 Skill 目录运行以下命令查看产品系统与方法。',
        )}
      </p>
      <pre>
        {['ProductSystem', 'ImpactMethod']
          .map(
            (type) =>
              (windows ? 'python' : 'python3') +
              ' -X utf8 scripts/openlca_readonly.py list --type ' +
              type,
          )
          .join('\n')}
      </pre>
      <a href={ref('openlca-workflow', buildSha)}>
        {tr('Database mapping and read-only checks', '数据库映射与只读核对指南')} ↗
      </a>
    </section>
  );
}
