import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const skill = resolve('../piezocatalysis-lca-modeling');
function cli(script: string, args: string[], code = 0) {
  const r = spawnSync(process.env.PYTHON || 'python', [join(skill, 'scripts', script), ...args], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1' },
  });
  expect(r.status, r.stderr + ' ' + r.stdout.slice(0, 300)).toBe(code);
  return r.stdout;
}
async function save(page: Page, folder: string, name: string, button = true) {
  const waiting = page.waitForEvent('download');
  if (button) await page.getByRole('button', { name: 'Download ' + name, exact: true }).click();
  else await page.getByRole('link', { name, exact: true }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toBe(name);
  await file.saveAs(join(folder, name));
}
for (const path of ['quick', 'guided', 'batch'] as const)
  test('browser to local CLI · ' + path, async ({ page }) => {
    const temp = await mkdtemp(join(tmpdir(), '合成 LCA '));
    try {
      await page.goto('workflows/');
      await page.locator('astro-island[ssr]').first().waitFor({ state: 'detached' });
      await page.getByLabel('Research task').selectOption(path);
      if (path === 'batch') {
        for (const file of [
          'batch.json',
          'constant.json',
          'variable-exact.json',
          'variable-censored.json',
        ]) {
          await save(page, temp, file, false);
          expect(await readFile(join(temp, file))).toEqual(
            await readFile(join(skill, 'assets/examples/synthetic-cycles', file)),
          );
        }
        const args = ['batch', join(temp, 'batch.json'), '--output-dir', join(temp, 'output')];
        cli('piezolca.py', args);
        cli('piezolca.py', ['verify-batch', join(temp, 'output')]);
        cli('piezolca.py', args, 1);
        return;
      }
      const filename = path === 'quick' ? 'campaigns.json' : 'case.json';
      await save(page, temp, filename);
      let report: string;
      if (path === 'quick') {
        report = join(temp, 'report.json');
        await writeFile(report, cli('experimental_quality.py', [join(temp, filename)]));
      } else {
        const manifest = join(temp, 'workflow.json');
        await page.getByLabel('Require a local').check();
        await save(page, temp, 'workflow.json');
        const planned = JSON.parse(cli('piezolca.py', ['plan', manifest], 2));
        expect(planned.stages.foreground.status).toBe('PENDING');
        cli('workflow_state.py', ['resume', manifest, 'foreground'], 1);
        await writeFile(
          join(temp, 'approval.json'),
          JSON.stringify({
            stage: 'foreground',
            request: planned.stages.foreground.approval_request,
            reviewer: 'Synthetic test reviewer',
          }),
        );
        const resume = ['resume', manifest, 'foreground', '--approval', 'approval.json'];
        cli('workflow_state.py', resume);
        cli('workflow_state.py', resume, 1);
        expect(JSON.parse(cli('piezolca.py', ['plan', manifest])).scientific_review).toBe(
          'NOT_EVALUATED',
        );
        report = join(temp, 'runs/foreground-1/workflow-state.json');
      }
      await page.getByLabel('Import local execution evidence').setInputFiles(report);
      await expect(
        page.getByText('Imported file · reported local status.', { exact: false }),
      ).toBeVisible();
      const result = page.locator('details[open] pre');
      await expect(result).toContainText(path === 'quick' ? 'evidence_gaps' : 'workflow-state/2');
      const raw = page.getByLabel('Input JSON');
      await raw.fill((await raw.inputValue()) + ' ');
      await page.getByLabel('Import local execution evidence').setInputFiles(report);
      await expect(page.getByRole('alert')).toContainText('BLOCKED');
      await page.getByRole('button', { name: 'Clear workspace' }).click();
      await expect(raw).toHaveValue('');
      await page.getByRole('button', { name: 'Download ' + filename, exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
