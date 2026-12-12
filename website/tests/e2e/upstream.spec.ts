import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
for (const zh of [false, true])
  test(
    (zh ? 'zh' : 'en') + ' native upstream tree drills down and exports Sankey ribbons',
    async ({ page }, info) => {
      await page.goto((zh ? 'zh/' : '') + 'data/contributions/');
      await page
        .getByRole('link', {
          name: zh ? '用桑基图查看上游贡献' : 'Explore an upstream contribution Sankey',
        })
        .click();
      await page.getByRole('button', { name: /N17/ }).click();
      const chart = page.locator('svg[role=img]').filter({ has: page.locator('metadata') });
      await expect(chart.locator('path[data-row]')).toHaveCount(4);
      const dl = page.waitForEvent('download');
      await page
        .getByRole('link', { name: zh ? '下载示例工作簿' : 'Download example workbook' })
        .click();
      const sample = await dl;
      const path = info.outputPath('n17.xlsx');
      await sample.saveAs(path);
      const file = page.locator('input[type=file]');
      await file.setInputFiles(path);
      await expect(page.getByText(/0.116448 synthetic points/).first()).toBeVisible();
      const wastewater = page.getByRole('row').filter({ hasText: 'Wastewater treatment N' });
      await expect(wastewater).toContainText('4.5 L');
      await expect(wastewater).toContainText('0.018');
      await page.getByRole('button', { name: /N17 preparation/ }).click();
      await expect(chart.locator('path[data-row]')).toHaveCount(3);
      await expect(page.getByRole('row').filter({ hasText: 'Electricity supply' })).toContainText(
        '0.03',
      );
      for (const fmt of ['SVG', 'PNG']) {
        const event = page.waitForEvent('download');
        await page.getByRole('button', { name: new RegExp(fmt) }).click();
        const download = await event;
        expect(download.suggestedFilename()).toBe('upstream-sankey.' + fmt.toLowerCase());
        const output = info.outputPath(download.suggestedFilename());
        await download.saveAs(output);
        const bytes = await readFile(output);
        if (fmt === 'SVG') {
          const { meta, widths } = await page.evaluate((xml) => {
            const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
            return {
              meta: JSON.parse(doc.querySelector('metadata')?.textContent || '{}'),
              widths: [...doc.querySelectorAll('path')].map((p) =>
                Number(p.getAttribute('data-width')),
              ),
            };
          }, bytes.toString());
          expect(meta.source_sha256).toBe(
            createHash('sha256')
              .update(await readFile(path))
              .digest('hex'),
          );
          expect(meta.build_git_sha).toBe(
            execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          );
          expect(meta.focus_row).toBe(5);
          expect(meta.net_result).toBeCloseTo(0.044448, 14);
          expect(meta.parts.map((p: { value: number | null }) => p.value)).toEqual([
            0.030000000000000006,
            0.014400000000000001,
            0.00004800000000000001,
            null,
          ]);
          expect(widths[0] / widths[1]).toBeCloseTo(0.03 / 0.0144, 12);
          expect(widths[2] / widths[1]).toBeCloseTo(0.000048 / 0.0144, 12);
        } else {
          const ink = await page.evaluate(async (raw) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + raw;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw Error();
            ctx.drawImage(image, 0, 0);
            const pixels = ctx.getImageData(Math.floor(image.width / 2), 0, 1, image.height).data;
            return pixels.some(
              (v, i) => i % 4 === 0 && v === 119 && pixels[i + 1] === 180 && pixels[i + 2] === 192,
            );
          }, bytes.toString('base64'));
          expect(ink).toBe(true);
        }
      }
      await file.setInputFiles('public/n17-openlca.xlsx');
      await expect(page.getByRole('alert')).toContainText(
        zh ? '上一份工作簿' : 'previous workbook',
      );
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await expect(chart.locator('path[data-row]')).toHaveCount(3);
      await page.getByRole('button', { name: 'N17 treatment per 90 mg' }).click();
      await expect(chart.locator('path[data-row]')).toHaveCount(4);
    },
  );
