import { sourceLabel, type PlotSource } from '../lib/io/plot-source';
import { plot, processColors } from './plotPalette';
import type { Ref } from 'react';
import type { Series } from '../lib/io/contributions';
import { t, type Lang } from '../lib/site';

// Allow wider glyphs in names and keep every label in the exported figure.
export function wrap(text: string, limit: number) {
  const lines: string[] = [];
  let line = '',
    width = 0;
  for (const c of text) {
    const w = c.charCodeAt(0) > 255 ? 2 : 1;
    if (width + w > limit || c === '\n') {
      lines.push(line);
      line = '';
      width = 0;
    }
    if (c !== '\n') {
      line += c;
      width += w;
    }
  }
  lines.push(line);
  return lines;
}
// Break a long review at its label before wrapping a register interval or its unit.
export function wrapReview(text: string, limit: number) {
  return text.split('\n').flatMap((note) => {
    const lines = wrap(note, limit);
    const detail = note.indexOf(' · ');
    if (lines.length === 1 || detail < 1) return lines;
    const values = note.slice(detail);
    // Keep the run, meter ID and register interval together when comparing sources.
    const parts = wrap(values, limit).length > 1 ? values.split(/(?= ≠ )/) : [values];
    return [...wrap(note.slice(0, detail), limit), ...parts.flatMap((v) => wrap(v, limit))];
  });
}
export function displayNumber(n: number, lang: Lang) {
  const magnitude = Math.abs(n);
  const notation =
    magnitude >= 1e7 || (magnitude > 0 && magnitude < 1e-4) ? 'scientific' : 'standard';
  return new Intl.NumberFormat(lang, {
    maximumSignificantDigits: 8,
    useGrouping: false,
    notation,
  }).format(n);
}
type Props = {
  series: Series;
  processes: { id: string }[];
  system: string;
  method: string;
  referenceAmount: string;
  lang: Lang;
  file: string;
  hash: string;
  buildSha: string;
  proof: PlotSource;
  auditNote?: string;
  svgRef: Ref<SVGSVGElement>;
};
export default function ContributionChart({
  series,
  processes,
  system,
  method,
  referenceAmount,
  lang,
  file,
  hash,
  buildSha,
  proof,
  auditNote,
  svgRef,
}: Props) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const title = tr('Direct process contributions', '直接过程贡献');
  const fmt = (n: number) => displayNumber(n, lang);
  const context = [
    sourceLabel(proof, lang),
    ...(auditNote ? wrapReview(auditNote, 90) : []),
    ...wrap(system + ' · ' + referenceAmount, 90),
    ...wrap(method + ' · ' + series.name + ' (' + series.unit + ')', 90),
  ];
  const top = 92 + context.length * 20;
  const left = 312,
    right = 744;
  const colors = processColors(processes);
  const amounts = series.rows.map((r) => r.amount);
  const span = Math.max(...amounts.map(Math.abs)) || 1;
  const min = Math.min(0, ...amounts) / span,
    max = Math.max(0, ...amounts) / span;
  const x = (value: number) => left + ((value / span - min) / (max - min || 1)) * (right - left);
  const zero = x(0);
  const axisMin = Math.min(0, ...amounts);
  const axisMax = Math.max(0, ...amounts);
  const ticks = [0];
  // Use round tick values, keeping zero as the reference even when credits are negative.
  const interval = axisMax / 4 - axisMin / 4;
  if (interval > 0) {
    const power = 10 ** Math.floor(Math.log10(interval));
    const step = ([1, 2, 5, 10].find((n) => n * power >= interval) ?? 10) * power;
    if (step > 0 && Number.isFinite(step)) {
      for (let n = Math.ceil(axisMin / step); n <= Math.floor(axisMax / step); n++) {
        if (n !== 0) ticks.push(n * step);
      }
    }
  }
  let bottom = top + 12;
  const rows = series.rows.map((r) => {
    const lines = wrap(r.name, 32);
    const height = Math.max(38, lines.length * 17 + 10);
    const y = bottom + height / 2;
    bottom += height;
    return { ...r, lines, y };
  });
  const height = bottom + 76;
  const meta = {
    source: file,
    source_sha256: hash,
    build_git_sha: buildSha,
    background_check: proof,
    sheet: 'Direct impact contributions',
    system,
    method,
    referenceAmount,
    category: series.id,
    unit: series.unit,
    total: series.total,
    rows: series.rows,
  };
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      width="900"
      height={height}
      viewBox={'0 0 900 ' + height}
      role="img"
      aria-labelledby="contribution-title contribution-desc"
      fontFamily="Arial, sans-serif"
      fill={plot.ink}
    >
      <title id="contribution-title">{title + ' · ' + series.name}</title>
      <desc id="contribution-desc">
        {system + ' · ' + tr('Total', '合计') + ' ' + fmt(series.total) + ' ' + series.unit}
      </desc>
      <metadata>{JSON.stringify(meta)}</metadata>
      <rect width="900" height={height} fill="white" />
      <text x="24" y="36" fontSize="24" fontWeight="bold">
        {title}
      </text>
      {context.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed line positions in a static figure.
        <text key={'context-' + i} x="24" y={64 + i * 20} fontSize="14">
          {line}
        </text>
      ))}
      <text x="24" y={top} fontSize="14" fontWeight="bold">
        {tr('Process', '过程')}
      </text>
      <text x="876" y={top} textAnchor="end" fontSize="14" fontWeight="bold">
        {tr('Contribution', '贡献值')}
      </text>
      <line x1="24" x2="876" y1={top + 8} y2={top + 8} stroke={plot.rule} />
      {ticks
        .filter((v) => v !== 0)
        .map((v) => (
          <line key={v} x1={x(v)} x2={x(v)} y1={top + 12} y2={bottom} stroke={plot.grid} />
        ))}
      <line x1={zero} x2={zero} y1={top + 12} y2={bottom} stroke={plot.axis} />
      {rows.map((r) => (
        <g key={r.id} data-process={r.id}>
          <title>{r.name + ' · ' + r.amount + ' ' + series.unit}</title>
          {r.lines.map((line, i) => (
            <text
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed line positions within one label.
              key={r.id + i}
              x="24"
              y={r.y + 5 + (i - (r.lines.length - 1) / 2) * 17}
              fontSize="14"
            >
              {line}
            </text>
          ))}
          <rect
            x={Math.min(x(r.amount), zero)}
            y={r.y - 8}
            width={Math.abs(x(r.amount) - zero)}
            height="16"
            fill={r.amount < 0 ? plot.negative : colors.get(r.id)}
          />
          <text x="876" y={r.y + 5} textAnchor="end" fontSize="15">
            {fmt(r.amount)}
          </text>
        </g>
      ))}
      {ticks.map((v) => (
        <text key={v} x={x(v)} y={bottom + 16} textAnchor="middle" fontSize="12">
          {fmt(v)}
        </text>
      ))}
      <line x1="24" x2="876" y1={bottom + 26} y2={bottom + 26} stroke={plot.rule} />
      <text x="24" y={bottom + 51} fontSize="16" fontWeight="bold">
        {tr('Total', '合计') + ' · ' + fmt(series.total) + ' ' + series.unit}
      </text>
    </svg>
  );
}
