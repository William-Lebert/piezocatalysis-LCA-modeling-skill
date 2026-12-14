import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { pngColors } from './pngColors';

// Split one contribution across five columns, including the two former zeros.
// Keep every category total, but give the last two columns the same display name.
function eightProcesses(path: string) {
  execFileSync('python', [
    '-c',
    `
from copy import deepcopy
from zipfile import ZipFile
import sys, xml.etree.ElementTree as ET
ET.register_namespace('', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main')
with ZipFile('public/n17-polar.xlsx') as src, ZipFile(sys.argv[1], 'w') as dst:
    for item in src.infolist():
        data = src.read(item)
        if item.filename == 'xl/worksheets/sheet4.xml':
            root = ET.fromstring(data)
            root.find('{*}dimension').set('ref', 'B2:M9')
            for row in root.findall('.//{*}row'):
                n = int(row.get('r'))
                if n in (4, 5):
                    continue
                cells = {c.get('r')[0]: c for c in row}
                for col in 'LM':
                    cell = deepcopy(cells['I'])
                    cell.set('r', col + str(n))
                    cells[col] = cell
                    row.append(cell)
                    if n in (2, 3):
                        cell.find('.//{*}t').text = 'process-' + col if n == 2 else 'Same label'
                if n >= 6:
                    amount = float(cells['I'].find('{*}v').text)
                    for col, share in zip('FGILM', (1, 2, 3, 6, 4)):
                        cells[col].find('{*}v').text = str(amount * share / 16)
            data = ET.tostring(root)
        dst.writestr(item, data)
`,
    path,
  ]);
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' eight processes keep their colours across plots and downloads',
    async ({ page }, info) => {
      const path = info.outputPath('eight.xlsx');
      eightProcesses(path);
      await page.goto((zh ? 'zh/' : '') + 'data/contributions/');
      const input = page.locator('input[accept=".xlsx"]');
      await expect(input).toBeEnabled();
      await input.setInputFiles(path);
      const mode = page.getByRole('combobox', { name: zh ? '图型' : 'Chart type', exact: true });
      const figure = page.locator('.plot-frame svg');
      const download = async (fmt: string) => {
        const event = page.waitForEvent('download');
        await page.getByRole('button', { name: new RegExp(fmt) }).click();
        const file = await event;
        const target = info.outputPath(file.suggestedFilename());
        await file.saveAs(target);
        return readFile(target);
      };
      const bars = new Map<string, string>();
      for (const kind of ['bar', 'rose', 'radar']) {
        await mode.selectOption(kind);
        if (kind === 'radar') {
          const first = page.getByRole('combobox', {
            name: zh ? '过程一' : 'First process',
            exact: true,
          });
          await first.selectOption('process-L');
          await page
            .getByRole('combobox', { name: zh ? '过程二' : 'Second process', exact: true })
            .selectOption('process-M');
          await first.selectOption('process-M');
        }
        const count = kind === 'radar' ? 2 : 8;
        await expect(figure.locator('[data-process]')).toHaveCount(count);
        const screen = await figure.evaluate((el) => new XMLSerializer().serializeToString(el));
        const xml = (await download('SVG')).toString();
        expect(xml).toBe(screen);
        const entries = await page.evaluate((text) => {
          const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
          return [...doc.querySelectorAll('[data-process]')].map(
            (el) =>
              [
                el.getAttribute('data-process') || '',
                el.getAttribute('stroke') ||
                  (el.querySelector('rect') ?? el).getAttribute('fill') ||
                  '',
              ] as const,
          );
        }, xml);
        const colors = entries.map(([, color]) => color);
        expect(new Set(colors).size).toBe(count);
        if (kind === 'radar') expect(entries.map(([id]) => id)).toEqual(['process-M', 'process-L']);
        for (const [id, color] of entries) {
          if (kind === 'bar') bars.set(id, color);
          expect(color).toBe(bars.get(id));
        }
        const { counts, bands } = await pngColors(
          page,
          await download('PNG'),
          colors,
          kind === 'bar' ? 318 / 900 : undefined,
        );
        if (kind === 'bar') expect(bands).toEqual(colors);
        for (const hits of counts) expect(hits).toBeGreaterThan(kind === 'bar' ? 5 : 20);
      }
    },
  );
}
