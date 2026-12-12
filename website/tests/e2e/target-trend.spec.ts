import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const names = ['n17-45mg.xlsx', 'n17-openlca.xlsx', 'n17-180mg.xlsx'];
for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' N17 target trend from native workbook imports and image downloads',
    async ({ page }, info) => {
      await page.goto((zh ? 'zh/' : '') + 'data/contributions/');
      await page
        .getByRole('link', {
          name: zh ? '用折线图比较处理目标' : 'Compare treatment targets in a line chart',
        })
        .click();
      await page.getByRole('button', { name: /N17/ }).click();
      const chart = page.getByRole('img', {
        name: zh ? '处理目标与核算结果' : 'Impact by treatment target',
      });
      await expect(chart.locator('circle')).toHaveCount(3);
      const file = page.locator('input[type=file]');
      await file.setInputFiles([...names].reverse().map((n) => 'public/' + n));
      const scale = page.getByRole('spinbutton');
      await expect(scale).toHaveValue('');
      await scale.fill('90');
      await expect(chart.locator('line[data-segment]')).toHaveCount(2);
      for (const [i, n] of ['0.058224', '0.116448', '0.232896'].entries())
        await expect(page.locator('tbody tr').nth(i)).toContainText(n);
      for (const fmt of ['SVG', 'PNG']) {
        const event = page.waitForEvent('download');
        await page.getByRole('button', { name: new RegExp(fmt) }).click();
        const download = await event;
        const path = info.outputPath(download.suggestedFilename());
        await download.saveAs(path);
        const bytes = await readFile(path);
        if (fmt === 'SVG') {
          const proof = await page.evaluate((xml) => {
            const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
            return {
              meta: JSON.parse(doc.querySelector('metadata')?.textContent || '{}'),
              x: [...doc.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cx'))),
            };
          }, bytes.toString());
          expect(proof.meta.build_git_sha).toBe(
            execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          );
          expect((proof.x[2] - proof.x[1]) / (proof.x[1] - proof.x[0])).toBeCloseTo(2);
          for (const [i, name] of names.entries()) {
            expect(proof.meta.points[i].hash).toBe(
              createHash('sha256')
                .update(await readFile('public/' + name))
                .digest('hex'),
            );
            expect(proof.meta.points[i].target).toBe([45, 90, 180][i]);
          }
        } else {
          const colored = await page.evaluate(async (data) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + data;
            await img.decode();
            const cv = document.createElement('canvas');
            cv.width = img.width;
            cv.height = img.height;
            const ctx = cv.getContext('2d');
            if (!ctx) throw Error('canvas');
            ctx.drawImage(img, 0, 0);
            const pixel = ctx.getImageData(Math.floor(img.width / 2), 0, 1, img.height).data;
            return pixel.some(
              (v, i) => i % 4 === 0 && v === 0 && pixel[i + 1] === 107 && pixel[i + 2] === 131,
            );
          }, bytes.toString('base64'));
          expect(colored).toBe(true);
        }
      }
      const gap = info.outputPath('missing.xlsx');
      execFileSync('python', [
        '-c',
        [
          'from zipfile import ZipFile',
          'import sys',
          'with ZipFile(sys.argv[1]) as src, ZipFile(sys.argv[2],"w") as dst:',
          ' for item in src.infolist():',
          '  data=src.read(item)',
          '  if item.filename=="xl/worksheets/sheet3.xml":',
          '   cell=b\'<c r="E3" t="n"><v>0.11644800000000001</v></c>\'',
          '   assert cell in data',
          '   data=data.replace(cell,b"")',
          '  dst.writestr(item,data)',
        ].join('\n'),
        'public/' + names[1],
        gap,
      ]);
      await file.setInputFiles(['public/' + names[2], gap, 'public/' + names[0]]);
      await expect(scale).toHaveValue('');
      await scale.fill('90');
      await expect(page.locator('tbody tr').nth(1)).toContainText(zh ? '缺测' : 'Missing');
      await expect(chart.locator('circle')).toHaveCount(2);
      await expect(chart.locator('line[data-segment]')).toHaveCount(0);
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await expect(page.getByRole('spinbutton')).toHaveValue('90');
      await expect(page.locator('tbody tr').nth(1)).toContainText(zh ? 'Missing' : '缺测');
    },
  );
}
