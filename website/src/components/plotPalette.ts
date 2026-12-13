import type { UpstreamNode } from '../lib/io/upstream';

// Inline SVG colours are also used by standalone SVG files and the PNG renderer.
export const plot = {
  ink: '#223247',
  axis: '#52657b',
  rule: '#95a6b9',
  grid: '#dbe3ec',
  blue: '#356aa5',
  negative: '#b74442',
  balance: '#838c99',
} as const;

// Keep the original six colours. Each additional swatch maximises the minimum
// OKLab distance to earlier swatches on a sampled sRGB grid, avoiding credit
// red and balance grey. The workbook and the visible Sankey layer each cap at 80.
// prettier-ignore
const processes = [
  '#4492aa', '#af5981', '#bd8027', plot.blue, '#8269ac', '#208777', '#641996', '#64500f',
  '#78193c', '#2da523', '#0a28a0', '#c869dc', '#0a730f', '#9b197d', '#0a5a5f', '#4b82eb',
  '#694b6e', '#787d19', '#eb5a96', '#0a4b0f', '#5a46c8', '#87644b', '#a041b9', '#e65a0f',
  '#2d4682', '#9169eb', '#6e9b69', '#5a321e', '#b47daf', '#913c0f', '#502d5f', '#be2369',
  '#0a4bb9', '#78419b', '#506e46', '#913755', '#c84baa', '#0a69dc', '#8787d2', '#288c3c',
  '#a57864', '#731969', '#376e78', '#aa640f', '#96910f', '#462daf', '#235f32', '#6464dc',
  '#875f78', '#0a82c3', '#d74173', '#50509b', '#412387', '#964687', '#0aa08c', '#cd6e87',
  '#aa64be', '#78640f', '#414114', '#6e825f', '#3c96d7', '#647396', '#7d50c3', '#64374b',
  '#821991', '#3c5a7d', '#64377d', '#b43291', '#194b3c', '#23a05f', '#78503c', '#c36941',
  '#9b8c5a', '#647dbe', '#0a829b', '#d269b4', '#6e5a91', '#69910f', '#733c14', '#0a7d50',
];

// Assign before ranking, filtering zeros or picking radar profiles.
export function processColors(columns: readonly { id: string }[]) {
  return new Map(columns.map(({ id }, i) => [id, processes[i]]));
}

// Upstream trees have no UUIDs. Assign by node before sorting ribbons. A node's
// direct contribution keeps its incoming colour even when drilling down.
// A tree can exceed 80 nodes, so wrap between layers, reserving the parent
// colour when a positive direct contribution shares the layer.
export function upstreamColors(
  nodes: readonly Pick<UpstreamNode, 'children' | 'result' | 'direct'>[],
) {
  const colors = nodes.map((_, i) => processes[i % processes.length]);
  if (nodes.length <= processes.length) return colors;
  let next = 1;
  nodes.forEach((parent, i) => {
    for (const child of parent.children) {
      if ((nodes[child].result ?? 0) <= 0) continue;
      if ((parent.direct ?? 0) > 0 && processes[next % processes.length] === colors[i]) next++;
      colors[child] = processes[next++ % processes.length];
    }
  });
  return colors;
}
