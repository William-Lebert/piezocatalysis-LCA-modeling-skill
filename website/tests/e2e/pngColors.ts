import type { Page } from '@playwright/test';

// Compare PNG pixels to the live SVG. Sample a vertical line or the left plot area
// (excluding the polar legend). Allow rounding when compositing ribbons over white.
export function pngColors(page: Page, bytes: Buffer, colors: string[], x?: number, opacity = 1) {
  return page.evaluate(
    async ({ raw, colors, x, opacity }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + raw;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('canvas');
      ctx.drawImage(image, 0, 0);
      const width = x === undefined ? Math.floor(image.width / 2) : 1;
      const pixels = ctx.getImageData(
        Math.round(image.width * (x ?? 0)),
        0,
        width,
        image.height,
      ).data;
      const palette = colors.map((color) => {
        if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error('Missing SVG colour');
        return [1, 3, 5].map((i) =>
          Math.round(parseInt(color.slice(i, i + 2), 16) * opacity + 255 * (1 - opacity)),
        );
      });
      const counts = colors.map(() => 0);
      const bands: string[] = [];
      let previous = -1;
      for (let i = 0; i < pixels.length; i += 4) {
        const match = palette.findIndex(
          ([r, g, b]) =>
            Math.abs(r - pixels[i]) <= 1 &&
            Math.abs(g - pixels[i + 1]) <= 1 &&
            Math.abs(b - pixels[i + 2]) <= 1,
        );
        if (match >= 0) {
          counts[match]++;
          if (width === 1 && match !== previous) bands.push(colors[match]);
        }
        previous = match;
      }
      return { counts, bands };
    },
    { raw: bytes.toString('base64'), colors, x, opacity },
  );
}
