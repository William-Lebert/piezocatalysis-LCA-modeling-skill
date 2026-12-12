import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' N17 openLCA workbook to PNG and SVG',
    async ({ page: workflow }, info) => {
      await workflow.goto((zh ? 'zh/' : '') + 'workflows/');
      await workflow.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      const draft = workflow.getByRole('textbox');
      await draft.fill('{"quick":"local draft"}');
      const opened = workflow.context().waitForEvent('page');
      await workflow
        .getByRole('link', {
          name: zh ? /用 openLCA Excel 核算结果绘图/ : /Plot results from openLCA Excel/,
        })
        .click();
      const page = await opened;
      await expect(draft).toHaveValue('{"quick":"local draft"}');
      const dl = page.waitForEvent('download');
      await page
        .getByRole('link', {
          name: zh ? '下载 N17 合成核算工作簿' : 'Download the synthetic N17 workbook',
        })
        .click();
      const sample = await dl;
      const path = info.outputPath('N17.xlsx');
      await sample.saveAs(path);
      const hash = createHash('sha256')
        .update(await readFile(path))
        .digest('hex');
      const file = page.getByLabel(zh ? '核算结果工作簿（.xlsx）' : 'Results workbook (.xlsx)');
      await expect(file).toBeEnabled();
      await file.setInputFiles(path);
      const sheet = page.getByLabel(zh ? '工作表' : 'Worksheet');
      await expect(sheet).toHaveValue('Direct impact contributions');
      await sheet.selectOption('Total upstream impacts');
      await expect(page.getByRole('status')).toContainText('Total upstream impacts');
      await expect(page.getByRole('button', { name: /PNG/ })).toHaveCount(0);
      await sheet.selectOption('Direct impact contributions');
      const chart = page.getByRole('img', {
        name: zh ? /直接过程贡献/ : /Direct process contributions/,
      });
      await expect(chart.locator('g[data-process]')).toHaveCount(6);
      await expect(chart).toContainText('0.116448 synthetic points');
      for (const fmt of ['SVG', 'PNG']) {
        const event = page.waitForEvent('download');
        await page.getByRole('button', { name: (zh ? '下载 ' : 'Download ') + fmt }).click();
        const f = await event;
        expect(f.suggestedFilename()).toBe('direct-contributions.' + fmt.toLowerCase());
        const output = info.outputPath(f.suggestedFilename());
        await f.saveAs(output);
        const bytes = await readFile(output);
        if (fmt === 'SVG') {
          const proof = await page.evaluate((s) => {
            const doc = new DOMParser().parseFromString(s, 'image/svg+xml');
            const bars = [...doc.querySelectorAll('g[data-process] rect')];
            return {
              metadata: JSON.parse(doc.querySelector('metadata')?.textContent || '{}'),
              widths: bars.map((el) => Number(el.getAttribute('width'))),
            };
          }, bytes.toString());
          expect(proof.metadata.source_sha256).toBe(hash);
          expect(proof.metadata.build_git_sha).toBe(
            execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          );
          expect(proof.metadata.total).toBeCloseTo(0.116448, 12);
          expect(proof.metadata.rows.map((r: { amount: number }) => r.amount)).toEqual([
            0.07500000000000001, 0.018000000000000002, 0.014400000000000001, 0.009048, 0, 0,
          ]);
          expect(proof.widths.filter((w) => w === 0)).toHaveLength(2);
        } else {
          expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
          const barCount = await page.evaluate(async (base64) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + base64;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw Error();
            ctx.drawImage(image, 0, 0);
            const pixels = ctx.getImageData(
              Math.round((image.width * 318) / 900),
              0,
              1,
              image.height,
            ).data;
            let count = 0,
              inside = false;
            for (let i = 0; i < pixels.length; i += 4) {
              const bar = pixels[i] === 0 && pixels[i + 1] === 107 && pixels[i + 2] === 131;
              if (bar && !inside) count++;
              inside = bar;
            }
            return count;
          }, bytes.toString('base64'));
          expect(barCount).toBe(4);
        }
      }
      const inconsistent = info.outputPath('inconsistent.xlsx');
      execFileSync('python', [
        '-c',
        [
          'from zipfile import ZipFile',
          'import sys',
          'with ZipFile(sys.argv[1]) as source, ZipFile(sys.argv[2],"w") as dest:',
          ' for entry in source.infolist():',
          '  data=source.read(entry)',
          '  if entry.filename=="xl/worksheets/sheet3.xml":',
          '   assert b"0.11644800000000001" in data',
          '   data=data.replace(b"0.11644800000000001",b"0.99")',
          '  dest.writestr(entry,data)',
        ].join('\n'),
        path,
        inconsistent,
      ]);
      await file.setInputFiles(inconsistent);
      await expect(page.getByRole('alert')).toContainText(zh ? '总值不符' : 'do not add up');
      await expect(chart.locator('metadata')).toContainText(hash);
      await expect(page.getByRole('button', { name: /SVG/ })).toBeEnabled();
      await file.setInputFiles({
        name: 'damaged.xlsx',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('damaged'),
      });
      await expect(page.getByRole('alert')).toContainText(
        zh ? '仍显示上一份工作簿' : 'Still showing the previous workbook',
      );
      await expect(chart).toContainText('0.116448 synthetic points');
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await expect(
        page.getByRole('img', { name: zh ? /Direct process contributions/ : /直接过程贡献/ }),
      ).toContainText('0.116448 synthetic points');
    },
  );
}
