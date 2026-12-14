import { pngColors } from './pngColors';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

for (const zh of [true, false])
  test(
    (zh ? 'zh' : 'en') + ' native radar and rose figures preserve scale, source and language',
    async ({ page }, info) => {
      await page.goto((zh ? 'zh/' : '') + 'data/contributions/');
      await page.getByRole('button', { name: /N17/ }).click();
      const figure = page.locator('.plot-frame svg');
      await expect(figure.locator('polygon')).toHaveCount(2);
      const event = page.waitForEvent('download');
      await page
        .getByRole('link', { name: zh ? '下载四指标工作簿' : 'Download four-category workbook' })
        .click();
      const path = info.outputPath('indicators.xlsx');
      await (await event).saveAs(path);
      const hash = createHash('sha256')
        .update(await readFile(path))
        .digest('hex');
      const input = page.locator('input[accept=".xlsx"]');
      await input.setInputFiles('public/n17-openlca.xlsx');
      await expect(page.getByRole('alert')).toContainText('3–8');
      await expect(figure).toHaveCount(0);
      await input.setInputFiles(path);
      await expect(figure.locator('polygon')).toHaveCount(2);
      const axis = page.getByRole('checkbox', { name: 'A marker score' });
      const first = page.getByRole('combobox', {
        name: zh ? '过程一' : 'First process',
        exact: true,
      });
      const selected = await first.inputValue();
      await axis.uncheck();
      await expect(first).toHaveValue(selected);
      await expect(figure.locator('g[data-process] circle')).toHaveCount(3);
      await axis.check();
      const mode = page.getByRole('combobox', { name: zh ? '图型' : 'Chart type', exact: true });
      for (const kind of ['radar', 'rose']) {
        if (kind === 'rose') {
          await mode.selectOption('rose');
          await page
            .getByRole('combobox', { name: zh ? '影响指标' : 'Impact category', exact: true })
            .selectOption({ label: 'N marker score' });
          await expect(figure.locator('path[data-process]')).toHaveCount(4);
        }
        for (const format of ['SVG', 'PNG']) {
          const result = page.waitForEvent('download');
          await page.getByRole('button', { name: new RegExp(format) }).click();
          const download = await result;
          expect(download.suggestedFilename()).toBe(
            'contribution-' + kind + '.' + format.toLowerCase(),
          );
          const output = info.outputPath(download.suggestedFilename());
          await download.saveAs(output);
          const bytes = await readFile(output);
          if (format === 'SVG') {
            const proof = await page.evaluate((xml) => {
              const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
              return {
                meta: JSON.parse(doc.querySelector('metadata')?.textContent || '{}'),
                radii: [...doc.querySelectorAll('path[data-process]')].map((p) =>
                  Number(p.getAttribute('d')?.split(' A')[1].split(' ')[0]),
                ),
                points: [...doc.querySelectorAll('g[data-process] circle')].map((p) =>
                  Math.hypot(Number(p.getAttribute('cx')), Number(p.getAttribute('cy'))),
                ),
              };
            }, bytes.toString());
            expect(proof.meta.source_sha256).toBe(hash);
            expect(proof.meta.build_git_sha).toBe(
              execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
            );
            expect(proof.meta.kind).toBe(kind);
            if (kind === 'radar') {
              expect(proof.meta.axes).toHaveLength(4);
              expect(proof.meta.profiles[0].id).toBe(selected);
              expect(proof.points[2] / 172).toBeCloseTo(0.075 / 0.116448, 12);
            } else {
              expect(proof.meta.sectors.map((s: { amount: number }) => s.amount)).toEqual([
                0, 0, 0.014400000000000001, 0.07500000000000001, 0.009048, 0.018000000000000002,
              ]);
              expect((proof.radii[0] / proof.radii[1]) ** 2).toBeCloseTo(0.0144 / 0.075, 12);
            }
          } else {
            const colors = await figure
              .locator('[data-process]')
              .evaluateAll((items) =>
                items.map(
                  (item) => item.getAttribute(item.tagName === 'g' ? 'stroke' : 'fill') || '',
                ),
              );
            expect(new Set(colors).size).toBe(kind === 'radar' ? 2 : 4);
            const { counts } = await pngColors(page, bytes, colors);
            for (const count of counts) expect(count).toBeGreaterThan(500);
          }
        }
      }
      const sectors = await figure
        .locator('path[data-process]')
        .evaluateAll((items) =>
          items.map((p) => [p.getAttribute('data-process'), p.getAttribute('fill')] as const),
        );
      await mode.selectOption('bar');
      for (const [id, color] of sectors) {
        await expect(figure.locator(`g[data-process="${id}"] rect`)).toHaveAttribute(
          'fill',
          color || '',
        );
      }
      await mode.selectOption('rose');
      await input.setInputFiles('public/n17-upstream.xlsx');
      await expect(page.getByRole('alert')).toContainText(
        zh ? '上一份工作簿' : 'previous workbook',
      );
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await expect(figure.locator('path[data-process]')).toHaveCount(4);
      await expect(figure).toContainText('0.116448');
      await page
        .getByRole('combobox', { name: zh ? 'Chart type' : '图型', exact: true })
        .selectOption('radar');
      await expect(figure.locator('polygon')).toHaveCount(2);
      const signed = info.outputPath('credit.xlsx');
      execFileSync('python', [
        '-c',
        [
          'from zipfile import ZipFile',
          'import sys, xml.etree.ElementTree as ET',
          'with ZipFile(sys.argv[1]) as src, ZipFile(sys.argv[2], "w") as dst:',
          ' for entry in src.infolist():',
          '  data=src.read(entry)',
          '  if entry.filename=="xl/worksheets/sheet4.xml":',
          '   root=ET.fromstring(data)',
          '   cells={cell.get("r"):cell.find("{*}v") for cell in root.findall(".//{*}c")}',
          '   cells["F6"].text="-0.01"',
          '   cells["G6"].text="0.01"',
          '   ET.register_namespace("", "http://schemas.openxmlformats.org/spreadsheetml/2006/main")',
          '   data=ET.tostring(root)',
          '  dst.writestr(entry,data)',
        ].join('\n'),
        path,
        signed,
      ]);
      await input.setInputFiles(signed);
      await expect(page.getByRole('alert')).toContainText('A marker score');
      await expect(figure).toHaveCount(0);
      await page
        .getByRole('combobox', { name: zh ? 'Chart type' : '图型', exact: true })
        .selectOption('rose');
      await expect(figure.locator('path[fill="url(#polar-credit)"]')).toHaveCount(1);
      await expect(figure).toContainText('-0.01');
    },
  );
