import { execFileSync } from 'node:child_process';
import { pngColors } from './pngColors';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const fixture = (name: string) => resolve('tests/fixtures/u', name);
test.use({ trace: 'retain-on-failure' });
for (const zh of [false, true]) {
  const locale = zh ? 'zh/' : '';
  test(
    (zh ? 'zh' : 'en') + ' U01–U04 first file before workflow startup',
    async ({ page }, info) => {
      // Hold the JS until we have inspected exactly what users can do on first paint.
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      await page.route('**/*.js', async (route) => {
        await gate;
        await route.continue();
      });
      const input = page.locator('#workflow-file');
      const save = page.getByRole('button', { name: /campaigns.json/ });
      try {
        await page.goto(locale + 'workflows/', { waitUntil: 'commit' });
        await expect(input).toBeVisible();
        await expect(input).toBeDisabled({ timeout: 1500 });
        await expect(save).toBeDisabled();
      } finally {
        release();
      }
      await expect(input).toBeEnabled();
      const original = readFileSync(fixture('manual.json'));
      await input.setInputFiles({
        name: 'U-series.json',
        mimeType: 'application/json',
        buffer: original,
      });
      const event = page.waitForEvent('download');
      await save.click();
      const file = await event;
      await file.saveAs(info.outputPath('campaigns.json'));
      expect(readFileSync(info.outputPath('campaigns.json')).equals(original)).toBe(true);
      const note = page.locator('.input-origin');
      for (const item of ['U-series.json', 'U01', 'U02', 'U03', 'U04'])
        await expect(note).toContainText(item);
      const report = execFileSync(process.env.PYTHON || 'python', [
        '../piezocatalysis-lca-modeling/scripts/experimental_quality.py',
        info.outputPath('campaigns.json'),
      ]);
      await page
        .locator('#workflow-evidence')
        .setInputFiles({
          name: 'quality-result.json',
          mimeType: 'application/json',
          buffer: report,
        });
      const summaries = page.locator('.audit-summary summary strong');
      await expect(summaries).toHaveText([
        '18 mg',
        '24 mg',
        '6 mg',
        (zh ? '区间 ' : 'Interval ') + '29.76 – 30 mg',
      ]);
      await input.setInputFiles({
        name: 'broken.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{'),
      });
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(note).toContainText('U-series.json');
      await page.locator('#workflow-source').fill('{}');
      await expect(note).toHaveCount(0);
    },
  );
  // Keep the two independent download sequences in separate browser contexts.
  const plotChecks = (snapshot: boolean) =>
    async ({ page }: { page: Page }, info: TestInfo) => {
      const sha = (name: string) =>
        createHash('sha256')
          .update(readFileSync(fixture(name)))
          .digest('hex');
      // Extend the historical synthetic result in memory, keeping the original for legacy replay.
      const bound = (model: string) => {
        const name = 'impact-' + model + '-1.json';
        const data = JSON.parse(readFileSync(fixture(name), 'utf8'));
        data.foreground_links_sha256 = sha(model + '.json');
        return { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) };
      };
      await page.goto(locale + 'data/contributions/');
      const workbook = page.locator('input[accept=".xlsx"]');
      await expect(workbook).toBeEnabled();
      const panel = page.locator('.plot-evidence');
      const files = panel.locator('input');
      const chart = page.locator('svg:has(metadata)');
      const incomplete = 'U02-incomplete.xlsx';
      const complete = 'U02-openLCA.xlsx';
      async function load(name: string) {
        await workbook.setInputFiles(fixture(name));
        await expect(chart.locator('metadata')).toContainText(sha(name));
      }
      async function exportPair(
        label: string,
        name: string,
        score: number,
        status: string,
        linked?: number,
      ) {
        const title = await panel.locator('strong').textContent();
        const fills = await chart
          .locator('g[data-process] rect')
          .evaluateAll((rects) =>
            rects
              .filter((r) => Number(r.getAttribute('width')) > 0)
              .map((r) => r.getAttribute('fill') || ''),
          );
        expect(fills.length).toBe(linked === 6 ? 3 : 4);
        for (const fmt of ['SVG', 'PNG']) {
          const w = page.waitForEvent('download');
          await page
            .getByRole('button', { name: (zh ? '下载 ' : 'Download ') + fmt, exact: true })
            .click();
          const out = info.outputPath(label + '.' + fmt.toLowerCase());
          await (await w).saveAs(out);
          const bytes = readFileSync(out);
          if (fmt === 'PNG') {
            expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
            expect((await pngColors(page, bytes, fills, 318 / 900)).bands).toEqual(fills);
          } else {
            const text = bytes.toString();
            const result = await page.evaluate((raw) => {
              const svg = new DOMParser().parseFromString(raw, 'image/svg+xml');
              return {
                meta: JSON.parse(svg.querySelector('metadata')?.textContent || '{}'),
                header: svg.querySelectorAll('text')[1]?.textContent,
              };
            }, text);
            expect(result.header).toBe(title);
            expect(result.meta.source_sha256).toBe(sha(name));
            expect(result.meta.total).toBeCloseTo(score, 12);
            const check = result.meta.background_check;
            expect(check.status).toBe(status);
            if (linked) {
              const model = linked === 6 ? 'baseline' : 'system';
              expect(check).toMatchObject({
                linked,
                total: 7,
                unresolved: linked === 6 ? ['activity:effluent'] : [],
                foreground_target: { amount: 60, unit: 'mg' },
                foreground_sha256: sha('foreground.json'),
                links_sha256: sha(model + '.json'),
                calculation_sha256: createHash('sha256').update(bound(model).buffer).digest('hex'),
              });
            } else expect(check.linked).toBeUndefined();
          }
        }
      }
      await load(complete);
      await expect(panel).toHaveAttribute('data-state', 'unverified');
      if (!snapshot) await exportPair('independent', complete, 0.08282, 'unverified');
      await panel.locator('summary').click();
      await files.nth(0).setInputFiles(fixture('foreground.json'));
      await files.nth(1).setInputFiles(fixture('system.json'));
      if (snapshot) {
        await files.nth(2).setInputFiles(fixture('impact-system-1.json'));
        await expect(panel).toContainText(zh ? '缺少模型核验记录' : 'Model snapshot missing');
        await exportPair('unbound', complete, 0.08282, 'unverified');
        await files.nth(2).setInputFiles(bound('system'));
        await expect(panel).toContainText('7/7');
        const stale = JSON.parse(readFileSync(fixture('system.json'), 'utf8'));
        stale.model_snapshot_sha256 = 'a'.repeat(64);
        await files.nth(1).setInputFiles({
          name: 'stale.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(stale)),
        });
        await expect(panel).toContainText(zh ? '连接报告不匹配' : 'Connection report mismatch');
        await expect(chart).not.toContainText('7/7');
        await exportPair('stale', complete, 0.08282, 'mismatch');
        await expect(panel.locator('.amount-card')).toHaveCount(0);
        await expect(panel.locator('.report-digests code')).toHaveText([
          sha('system.json'),
          createHash('sha256').update(JSON.stringify(stale)).digest('hex'),
        ]);
        // Synthetic amount check. Bind this calculation to the exact bytes of the new report.
        const calculation = JSON.parse(bound('system').buffer.toString());
        stale.model_reference = {
          amount: calculation.setup.amount,
          unit: calculation.unit_label_user_asserted,
          unit_uuid: calculation.setup.unit['@id'],
          property_uuid: calculation.setup.flowProperty['@id'],
        };
        const energy = stale.exchanges.find(
          (r: { exchange_key: string }) => r.exchange_key === 'activity:treatment-energy',
        );
        Object.assign(energy, { model_amount: 0.1125, model_unit: 'kWh' });
        const buffer = Buffer.from(JSON.stringify(stale));
        calculation.foreground_links_sha256 = createHash('sha256').update(buffer).digest('hex');
        await files
          .nth(1)
          .setInputFiles({ name: 'current.json', mimeType: 'application/json', buffer });
        await files
          .nth(2)
          .setInputFiles({
            name: 'calculation.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(calculation)),
          });
        const card = panel.locator('.amount-card');
        await expect(panel).toContainText('7/7');
        await expect(card.locator('dd')).toHaveText([
          '0.075 kWh',
          '0.1125 kWh',
          '+0.0375 kWh',
          '+50%',
        ]);
        await expect(card).toContainText(zh ? '处理用电' : 'Treatment electricity');
        await expect(panel.locator('.amount-counts')).toContainText(
          zh ? '未核验 6' : 'Unchecked 6',
        );
        await card.locator('summary').click();
        await expect(card).toContainText('power_W');
        await page.setViewportSize({ width: 360, height: 820 });
        await panel.locator('.report-digests summary').click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          360,
        );
        await expect(chart.locator('metadata')).not.toContainText('power_W');
        await files.nth(1).setInputFiles(fixture('system.json'));
        await expect(panel).toContainText(zh ? '连接报告不匹配' : 'Connection report mismatch');
        await expect(card).toHaveCount(0);
        await panel.locator('button[type=reset]').click();
        await expect(panel.locator('.report-digests')).toHaveCount(0);
        return;
      }
      await files.nth(2).setInputFiles(bound('system'));
      await expect(panel).toContainText('7/7');
      await exportPair('linked', complete, 0.08282, 'matched', 7);
      const report = JSON.parse(readFileSync(fixture('impact-system-1.json'), 'utf8'));
      report.impacts = [];
      await files.nth(2).setInputFiles({
        name: 'missing-category.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(report)),
      });
      await expect(panel).toHaveAttribute('data-state', 'mismatch');
      await expect(chart).not.toContainText('7/7');
      await exportPair('category-mismatch', complete, 0.08282, 'mismatch');
      await files.nth(2).setInputFiles(bound('system'));
      await expect(panel).toContainText('7/7');
      await load(incomplete);
      await expect(panel).toHaveAttribute('data-state', 'mismatch');
      await expect(chart).not.toContainText('7/7');
      await files.nth(1).setInputFiles(fixture('baseline.json'));
      await expect(panel).toHaveAttribute('data-state', 'mismatch');
      await files.nth(2).setInputFiles(bound('baseline'));
      await expect(panel).toContainText('6/7');
      await expect(panel).toContainText('activity:effluent');
      await exportPair('missing', incomplete, 0.07082, 'incomplete', 6);
      await page.setViewportSize({ width: 360, height: 820 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await files
        .nth(0)
        .setInputFiles({
          name: 'other.json',
          buffer: Buffer.concat([readFileSync(fixture('foreground.json')), Buffer.from(' ')]),
          mimeType: 'application/json',
        });
      await expect(panel).toContainText('SHA-256');
      await expect(panel).toHaveAttribute('data-state', 'mismatch');
      await panel.getByRole('button', { name: zh ? '清除核验文件' : 'Clear evidence' }).click();
      await expect(panel).toHaveAttribute('data-state', 'unverified');
    };
  test((zh ? 'zh' : 'en') + ' U02 background sources, swaps and PNG/SVG', plotChecks(false));
  test((zh ? 'zh' : 'en') + ' U02 old connection snapshots and PNG/SVG', plotChecks(true));
}
