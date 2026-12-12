// Inline SVG colours are also used by standalone SVG files and the PNG renderer.
export const plot = {
  ink: '#223247',
  axis: '#52657b',
  rule: '#95a6b9',
  grid: '#dbe3ec',
  blue: '#356aa5',
  coral: '#bd512d',
  negative: '#b74442',
  balance: '#838c99',
} as const;

// Use workbook column order, never the contribution rank. Keep labels for repeated hues.
const processes = ['#4492aa', '#af5981', '#bd8027', plot.blue, '#8269ac', '#208777'];
export function processColor(index: number) {
  return processes[index % processes.length];
}
