import { plot } from './plotPalette';
import type { Ref } from 'react';
import { t, type Lang } from '../lib/site';
import type { compareScenarios, trendPoints } from '../lib/io/target-trend';
import { displayNumber, wrap } from './ContributionChart';

type Props = {
  lang: Lang;
  buildSha: string;
  data: ReturnType<typeof compareScenarios>;
  category: ReturnType<typeof compareScenarios>['categories'][number];
  points: ReturnType<typeof trendPoints>;
  mg: number;
  svgRef: Ref<SVGSVGElement>;
};
export default function TargetTrendChart({
  lang,
  buildSha,
  data,
  category,
  points,
  mg,
  svgRef,
}: Props) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const fmt = (n: number) => displayNumber(n, lang);
  const first = data.sorted[0];
  const xmin = points[0].target,
    xmax = points[points.length - 1].target;
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const magnitude = Math.max(...values.map(Math.abs)) || 1;
  const lo = Math.min(0, ...values) / magnitude;
  const hi = lo === 0 && !values.some((v) => v > 0) ? 1 : Math.max(0, ...values) / magnitude;
  const details = [
    tr('Background links unverified', '背景连接未核验'),
    ...wrap(first.context['Product system:'], 84),
    ...wrap(
      first.context['Impact method:'] + ' · ' + category.name + ' (' + category.unit + ')',
      84,
    ),
  ];
  const top = 76 + details.length * 20,
    bottom = top + 240,
    left = 112,
    right = 740;
  const x = (v: number) => left + ((v - xmin) / (xmax - xmin)) * (right - left);
  const y = (v: number) => bottom - ((v / magnitude - lo) / (hi - lo)) * (bottom - top);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const title = tr('Impact by treatment target', '处理目标与核算结果');
  const xLabel = tr('Apparent removal target (mg)', '表观去除目标量（mg）');
  const spacedTargets = points.every((p, i) => !i || x(p.target) - x(points[i - 1].target) >= 100);
  const xTicks = spacedTargets
    ? points.map((p) => p.target)
    : ticks.map((f) => xmin + f * (xmax - xmin));
  const hasGap = values.length < points.length;
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      viewBox={`0 0 864 ${bottom + 100}`}
      width="864"
      height={bottom + 100}
      fontFamily="sans-serif"
      fill={plot.ink}
    >
      <title>{title}</title>
      <metadata>
        {JSON.stringify({
          build_git_sha: buildSha,
          background_check: {status:'unverified'},
          context: first.context,
          reference_unit: first.referenceUnit,
          mg_per_reference_unit: mg,
          category,
          points,
        })}
      </metadata>
      <rect width="100%" height="100%" fill="white" />
      <text x="28" y="38" fontSize="24" fontWeight="bold">
        {title}
      </text>
      {details.map((line, i) => (
        <text key={line} x="28" y={68 + i * 20} fontSize="15">
          {line}
        </text>
      ))}
      {ticks.map((f) => {
        const v = ((1 - f) * lo + f * hi) * magnitude;
        const cy = bottom - f * (bottom - top);
        return (
          <g key={f}>
            <line x1={left} x2={right} y1={cy} y2={cy} stroke={plot.grid} />
            <text x={left - 10} y={cy + 5} textAnchor="end" fontSize="13">
              {fmt(v)}
            </text>
          </g>
        );
      })}
      <line x1={left} x2={left} y1={top} y2={bottom} stroke={plot.axis} />
      {xTicks.map((target) => (
        <text key={target} x={x(target)} y={bottom + 33} fontSize="14" textAnchor="middle">
          {fmt(target)}
        </text>
      ))}
      {points.map((p, i) => {
        const prev = points[i - 1];
        return (
          <g key={p.target}>
            {p.value !== null && prev && prev.value !== null && (
              <line
                data-segment=""
                x1={x(prev.target)}
                y1={y(prev.value)}
                x2={x(p.target)}
                y2={y(p.value)}
                stroke={plot.blue}
                strokeWidth="3"
              />
            )}
          </g>
        );
      })}
      {points.map((p) =>
        p.value === null ? (
          <text key={p.target} x={x(p.target)} y={bottom + 12} textAnchor="middle" fontSize="16">
            ×
            <title>
              {fmt(p.target)} mg · {tr('Missing', '缺测')}
            </title>
          </text>
        ) : (
          <circle
            key={p.target}
            data-target={p.target}
            cx={x(p.target)}
            cy={y(p.value)}
            r="6"
            fill={plot.blue}
            stroke="white"
            strokeWidth="3"
          >
            <title>
              {fmt(p.target)} mg · {fmt(p.value)} {category.unit}
            </title>
          </circle>
        ),
      )}
      <text x={(left + right) / 2} y={bottom + 58} fontSize="16" textAnchor="middle">
        {xLabel}
      </text>
      <text x="28" y={bottom + 84} fontSize="14">
        {tr('Reference conversion', '参考数量换算')} · {fmt(mg)} mg/{first.referenceUnit}
        {hasGap ? '   × ' + tr('Missing result', '结果缺测') : ''}
      </text>
    </svg>
  );
}
