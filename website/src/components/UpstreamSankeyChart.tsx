import { plot, upstreamColors } from './plotPalette';
import { useMemo, type Ref } from 'react';
import { type Lang, t } from '../lib/site';
import { displayNumber, wrap } from './ContributionChart';
import type { Part, upstreamBook } from '../lib/io/upstream';
export type TreeBook = ReturnType<typeof upstreamBook>;
export function partName(p: Part, book: TreeBook, lang: Lang) {
  if (p.kind === 'direct') return t(lang, ['Direct contribution', '本过程直接贡献']);
  if (p.kind === 'balance') return t(lang, ['Unresolved balance', '未分解余额']);
  return book.nodes[p.node].name;
}
type Props = {
  book: TreeBook;
  focus: number;
  parts: Part[];
  lang: Lang;
  file: string;
  hash: string;
  buildSha: string;
  svgRef: Ref<SVGSVGElement>;
};
export default function UpstreamSankeyChart({
  book,
  focus,
  parts,
  lang,
  file,
  hash,
  buildSha,
  svgRef,
}: Props) {
  const tr = (en: string, zh: string) => t(lang, [en, zh]);
  const fmt = (v: number) => displayNumber(v, lang);
  const node = book.nodes[focus];
  const colors = useMemo(() => upstreamColors(book.nodes), [book.nodes]);
  const visible = parts
    .flatMap((p) => (p.value === null || p.value === 0 ? [] : [{ ...p, value: p.value }]))
    .sort(
      (a, b) => Math.sign(b.value) - Math.sign(a.value) || Math.abs(b.value) - Math.abs(a.value),
    );
  const max = Math.max(...visible.map((p) => Math.abs(p.value)));
  const scale = visible.reduce((s, p) => s + Math.abs(p.value) / max, 0);
  const bands = visible.map((p) => ({
    ...p,
    name: partName(p, book, lang),
    width: (Math.abs(p.value) / max / scale) * 160,
  }));
  const title = tr('Upstream contribution Sankey', '上游贡献桑基图');
  const root = book.nodes[0];
  const rootAmount = root.amount === null ? tr('Blank in workbook', '原表空白') : fmt(root.amount);
  const context = [
    tr('Background links unverified', '背景连接未核验'),
    ...wrap(
      tr('Reference', '参考过程') +
        ' · ' +
        root.name +
        ' · ' +
        rootAmount +
        ' ' +
        (root.amountUnit ?? ''),
      80,
    ),
    ...wrap(book.indicator + ' (' + book.unit + ')', 80),
    ...wrap(
      node.name +
        ' · ' +
        tr('Net result', '净结果') +
        ' ' +
        fmt(node.result ?? 0) +
        ' ' +
        book.unit,
      80,
    ),
  ];
  const top = 104 + context.length * 21;
  let cursor = top;
  const items = bands.map((p) => {
    const lines = wrap(p.name, 33);
    const height = Math.max(lines.length * 17 + 24, p.width);
    const mid = cursor + height / 2;
    cursor += height + 12;
    return { ...p, lines, mid };
  });
  const groups = [1, -1].flatMap((sign) => {
    const group = items.filter((p) => Math.sign(p.value) === sign);
    if (!group.length) return [];
    const height = group.reduce((s, p) => s + p.width, 0);
    const center = (group[0].mid + group[group.length - 1].mid) / 2;
    let y = center - height / 2;
    const links = group.map((p) => {
      const end = y + p.width / 2;
      y += p.width;
      return { ...p, end };
    });
    return [{ sign, center, height, links, total: group.reduce((s, p) => s + p.value, 0) }];
  });
  const bottom = cursor + 26;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      ref={svgRef}
      width="900"
      height={bottom}
      viewBox={`0 0 900 ${bottom}`}
      fontFamily="sans-serif"
      fill={plot.ink}
    >
      <title>{title}</title>
      <metadata>
        {JSON.stringify({
          build_git_sha: buildSha,
          background_check: {status:'unverified'},
          source_file: file,
          source_sha256: hash,
          worksheet: 'Upstream tree',
          indicator: book.indicator,
          unit: book.unit,
          reference_process: root.name,
          reference_amount: root.amount,
          reference_unit: root.amountUnit,
          focus_process: node.name,
          focus_row: node.row,
          net_result: node.result,
          parts: parts.map((p) => ({
            kind: p.kind,
            name: partName(p, book, lang),
            row: book.nodes[p.node].row,
            value: p.value,
          })),
        })}
      </metadata>
      <rect width="100%" height="100%" fill="white" />
      <text x="24" y="37" fontWeight="bold" fontSize="24">
        {title}
      </text>
      {context.map((s, i) => (
        <text key={s} x="24" y={68 + i * 21} fontSize="16">
          {s}
        </text>
      ))}
      <text x="24" y={top - 13} fontSize="14">
        {tr('Source of contribution', '贡献来源')}
      </text>
      <text x="696" y={top - 13} fontSize="14">
        {tr('Contribution subtotal', '贡献小计')}
      </text>
      {groups.map((g) => (
        <g key={g.sign}>
          {g.links.map((p) => {
            const color =
              p.kind === 'balance' ? plot.balance : g.sign > 0 ? colors[p.node] : plot.negative;
            const x = 340,
              end = 676,
              w = p.width / 2;
            const path = `M ${x} ${p.mid - w} C 475 ${p.mid - w}, 525 ${p.end - w}, ${end} ${p.end - w} v ${p.width} C 525 ${p.end + w}, 475 ${p.mid + w}, ${x} ${p.mid + w} Z`;
            return (
              <g key={p.kind + p.node}>
                <path
                  d={path}
                  data-width={p.width}
                  data-row={book.nodes[p.node].row}
                  fill={color}
                  fillOpacity="0.72"
                >
                  <title>
                    {p.name} · {fmt(p.value)} {book.unit}
                  </title>
                </path>
                <rect x={x - 6} y={p.mid - w} width="6" height={p.width} fill={color} />
                <text x="24" y={p.mid - p.lines.length * 8} fontSize="15">
                  {p.lines.map((s, i) => (
                    <tspan key={s} x="24" dy={i ? 17 : 0}>
                      {s}
                    </tspan>
                  ))}
                  <tspan x="24" dy="19" fontWeight="bold">
                    {fmt(p.value)}
                  </tspan>
                </text>
              </g>
            );
          })}
          <rect
            x="676"
            y={g.center - g.height / 2}
            width="9"
            height={g.height}
            fill={g.sign > 0 ? plot.blue : plot.negative}
          />
          <text x="696" y={g.center - 2} fontSize="16">
            {g.sign > 0 ? tr('Positive', '正贡献') : tr('Negative', '负贡献')}
          </text>
          <text x="696" y={g.center + 20} fontSize="17" fontWeight="bold">
            {fmt(g.total)}
          </text>
        </g>
      ))}
    </svg>
  );
}
