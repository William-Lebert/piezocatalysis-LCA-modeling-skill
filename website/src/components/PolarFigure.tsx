import { sourceLabel, type PlotSource } from '../lib/io/plot-source';
import type { Ref } from 'react';
import type { PolarData, PlotBook } from '../lib/io/polar';
import { t, type Lang } from '../lib/site';
import { displayNumber, wrap, wrapReview } from './ContributionChart';
import { plot, processColors } from './plotPalette';

const radius = 172;
const turn = Math.PI * 2;
const angle = (index: number, count: number) => (turn * index) / count - Math.PI / 2;
function positionLines(lines: string[], start: number, step: number) {
  return lines.map((text, i) => ({ text, y: start + i * step }));
}
function point(a: number, r: number) {
  return { x: Math.cos(a) * r, y: Math.sin(a) * r };
}
function sectorPath(index: number, count: number, r: number) {
  const a = angle(index, count);
  const half = (Math.PI / count) * 0.97;
  const start = point(a - half, r),
    end = point(a + half, r);
  return `M0 0 L${start.x} ${start.y} A${r} ${r} 0 ${count === 1 ? 1 : 0} 1 ${end.x} ${end.y} Z`;
}
function Plot({ data, colors }: { data: PolarData; colors: ReadonlyMap<string, string> }) {
  const radar = data.kind === 'radar';
  const count = radar ? data.axes.length : data.sectors.length;
  const ringLabels = count > 36 ? 2 : 1;
  return (
    <>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <circle
          key={f}
          r={radius * (radar ? f : Math.sqrt(f))}
          fill="none"
          stroke={f === 1 ? plot.rule : plot.grid}
        />
      ))}
      {Array.from({ length: count }, (_, i) => {
        const a = angle(i, count);
        const end = point(a, radius);
        const label = point(a, radius + 21 + (i % ringLabels) * 21);
        return (
          <g key={a}>
            {radar && <line x2={end.x} y2={end.y} stroke={plot.rule} />}
            <text
              {...label}
              dy="5"
              fontSize={count > 36 ? 12 : 15}
              textAnchor="middle"
              fontWeight="bold"
            >
              {i + 1}
            </text>
          </g>
        );
      })}
      {data.kind === 'radar' ? (
        <>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <text
              key={f}
              x="7"
              y={-radius * f + 5}
              paintOrder="stroke"
              stroke="white"
              strokeWidth="4"
              fontSize="12"
            >
              {f * 100}%
            </text>
          ))}
          {data.profiles.map((profile, i) => {
            const points = profile.values.map((v, j) => point(angle(j, count), radius * v.share));
            const color = colors.get(profile.id);
            return (
              <g
                key={profile.id}
                stroke={color}
                strokeWidth="2.8"
                fill="white"
                data-process={profile.id}
              >
                <polygon
                  points={points.map((p) => p.x + ',' + p.y).join(' ')}
                  fill={color}
                  fillOpacity="0.11"
                  strokeDasharray={i ? '8 5' : undefined}
                />
                {points.map((p, j) =>
                  i ? (
                    <rect key={data.axes[j].id} x={p.x - 4} y={p.y - 4} width="8" height="8" />
                  ) : (
                    <circle key={data.axes[j].id} cx={p.x} cy={p.y} r="4" />
                  ),
                )}
              </g>
            );
          })}
        </>
      ) : (
        data.sectors.map((s, i) =>
          s.amount === 0 ? null : (
            <path
              key={s.id}
              data-process={s.id}
              d={sectorPath(i, count, radius * s.radius)}
              fill={s.amount < 0 ? 'url(#polar-credit)' : colors.get(s.id)}
            >
              <title>
                {s.name} · {s.amount} {data.unit}
              </title>
            </path>
          ),
        )
      )}
    </>
  );
}
type Props = {
  data: PolarData;
  book: PlotBook;
  lang: Lang;
  file: string;
  hash: string;
  buildSha: string;
  proof: PlotSource;
  auditNote?: string;
  svgRef: Ref<SVGSVGElement>;
};
export default function PolarFigure({
  data,
  book,
  lang,
  file,
  hash,
  buildSha,
  proof,
  auditNote,
  svgRef,
}: Props) {
  const colors = processColors(book.processes);
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const fmt = (n: number) => displayNumber(n, lang);
  const percent = (ratio: number) =>
    new Intl.NumberFormat(lang, { style: 'percent', maximumSignificantDigits: 4 }).format(ratio);
  const title =
    data.kind === 'radar'
      ? tr('Process contribution shares', '过程贡献占比雷达图')
      : tr('Direct contributions by process', '过程直接贡献玫瑰图');
  const header = [
    sourceLabel(proof, lang),
    ...(auditNote ? wrapReview(auditNote, 85) : []),
    ...wrap(book.system + ' · ' + book.referenceAmount, 85),
    ...wrap(book.method, 85),
    ...wrap(
      data.kind === 'radar'
        ? tr(
            'Each axis shows direct contribution divided by its category total (0–100%).',
            '各轴均为过程直接贡献除以对应指标总值（0–100%）。',
          )
        : data.name + ' · ' + tr('Net total', '净合计') + ' ' + fmt(data.total) + ' ' + data.unit,
      85,
    ),
  ];
  if (data.kind === 'rose')
    header.push(
      tr(
        'Area shows magnitude. Hatched sectors are negative.',
        '等角扇区面积表示贡献绝对值，斜纹表示负贡献。',
      ),
    );
  const top = 74 + header.length * 21;
  const rows = data.kind === 'radar' ? data.axes : data.sectors;
  let nextY = top + 24;
  const legend =
    data.kind === 'radar'
      ? data.profiles.flatMap((p, i) =>
          wrap(p.name, 39).map((text, j) => {
            const y = nextY;
            nextY += 19;
            return { text, y, first: j === 0, index: i, color: colors.get(p.id) };
          }),
        )
      : [];
  if (legend.length) nextY += 18;
  const entries = rows.map((row, i) => {
    const y = nextY;
    const labels = wrap(row.name, 39);
    nextY += labels.length * 18 + 32;
    return {
      row,
      labels,
      y,
      values:
        data.kind === 'radar'
          ? data.profiles.map((p) => percent(p.values[i].share))
          : [fmt(data.sectors[i].amount)],
    };
  });
  const height = Math.max(top + 462, nextY + 10);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      ref={svgRef}
      width="940"
      height={height}
      viewBox={`0 0 940 ${height}`}
      fontFamily="sans-serif"
      role="img"
      aria-label={title}
      fill={plot.ink}
    >
      <title>{title}</title>
      <metadata>
        {JSON.stringify({
          build_git_sha: buildSha,
          background_check: proof,
          source_file: file,
          source_sha256: hash,
          system: book.system,
          reference_amount: book.referenceAmount,
          method: book.method,
          ...data,
        })}
      </metadata>
      <defs>
        <pattern
          id="polar-credit"
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <rect width="7" height="7" fill={plot.negative} />
          <path d="M0 0V7" stroke="white" strokeWidth="3" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="white" />
      <text x="24" y="38" fontSize="24" fontWeight="bold">
        {title}
      </text>
      {positionLines(header, 68, 21).map(({ text, y }) => (
        <text key={y} x="24" y={y} fontSize="15">
          {text}
        </text>
      ))}
      <g transform={`translate(235 ${top + 229})`}>
        <Plot data={data} colors={colors} />
      </g>
      {legend.map(({ text, y, first, index, color }) => (
        <g key={y}>
          {first && (
            <line
              x1="490"
              y1={y - 5}
              x2="523"
              y2={y - 5}
              stroke={color}
              strokeWidth="3"
              strokeDasharray={index ? '8 5' : undefined}
            />
          )}
          <text x="535" y={y} fontWeight="bold" fontSize="15">
            {text}
          </text>
        </g>
      ))}
      {entries.map(({ row, y, labels, values }, i) => (
        <g key={row.id}>
          {data.kind === 'rose' && data.sectors[i].amount !== 0 && (
            <rect
              x="471"
              y={y - 11}
              width="11"
              height="11"
              fill={data.sectors[i].amount < 0 ? 'url(#polar-credit)' : colors.get(row.id)}
            />
          )}
          <text x="490" y={y} fontSize="15" fontWeight="bold">
            {i + 1}
          </text>
          {positionLines(labels, y, 18).map(({ text, y: baseline }) => (
            <text key={baseline} x="525" y={baseline} fontSize="15">
              {text}
            </text>
          ))}
          {values.map((v, j) => {
            const x = 525 + 135 * j;
            const baseline = y + labels.length * 18 + 2;
            const radar = data.kind === 'radar';
            const color = radar ? colors.get(data.profiles[j].id) : undefined;
            return (
              <g key={j ? 'second' : 'first'}>
                {radar &&
                  (j ? (
                    <rect x={x} y={baseline - 10} width="9" height="9" fill={color} />
                  ) : (
                    <circle cx={x + 5} cy={baseline - 6} r="5" fill={color} />
                  ))}
                <text
                  x={radar ? x + 16 : x}
                  y={baseline}
                  fill={!radar && data.sectors[i].amount < 0 ? plot.negative : plot.ink}
                  fontWeight="bold"
                  fontSize="15"
                >
                  {v}
                </text>
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}
