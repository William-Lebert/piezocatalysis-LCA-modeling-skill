import { downloadBlob } from './files';

async function renderPng(blob: Blob, width: number, height: number) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2.5, 8192 / height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error())), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function saveChart(chart: SVGSVGElement, name: string, format: 'svg' | 'png') {
  const blob = new Blob([new XMLSerializer().serializeToString(chart)], {
    type: 'image/svg+xml;charset=utf-8',
  });
  downloadBlob(
    name + '.' + format,
    format === 'svg'
      ? blob
      : await renderPng(blob, chart.viewBox.baseVal.width, chart.viewBox.baseVal.height),
  );
}
