import { aqUpload, aqLoading } from '../aq-fixtures';
import { apUpload } from '../ap-fixtures';
import Papa from 'papaparse';
import { test, expect, type Page } from '@playwright/test';
import { mkdir, mkdtemp, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

test.use({ trace: 'retain-on-failure' });

const skill = resolve('../piezocatalysis-lca-modeling');
function cli(script: string, args: string[], code = 0) {
  const r = spawnSync(process.env.PYTHON || 'python', [join(skill, 'scripts', script), ...args], {
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1' },
  });
  expect(r.status, r.stderr + ' ' + r.stdout.slice(0, 300)).toBe(code);
  return r.stdout;
}
async function save(
  page: Page,
  folder: string,
  name: string,
  downloadLabel: string | false = 'Download',
) {
  const waiting = page.waitForEvent('download');
  if (downloadLabel)
    await page.getByRole('button', { name: downloadLabel + ' ' + name, exact: true }).click();
  else await page.getByRole('link', { name, exact: true }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toBe(name);
  await file.saveAs(join(folder, name));
}

test('own PC/PPC batch · preflight, case isolation, comparability and recovery', async ({ page }) => {
  const temp = await mkdtemp(join(tmpdir(), 'own-paired-batch-'));
  const files = ['pc', 'ppc'].map((route) => 'paired-batch-' + route + '.json');
  try {
    const originals = await Promise.all(files.map((file) =>
      readFile(join(skill, 'assets/examples/synthetic-paired-water-service', file))));
    originals[1] = Buffer.from('\uFEFF' + originals[1].toString('utf8').replace(/\r?\n/g, '\r\n'));
    await page.goto('workflows/');
    await page.locator('astro-island[ssr]').first().waitFor({ state: 'detached' });
    await page.getByLabel('Research task').selectOption('batch');
    const input = page.getByLabel('Choose local case JSON files');
    const evidence = page.getByLabel('Import batch preflight or verification JSON');
    async function exportInputs(folder: string, sources: Buffer[], paired = true) {
      await input.setInputFiles(sources.map((buffer, index) => ({
        buffer, name: files[index], mimeType: 'application/json',
      })));
      for (const id of ['case-1', 'case-2']) {
        await page.getByLabel('Source and permission for ' + id).fill('Public synthetic case');
        await save(page, folder, id + '-input.json');
      }
      if (paired) {
        await page.getByRole('button', { name: 'Add a PC/PPC pair' }).click();
        await page.getByRole('combobox', { name: 'PC · pair-1', exact: true }).selectOption('case-1');
        await page.getByRole('combobox', { name: 'PPC · pair-1', exact: true }).selectOption('case-2');
      }
      await save(page, folder, 'batch.json');
      return join(folder, 'batch.json');
    }
    async function importJson(raw: string) {
      await evidence.setInputFiles({ name: 'evidence.json', mimeType: 'application/json', buffer: Buffer.from(raw) });
    }
    function run(manifest: string, name: string, code = 0) {
      const output = join(temp, name);
      cli('piezolca.py', ['batch', manifest, '--output-dir', output], code);
      return cli('piezolca.py', ['verify-batch', output, '--evidence'], code);
    }

    const manifest = await exportInputs(temp, originals);
    const exported = JSON.parse(await readFile(manifest, 'utf8'));
    expect(exported.cases.map((item: { sha256: string }) => item.sha256)).toEqual(
      originals.map((original) => createHash('sha256').update(original).digest('hex')),
    );
    for (const [index, original] of originals.entries()) {
      expect(await readFile(join(temp, 'case-' + (index + 1) + '-input.json'))).toEqual(original);
    }
    await importJson(cli('piezolca.py', ['preflight-batch', manifest]));
    await expect(page.getByText('Imported input preflight')).toBeVisible();
    const normal = run(manifest, 'normal');
    await importJson(normal);
    await expect(page.getByText('PPC minus PC 0.05 kWh/m³', { exact: false })).toBeVisible();
    await expect(page.getByText('NOT_RUN / NOT_EVALUATED', { exact: false })).toBeVisible();

    await input.setInputFiles({
      name: 'oversized.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify('x'.repeat(1024 * 1024))),
    });
    await expect(page.getByRole('alert')).toContainText('Input exceeds the 1 MiB limit.');
    for (const id of ['case-1', 'case-2']) {
      await expect(page.getByLabel('Source and permission for ' + id)).toHaveValue(
        'Public synthetic case',
      );
    }
    await expect(page.getByRole('combobox', { name: 'PC · pair-1', exact: true })).toHaveValue(
      'case-1',
    );
    await expect(page.getByRole('combobox', { name: 'PPC · pair-1', exact: true })).toHaveValue(
      'case-2',
    );
    await expect(page.getByText('Imported input preflight')).toBeVisible();
    await expect(page.getByText('PPC minus PC 0.05 kWh/m³', { exact: false })).toBeVisible();
    const afterRejection = join(temp, 'after-rejection');
    await mkdir(afterRejection);
    await save(page, afterRejection, 'batch.json');
    expect(await readFile(join(afterRejection, 'batch.json'))).toEqual(await readFile(manifest));

    const missing = join(temp, 'case-2-input.json');
    await unlink(missing);
    const failed = JSON.parse(cli('piezolca.py', ['preflight-batch', manifest], 2));
    expect(failed.cases.map((item: { status: string }) => item.status)).toEqual(['pass', 'failed']);
    await importJson(run(manifest, 'partial', 2));
    await expect(page.getByText('case-2 · Failed', { exact: false })).toBeVisible();
    await expect(page.getByText('PPC minus PC 0.05 kWh/m³', { exact: false })).toHaveCount(0);

    await writeFile(missing, originals[1]);
    const recovered = run(manifest, 'recovered');
    expect(recovered).toBe(normal);
    await importJson(recovered);
    await expect(page.getByText('PPC minus PC 0.05 kWh/m³', { exact: false })).toBeVisible();

    const conflicting = JSON.parse(new TextDecoder().decode(originals[1]));
    conflicting.service.observation_window_min = 135;
    const changed = join(temp, 'changed');
    await mkdir(changed);
    const newManifest = await exportInputs(changed, [originals[0], Buffer.from(JSON.stringify(conflicting))]);
    await expect(page.getByText('Imported input preflight')).toHaveCount(0);
    await expect(page.getByText('Imported local verification')).toHaveCount(0);
    await importJson(normal);
    await expect(page.getByRole('alert')).toContainText('SHA-256');
    const incompatible = run(newManifest, 'incompatible');
    expect(JSON.parse(incompatible).summary.comparability.pairs[0].ppc_minus_pc_kwh_per_m3).toBeNull();
    await importJson(incompatible);
    await expect(page.getByText('pair-1 · not_comparable', { exact: true })).toBeVisible();

    const legacy = join(temp, 'legacy');
    await mkdir(legacy);
    const cyclic = await Promise.all(['constant.json', 'variable-exact.json'].map((file) =>
      readFile(join(skill, 'assets/examples/synthetic-cycles', file))));
    await page.getByRole('combobox', { name: 'Batch format' }).selectOption('1');
    const legacyManifest = await exportInputs(legacy, cyclic, false);
    const legacyEvidence = run(legacyManifest, 'cyclic-result');
    expect(JSON.parse(legacyEvidence).summary.schema_version).toBe('piezolca.foreground-batch-result/1');
    await importJson(legacyEvidence);
    await expect(page.getByText('Imported local verification')).toBeVisible();

    const task = page.getByLabel('Research task');
    const clear = page.getByRole('button', { name: 'Clear all tasks', exact: true });
    const dialog = page.getByRole('dialog');
    await task.selectOption('quick');
    await clear.click();
    await expect(dialog.getByRole('listitem')).toHaveText('Batch delivery and verification');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await task.selectOption('batch');
    await expect(page.getByText('Imported local verification')).toBeVisible();
    await clear.click();
    await dialog.getByRole('button', { name: 'Confirm clearing all tasks' }).click();
    await expect(page.getByText('Imported local verification')).toHaveCount(0);
    await expect(evidence).toBeDisabled();
    await expect(page.getByRole('combobox', { name: 'Batch format' })).toHaveValue('2');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

for (const [lang, path] of [
  ['en', 'quick'],
  ['zh', 'quick'],
  ['en', 'guided'],
  ['zh', 'guided'],
  ['en', 'batch'],
] as const)
  test(lang + ' browser to local CLI · ' + path, async ({ page }) => {
    const zh = lang === 'zh';
    const downloadLabel = zh ? '下载' : 'Download';
    const temp = await mkdtemp(join(tmpdir(), '合成 LCA '));
    try {
      await page.goto((zh ? 'zh/' : '') + 'workflows/');
      await page.locator('astro-island[ssr]').first().waitFor({ state: 'detached' });
      const task = page.getByLabel(zh ? '研究任务' : 'Research task');
      if (path === 'quick') {
        await task.selectOption('guided');
        await page.getByRole('checkbox').check();
      }
      await task.selectOption(path);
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
      await save(page, temp, filename, downloadLabel);
      let report: string;
      if (path === 'quick') {
        report = join(temp, 'report.json');
        await writeFile(report, cli('experimental_quality.py', [join(temp, filename)]));
      } else {
        const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        await expect(
          page.getByRole('link', { name: zh ? '审批格式' : 'Approval format' }),
        ).toHaveAttribute(
          'href',
          'https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/' +
            sha +
            '/piezocatalysis-lca-modeling/references/workflow-portability.md',
        );
        const manifest = join(temp, 'workflow.json');
        await page.getByRole('checkbox').check();
        await save(page, temp, 'workflow.json', downloadLabel);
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
      const evidence = page.getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence');
      await evidence.setInputFiles(report);
      await expect(
        page.getByText(zh ? '已导入文件中的本地状态。' : 'Imported file · reported local status.', {
          exact: false,
        }),
      ).toBeVisible();
      const result = page.locator('details[open] pre');
      await expect(result).toContainText(path === 'quick' ? 'evidence_gaps' : 'workflow-state/2');
      const raw = page.getByRole('textbox');
      const original = await raw.inputValue();
      const verifiedReport = await result.textContent();
      const inputFile = page.getByLabel(zh ? '选用本地输入' : 'Use a local input instead');
      for (const [invalid, message] of [
        ['{', zh ? 'JSON 语法错误' : 'Invalid JSON syntax'],
        ['{}', zh ? '缺少必填字段' : 'Required field is missing'],
      ]) {
        await inputFile.setInputFiles({
          name: 'invalid.json',
          mimeType: 'application/json',
          buffer: Buffer.from(invalid),
        });
        await expect(page.getByRole('alert')).toContainText(message);
        await expect(inputFile).toBeFocused();
        await expect(raw).toHaveValue(original);
        await expect(result).toBeVisible();
        expect(await result.textContent()).toBe(verifiedReport);
        if (path === 'guided') await expect(page.getByRole('checkbox')).toBeChecked();
      }
      if (path === 'quick') {
        await task.selectOption('guided');
        await expect(page.getByRole('checkbox')).toBeChecked();
        await task.selectOption('quick');
        expect(await result.textContent()).toBe(verifiedReport);
      }
      await inputFile.setInputFiles(join(temp, filename));
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(await result.textContent()).toBe(verifiedReport);

      const record = JSON.parse(await readFile(report, 'utf8'));
      const mismatched = structuredClone(record);
      if (path === 'quick') mismatched.input_sha256 = '0'.repeat(64);
      else mismatched.dependencies.inputs[0].sha256 = '0'.repeat(64);
      const retained = zh
        ? '仍显示上一份已核验的报告'
        : 'The previous verified report is still shown';
      for (const [body, reason] of [
        ['{', zh ? 'JSON 语法错误' : 'Invalid JSON syntax'],
        [JSON.stringify(mismatched), 'SHA-256'],
      ]) {
        await evidence.setInputFiles({
          name: 'invalid-report.json',
          mimeType: 'application/json',
          buffer: Buffer.from(body),
        });
        await expect(evidence).toBeFocused();
        await expect(evidence).toHaveAccessibleDescription(new RegExp(reason));
        await expect(page.getByRole('alert')).toContainText(retained);
        await expect(raw).toHaveValue(original);
        expect(await result.textContent()).toBe(verifiedReport);
        if (path === 'guided') await expect(page.getByRole('checkbox')).toBeChecked();
      }
      // Reorder the same CLI fields to distinguish the second file without changing its meaning.
      const second = Object.fromEntries(Object.entries(record).reverse());
      await evidence.setInputFiles({
        name: 'second-report.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(second)),
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(result).toHaveText(JSON.stringify(second, null, 2));

      const changed = JSON.parse(original);
      if (path === 'quick') changed.campaigns[0].id += '-replacement';
      else changed.system += ' (replacement)';
      const replacement = JSON.stringify(changed);
      await inputFile.setInputFiles({
        name: filename,
        mimeType: 'application/json',
        buffer: Buffer.from(replacement),
      });
      await expect(raw).toHaveValue(replacement);
      await expect(result).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
      if (path === 'guided') await expect(page.getByRole('checkbox')).toBeChecked();
      await evidence.setInputFiles(report);
      await expect(page.getByRole('alert')).toContainText('SHA-256');
      await expect(page.getByRole('alert')).not.toContainText(retained);

      await raw.fill(original);
      await evidence.setInputFiles(report);
      await expect(result).toBeVisible();
      await raw.fill((await raw.inputValue()) + ' ');
      await evidence.setInputFiles(report);
      await expect(page.getByRole('alert')).toContainText('BLOCKED');
      await page.getByRole('button', { name: zh ? '清空当前任务' : 'Clear current task' }).click();
      await expect(raw).toHaveValue('');
      await page.getByRole('button', { name: downloadLabel + ' ' + filename, exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });

for (const lang of ['zh', 'en']) {
  test(lang + ' batch ZIP extracts to the same four standalone downloads', async ({ page }) => {
    const zh = lang === 'zh';
    const temp = await mkdtemp(join(tmpdir(), 'batch-zip-'));
    try {
      await page.goto((zh ? 'zh/' : '') + 'workflows/');
      await page.locator('astro-island[ssr]').first().waitFor({ state: 'detached' });
      await page.getByLabel(zh ? '研究任务' : 'Research task').selectOption('batch');
      const files = [
        'batch.json',
        'constant.json',
        'variable-exact.json',
        'variable-censored.json',
      ];
      const archive = 'synthetic-batch.zip';
      const waiting = page.waitForEvent('download');
      await page
        .getByRole('link', {
          name: zh ? '下载完整示例（ZIP）' : 'Download complete example (ZIP)',
          exact: true,
        })
        .click();
      const file = await waiting;
      expect(file.suggestedFilename()).toBe(archive);
      await file.saveAs(join(temp, archive));
      const extracted = join(temp, 'study');
      await mkdir(extracted);
      execFileSync(process.env.PYTHON || 'python', [
        '-m',
        'zipfile',
        '-e',
        join(temp, archive),
        extracted,
      ]);
      expect((await readdir(extracted)).sort()).toEqual([...files].sort());
      const hashes: Record<string, string> = {};
      for (const name of files) {
        await save(page, temp, name, false);
        const original = await readFile(join(skill, 'assets/examples/synthetic-cycles', name));
        const member = await readFile(join(extracted, name));
        expect(member).toEqual(original);
        expect(await readFile(join(temp, name))).toEqual(member);
        hashes[name] = createHash('sha256').update(member).digest('hex');
      }
      const manifest = JSON.parse(await readFile(join(extracted, 'batch.json'), 'utf8'));
      for (const entry of manifest.cases) expect(hashes[entry.input]).toBe(entry.sha256);
      const output = join(temp, 'output');
      cli('piezolca.py', ['batch', join(extracted, 'batch.json'), '--output-dir', output]);
      cli('piezolca.py', ['verify-batch', output]);
      await test
        .info()
        .attach('extracted-sha256', {
          body: JSON.stringify(hashes, null, 2),
          contentType: 'application/json',
        });
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
}


for (const zh of [false, true]) {
  const prefix = zh ? 'zh/' : '';
  const lang = zh ? 'zh' : 'en';
  test(
    lang + ' workflow keeps independent in-memory drafts across tasks and languages',
    async ({ page, context, baseURL }) => {
      const url = new URL(prefix + 'workflows/', baseURL).href;
      await page.goto(url);
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      const task = page.locator('.workflow-task select');
      const shell = page.getByRole('combobox', { name: /^(Shell|本地终端)$/ });
      const source = page.getByRole('textbox');
      await source.fill('{"quick":"private draft"}');
      await task.selectOption('guided');
      const initial = await source.inputValue();
      await source.fill(initial + '\n ');
      await page.getByRole('checkbox').check();
      await shell.selectOption('windows');
      await task.selectOption('batch');
      await page.locator('a.language').click();
      await expect(page).toHaveURL(new URL((zh ? '' : 'zh/') + 'workflows/', baseURL).href);
      await expect(task).toHaveValue('batch');
      await expect(shell).toHaveValue('windows');
      await task.selectOption('guided');
      await expect(source).toHaveValue(initial + '\n ');
      await expect(page.getByRole('checkbox')).toBeChecked();
      await page.goBack();
      await expect(page).toHaveURL(url);
      await expect(task).toHaveValue('guided');
      await expect(source).toHaveValue(initial + '\n ');
      await task.selectOption('quick');
      await expect(source).toHaveValue('{"quick":"private draft"}');
      const fresh = await context.newPage();
      await fresh.goto(url);
      await expect(fresh.getByRole('textbox')).not.toHaveValue('{"quick":"private draft"}');
      await fresh.close();
      await page.getByRole('button', { name: zh ? '清空全部任务' : 'Clear all tasks' }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: zh ? '确认清空全部任务' : 'Confirm clearing all tasks' })
        .click();
      await expect(source).toHaveValue('');
      await task.selectOption('guided');
      await expect(source).toHaveValue('');
      await expect(page.getByRole('checkbox')).not.toBeChecked();
    },
  );
  test(lang + ' workflow locates syntax, field, file and evidence errors', async ({ page }) => {
    await page.goto(prefix + 'workflows/');
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    const source = page.getByRole('textbox');
    const download = page.getByRole('button', { name: /campaigns\.json/ });
    const alert = page.getByRole('alert');
    await source.fill('{\n "campaigns": ]}');
    await download.click();
    await expect(source).toBeFocused();
    await expect(source).toHaveAccessibleDescription(
      zh ? /第 2 行，第 15 列/ : /line 2, column 15/,
    );
    await source.fill('{"campaigns":[{"id":"a","record":{"cycles":[]}}]}');
    await download.click();
    await expect(alert).toContainText('campaigns[0].record.preparation_activities');
    await expect(alert).not.toContainText('SHA-256');
    const upload = page.getByLabel(zh ? '选用本地输入' : 'Use a local input instead');
    await upload.setInputFiles({
      name: 'input.json',
      mimeType: 'application/json',
      buffer: Buffer.from([255]),
    });
    await expect(upload).toHaveAccessibleDescription(/UTF-8/);
    await expect(upload).toBeFocused();
    await page
      .getByRole('button', { name: zh ? '载入合成示例' : 'Load synthetic example' })
      .click();
    const original = await source.inputValue();
    const evidence = page.getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence');
    const data = {
      schema_version: 'piezolca.experimental-quality/1',
      status: 'evidence_gaps',
      issues: [],
      campaigns: [],
      variables: [],
      input_sha256: createHash('sha256').update(original).digest('hex'),
    };
    const report = {
      name: 'quality.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    };
    await evidence.setInputFiles(report);
    await expect(page.locator('details[open] pre')).toContainText('evidence_gaps');
    await page.getByRole('button', { name: zh ? '清空全部任务' : 'Clear all tasks' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem')).toHaveText(['Quick Audit']);
    await dialog.getByRole('button', { name: zh ? '取消' : 'Cancel' }).click();
    await expect(page.locator('details[open] pre')).toContainText('evidence_gaps');
    await source.fill(original + ' ');
    await expect(page.locator('details[open] pre')).toHaveCount(0);
    await evidence.setInputFiles(report);
    await expect(evidence).toBeFocused();
    await expect(evidence).toHaveAccessibleDescription(/SHA-256/);
    await page.locator('a.language').click();
    await expect(alert).toContainText(zh ? 'current input' : '当前输入');
  });
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' workflow clears current task and confirms affected drafts',
    async ({ page }) => {
      await page.goto((zh ? 'zh/' : '') + 'workflows/');
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      const task = page.getByLabel(zh ? '研究任务' : 'Research task');
      const source = page.getByRole('textbox');
      const review = page.getByRole('checkbox');
      const current = page.getByRole('button', {
        name: zh ? '清空当前任务' : 'Clear current task',
        exact: true,
      });
      const all = page.getByRole('button', {
        name: zh ? '清空全部任务' : 'Clear all tasks',
        exact: true,
      });
      const dialog = page.getByRole('dialog');
      const cancel = dialog.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true });
      const first = '{"sample":"Quick A"}';
      const second = '{"sample":"Guided B"}';

      await source.fill(first);
      await task.selectOption('guided');
      await source.fill(second);
      await review.check();
      await task.selectOption('quick');
      await expect(current).toBeVisible();
      await current.click();
      await expect(source).toHaveValue('');
      await expect(dialog).toHaveCount(0);
      await task.selectOption('guided');
      await expect(source).toHaveValue(second);
      await expect(review).toBeChecked();
      await all.click();
      await expect(dialog.getByRole('listitem')).toHaveText(['Guided LCA']);
      await page.keyboard.press('Escape');

      await task.selectOption('quick');
      await source.fill(first);
      await task.selectOption('guided');
      await current.click();
      await expect(source).toHaveValue('');
      await expect(review).not.toBeChecked();
      await task.selectOption('quick');
      await expect(source).toHaveValue(first);
      await task.selectOption('guided');
      await source.fill(second);
      await review.check();

      await task.selectOption('batch');
      await all.click();
      await expect(dialog.getByRole('listitem')).toHaveText(['Quick Audit', 'Guided LCA']);
      await expect(cancel).toBeFocused();
      await cancel.click();
      await expect(dialog).toHaveCount(0);
      await task.selectOption('quick');
      await expect(source).toHaveValue(first);
      await task.selectOption('guided');
      await expect(source).toHaveValue(second);
      await expect(review).toBeChecked();

      await all.click();
      await expect(dialog.getByRole('listitem')).toHaveText(['Quick Audit', 'Guided LCA']);
      await dialog
        .getByRole('button', { name: zh ? '确认清空全部任务' : 'Confirm clearing all tasks' })
        .click();
      await expect(dialog).toHaveCount(0);
      await expect(source).toHaveValue('');
      await expect(review).not.toBeChecked();
      await task.selectOption('quick');
      await expect(source).toHaveValue('');

      await page
        .getByRole('button', { name: zh ? '载入合成示例' : 'Load synthetic example' })
        .click();
      await all.click();
      await expect(dialog).toHaveCount(0);
      await expect(source).toHaveValue('');
    },
  );
}

for (const lang of ['en', 'zh'] as const) {
  const zh = lang === 'zh';
  test(lang + ' first file selection works after a cold start', async ({ page }) => {
    const scripts = Promise.withResolvers<void>();
    await page.route('**/_astro/*.js', async (route) => {
      await scripts.promise;
      await route.continue();
    });
    const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    try {
      await page.goto((zh ? 'zh/' : '') + 'data/', { waitUntil: 'commit' });
      await expect(file).toBeDisabled();
      await expect(page.getByRole('status')).toContainText(zh ? '正在准备' : 'Preparing');
    } finally {
      scripts.resolve();
    }
    await expect(file).toBeEnabled();
    await file.setInputFiles(resolve('public/single-run-example.csv'));
    await expect(page.getByRole('cell', { name: 'R03', exact: true })).toBeVisible();
  });
  for (const task of ['quick', 'guided'] as const)
    test(lang + ' workbench to local CLI and back · ' + task, async ({ page }) => {
      const folder = await mkdtemp(join(tmpdir(), 'visitor-'));
      const label = zh ? '下载' : 'Download';
      try {
        await page.goto(zh ? 'zh/' : './');
        await page
          .getByRole('link', { name: zh ? /核对实验数据/ : /Inspect experimental data/ })
          .click();
        const example = page.getByRole('link', {
          name: zh ? '下载三次实验的合成 CSV' : 'Download a three-run example CSV',
        });
        const event = page.waitForEvent('download');
        await example.click();
        const csv = join(folder, 'runs.csv');
        await (await event).saveAs(csv);
        const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(file).toBeEnabled();
        await file.setInputFiles(csv);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        const name = task === 'quick' ? 'Quick Audit' : 'Guided LCA';
        await page.getByRole('button', { name: (zh ? '用于 ' : 'Use for ') + name }).click();
        await expect(
          page.getByRole('heading', { name: zh ? '从表格准备任务' : 'Prepare task from table' }),
        ).toBeVisible();
        await page
          .getByLabel(zh ? '表中数值来源' : 'Source of table values')
          .fill('Fictional visitor exercise');
        await page
          .getByLabel(zh ? '表中数值的证据类别' : 'Evidence class for table values')
          .selectOption('scenario');
        await page
          .getByLabel(zh ? '研究边界' : 'Study boundary')
          .fill('Laboratory preparation and single treatment');
        await page
          .getByLabel(zh ? '目标表观去除量（mg）' : 'Target apparent removal (mg)')
          .fill('72');
        await page.getByRole('checkbox').check();
        await page.getByRole('button', { name: zh ? '用作任务输入' : 'Use as task input' }).click();
        const input = task === 'quick' ? 'campaigns.json' : 'case.json';
        await save(page, folder, input, label);
        let report: string;
        if (task === 'quick') {
          const output = cli('experimental_quality.py', [join(folder, input)]);
          const { campaigns } = JSON.parse(output);
          expect(
            campaigns.map(
              (c: { campaign: { apparent_removal_mg: number } }) => c.campaign.apparent_removal_mg,
            ),
          ).toEqual([36, 34, 38]);
          expect(campaigns[0].campaign.final_recovered_g).toBeNull();
          report = join(folder, 'quality-result.json');
          await writeFile(report, output);
        } else {
          await save(page, folder, 'workflow.json', label);
          cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
          report = join(folder, 'runs/foreground-1/workflow-state.json');
        }
        await page
          .getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence')
          .setInputFiles(report);
        await expect(page.locator('details[open] pre')).toContainText(
          task === 'quick' ? 'evidence_gaps' : 'PASS',
        );
        if (task === 'guided') {
          const next = page
            .getByRole('heading', { name: zh ? /前景清单已生成/ : /Foreground complete/ })
            .locator('..');
          await expect(next).toContainText('72 mg');
          const output = next.locator('input[type=file]');
          await output.setInputFiles(report);
          await expect(next.getByRole('alert')).toContainText('SHA-256');
          await output.setInputFiles(join(folder, 'runs/foreground-1/foreground.json'));
          await expect(next).toContainText('treatment electricity · 0.06 kWh');
          await expect(next).toContainText('preparation electricity · 0.06 kWh');
          await expect(next).toContainText('precursor · 1.8 g');
          await expect(next).toContainText(
            (zh ? '达到处理目标的运行次数' : 'Runs per treatment target') + ' · 2',
          );
          await expect(next.getByRole('link')).toHaveAttribute(
            'href',
            new RegExp(
              execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() +
                '/.*openlca-workflow.md$',
            ),
          );
        }
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    });
}

for (const zh of [false, true])
  test(
    (zh ? 'zh' : 'en') + ' saved mapped table can be opened and cancelled over an existing draft',
    async ({ page }) => {
      await page.goto((zh ? 'zh/' : '') + 'workflows/#table-input');
      await page.locator('astro-island:not([ssr]) textarea').waitFor();
      await expect(page.getByRole('status')).toContainText('mapped-table.json');
      const raw = page.getByRole('textbox');
      const original = (await raw.inputValue()) + ' ';
      await raw.fill(original);
      const file = page.getByLabel(zh ? '选用本地输入' : 'Use a local input instead');
      const table = JSON.stringify({
        schemaVersion: 'piezolca.web-table/1',
        headers: ['run', 'volume_L', 'in_mg_L', 'out_mg_L'],
        rows: [['MyRun', 2, 24, 6]],
      });
      await file.setInputFiles({
        name: 'mapped-table.json',
        mimeType: 'application/json',
        buffer: Buffer.from(table),
      });
      await expect(
        page.getByRole('heading', { name: zh ? '从表格准备任务' : 'Prepare task from table' }),
      ).toBeVisible();
      await page.getByRole('button', { name: zh ? '用作任务输入' : 'Use as task input' }).click();
      await expect(page.getByLabel(zh ? '表中数值来源' : 'Source of table values')).toBeFocused();
      await page.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click();
      await expect(raw).toHaveValue(original);
    },
  );

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' N17 target mapping and actual openLCA connections',
    async ({ page }) => {
      const fixture = resolve('tests/fixtures/n17');
      const dir = await mkdtemp(join(tmpdir(), 'n17-'));
      try {
        await page.goto((zh ? 'zh/' : '') + 'workflows/');
        await page.locator('astro-island:not([ssr]) textarea').waitFor();
        await page.getByLabel(zh ? '研究任务' : 'Research task').selectOption('guided');
        await page
          .getByLabel(zh ? '选用本地输入' : 'Use a local input instead')
          .setInputFiles(join(fixture, 'case.json'));
        await expect(page.locator('textarea')).toHaveValue(/N17/);
        for (const f of ['case.json', 'workflow.json'])
          await save(page, dir, f, zh ? '下载' : 'Download');
        cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
        const run = join(dir, 'runs/foreground-1');
        await page
          .getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence')
          .setInputFiles(join(run, 'workflow-state.json'));
        await page
          .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
          .setInputFiles(join(run, 'foreground.json'));
        const next = page
          .getByRole('heading', {
            name: zh ? '背景交换的实际连接' : 'Background exchange connections',
          })
          .locator('..');
        await expect(next.getByText(zh ? /尚未核对/ : /Not checked/)).toHaveCount(7);
        const dl = page.waitForEvent('download');
        await next
          .getByRole('button', { name: zh ? '下载目标映射表 CSV' : 'Download target mapping CSV' })
          .click();
        const file = await dl;
        expect(file.suggestedFilename()).toBe('target-mapping.csv');
        const path = join(dir, 'mapping.csv');
        await file.saveAs(path);
        const { data: rows, errors } = Papa.parse<Record<string, string>>(
          await readFile(path, 'utf8'),
          { header: true, skipEmptyLines: true },
        );
        expect(errors).toHaveLength(0);
        expect(rows).toHaveLength(7);
        const hash = createHash('sha256')
          .update(await readFile(join(run, 'foreground.json')))
          .digest('hex');
        for (const r of rows) {
          expect(r.functional_unit_amount).toBe('90');
          expect(r.functional_unit_unit).toBe('mg');
          expect(r.foreground_sha256).toBe(hash);
          expect(r.provider_uuid).toBe('');
        }
        for (const [key, basis, original, target, unit] of [
          ['activity:precursor', 'per_batch', 9, 1.8, 'g'],
          ['activity:feed', 'per_run', 1.5, 4.5, 'L'],
          ['activity:effluent', 'per_run', 1.5, 4.5, 'L'],
          ['internal:dry-catalyst', 'per_batch', 6, 1.2, 'g'],
        ] as const) {
          const r = rows.find((row) => row.exchange_key === key);
          expect(r).toMatchObject({
            original_basis: basis,
            original_amount: String(original),
            original_unit: unit,
            target_unit: unit,
          });
          expect(Number(r?.target_amount)).toBeCloseTo(target, 12);
          expect(Number(r?.scale_factor)).toBeCloseTo(basis === 'per_batch' ? 0.2 : 3, 12);
        }
        const input = next.getByLabel(zh ? '导入本地连接报告' : 'Open the local connection report');
        await input.setInputFiles(join(fixture, 'baseline.json'));
        await expect(next.getByRole('status')).toContainText('6/7');
        const effluent = next.getByRole('listitem').filter({ hasText: 'effluent water' });
        await expect(effluent).toContainText(
          zh
            ? '4.5 L · 废水未接处理过程'
            : '4.5 L · Wastewater not connected to a treatment process',
        );
        await input.setInputFiles(join(fixture, 'system.json'));
        await expect(next.getByRole('status')).toContainText('7/7');
        await expect(effluent).toContainText(
          (zh ? '实际过程' : 'Actual') + ' · Wastewater treatment N',
        );
        const wrong = JSON.parse(await readFile(join(fixture, 'system.json'), 'utf8'));
        wrong.foreground_sha256 = '0'.repeat(64);
        await input.setInputFiles({
          name: 'other-run.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(wrong)),
        });
        await expect(next.getByRole('alert')).toContainText('SHA-256');
        await expect(next.getByRole('status')).toContainText('7/7');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' S01–S03 unit conflicts, preview and local Quick Audit',
    async ({ page }, info) => {
      const folder = info.outputDir;
      await mkdir(folder, { recursive: true });
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles(resolve('tests/fixtures/S.csv'));
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      const volume = page.getByLabel(zh ? '进出水共同体积 · 单位' : 'Common water volume · unit');
      const power = page.getByLabel(zh ? '处理功率 · 单位' : 'Treatment power · unit');
      await expect(volume).toHaveValue('mL');
      await expect(power).toHaveValue('kW');
      const preview = page.locator('.run-preview');
      await expect(preview).toContainText('S01');
      await expect(preview).toContainText('500 mL → 0.5 L × (40 − 10) mg/L = 15 mg');
      await expect(preview).toContainText('30 min = 0.5 h · 0.06 kW × 0.5 h = 0.03 kWh');
      const rows = page.getByLabel(zh ? '使用记录' : 'Records to use');
      await rows.selectOption('1');
      await expect(preview).toContainText('S02');
      await expect(preview).toContainText('14 mg');
      await rows.selectOption('2');
      await expect(preview).toContainText('16 mg');
      await rows.selectOption('-1');
      await page
        .getByLabel(zh ? '表中数值来源' : 'Source of table values')
        .fill('Synthetic S, user visit');
      await page
        .getByLabel(zh ? '表中数值的证据类别' : 'Evidence class for table values')
        .selectOption('scenario');
      await page
        .getByLabel(zh ? '研究边界' : 'Study boundary')
        .fill('lab preparation and treatment');
      await page
        .getByLabel(zh ? '目标表观去除量（mg）' : 'Target apparent removal (mg)')
        .fill('30');
      await volume.selectOption('L');
      await expect(volume).toHaveAccessibleDescription(/volume_mL.*mL.*L/);
      const override = page.getByRole('checkbox', { name: zh ? /仍使用 L/ : /will use L/ });
      await override.check();
      await expect(preview).toContainText('15000 mg');
      await volume.selectOption('mL');
      await volume.selectOption('L');
      await expect(override).not.toBeChecked();
      await power.selectOption('W');
      await expect(power).toHaveAccessibleDescription(/power_kW.*kW.*W/);
      await expect(preview).not.toContainText('15000');
      await page
        .locator('.table-source-fields')
        .screenshot({ path: info.outputPath('conflict.png') });
      await page.getByRole('checkbox', { name: zh ? /已核对来源单位/ : /I confirm each/ }).check();
      const submit = page.getByRole('button', { name: zh ? '用作任务输入' : 'Use as task input' });
      await submit.click();
      await expect(volume).toBeFocused();
      await volume.selectOption('mL');
      await submit.click();
      await expect(power).toBeFocused();
      await power.selectOption('kW');
      await expect(page.locator('.unit-warning')).toHaveCount(0);
      await expect(preview).toContainText('15 mg');
      await preview.screenshot({ path: info.outputPath('preview.png') });
      await submit.click();
      await save(page, folder, 'campaigns.json', zh ? '下载' : 'Download');
      const input = join(folder, 'campaigns.json');
      const body = cli('experimental_quality.py', [input]);
      const report = JSON.parse(body);
      expect(report.input_sha256).toBe(
        createHash('sha256')
          .update(await readFile(input))
          .digest('hex'),
      );
      expect(report.issues).toHaveLength(19);
      await writeFile(join(folder, 'quality-result.json'), body);
      await page
        .getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence')
        .setInputFiles(join(folder, 'quality-result.json'));
      const audit = page.locator('.audit-summary');
      for (const [i, mg] of [15, 14, 16].entries()) {
        const id = 'S0' + (i + 1);
        expect(report.campaigns[i].campaign.apparent_removal_mg).toBe(mg);
        const run = audit.locator('details').filter({
          has: page.locator('summary bdi', { hasText: id }),
        });
        await expect(run.locator('summary')).toContainText(mg + ' mg');
        await run.locator('summary').click();
        await expect(run.locator('li')).toHaveCount(5);
        await expect(run).toContainText(zh ? '补充实验地点' : 'Record the experimental location');
        await expect(run).toContainText(zh ? '校准记录' : 'calibration record');
      }
      await expect(audit.locator('details').last().locator('li')).toHaveCount(4);
      await audit.screenshot({ path: info.outputPath('audit.png') });
      await expect(audit).toContainText('evidence_gaps');
      const mismatch = { ...report, input_sha256: '0'.repeat(64), campaigns: [] };
      await page.getByLabel(zh ? '导入本地执行证据' : 'Import local execution evidence').setInputFiles({
        name: 'wrong-report.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(mismatch)),
      });
      await expect(page.getByRole('alert')).toContainText('SHA-256');
      await expect(audit.locator('summary').first()).toContainText('15 mg');
      const raw = page.locator('details[open] pre');
      expect(JSON.parse((await raw.textContent()) || '')).toEqual(report);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.getByRole('textbox').fill('{}');
      await expect(audit).toHaveCount(0);
    },
  );
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' equal concentrations across units never scale treatment',
    async ({ page }, info) => {
      await mkdir(info.outputDir, { recursive: true });
      const [header, row] = (await readFile('public/single-run-example.csv', 'utf8')).split(
        /\r?\n/,
      );
      const csv = header.replace('in_mg_L', 'in_µg_L') + '\n' + row.replace(',24,6,', ',9,0.009,');
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles({
        name: 'equal.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv),
      });
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(page.locator('.run-preview')).toContainText('2 L × (0.009 − 0.009) mg/L = 0 mg');
      const form = page.locator('.table-workflow');
      await form.locator('[name=source]').fill('Synthetic R01');
      await form.locator('[name=evidence]').selectOption('scenario');
      await form.locator('[name=boundary]').fill('Laboratory');
      await form.locator('[name=target]').fill('72');
      await form.getByRole('checkbox').check();
      await form.locator('[type=submit]').click();
      await save(page, info.outputDir, 'case.json', zh ? '下载' : 'Download');
      const report = JSON.parse(
        cli('experimental_foreground.py', [join(info.outputDir, 'case.json')]),
      );
      expect(report.removal.inputs.influent).toMatchObject({ value: 9, unit: 'µg/L' });
      expect(report.removal.inputs.effluent).toMatchObject({ value: 0.009, unit: 'mg/L' });
      expect(report.removal.apparent_removed_mg_per_run).toBe(0);
      expect(report.treatment.treatment_runs).toBeNull();
      expect(
        report.treatment.flows.find(
          (flow: { activity_id: string }) => flow.activity_id === 'treatment-energy',
        ).amount,
      ).toBeNull();
    },
  );
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' T01–T05 preflight, report continuity and audited Guided LCA',
    async ({ page }, info) => {
      const folder = info.outputDir;
      await mkdir(folder, { recursive: true });
      await page.setViewportSize({ width: 360, height: 840 });
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles(resolve('tests/fixtures/T.csv'));
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      const form = page.locator('.table-workflow');
      const field = (name: string) => form.locator('[name=' + name + ']');
      const preview = page.locator('.run-preview');
      const review = page.locator('.row-review');
      const records = page.getByLabel(zh ? '使用记录' : 'Records to use');
      const task = page.locator('.workflow-task select');
      const source = page.locator('#workflow-source');
      const evidence = page.locator('#workflow-evidence');
      const audit = page.locator('.audit-summary');
      const submit = form.locator('[type=submit]');
      const apply = async () => {
        await form.getByRole('checkbox').first().check();
        await submit.click();
        await expect(form).toHaveCount(0);
      };
      await page.locator('#source-volume_L').selectOption('reactor_mL');
      await page.locator('#unit-volume_L').selectOption('mL');
      await page.locator('#source-power_W').selectOption('meter_kW');
      await page.locator('#unit-power_W').selectOption('kW');
      await expect(preview).toContainText('18 mg');
      await expect(preview).toContainText('0.02 kWh');
      await expect(review).toContainText('4 / 5');
      await expect(review).not.toContainText('T01');
      for (const [id, note] of [
        ['T02', '36 > 32 mg/L'],
        ['T03', '0 mg'],
        ['T04', zh ? '功率缺测' : 'Power missing'],
        ['T05', '0 kW × 0.25 h = 0 kWh'],
      ]) {
        await review.getByRole('button', { name: new RegExp(id) }).click();
        await expect(records).toHaveValue('-1');
        await expect(preview).toContainText(id);
        await expect(preview).toContainText(note);
      }
      await review.screenshot({ path: info.outputPath('preflight.png') });
      await field('source').fill('Series T');
      await field('boundary').fill('lab preparation and treatment');
      await field('target').fill('45');
      await field('evidence').selectOption('scenario');
      await apply();
      const download = zh ? '下载' : 'Download';
      await save(page, folder, 'campaigns.json', download);
      const input = join(folder, 'campaigns.json');
      const bytes = await readFile(input);
      const body = cli('experimental_quality.py', [input]);
      const result = JSON.parse(body);
      expect(result.input_sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(result.issues).toHaveLength(30);
      const report = join(folder, 'quality-result.json');
      await writeFile(report, body);
      await evidence.setInputFiles(report);
      const summaries = audit.locator('summary');
      await expect(summaries).toHaveCount(6);
      for (const [index, mass] of [18, -3, 0, 15, 12].entries()) {
        await expect(summaries.nth(index)).toContainText('T0' + (index + 1));
        await expect(summaries.nth(index).locator('strong')).toHaveText(mass + ' mg');
      }
      await expect(audit.locator('li')).toHaveCount(30);
      for (const index of [1, 2]) {
        const run = audit.locator('details').nth(index);
        await summaries.nth(index).click();
        await expect(run).toContainText(zh ? '正去除量' : 'positive removal');
        await expect(run).toContainText('Exact positive campaign removal unavailable');
        // Nonpositive removal still blocks scaling. Evidence can be completed independently.
        await expect(run.getByRole('button', { name: /Guided LCA/ })).toHaveCount(0);
        await expect(run.getByRole('button')).toHaveCount(1);
        await expect(run.getByRole('button')).toHaveAccessibleName(/补录实验信息|Fill evidence gaps/);
      }
      await summaries.last().click();
      const power = audit
        .locator('details')
        .last()
        .locator('li')
        .filter({ hasText: 'treatment-energy/power' });
      await expect(power).toContainText('meter_kW');
      await expect(power).not.toContainText('T05');
      await power.getByRole('button', { name: /T04/ }).click();
      await expect(summaries.nth(3)).toBeFocused();
      await expect(audit.locator('details').nth(3)).toContainText('meter_kW');
      await expect(audit.locator('details').nth(4)).not.toContainText('meter_kW');
      await audit
        .locator('details')
        .nth(3)
        .screenshot({ path: info.outputPath('T04.png') });
      await expect(page.locator('details[open] pre')).toHaveText(JSON.stringify(result, null, 2));
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      const reopen = page.getByRole('button', {
        name: zh ? 'Prepare another input from this table' : '用此表准备另一份输入',
      });
      await reopen.click();
      await expect(field('source')).toHaveValue('Series T');
      await apply();
      const again = join(folder, 'again');
      await mkdir(again);
      await save(page, again, 'campaigns.json', zh ? 'Download' : '下载');
      expect((await readFile(join(again, 'campaigns.json'))).equals(bytes)).toBe(true);
      await expect(summaries).toHaveCount(6);
      await page.getByRole('link', { name: zh ? '中文' : 'English', exact: true }).click();
      await expect(task).toHaveAccessibleName(zh ? '研究任务' : 'Research task');
      await task.selectOption('guided');
      const draft = (await source.inputValue()) + ' ';
      await source.fill(draft);
      const gate = page.getByRole('checkbox', {
        name: zh ? /人工流程审批/ : /human workflow approval/,
      });
      await gate.check();
      await task.selectOption('quick');
      const start = async () => {
        const run = audit.locator('details').nth(3);
        if ((await run.getAttribute('open')) === null) await summaries.nth(3).click();
        await run.getByRole('button', { name: /Guided LCA/ }).click();
        await expect(records).toHaveValue('3');
        await expect(page.locator('#unit-volume_L')).toHaveValue('mL');
        await expect(page.locator('#source-power_W')).toHaveValue('meter_kW');
        await expect(page.locator('#unit-power_W')).toHaveValue('kW');
        await expect(field('source')).toHaveValue('Series T');
        await expect(field('boundary')).toHaveValue('lab preparation and treatment');
        await expect(field('evidence')).toHaveValue('scenario');
        await expect(field('target')).toHaveValue('45');
        await expect(preview).toContainText('15 mg');
        await expect(preview).toContainText('meter_kW');
        await expect(form.getByRole('checkbox')).toHaveCount(2);
      };
      await test.step('Block unconfirmed replacement and cancel back to the audited run', async () => {
        await start();
        await form.getByRole('checkbox').first().check();
        const replace = form.getByRole('checkbox').last();
        await expect(replace).not.toBeChecked();
        await submit.click();
        await expect(form.getByRole('alert')).toContainText(
          zh ? '请确认替换' : 'Confirm replacement',
        );
        await expect(replace).toBeFocused();
        await expect(replace).toHaveAttribute('aria-invalid', 'true');
        await expect(task).toBeHidden();
        await form.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click();
        await expect(form).toHaveCount(0);
        await expect(task).toBeVisible();
        await expect(task).toHaveValue('quick');
        await expect(audit).toBeVisible();
        await expect(summaries).toHaveCount(6);
        await expect(audit.getByRole('button', { name: /Guided LCA.*T04/ })).toBeFocused();
        await expect(page.locator('details[open] pre')).toHaveText(JSON.stringify(result, null, 2));
        await task.selectOption('guided');
        await expect(source).toHaveValue(draft);
        await expect(gate).toBeChecked();
      });
      await gate.uncheck();
      await task.selectOption('quick');
      await start();
      await expect(form.getByRole('alert')).toHaveCount(0);
      await expect(form.getByRole('checkbox').last()).not.toBeChecked();
      await form.getByRole('checkbox').last().check();
      await apply();
      await expect(task).toHaveValue('guided');
      for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, download);
      const guided = JSON.parse(await readFile(join(folder, 'case.json'), 'utf8'));
      expect(guided.system).toBe('T04');
      expect(guided.treatment.volume).toMatchObject({ value: 750, unit: 'mL' });
      expect(guided.flows[3].power).toMatchObject({ unit: 'kW', value: null });
      cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
      const dir = join(folder, 'runs', 'foreground-1');
      const fg = JSON.parse(await readFile(join(dir, 'foreground.json'), 'utf8'));
      const amount = (id: string) => fg.treatment.flows.find(
        (flow: { activity_id: string }) => flow.activity_id === id,
      ).amount;
      expect(amount('feed')).toBe(2.25);
      expect(amount('effluent')).toBe(2.25);
      expect(amount('precursor')).toBeCloseTo(0.9, 12);
      expect(amount('treatment-energy')).toBeNull();
      await evidence.setInputFiles(join(dir, 'workflow-state.json'));
      await page
        .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
        .setInputFiles(join(dir, 'foreground.json'));
      const notice = page.locator('.missing-energy');
      await expect(notice).toContainText(zh ? '功率缺测' : 'Power missing');
      await expect(notice).toContainText('meter_kW');
      await expect(
        page.getByText(zh ? /达到处理目标的运行次数.*3/ : /Runs per treatment target.*3/),
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await reopen.click();
      await apply();
      await save(page, again, 'case.json', zh ? 'Download' : '下载');
      expect((await readFile(join(again, 'case.json'))).equals(await readFile(join(folder, 'case.json')))).toBe(true);
      await expect(notice).toContainText('meter_kW');
      await page.getByRole('link', { name: zh ? '中文' : 'English', exact: true }).click();
      await expect(task).toHaveAccessibleName(zh ? '研究任务' : 'Research task');
      await task.selectOption('quick');
      await expect(summaries).toHaveCount(6);
      await page
        .getByRole('button', {
          name: zh ? '用此表准备另一份输入' : 'Prepare another input from this table',
        })
        .click();
      await field('target').fill('46');
      await apply();
      await expect(audit).toHaveCount(0);
      await evidence.setInputFiles(report);
      const mismatch = page.locator('.plan-check[role=alert]');
      await expect(mismatch).toContainText('T04');
      await expect(mismatch).toContainText('45 mg');
      await expect(mismatch).toContainText('46 mg');
      await expect(mismatch).toContainText(zh ? '不可用' : 'Unavailable');
      await expect(page.locator('#workflow-error[role=alert]')).toContainText('SHA-256');
      await page.locator('#workflow-file').setInputFiles(input);
      await evidence.setInputFiles(report);
      await expect(summaries).toHaveCount(6);
      await expect(audit.locator('button').filter({ hasText: /Guided LCA/ })).toHaveCount(0);
    },
  );
}

// Synthetic V21. The old system consumes 0.2 g catalyst per 96 mg of service.
for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' V21 inherits effective uses and separates 7/7 from model amounts',
    async ({ page }, info) => {
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles({
        name: 'V.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          [
            'run,volume_mL,in_mg_L,out_mg_L,power_W,time_min,catalyst_mg,yield_g,precursor_g,prep_Wh,wash_mL,effective_uses',
            'V20,2000,18,6,50,36,200,4,12,500,800,1',
            'V21,2000,18,6,50,36,200,4,12,500,800,4',
          ].join('\n'),
        ),
      });
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      const form = page.locator('.table-workflow');
      const field = (key: string) => form.locator('[name=' + key + ']');
      await field('source').fill('V series');
      await field('boundary').fill('lab');
      await field('target').fill('96');
      await field('evidence').selectOption('scenario');
      const apply = async () => {
        await form.getByRole('checkbox').first().check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      };
      await apply();
      const dir = info.outputPath('v21');
      await mkdir(dir, { recursive: true });
      const label = zh ? '下载' : 'Download';
      await save(page, dir, 'campaigns.json', label);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles({
        name: 'audit.json',
        mimeType: 'application/json',
        buffer: Buffer.from(cli('experimental_quality.py', [join(dir, 'campaigns.json')])),
      });
      const row = page.locator('.audit-summary details').nth(1);
      await row.locator('summary').click();
      await row.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(field('uses')).toHaveValue('4');
      await expect(page.locator('#uses-source')).toContainText('0.6 g');
      const records = form.getByLabel(zh ? '使用记录' : 'Records to use');
      await records.selectOption('0');
      await expect(field('uses')).toHaveValue('1');
      await records.selectOption('1');
      await expect(field('uses')).toHaveValue('4');
      await form.getByRole('checkbox').first().check();
      await field('uses').fill('1');
      await expect(form.getByRole('checkbox').first()).not.toBeChecked();
      await expect(page.locator('#uses-source')).toContainText('2.4 g');
      await apply();
      for (const f of ['case.json', 'workflow.json']) await save(page, dir, f, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const run = join(dir, 'runs/foreground-1');
      await evidence.setInputFiles(join(run, 'workflow-state.json'));
      const foreground = join(run, 'foreground.json');
      await page
        .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
        .setInputFiles(foreground);
      const mapping = page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ });
      const download = page.waitForEvent('download');
      await mapping.click();
      const csv = await readFile(await (await download).path(), 'utf8');
      const rows = Papa.parse<Record<string, string>>(csv, {
        header: true,
        skipEmptyLines: true,
      }).data;
      const actual: Record<string, number> = {
        'activity:precursor': 0.6,
        'activity:prep-energy': 0.025,
        'activity:wash': 0.04,
        'activity:treatment-energy': 0.12,
        'activity:feed': 8,
        'activity:effluent': 8,
        'internal:dry-catalyst': 0.2,
      };
      const links = {
        schema_version: 'piezolca.foreground-links/1',
        foreground_sha256: createHash('sha256')
          .update(await readFile(foreground))
          .digest('hex'),
        system_name: 'V21',
        system_uuid: 'system',
        model_reference: {
          amount: 1,
          unit: 'service',
          unit_uuid: 'unit',
          property_uuid: 'property',
        },
        exchanges: rows.map((r) => ({
          exchange_key: r.exchange_key,
          status: 'linked',
          selected_provider: 'V',
          actual_providers: ['V'],
          waste_output: r.direction === 'output',
          model_amount: actual[r.exchange_key],
          model_unit: r.target_unit,
        })),
      };
      await page
        .getByLabel(zh ? '导入本地连接报告' : 'Open the local connection report')
        .setInputFiles({
          name: 'links.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(links)),
        });
      await expect(page.getByText(/7\/7/).first()).toContainText('3/7');
      const precursor = page.locator('.amount-card').filter({ hasText: 'activity:precursor' });
      await expect(precursor.locator('dd')).toHaveText(['2.4 g', '0.6 g', '-1.8 g', '-75%']);
      await expect(
        page
          .getByRole('listitem')
          .filter({ hasText: 'precursor' })
          .filter({ hasText: '2.4 g' })
          .first(),
      ).toContainText(
        zh
          ? '用量不一致 · 模型 0.6 g · 目标 2.4 g'
          : 'Quantity mismatch · Model 0.6 g · Target 2.4 g',
      );
    },
  );
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' X01–X06 separate volumes and Quick Audit handoff',
    async ({ page }, info) => {
      const folder = info.outputDir;
      await mkdir(folder, { recursive: true });
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles(resolve('tests/fixtures/X.csv'));
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      await expect(page.locator('#source-effluent_volume_L')).toHaveValue('effluent_volume_L');
      const warning = page.locator('.row-review').getByRole('button', { name: /X03/ });
      await expect(warning).toContainText('2 L → 1.8 L');
      await warning.click();
      await expect(page.locator('.run-preview')).toContainText(
        '2 L × 25 mg/L − 1.8 L × 10 mg/L = 32 mg',
      );
      const form = page.locator('.table-workflow');
      await form.locator('[name=source]').fill('X synthetic');
      await form.locator('[name=boundary]').fill('lab');
      await form.locator('[name=target]').fill('100');
      await form.locator('[name=evidence]').selectOption('scenario');
      await form.getByRole('checkbox').check();
      await form.locator('[type=submit]').click();
      await save(page, folder, 'campaigns.json', zh ? '下载' : 'Download');
      const report = cli('experimental_quality.py', [join(folder, 'campaigns.json')]);
      await page
        .locator('#workflow-evidence')
        .setInputFiles({
          name: 'audit.json',
          mimeType: 'application/json',
          buffer: Buffer.from(report),
        });
      const audit = page.locator('.audit-summary');
      for (const [index, mass] of [18, 21, 32, 20, 24, 16].entries()) {
        await expect(audit.locator('summary').nth(index)).toContainText(mass + ' mg');
      }
      const index = audit.locator('.gap-index');
      await expect(audit).toContainText(zh ? '34 项缺口' : '34 gaps');
      const options = index.locator('.gap-options button');
      await expect(options).toHaveCount(6);
      for (const button of (await options.all()).slice(0, 5)) {
        await expect(button).toContainText(zh ? '6 项缺口' : '6 gaps');
      }
      await expect(options.last()).toContainText(zh ? '4 项缺口' : '4 gaps');
      await options.last().click();
      await expect(audit.locator('summary').last()).toBeFocused();
      await expect(audit.locator('details').last().locator('li')).toHaveCount(4);
      await page.setViewportSize({ width: 360, height: 820 });
      const calibration = index.getByRole('button', {
        name: zh ? /校准记录/ : /Calibration record/,
      });
      await calibration.click();
      await expect(index.locator('.gap-runs button')).toHaveCount(6);
      await expect(index).toContainText(
        zh ? '补充仪器校准记录' : 'Attach the instrument calibration record',
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await index.getByRole('button', { name: /X03/ }).press('Enter');
      const third = audit.locator('details').nth(2);
      await expect(third.locator('summary')).toBeFocused();
      await expect(third.locator('.current-gap code')).toContainText('calibration · missing');
      await expect(audit.locator('li')).toHaveCount(34);
      expect(JSON.parse((await page.locator('.audit-summary + details pre').textContent()) ?? '')).toEqual(
        JSON.parse(report),
      );
      await calibration.click();
      await expect(index.locator('.gap-runs')).toHaveCount(0);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(third).toContainText(zh ? '进出水体积不同' : 'Unequal water volumes');
      await expect(third.getByRole('button', { name: /Guided LCA/ })).toHaveCount(0);
      await audit.locator('summary').nth(3).click();
      await audit
        .locator('details')
        .nth(3)
        .getByRole('button', { name: /Guided LCA/ })
        .click();
      await expect(page.locator('#source-effluent_volume_L')).toHaveValue('effluent_volume_L');
      await expect(page.locator('.run-preview')).toContainText('20 mg');
      await expect(form.locator('[type=submit]')).toBeEnabled();
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' Y01–Y05 recover evidence and rerun Quick Audit',
    async ({ page }, info) => {
      const dir = info.outputDir;
      await mkdir(dir, { recursive: true });
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles(resolve('tests/fixtures/Y.csv'));
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      const form = page.locator('.table-workflow');
      const columns = [
        'geography',
        'time_scope',
        'calibration',
        'catalyst_recovered_mg',
        'final_recovered_destination',
      ];
      const unused = form.locator('.unused-columns');
      const check = async () => {
        await form.getByRole('checkbox').first().check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      };
      const audit = page.locator('.audit-summary');
      const ev = page.locator('#workflow-evidence');
      const run = async (name: string, count: number) => {
        await save(page, dir, 'campaigns.json', zh ? '下载' : 'Download');
        const bytes = await readFile(join(dir, 'campaigns.json'));
        await writeFile(join(dir, name + '.json'), bytes);
        const report = cli('experimental_quality.py', [join(dir, name + '.json')]);
        await writeFile(join(dir, name + '-report.json'), report);
        const result = JSON.parse(report);
        expect(result.input_sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(result.issues).toHaveLength(count);
        await ev.setInputFiles({
          name: 'quality-result.json',
          mimeType: 'application/json',
          buffer: Buffer.from(report),
        });
        await expect(audit.locator('li')).toHaveCount(count);
        for (const [i, amount] of [17, 22, 30, 18, 17].entries()) {
          await expect(audit.locator('summary strong').nth(i)).toHaveText(amount + ' mg');
        }
        expect(JSON.parse((await page.locator('.audit-summary + details pre').textContent()) ?? '')).toEqual(
          result,
        );
        return { report, input: JSON.parse(bytes.toString()), result };
      };
      await expect(unused).toContainText('effective_uses');
      for (const key of columns) {
        await expect(page.locator('#source-' + key)).toHaveValue(key);
        await expect(unused).not.toContainText(key);
      }
      await form.locator('[name=source]').fill('Y series synthetic');
      await form.locator('[name=boundary]').fill('Lab preparation and treatment');
      await form.locator('[name=target]').fill('120');
      await form.locator('[name=evidence]').selectOption('scenario');
      await check();
      const auto = await run('auto', 10);
      for (const [i, v] of [230, 0, 270, null, 320].entries()) {
        const c = auto.input.campaigns[i];
        expect(c).toMatchObject({
          geography: 'Lab-Y',
          time_scope: '2026-11-0' + (i + 3),
          calibration: 'CAL-Y0' + (i + 1),
        });
        expect(c.calibration_status).toBeUndefined();
        expect(c.record.cycles[0].catalyst_recovered).toMatchObject({ value: v, unit: 'mg' });
        expect(c.record.final_recovered_destination).toBe(
          ['retained', 'disposed', 'retained', 'unknown', 'retained'][i],
        );
      }
      expect(
        auto.result.issues.filter((i: { field: string }) => i.field === 'calibration_status'),
      ).toHaveLength(5);
      expect(auto.result.issues).toEqual(
        expect.arrayContaining([
          {
            campaign: 'Y02',
            field: 'disposal_mapping',
            status: 'final_catalyst_route_unconfirmed',
          },
          { field: 'cycle/1/catalyst_recovered', status: 'missing_observation', count: 1 },
          { campaign: 'Y04', field: 'final_recovered_destination', status: 'unknown' },
          { field: 'dependency_reviewed', status: 'not_confirmed' },
          { field: 'distribution_basis_reviewed', status: 'not_confirmed' },
        ]),
      );
      const edit = async (index: number) => {
        const row = audit.locator('details').nth(index);
        if ((await row.getAttribute('open')) === null) await row.locator('summary').click();
        await row.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
        await expect(form.locator('[data-row]')).toHaveValue(String(index));
      };
      await edit(1);
      await expect(form.locator('.audit-values')).toContainText('0 mg');
      for (const key of columns) {
        await page.locator('#source-' + key).selectOption('');
        await expect(unused).toContainText(key);
      }
      await check();
      const before = await run('unmapped', 29);
      await edit(2);
      const add = form.locator('#add-calibration');
      await add.fill('cancelled');
      await form.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click();
      await expect(audit.locator('li')).toHaveCount(29);
      await edit(2);
      await expect(add).toHaveValue('');
      for (const key of columns) {
        if (key !== 'calibration') await page.locator('#source-' + key).selectOption(key);
      }
      // Re-enter all five calibration IDs without narrowing the batch or claiming verification.
      const pick = form.locator('[data-row]');
      for (let i = 0; i < 5; i++) {
        await pick.selectOption(String(i));
        await add.fill('CAL-Y0' + (i + 1));
      }
      await pick.selectOption('2');
      await page.setViewportSize({ width: 360, height: 820 });
      await expect(add).toHaveValue('CAL-Y03');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await form.locator('.audit-entry').screenshot({ path: info.outputPath('evidence.png') });
      await check();
      await expect(audit).toHaveCount(0);
      await ev.setInputFiles({
        name: 'old.json',
        mimeType: 'application/json',
        buffer: Buffer.from(before.report),
      });
      await expect(page.locator('#workflow-error')).toContainText('SHA-256');
      const restored = await run('restored', 10);
      expect(restored.input).toEqual(auto.input);
      await edit(3);
      // Separate what-if run with a new observation. The Y04 source row remains blank.
      await form.getByRole('checkbox').check();
      await form.locator('#add-catalyst_recovered_mg').fill('0');
      await expect(form.getByRole('checkbox')).not.toBeChecked();
      await form.locator('#add-final_recovered_destination').selectOption('retained');
      await check();
      const filled = await run('added', 8);
      expect(filled.input.campaigns[3].record.cycles[0].catalyst_recovered).toMatchObject({
        value: 0,
        unit: 'mg',
      });
      await edit(3);
      await expect(form.locator('#add-catalyst_recovered_mg')).toHaveValue('0');
      await form.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click();
      const third = audit.locator('details').nth(2);
      await third.locator('summary').click();
      await third.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(form.locator('[name=uses]')).toHaveValue('2');
      await expect(unused).toContainText('catalyst_recovered_mg');
      await expect(form.locator('.run-preview')).toContainText('30 mg');
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' Z01–Z05 dry catalyst balance and same-unit recovery',
    async ({ page }, info) => {
      const dir = info.outputDir;
      await mkdir(dir, { recursive: true });
      const csv = await readFile(resolve('tests/fixtures/Z.csv'), 'utf8');
      const form = page.locator('.table-workflow'),
        audit = page.locator('.audit-summary');
      const submit = form.locator('[type=submit]');
      const entry = form.locator('#add-catalyst_recovered_mg');
      const unit = form.getByLabel(zh ? '回收量录入单位' : 'Recovery entry unit');
      const check = form.getByRole('checkbox').first();
      const ev = page.locator('#workflow-evidence');
      async function start(data: string) {
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles({
          name: 'Z.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(data),
        });
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await form.locator('[name=source]').fill('Synthetic Z series');
        await form.locator('[name=boundary]').fill('Lab preparation and treatment');
        await form.locator('[name=target]').fill('84');
        await form.locator('[name=energyMode]').selectOption('average');
        await form.locator('[name=evidence]').selectOption('scenario');
      }
      async function apply() {
        await check.check();
        await submit.click();
        await expect(form).toHaveCount(0);
      }
      async function run(name: string, count: number) {
        await save(page, dir, 'campaigns.json', zh ? '下载' : 'Download');
        const bytes = await readFile(join(dir, 'campaigns.json'));
        const path = join(dir, name + '.json');
        await writeFile(path, bytes);
        const raw = cli('experimental_quality.py', [path]);
        const report = JSON.parse(raw);
        await writeFile(join(dir, name + '-report.json'), raw);
        expect(report.input_sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(report.issues).toHaveLength(count);
        expect(
          report.issues.filter((i: { field: string }) => i.field === 'calibration_status'),
        ).toHaveLength(5);
        expect(report.issues).toEqual(
          expect.arrayContaining([
            { field: 'dependency_reviewed', status: 'not_confirmed' },
            { field: 'distribution_basis_reviewed', status: 'not_confirmed' },
            {
              campaign: 'Z02',
              field: 'disposal_mapping',
              status: 'final_catalyst_route_unconfirmed',
            },
            { campaign: 'Z04', field: 'final_recovered_destination', status: 'unknown' },
          ]),
        );
        await ev.setInputFiles(join(dir, name + '-report.json'));
        await expect(audit.locator('li')).toHaveCount(count);
        await expect(audit.locator('summary strong')).toHaveText([
          '20 mg',
          '21 mg',
          '36 mg',
          '24 mg',
          '30 mg',
        ]);
        expect(
          JSON.parse((await page.locator('.audit-summary + details pre').textContent()) ?? ''),
        ).toEqual(report);
        const recovery = report.variables.find(
          (v: { field: string }) => v.field === 'cycle/1/catalyst_recovered',
        );
        expect(recovery.missing_count).toBe(count - 9);
        expect(recovery.minimum).toBe(0);
        return { input: JSON.parse(bytes.toString()), report, recovery };
      }
      await start(csv);
      const warning = form.locator('.row-review [role=alert]');
      await expect(warning).toContainText(
        zh
          ? /Z05.*投入 400 mg，回收 460 mg，超出 60 mg/
          : /Z05.*Loaded 400 mg, recovered 460 mg, excess 60 mg/,
      );
      await expect(submit).toBeDisabled();
      await warning.screenshot({ path: info.outputPath('balance.png'), animations:'disabled' });
      await warning.getByRole('button').click();
      await expect(entry).toBeFocused();
      await expect(unit).toHaveValue('g');
      await unit.selectOption('mg');
      await entry.fill('410');
      await expect(warning).toContainText(zh ? '超出 10 mg' : 'excess 10 mg');
      await entry.fill('360');
      await expect(form.locator('#recovery-feedback')).toContainText('0.36 g');
      await expect(warning).toHaveCount(0);
      await apply();
      const before = await run('corrected', 10);
      expect(before.input.campaigns[4].record.cycles[0].catalyst_recovered.source).toMatch(
        /0.460 g.*360 mg/,
      );
      expect(before.input.campaigns[3].record.cycles[0].catalyst_recovered.value).toBeNull();
      const row = audit.locator('details').nth(3);
      await row.locator('summary').click();
      await row.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
      await expect(unit).toHaveValue('g');
      await expect(entry).toHaveValue('');
      await check.check();
      await unit.selectOption('mg');
      await expect(check).not.toBeChecked();
      await entry.fill('185');
      await expect(form.locator('#recovery-feedback')).toContainText('0.185 g');
      await page.setViewportSize({ width: 360, height: 820 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await form.locator('.audit-entry').screenshot({ path: info.outputPath('recovery.png') });
      await apply();
      await expect(audit).toHaveCount(0);
      await ev.setInputFiles(join(dir, 'corrected-report.json'));
      await expect(page.locator('#workflow-error')).toContainText('SHA-256');
      const filled = await run('filled', 9);
      expect(filled.input.campaigns[3].record.cycles[0].catalyst_recovered).toMatchObject({
        value: 0.185,
        unit: 'g',
        source: expect.stringContaining('185 mg'),
      });
      await start(csv.replace('0.460', '0.360').replace(',1,,Lab-Z', ',1,0.185,Lab-Z'));
      await apply();
      const ref = await run('reference', 9);
      expect(filled.report.issues).toEqual(ref.report.issues);
      expect(filled.report.campaigns).toEqual(ref.report.campaigns);
      expect(filled.recovery.sample_standard_deviation).toBeCloseTo(0.15355780670483674, 14);
      expect(filled.recovery.sample_standard_deviation).toBe(
        ref.recovery.sample_standard_deviation,
      );
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AA01–AA05 · select one electricity source and preserve effluent limits',
    async ({ page }, info) => {
      const csv = await readFile(resolve('tests/fixtures/AA.csv'), 'utf8');
      const form = page.locator('.table-workflow'),
        submit = form.locator('[type=submit]'),
        source = form.locator('[name=energyMode]'),
        limit = form.locator('[name=limit-3]'),
        check = form.getByRole('checkbox').first();
      const evidence = page.locator('#workflow-evidence'),
        audit = page.locator('.audit-summary');
      const label = zh ? '下载' : 'Download';
      const read = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
      for (const [mode, kind, kwh] of [
        ['meter', 'below_loq', 0.168],
        ['average', 'below_lod', 0.24],
      ] as const) {
        const dir = info.outputPath(mode);
        await mkdir(dir, { recursive: true });
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(file).toBeEnabled();
        await file.setInputFiles({
          name: 'AA.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(csv.replace(',19,4,75,', ',19,<0.05,75,')),
        });
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await expect(form.locator('#source-meter_Wh')).toHaveValue('meter_Wh');
        await expect(source).toHaveValue('');
        await expect(source).toHaveJSProperty('required', true);
        await expect(limit).toHaveValue('');
        await expect(limit).toHaveJSProperty('required', true);
        await form.locator('[name=source]').fill('Synthetic AA, treatment only');
        await form.locator('[name=boundary]').fill('Preparation and treatment');
        await form.locator('[name=evidence]').selectOption('scenario');
        await form.locator('[name=target]').fill('96');
        await check.check();
        await source.selectOption(mode);
        await expect(check).not.toBeChecked();
        await check.check();
        await limit.selectOption(kind);
        await expect(check).not.toBeChecked();
        const preview = form.locator('.run-preview');
        await expect(preview).toContainText('18.95 – 19 mg');
        await page.setViewportSize({ width: 360, height: 810 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          360,
        );
        await preview.screenshot({ path: join(dir, 'range.png') });
        await form.locator('.row-review').getByRole('button', { name: /AA02/ }).click();
        await expect(preview).toContainText('0.042 kWh');
        await expect(preview).toContainText('0.06 kWh');
        await expect(form.locator('.unused-columns')).toContainText(
          mode === 'meter' ? 'power_W' : 'meter_Wh',
        );
        await check.check();
        await submit.click();
        await save(page, dir, 'campaigns.json', label);
        const path = join(dir, 'campaigns.json');
        const runs = (await read(path)).campaigns;
        const cycles = runs.map((r: { record: { cycles: unknown[] } }) => r.record.cycles[0]);
        for (const cycle of cycles) {
          expect(cycle.activities).toHaveLength(1);
          const entry = cycle.activities[0];
          if (mode === 'meter') {
            expect(entry.quantity.unit).toBe('Wh');
            expect(entry).not.toHaveProperty('power');
            expect(entry).not.toHaveProperty('duration');
          } else {
            expect(entry).not.toHaveProperty('quantity');
            expect(entry.power.unit).toBe('W');
            expect(entry.duration.unit).toBe('min');
          }
        }
        expect(cycles[3].effluent_concentration).toMatchObject({
          value: null,
          qualifier: kind,
          limit: 0.05,
          unit: 'mg/L',
        });
        const result = cli('experimental_quality.py', [path]);
        const report = JSON.parse(result);
        expect(report.input_sha256).toBe(
          createHash('sha256')
            .update(await readFile(path))
            .digest('hex'),
        );
        expect(
          report.campaigns.map(
            (r: { campaign: { apparent_removal_mg: number | null } }) =>
              r.campaign.apparent_removal_mg,
          ),
        ).toEqual([18, 24, 32, null, 20]);
        expect(report.campaigns[3].campaign.apparent_removal_interval_mg).toEqual([18.95, 19]);
        await writeFile(join(dir, 'quality.json'), result);
        await evidence.setInputFiles(join(dir, 'quality.json'));
        const aa04 = audit.locator('details').nth(3);
        await expect(aa04.locator('summary strong')).toHaveText(
          (zh ? '区间 ' : 'Interval ') + '18.95 – 19 mg',
        );
        await aa04.locator('summary').click();
        await expect(aa04.getByRole('button', { name: /Guided LCA/ })).toHaveCount(0);
        const aa02 = audit.locator('details').nth(1);
        await aa02.locator('summary').click();
        await aa02.getByRole('button', { name: /Guided LCA/ }).click();
        await expect(source).toHaveValue(mode);
        await expect(preview).toContainText(kwh + ' kWh');
        await preview.screenshot({ path: join(dir, 'target.png') });
        await check.check();
        await submit.click();
        for (const name of ['case.json', 'workflow.json']) await save(page, dir, name, label);
        const guided = await read(join(dir, 'case.json'));
        expect(guided.system).toBe('AA02');
        const flow = guided.flows.filter(
          (x: { activity_id: string }) => x.activity_id === 'treatment-energy',
        );
        expect(flow).toHaveLength(1);
        expect(flow[0]).toMatchObject(cycles[1].activities[0]);
        expect(flow[0]).not.toHaveProperty(mode === 'meter' ? 'power' : 'quantity');
        cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
        const fg = join(dir, 'runs', 'foreground-1');
        const res = await read(join(fg, 'foreground.json'));
        expect(res.treatment.treatment_runs).toBe(4);
        expect(
          res.treatment.flows.filter(
            (x: { stage: string; unit: string }) => x.stage === 'treatment' && x.unit === 'kWh',
          ),
        ).toEqual([expect.objectContaining({ amount: kwh, unit: 'kWh' })]);
        await evidence.setInputFiles(join(fg, 'workflow-state.json'));
        await page
          .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
          .setInputFiles(join(fg, 'foreground.json'));
        await expect(page.locator('main')).toContainText('treatment electricity · ' + kwh + ' kWh');
        const download = page.waitForEvent('download');
        await page
          .getByRole('button', { name: zh ? '下载目标映射表 CSV' : 'Download target mapping CSV' })
          .click();
        await (await download).saveAs(join(dir, 'mapping.csv'));
        const rows = Papa.parse<Record<string, string>>(
          await readFile(join(dir, 'mapping.csv'), 'utf8'),
          { header: true, skipEmptyLines: true },
        ).data;
        expect(rows.filter((x) => x.exchange_key === 'activity:treatment-energy')).toEqual([
          expect.objectContaining({ target_amount: String(kwh), target_unit: 'kWh' }),
        ]);
      }
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AA04 · Guided LCA keeps an interval and a missing meter reading',
    async ({ page }, info) => {
      const dir = info.outputDir;
      await mkdir(dir, { recursive: true });
      const csv = (await readFile(resolve('tests/fixtures/AA.csv'), 'utf8')).replace(
        ',19,4,75,20,24,',
        ',19,<0.05,75,20,,',
      );
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const local = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(local).toBeEnabled();
      await local.setInputFiles({ name: 'AA.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Guided LCA/ }).click();
      const form = page.locator('.table-workflow');
      const field = (key: string) => form.locator('[name=' + key + ']');
      await form.getByLabel(zh ? '使用记录' : 'Records to use').selectOption('3');
      await field('energyMode').selectOption('meter');
      await field('limit-3').selectOption('below_loq');
      await expect(form.locator('.run-preview')).toContainText('18.95 – 19 mg');
      await expect(form.locator('.run-preview')).toContainText(
        zh ? '电表用量缺测' : 'Meter reading missing',
      );
      await field('source').fill('Synthetic AA04');
      await field('evidence').selectOption('scenario');
      await field('target').fill('96');
      await field('boundary').fill('Lab');
      await form.getByRole('checkbox').first().check();
      await form.locator('[type=submit]').click();
      for (const name of ['case.json', 'workflow.json'])
        await save(page, dir, name, zh ? '下载' : 'Download');
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const fg = join(dir, 'runs', 'foreground-1');
      const result = JSON.parse(await readFile(join(fg, 'foreground.json'), 'utf8'));
      expect(result.removal).toMatchObject({
        apparent_removed_mg_per_run: null,
        range_mg_per_run: [18.95, 19],
        effluent_qualifier: 'below_loq',
      });
      expect(result.treatment.treatment_runs).toBeNull();
      await page.locator('#workflow-evidence').setInputFiles(join(fg, 'workflow-state.json'));
      await page
        .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
        .setInputFiles(join(fg, 'foreground.json'));
      await expect(page.locator('main')).toContainText('18.95 – 19 mg');
      await expect(page.locator('main')).toContainText(zh ? '用电量缺测' : 'Electricity missing');
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AB01–AB05 · supplement one meter reading and keep the audited row in view',
    async ({ page }, info) => {
      const dir = info.outputDir;
      await mkdir(dir, { recursive: true });
      const form = page.locator('.table-workflow');
      const audit = page.locator('.audit-summary');
      const preview = form.locator('.run-preview');
      const check = form.getByRole('checkbox').first();
      const evidence = page.locator('#workflow-evidence');
      const row = form.locator('.audit-entry [data-row]');
      const meter = form.locator('#add-meter_Wh');
      const label = zh ? '下载' : 'Download';
      const csv = await readFile(resolve('tests/fixtures/AB.csv'), 'utf8');
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const local = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(local).toBeEnabled();
      await local.setInputFiles({ name: 'AB.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      await form.locator('[name=source]').fill('AB series synthetic');
      await form.locator('[name=boundary]').fill('Lab preparation and treatment');
      await form.locator('[name=target]').fill('100');
      await form.locator('[name=evidence]').selectOption('scenario');
      await form.locator('[name=energyMode]').selectOption('meter');
      await form.locator('[name=limit-3]').selectOption('below_loq');

      async function apply() {
        await check.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      async function review(name: string, count: number) {
        await save(page, dir, 'campaigns.json', label);
        const bytes = await readFile(join(dir, 'campaigns.json'));
        const path = join(dir, name + '.json');
        await writeFile(path, bytes);
        const raw = cli('experimental_quality.py', [path]);
        const report = JSON.parse(raw);
        const output = join(dir, name + '-report.json');
        await writeFile(output, raw);
        expect(report.input_sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(report.issues).toHaveLength(count);
        expect(
          report.campaigns.map((r: { campaign: { apparent_removal_mg: number | null } }) =>
            r.campaign.apparent_removal_mg),
        ).toEqual([18, 25, 22, null, 25]);
        expect(report.campaigns[3].campaign.apparent_removal_interval_mg).toEqual([17.88, 18]);
        await evidence.setInputFiles(output);
        await expect(audit).toContainText(count + (zh ? ' 项缺口' : ' gaps'));
        return { input: JSON.parse(bytes.toString()), report };
      }
      await apply();
      const before = await review('before', 9);
      const third = audit.locator('details').nth(2);
      await third.locator('summary').click();
      await third.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
      await expect(row).toHaveValue('2');
      await expect(preview).toContainText('AB03');
      await expect(preview).toContainText('22 mg');
      await expect(meter).toHaveAccessibleName(/\(Wh\)/);
      await expect(meter).toHaveValue('');
      await check.check();
      await meter.fill('0');
      await expect(check).not.toBeChecked();
      await expect(preview).toContainText('0 Wh → 0 kWh');
      await form.locator('.audit-entry').getByRole('button', { name: /清除此行补录|Clear additions/ }).click();
      await expect(meter).toHaveValue('');
      await expect(preview).toContainText(zh ? '电表用量缺测' : 'Meter reading missing');
      await meter.fill('-1');
      await expect(meter).toHaveAttribute('aria-invalid', 'true');
      await meter.fill('29');
      await expect(meter).toHaveAttribute('aria-invalid', 'false');
      await expect(preview).toContainText('29 Wh → 0.029 kWh');
      await row.selectOption('4');
      await expect(preview).toContainText('AB05');
      await expect(preview).toContainText('0 Wh → 0 kWh');
      await expect(meter).toHaveCount(0);
      await form.locator('.row-review').getByRole('button', { name: /AB03/ }).click();
      await expect(row).toHaveValue('2');
      await expect(meter).toHaveValue('29');
      await page.setViewportSize({ width: 360, height: 820 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      await form.locator('.audit-entry').screenshot({ path: info.outputPath('meter.png') });
      await apply();
      await expect(audit).toHaveCount(0);
      await evidence.setInputFiles(join(dir, 'before-report.json'));
      await expect(page.locator('#workflow-error')).toContainText('SHA-256');
      const after = await review('filled', 8);
      const missing = { field: 'cycle/1/activity/treatment-energy/quantity', status: 'missing_observation', count: 1 };
      expect(before.report.issues).toContainEqual(missing);
      expect(after.report.issues).toEqual(before.report.issues.filter(
        (issue: { field: string }) => issue.field !== missing.field,
      ));
      const original = before.input.campaigns[2].record.cycles[0].activities[0].quantity;
      expect(original.value).toBeNull();
      const filled = after.input.campaigns[2].record.cycles[0].activities[0].quantity;
      expect(filled).toEqual({ ...original, value: 29, source: expect.stringMatching(/meter_Wh.*29 Wh/) });
      const expected = structuredClone(before.input);
      expected.campaigns[2].record.cycles[0].activities[0].quantity = filled;
      expect(after.input).toEqual(expected);
      expect(after.input.campaigns[4].record.cycles[0].activities[0].quantity.value).toBe(0);
      await third.locator('summary').click();
      await third.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(preview).toContainText('29 Wh → 0.029 kWh');
      await apply();
      await save(page, dir, 'case.json', label);
      const guided = JSON.parse(await readFile(join(dir, 'case.json'), 'utf8'));
      const energy = guided.flows.filter((f: { activity_id: string }) => f.activity_id === 'treatment-energy');
      expect(energy).toEqual([expect.objectContaining({ quantity: filled })]);
    },
  );
}

for (const zh of [true, false]) {
  test((zh ? 'zh' : 'en') + ' AB03 · kWh entries follow each blank row', async ({ page }, info) => {
    await mkdir(info.outputDir, { recursive: true });
    const csv = await readFile(resolve('tests/fixtures/AB.csv'), 'utf8');
    const [header, ...runs] = csv.trim().split(/\r?\n/);
    const source = [header.replace('meter_Wh', 'meter_kWh'), runs[2], runs[2].replace('AB03', 'AB06')];
    await page.goto((zh ? 'zh/' : '') + 'data/');
    const local = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    await expect(local).toBeEnabled();
    await local.setInputFiles({ name: 'kWh.csv', mimeType: 'text/csv', buffer: Buffer.from(source.join('\n')) });
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    await page.getByRole('button', { name: /Quick Audit/ }).click();
    const form = page.locator('.table-workflow');
    const mode = form.locator('[name=energyMode]');
    await mode.selectOption('meter');
    await form.locator('.audit-entry summary').click();
    const meter = form.locator('#add-meter_Wh');
    await expect(meter).toHaveAccessibleName(/\(kWh\)/);
    await meter.fill('0.029');
    await form.locator('.audit-entry [data-row]').selectOption('1');
    await expect(meter).toHaveValue('');
    await meter.fill('0');
    await mode.selectOption('average');
    await expect(meter).toHaveCount(0);
    await mode.selectOption('meter');
    await expect(meter).toHaveValue('0');
    await form.locator('.audit-entry [data-row]').selectOption('0');
    await expect(form.locator('.run-preview')).toContainText('0.029 kWh → 0.029 kWh');
    await form.locator('[name=source]').fill('Synthetic meter log');
    await form.locator('[name=boundary]').fill('Lab');
    await form.locator('[name=target]').fill('100');
    await form.locator('[name=evidence]').selectOption('scenario');
    await form.getByRole('checkbox').first().check();
    await form.locator('[type=submit]').click();
    await save(page, info.outputDir, 'campaigns.json', zh ? '下载' : 'Download');
    const { campaigns } = JSON.parse(await readFile(info.outputPath('campaigns.json'), 'utf8'));
    expect(campaigns).toHaveLength(2);
    for (const [i, value] of [0.029, 0].entries()) {
      expect(campaigns[i].record.cycles[0].activities[0].quantity).toMatchObject({
        value, unit: 'kWh', source: expect.stringContaining('meter_kWh'),
      });
    }
  });
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AC01–AC06 · cumulative meter, source digest and changed conditions',
    async ({ page }, info) => {
      const csv = await readFile(resolve('tests/fixtures/AC.csv'), 'utf8');
      const label = zh ? '下载' : 'Download';
      const form = page.locator('.table-workflow');
      const mode = form.locator('[name=energyMode]');
      const preview = form.locator('.run-preview');
      const evidence = page.locator('#workflow-evidence');
      const confirm = async () => {
        await form.getByRole('checkbox').first().check();
        await form.locator('[type=submit]').click();
      };
      const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
      const before = info.outputPath('original');
      for (const changed of [false, true]) {
        const dir = changed ? info.outputPath('changed') : before;
        await mkdir(dir, { recursive: true });
        const bytes = Buffer.from(
          '\uFEFF' +
            (changed
              ? csv.replace(
                  'stored,MB,pure water,piezo,7,12.500',
                  'stored,RhB,river water,photo,5,12.500',
                )
              : csv),
        );
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(file).toBeEnabled();
        await file.setInputFiles({ name: 'AC.csv', mimeType: 'text/csv', buffer: bytes });
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await expect(mode).toHaveValue('');
        await expect(form.locator('.source-digest')).toContainText(hash(bytes));
        await expect(form.locator('#source-meter_start_kWh')).toHaveValue('meter_start_kWh');
        await expect(form.locator('#source-meter_end_kWh')).toHaveValue('meter_end_kWh');
        await form.locator('#source-meter_Wh').selectOption('meter_end_kWh');
        await mode.selectOption('meter');
        await expect(form.getByRole('alert')).toContainText(zh ? '累计读数' : 'cumulative reading');
        await expect(form.locator('[type=submit]')).toBeDisabled();
        await form.locator('#source-meter_Wh').selectOption('meter_kWh');
        await mode.selectOption('difference');
        await form.locator('[name=limit-3]').selectOption('below_loq');
        await form.locator('[name=source]').fill('AC series synthetic');
        await form.locator('[name=boundary]').fill('Lab preparation and treatment');
        await form.locator('[name=target]').fill('90');
        await form.locator('[name=evidence]').selectOption('scenario');
        await form.locator('.row-review select').selectOption('1');
        await expect(preview).toContainText('12.542 kWh − 12.500 kWh = 0.042 kWh');
        await expect(preview).toContainText(changed ? 'river water' : 'pure water');
        await preview.screenshot({ path: join(dir, 'meter.png') });
        await confirm();
        const context = page.locator('.experiment-context');
        await save(page, dir, 'campaigns.json', label);
        await save(page, dir, 'experiment-context.json', label);
        const raw = await readFile(join(dir, 'campaigns.json'));
        const snapshot = JSON.parse(await readFile(join(dir, 'experiment-context.json'), 'utf8'));
        expect(snapshot).toMatchObject({
          source_sha256: hash(bytes),
          input_sha256: hash(raw),
          task: 'quick',
        });
        expect(snapshot.rows).toHaveLength(6);
        expect(snapshot.rows[1]).toMatchObject({
          run: 'AC02',
          conditions: changed
            ? { pollutant: 'RhB', water_matrix: 'river water', process_route: 'photo', pH: '5' }
            : { pollutant: 'MB', water_matrix: 'pure water', process_route: 'piezo', pH: '7' },
        });
        await context.locator('summary').click();
        await context.locator('input').setInputFiles(join(before, 'experiment-context.json'));
        if (changed) {
          await expect(context.getByRole('alert')).toContainText('AC02');
          await expect(context.getByRole('alert')).toContainText(zh ? '重新核验' : 'Reverify');
          await evidence.setInputFiles(join(before, 'quality.json'));
          await expect(page.locator('#workflow-error')).toContainText(zh ? '重新核验' : 'reverify');
        } else await expect(context.getByRole('status')).toBeVisible();
        const report = cli('experimental_quality.py', [join(dir, 'campaigns.json')]);
        const audit = JSON.parse(report);
        expect(audit.input_sha256).toBe(hash(raw));
        expect(
          audit.campaigns.map(
            (x: { campaign: { apparent_removal_mg: number | null } }) =>
              x.campaign.apparent_removal_mg,
          ),
        ).toEqual([24, 30, 30, null, 0, 26]);
        expect(audit.campaigns[3].campaign.apparent_removal_interval_mg).toEqual([23.7, 24]);
        expect(audit.issues).toHaveLength(9);
        await writeFile(join(dir, 'quality.json'), report);
        await evidence.setInputFiles(join(dir, 'quality.json'));
        const run = page.locator('.audit-summary details').nth(1);
        await run.locator('summary').click();
        await run.getByRole('button', { name: /Guided LCA/ }).click();
        await expect(mode).toHaveValue('difference');
        await expect(preview).toContainText('0.126 kWh');
        await expect(form.locator('[name=uses]')).toHaveValue('3');
        await confirm();
        for (const name of ['case.json', 'workflow.json']) await save(page, dir, name, label);
        const guided = await readFile(join(dir, 'case.json'));
        expect(guided.toString()).toContain(hash(bytes));
        const energy = JSON.parse(guided.toString()).flows.filter(
          (x: { activity_id: string }) => x.activity_id === 'treatment-energy',
        );
        expect(energy).toHaveLength(1);
        expect(energy[0].quantity).toMatchObject({ value: 0.042, unit: 'kWh' });
        expect(energy[0]).not.toHaveProperty('power');
        cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
        const fg = join(dir, 'runs', 'foreground-1');
        if (changed) {
          await evidence.setInputFiles(join(before, 'runs', 'foreground-1', 'workflow-state.json'));
          await expect(page.locator('#workflow-error')).toContainText(zh ? '重新核验' : 'reverify');
        }
        await evidence.setInputFiles(join(fg, 'workflow-state.json'));
        await page
          .getByLabel(zh ? '从 foreground.json 查看折算用量' : 'View amounts from foreground.json')
          .setInputFiles(join(fg, 'foreground.json'));
        const waiting = page.waitForEvent('download');
        await page
          .getByRole('button', { name: zh ? '下载目标映射表 CSV' : 'Download target mapping CSV' })
          .click();
        await (await waiting).saveAs(join(dir, 'mapping.csv'));
        const rows = Papa.parse<Record<string, string>>(
          await readFile(join(dir, 'mapping.csv'), 'utf8'),
          { header: true, skipEmptyLines: true },
        ).data;
        expect(rows.filter((x) => x.exchange_key === 'activity:treatment-energy')).toEqual([
          expect.objectContaining({
            original_amount: '0.042',
            original_unit: 'kWh',
            scale_factor: '3',
            target_amount: '0.126',
            target_unit: 'kWh',
          }),
        ]);
        const fgHash = hash(await readFile(join(fg, 'foreground.json')));
        expect(rows.every((r) => r.foreground_sha256 === fgHash)).toBe(true);
        if (!changed)
          await writeFile(
            join(before, 'links.json'),
            JSON.stringify({
              schema_version: 'piezolca.foreground-links/1',
              foreground_sha256: fgHash,
              system_name: 'AC02',
              system_uuid: 'synthetic',
              model_reference: {
                amount: 1,
                unit: 'service',
                unit_uuid: 'unit',
                property_uuid: 'property',
              },
              exchanges: rows.map((r) => ({
                exchange_key: r.exchange_key,
                status: 'linked',
                selected_provider: 'AC',
                actual_providers: ['AC'],
                waste_output: r.direction === 'output',
                model_amount: Number(r.target_amount),
                model_unit: r.target_unit,
              })),
            }),
          );
        await page
          .getByLabel(zh ? '导入本地连接报告' : 'Open the local connection report')
          .setInputFiles(join(before, 'links.json'));
        if (changed) {
          await expect(page.locator('main')).toContainText(
            zh ? '重新核验模型' : 'reverify the model',
          );
          await expect(page.getByText(/7\/7/)).toHaveCount(0);
        } else await expect(page.getByText(/7\/7/).first()).toBeVisible();
      }
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AC02 · endpoints without net consumption, mixed units and resets',
    async ({ page }, info) => {
      const csv = await readFile(resolve('tests/fixtures/AC.csv'), 'utf8');
      const records = Papa.parse<string[]>(csv, { skipEmptyLines: true }).data.map((row) =>
        row.filter((_, i) => i !== 7),
      );
      const initial = records[0].indexOf('meter_start_kWh'),
        final = records[0].indexOf('meter_end_kWh');
      records[0][initial] = 'meter_start_Wh';
      for (const row of records.slice(1))
        row[initial] = String(Math.round(Number(row[initial]) * 1000));
      await page.setViewportSize({ width: 360, height: 810 });
      for (const reset of [true, false]) {
        records[2][final] = reset ? '0.042' : '12.542';
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(file).toBeEnabled();
        await file.setInputFiles({
          name: 'endpoints.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(Papa.unparse(records)),
        });
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        const form = page.locator('.table-workflow');
        const source = form.locator('[name=energyMode]');
        await expect(form.locator('#source-meter_Wh')).toHaveValue('');
        await expect(form.locator('#unit-meter_start_kWh')).toHaveValue('Wh');
        await expect(source).toHaveValue('');
        await source.selectOption('difference');
        if (reset) {
          await expect(form.getByRole('alert')).toContainText('AC02');
          await expect(form.getByRole('alert')).toContainText(zh ? '归零' : 'reset');
          await expect(form.locator('[type=submit]')).toBeDisabled();
        } else {
          await form.locator('.row-review select').selectOption('1');
          await expect(form.locator('.run-preview')).toContainText(
            '12.542 kWh − 12500 Wh = 0.042 kWh',
          );
          await expect(form.locator('[type=submit]')).toBeEnabled();
          await form.locator('.run-preview').screenshot({ path: info.outputPath('mixed.png') });
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          360,
        );
      }
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AD01–AD06 · conflicting net meter, resume audit and continue Guided LCA',
    async ({ page, browser, baseURL }, info) => {
      const dir = info.outputPath('AD');
      await mkdir(dir, { recursive: true });
      const lang = zh ? 'zh/' : '';
      const label = zh ? '下载' : 'Download';
      const csv = await readFile(resolve('tests/fixtures/AD.csv'), 'utf8');
      // No power estimate, one decimal typo and one missing calibration record.
      const text = csv
        .trimEnd()
        .split('\n')
        .map((line) =>
          line
            .split(',')
            .filter((_, i) => i !== 5 && i !== 6)
            .join(','),
        )
        .join('\n')
        .replace(',0.036,', ',0.360,')
        .replace(',K02,', ',,');
      const source = { name: 'AD.csv', mimeType: 'text/csv', buffer: Buffer.from(text) };
      await page.goto(lang + 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(file).toBeEnabled();
      await file.setInputFiles(source);
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      const form = page.locator('.table-workflow');
      const warning = form.locator('[role=alert].meter-conflict');
      await expect(warning).toContainText('AD02');
      await expect(warning).toContainText('10×');
      const mode = form.locator('[name=energyMode]');
      await mode.selectOption('meter');
      await form.locator('[name=limit-3]').selectOption('below_loq');
      await form.locator('[name=source]').fill('AD synthetic');
      await form.locator('[name=target]').fill('120');
      await form.locator('[name=boundary]').fill('Lab');
      await form.locator('[name=evidence]').selectOption('scenario');
      await warning.locator('button').click();
      await expect(form.locator('.run-preview')).toContainText('1.08 kWh / 0.108 kWh');
      await form.getByRole('checkbox').first().check();
      await mode.selectOption('difference');
      await expect(form.getByRole('checkbox').first()).not.toBeChecked();
      await expect(warning).toContainText('0.36 kWh');
      await expect(warning).toContainText('0.036 kWh');
      const apply = async (p: Page) => {
        const f = p.locator('.table-workflow');
        await f.getByRole('checkbox').first().check();
        await f.locator('[type=submit]').click();
      };
      await apply(page);
      async function audit(p: Page, folder: string) {
        await mkdir(folder, { recursive: true });
        await save(p, folder, 'campaigns.json', label);
        const report = cli('experimental_quality.py', [join(folder, 'campaigns.json')]);
        const data = JSON.parse(report);
        expect(
          data.campaigns.map(
            (item: { campaign: { apparent_removal_mg: number | null } }) =>
              item.campaign.apparent_removal_mg,
          ),
        ).toEqual([35, 40, 35, null, 0, 27]);
        expect(data.campaigns[3].campaign.apparent_removal_interval_mg).toEqual([29.8, 30]);
        await writeFile(join(folder, 'quality.json'), report);
        await p.locator('#workflow-evidence').setInputFiles(join(folder, 'quality.json'));
        await expect(p.locator('.audit-summary')).toBeVisible();
      }
      await audit(page, dir);
      async function storeProject(p: Page, name: string) {
        const panel = p.locator('.research-project');
        await panel.locator('summary').click();
        const download = p.waitForEvent('download');
        await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
        const saved = await download;
        expect(saved.suggestedFilename()).toBe('piezolca-project.json');
        await saved.saveAs(join(dir, name));
      }
      await storeProject(page, 'audit.json');
      const next = await browser.newPage({ baseURL, viewport: { width: 360, height: 800 } });
      try {
        await next.goto(lang + 'workflows/');
        const panel = next.locator('.research-project');
        const original = panel.locator('[name=original]');
        const restore = panel.locator('[type=submit]');
        await panel.locator('summary').click();
        await panel.locator('[name=project]').setInputFiles(join(dir, 'audit.json'));
        await original.setInputFiles({
          ...source,
          buffer: Buffer.from(text.replace('river water', 'tap water')),
        });
        await restore.click();
        await expect(panel.getByRole('alert')).toContainText(zh ? '重新核验' : 'reverify');
        await expect(next.locator('.audit-summary')).toHaveCount(0);
        await original.setInputFiles(source);
        await restore.click();
        const run = next.locator('.audit-summary details').nth(1);
        await expect(run).toContainText('AD02');
        await save(next, join(dir, 'restored'), 'campaigns.json', label);
        expect(await readFile(join(dir, 'restored', 'campaigns.json'), 'utf8')).toBe(
          await readFile(join(dir, 'campaigns.json'), 'utf8'),
        );
        await run.locator('summary').click();
        await run.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
        await expect(next.locator('.run-preview')).toContainText('AD02');
        await expect(next.locator('[name=limit-3]')).toHaveValue('below_loq');
        await next.locator('#add-calibration').fill('K02');
        await apply(next);
        await expect(next.locator('.audit-summary')).toHaveCount(0);
        await next.locator('#workflow-evidence').setInputFiles(join(dir, 'quality.json'));
        await expect(next.locator('#workflow-error')).toContainText('SHA-256');
        await audit(next, join(dir, 'edited'));
        await run.locator('summary').click();
        await run.getByRole('button', { name: /Guided LCA/ }).click();
        await expect(next.locator('[name=energyMode]')).toHaveValue('difference');
        await expect(next.locator('.run-preview')).toContainText('0.108 kWh');
        await expect(next.locator('[name=uses]')).toHaveValue('3');
        await apply(next);
        for (const name of ['case.json', 'workflow.json']) await save(next, dir, name, label);
        const flows = JSON.parse(await readFile(join(dir, 'case.json'), 'utf8')).flows;
        expect(
          flows.filter((r: { activity_id: string }) => r.activity_id === 'treatment-energy'),
        ).toMatchObject([{ quantity: { value: 0.036, unit: 'kWh' } }]);
        cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
        const fg = join(dir, 'runs', 'foreground-1');
        await next.locator('#workflow-evidence').setInputFiles(join(fg, 'workflow-state.json'));
        await expect(next.locator('details[open] pre')).toContainText('PASS');
        await storeProject(next, 'both.json');
        await next.reload();
        await panel.locator('summary').click();
        await panel.locator('[name=project]').setInputFiles(join(dir, 'both.json'));
        await original.setInputFiles(source);
        await restore.click();
        await expect(next.locator('details[open] pre')).toContainText('PASS');
        await next.locator('.workflow-task select').selectOption('quick');
        await expect(next.locator('.audit-summary')).toBeVisible();
        await expect(next.locator('#workflow-source')).toHaveValue(/K02/);
        await run.locator('summary').click();
        await run.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
        await expect(next.locator('#add-calibration')).toHaveValue('K02');
      } finally {
        await next.close();
      }
    },
  );
}

for (const zh of [true, false]) {
  const language = zh ? 'zh' : 'en';
  const prefix = zh ? 'zh/' : '';
  const label = zh ? '下载' : 'Download';
  async function importAE(page: Page, text: string) {
    await page.goto(prefix + 'data/');
    const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    await expect(file).toBeEnabled();
    await file.setInputFiles({ name: 'AE.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    await page.getByRole('button', { name: /Quick Audit/ }).click();
    await expect(page.locator('.table-workflow')).toBeVisible();
  }

  test(language + ' AE01–AE06 · continuity before applying a source', async ({ page }, info) => {
    const csv = await readFile('tests/fixtures/AE.csv', 'utf8');
    const notice = page.locator('.meter-continuity');
    await importAE(page, csv.replace('18.455,18.484', '18.435,18.464'));
    await expect(notice).toContainText(zh ? '读数重叠 20 Wh' : 'Overlap 20 Wh');
    await expect(notice).toContainText('AE02');
    await expect(notice).toContainText('AE03');
    await expect(page.locator('[name=energyMode]')).toHaveValue('');
    await notice.locator('summary').click();
    await expect(notice.locator('li')).toContainText(zh ? '读数间断 20 Wh' : 'Gap 20 Wh');
    await notice.screenshot({ path: info.outputPath('overlap.png') });
    await notice.getByRole('button', { name: /AE03/ }).click();
    await expect(page.locator('.run-preview')).toContainText('AE03');
    await page.locator('[name=energyMode]').selectOption('difference');
    await expect(page.locator('.run-preview')).toContainText('0.029 kWh');
    await importAE(
      page,
      csv.replace('18.455,18.484', '18.427,18.455').replace(',0.029,', ',0.028,'),
    );
    await expect(notice).toContainText(zh ? '重复读数区间 28 Wh' : 'Repeated interval 28 Wh');
    await expect(notice.locator('p').first()).toContainText(/AE02.*AE03/);
    await notice.screenshot({ path: info.outputPath('repeat.png') });
    await page.locator('#source-meter_start_kWh').selectOption('');
    await expect(notice).toHaveCount(0);
  });

  test(
    language + ' AE02 · independent plans, restore, review and replace',
    async ({ page }, info) => {
      const dir = info.outputPath('AE');
      await mkdir(dir, { recursive: true });
      const csv = await readFile('tests/fixtures/AE.csv', 'utf8');
      await importAE(page, csv);
      const form = page.locator('.table-workflow');
      const check = page.locator('.plan-check');
      const task = page.locator('.workflow-task select');
      const report = page.locator('#workflow-evidence');
      const detail = page.locator('[data-audit-row="1"]');
      const next = detail.getByRole('button', { name: /Guided LCA/ });
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      async function audit(folder: string) {
        await mkdir(folder, { recursive: true });
        await save(page, folder, 'campaigns.json', label);
        const filename = join(folder, 'campaigns.json');
        const raw = cli('experimental_quality.py', [filename]);
        expect(JSON.parse(raw).input_sha256).toBe(
          createHash('sha256')
            .update(await readFile(filename))
            .digest('hex'),
        );
        expect(JSON.parse(raw).campaigns[1].campaign.apparent_removal_mg).toBe(40);
        await writeFile(join(folder, 'quality.json'), raw);
        await report.setInputFiles(join(folder, 'quality.json'));
        await expect(detail).toBeVisible();
        await detail.locator('summary').click();
      }
      async function guided(folder: string, value: number) {
        await mkdir(folder, { recursive: true });
        for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
        cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
        const run = join(folder, 'runs', 'foreground-1');
        const fg = JSON.parse(await readFile(join(run, 'foreground.json'), 'utf8'));
        const power = fg.treatment.flows.filter(
          (x: { activity_id: string }) => x.activity_id === 'treatment-energy',
        );
        expect(power).toHaveLength(1);
        expect(power[0].amount).toBeCloseTo(value, 14);
        await report.setInputFiles(join(run, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
      }
      await expect(page.locator('.meter-continuity')).toHaveCount(0);
      await form.locator('[name=energyMode]').selectOption('difference');
      await form.locator('[name=limit-3]').selectOption('below_loq');
      await form.locator('[name=source]').fill('AE series synthetic');
      await form.locator('[name=target]').fill('160');
      await form.locator('[name=boundary]').fill('Lab preparation and treatment');
      await form.locator('[name=evidence]').selectOption('scenario');
      await apply();
      await audit(dir);
      await next.click();
      await expect(form.locator('.run-preview')).toContainText('0.112 kWh');
      await apply();
      await guided(dir, 0.112);
      await expect(check).toHaveCount(0);
      await task.selectOption('quick');
      if ((await detail.getAttribute('open')) === null) await detail.locator('summary').click();
      await detail.getByRole('button', { name: /补录实验信息|Fill evidence gaps/ }).click();
      await form.locator('[name=energyMode]').selectOption('average');
      await apply();
      await expect(check).toContainText('AE02');
      await expect(check).toContainText('0.112 kWh');
      await expect(check).toContainText('0.120 kWh');
      await audit(join(dir, 'changed'));
      await task.selectOption('guided');
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      const panel = page.locator('.research-project');
      await panel.locator('summary').click();
      const saved = page.waitForEvent('download');
      await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
      await (await saved).saveAs(join(dir, 'project.json'));
      await page.setViewportSize({ width: 360, height: 800 });
      await page.reload();
      await expect(task).toBeEnabled();
      await panel.locator('summary').click();
      await panel.locator('[name=project]').setInputFiles(join(dir, 'project.json'));
      await panel.locator('[name=original]').setInputFiles('tests/fixtures/AE.csv');
      await panel.locator('[type=submit]').click();
      await expect(check).toContainText('0.120 kWh');
      await expect(check).toContainText('0.112 kWh');
      expect(await check.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
      await check.screenshot({ path: join(dir, 'comparison.png') });
      await check.getByRole('button').click();
      await expect(detail.locator('summary')).toBeFocused();
      await next.click();
      await expect(form.locator('[name=energyMode]')).toHaveValue('average');
      await form.getByRole('button', { name: zh ? '取消' : 'Cancel', exact: true }).click();
      await task.selectOption('guided');
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      const kept = join(dir, 'kept');
      await mkdir(kept);
      await save(page, kept, 'case.json', label);
      expect(await readFile(join(kept, 'case.json'))).toEqual(
        await readFile(join(dir, 'case.json')),
      );
      await check.getByRole('button').click();
      await next.click();
      await apply();
      await expect(check).toHaveCount(0);
      await expect(page.locator('details[open] pre')).toHaveCount(0);
      await report.setInputFiles(join(dir, 'runs', 'foreground-1', 'workflow-state.json'));
      await expect(page.locator('#workflow-error')).toContainText('SHA-256');
      await guided(join(dir, 'changed'), 0.12);
    },
  );
}
for (const zh of [true, false]) {
  const language = zh ? 'zh' : 'en';
  const label = zh ? '下载' : 'Download';
  const prefix = zh ? 'zh/' : '';
  async function importAF(page: Page, csv: string) {
    await page.goto(prefix + 'data/');
    const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    await expect(input).toBeEnabled();
    await input.setInputFiles({ name: 'AF.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    await page.getByRole('button', { name: /Quick Audit/ }).click();
    await expect(page.locator('.table-workflow')).toBeVisible();
  }
  async function submitAF(page: Page) {
    const form = page.locator('.table-workflow');
    for (const box of await form.getByRole('checkbox').all()) await box.check();
    await form.locator('[type=submit]').click();
    await expect(form).toHaveCount(0);
  }
  async function prepareAF(page: Page) {
    const form = page.locator('.table-workflow');
    await form.locator('[name=energyMode]').selectOption('difference');
    await form.locator('[name=limit-3]').selectOption('below_loq');
    await form.locator('[name=source]').fill('AF series synthetic');
    await form.locator('[name=boundary]').fill('Lab preparation and treatment');
    await form.locator('[name=target]').fill('135');
    await form.locator('[name=evidence]').selectOption('scenario');
    await submitAF(page);
  }
  test(
    language + ' AF01–AF06 · meter grouping, row coverage and review after import',
    async ({ page }, info) => {
      const csv = await readFile('tests/fixtures/AF.csv', 'utf8');
      const ids = page.locator('#source-meter_id');
      const notice = page.locator('.meter-continuity');
      const coverage = page.locator('.meter-coverage');
      await importAF(page, csv.replace('meter_id', 'meter_serial'));
      await expect(ids).toHaveValue('meter_serial');
      await expect(coverage).toContainText('6/6');
      await expect(notice).toHaveCount(0);
      const copy = csv
        .replace('4.136,4.173', '4.100,4.136')
        .replace('4.173,4.207', '4.136,4.170')
        .replace('0.037,300', '0.036,300');
      await importAF(page, copy.replace('meter_id', 'instrument_tag'));
      await ids.selectOption('instrument_tag');
      await expect(notice).toContainText(/M-B.*AF02.*AF04.*36 Wh/);
      await expect(notice).not.toContainText('AF01');
      await importAF(page, copy.replace('4.100,4.136,M-B', '4.100,4.136,'));
      await expect(coverage).toContainText('5/6');
      await expect(notice).toHaveCount(0);
      const skipped = page.locator('.meter-skipped');
      await expect(skipped).toContainText(
        zh ? '行 2 · AF02 · 缺少电表编号' : 'Row 2 · AF02 · Missing meter ID',
      );
      await skipped.getByRole('button', { name: /AF02/ }).click();
      await expect(page.locator('.run-preview')).toContainText('AF02');
      await coverage.screenshot({ path: info.outputPath('coverage.png') });
      await prepareAF(page);
      await save(page, info.outputDir, 'campaigns.json', label);
      const result = cli('experimental_quality.py', [info.outputPath('campaigns.json')]);
      await page
        .locator('#workflow-evidence')
        .setInputFiles({
          name: 'quality.json',
          mimeType: 'application/json',
          buffer: Buffer.from(result),
        });
      await expect(page.locator('.audit-summary')).toBeVisible();
      await expect(skipped).toContainText('AF02');
      expect(JSON.parse(result).issues).toHaveLength(13);
    },
  );
  test(
    language + ' AF02 · audit, project restore and unresolved disposal with 7/7 links',
    async ({ page }, info) => {
      const dir = info.outputPath('AF');
      await mkdir(dir, { recursive: true });
      await importAF(page, await readFile('tests/fixtures/AF.csv', 'utf8'));
      await expect(page.locator('#source-meter_id')).toHaveValue('meter_id');
      await expect(page.locator('.meter-continuity')).toHaveCount(0);
      await prepareAF(page);
      await save(page, dir, 'campaigns.json', label);
      const result = cli('experimental_quality.py', [join(dir, 'campaigns.json')]);
      await writeFile(join(dir, 'quality.json'), result);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles(join(dir, 'quality.json'));
      const review = page.locator('.audit-summary');
      const run = review.locator('[data-audit-row="1"]');
      await run.locator('summary').click();
      const disposal = zh ? '处置映射未确认' : 'Disposal mapping unconfirmed';
      const summary = run.locator('.catalyst-review');
      for (const s of ['300 mg', '180 mg', '60%', '120 mg', disposal])
        await expect(summary).toContainText(s);
      await expect(review.locator('[data-audit-row="3"] .catalyst-review')).toContainText(
        zh ? '回收 不可用' : 'Recovered Unavailable',
      );
      await expect(review.locator('[data-audit-row="4"] .catalyst-review')).toContainText(
        zh ? '回收 0 mg' : 'Recovered 0 mg',
      );
      await run.getByRole('button', { name: /Guided LCA/ }).click();
      const form = page.locator('.table-workflow');
      const row = form.getByLabel(zh ? '使用记录' : 'Records to use');
      await expect(form.locator('.catalyst-review')).toContainText(disposal);
      await row.selectOption('0');
      await expect(form.locator('.catalyst-review')).not.toContainText(disposal);
      await row.selectOption('1');
      await expect(form.locator('.catalyst-review')).toContainText('120 mg');
      await submitAF(page);
      const card = page.locator('.catalyst-review');
      await expect(card).toContainText(disposal);
      for (const f of ['case.json', 'workflow.json']) await save(page, dir, f, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const fg = join(dir, 'runs/foreground-1');
      await evidence.setInputFiles(join(fg, 'workflow-state.json'));
      await expect(card).toContainText('120 mg');
      const panel = page.locator('.research-project');
      await panel.locator('summary').click();
      const saved = page.waitForEvent('download');
      await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
      const project = join(dir, 'project.json');
      await (await saved).saveAs(project);
      await page.reload();
      await expect(page.locator('.workflow-task select')).toBeEnabled();
      await panel.locator('summary').click();
      await panel.locator('[name=project]').setInputFiles(project);
      await panel.locator('[name=original]').setInputFiles('tests/fixtures/AF.csv');
      await panel.locator('[type=submit]').click();
      await expect(card).toContainText(disposal);
      const foreground = join(fg, 'foreground.json');
      await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(foreground);
      const w = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const csv = join(dir, 'mapping.csv');
      await (await w).saveAs(csv);
      const rows = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      expect(rows).toHaveLength(7);
      const hash = createHash('sha256')
        .update(await readFile(foreground))
        .digest('hex');
      const links = {
        schema_version: 'piezolca.foreground-links/1',
        foreground_sha256: hash,
        system_name: 'AF02',
        system_uuid: 'AF-system',
        model_reference: {
          amount: 1,
          unit: 'service',
          unit_uuid: 'unit',
          property_uuid: 'property',
        },
        exchanges: rows.map((r) => ({
          exchange_key: r.exchange_key,
          status: 'linked',
          selected_provider: 'synthetic',
          actual_providers: ['synthetic'],
          waste_output: r.direction === 'output',
          model_amount: Number(r.target_amount),
          model_unit: r.target_unit,
        })),
      };
      await page
        .getByLabel(/导入本地连接报告|Open the local connection report/)
        .setInputFiles({
          name: 'links.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(links)),
        });
      await expect(page.locator('main')).toContainText(
        zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
      );
      await expect(card).toContainText(disposal);
      await expect(card).toContainText('120 mg');
      await card.screenshot({ path: join(dir, 'balance.png') });
      await page.locator('#workflow-source').fill('{}');
      await expect(card).toHaveCount(0);
    },
  );
}

for (const zh of [true, false]) {
  const label = zh ? '下载' : 'Download';
  for (const included of [false, true]) {
    test(
      (zh ? 'zh' : 'en') +
        ' AG01–AG06 · ' +
        (included
          ? 'AG02 main meter includes stirrer'
          : 'AG02 independent stirrer and AG03 reuse evidence'),
      async ({ page }, info) => {
        const dir = info.outputPath('AG');
        await mkdir(dir, { recursive: true });
        const original = await readFile('tests/fixtures/AG.csv', 'utf8');
        // A second meter configuration covers both devices, keeping the reactor endpoints.
        const csv = included
          ? original
              .trimEnd()
              .split('\n')
              .map((line, i) => {
                const cells = line.split(',');
                if (i) cells[7] = String(Number(cells[7]) + Number(cells[26]));
                return cells.join(',');
              })
              .join('\n')
          : original;
        const file = { name: 'AG.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) };
        const form = page.locator('.table-workflow');
        const field = (key: string) => form.locator('[name=' + key + ']');
        const preview = form.locator('.run-preview');
        const evidence = page.locator('#workflow-evidence');
        async function apply() {
          for (const box of await form.getByRole('checkbox').all()) await box.check();
          await form.locator('[type=submit]').click();
          await expect(form).toHaveCount(0);
        }
        async function handoff(i: number) {
          const row = page.locator('[data-audit-row="' + i + '"]');
          if ((await row.getAttribute('open')) === null) await row.locator('summary').click();
          await row.getByRole('button', { name: /Guided LCA/ }).click();
          await expect(field('deviceScope')).toHaveValue(included ? 'included' : 'add');
        }
        async function foreground(name: string) {
          const folder = join(dir, name);
          await mkdir(folder, { recursive: true });
          for (const file of ['case.json', 'workflow.json']) await save(page, folder, file, label);
          cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
          const run = join(folder, 'runs', 'foreground-1');
          await evidence.setInputFiles(join(run, 'workflow-state.json'));
          await expect(page.locator('details[open] pre')).toContainText('PASS');
          const fg = join(run, 'foreground.json');
          await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(fg);
          const download = page.waitForEvent('download');
          await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
          const path = join(folder, 'mapping.csv');
          await (await download).saveAs(path);
          const rows = Papa.parse<Record<string, string>>(await readFile(path, 'utf8'), {
            header: true,
            skipEmptyLines: true,
          }).data;
          expect(rows).toHaveLength(7);
          const hash = createHash('sha256')
            .update(await readFile(fg))
            .digest('hex');
          expect(rows.every((r) => r.foreground_sha256 === hash)).toBeTruthy();
          const energy = rows.filter((r) => r.exchange_key === 'activity:treatment-energy');
          expect(energy).toHaveLength(1);
          expect(energy[0].source).toContain('stirrer_Wh');
          return {
            electricity: Number(energy[0].target_amount),
            precursor: Number(
              rows.find((r) => r.exchange_key === 'activity:precursor')?.target_amount,
            ),
          };
        }
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(file);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption(included ? 'meter' : 'difference');
        await field('deviceColumn').selectOption('stirrer_Wh');
        await expect(form.locator('[type=submit]')).toBeDisabled();
        await field('deviceScope').selectOption(included ? 'included' : 'add');
        await field('limit-3').selectOption('below_loq');
        await field('source').fill('AG series synthetic');
        await field('target').fill('160');
        await field('boundary').fill('Lab preparation and treatment');
        await field('evidence').selectOption('scenario');
        await apply();
        await save(page, dir, 'campaigns.json', label);
        const filename = join(dir, 'campaigns.json');
        const data = JSON.parse(await readFile(filename, 'utf8'));
        for (const [index, expected] of [0.039, 0.04, 0.04, 0.041, 0.038, 0.008].entries()) {
          const entries = data.campaigns[index].record.cycles[0].activities;
          expect(entries).toHaveLength(1);
          expect(entries[0].quantity).toMatchObject({ value: expected, unit: 'kWh' });
        }
        const report = cli('experimental_quality.py', [filename]);
        expect(JSON.parse(report).issues).toHaveLength(13);
        await writeFile(join(dir, 'quality.json'), report);
        await evidence.setInputFiles(join(dir, 'quality.json'));
        await handoff(1);
        await expect(preview).toContainText('0.160 kWh');
        if (included) {
          await expect(preview).toContainText(zh ? '不再追加' : 'No second addition');
          await field('deviceScope').selectOption('add');
          await expect(preview).toContainText(zh ? '可能重复计入' : 'Possible double count');
          await field('deviceScope').selectOption('included');
        } else {
          await field('energyMode').selectOption('meter');
          await expect(field('deviceScope')).toHaveValue('');
          await field('energyMode').selectOption('difference');
          await field('deviceScope').selectOption('add');
        }
        await expect(preview.locator('.device-total')).toContainText('0.04 kWh');
        await page.setViewportSize({ width: 360, height: 800 });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(360);
        await form.locator('.device-coverage').screenshot({ path: join(dir, 'device.png') });
        await page.setViewportSize({ width: 1440, height: 900 });
        await preview.screenshot({ path: join(dir, 'total.png') });
        await apply();
        await expect(page.locator('.plan-check')).toHaveCount(0);
        expect((await foreground('AG02')).electricity).toBeCloseTo(0.16, 14);
        if (included) return;
        await page.locator('.workflow-task select').selectOption('quick');
        await handoff(2);
        await expect(field('uses')).toHaveValue('4');
        const warning = form.locator('.reuse-check');
        await expect(warning).toContainText(zh ? '回收 0 mg' : 'Recovered 0 mg');
        await expect(warning).toContainText(/0\.762.*3\.048/);
        await expect(field('reuseBasis')).toHaveValue('');
        await field('reuseBasis').selectOption('scenario');
        await warning.screenshot({ path: join(dir, 'reuse.png') });
        await apply();
        expect((await foreground('four')).precursor).toBeCloseTo(((160 / 42) * 0.8) / 4, 12);
        const panel = page.locator('.research-project');
        await panel.locator('summary').click();
        const download = page.waitForEvent('download');
        await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
        const project = join(dir, 'project.json');
        await (await download).saveAs(project);
        await page.reload();
        await expect(page.locator('.workflow-task select')).toBeEnabled();
        await panel.locator('summary').click();
        await panel.locator('[name=project]').setInputFiles(project);
        await panel.locator('[name=original]').setInputFiles(file);
        await panel.locator('[type=submit]').click();
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        await page
          .getByRole('button', {
            name: /用此表准备另一份输入|Prepare another input from this table/,
          })
          .click();
        await expect(field('deviceScope')).toHaveValue('add');
        await expect(field('reuseBasis')).toHaveValue('scenario');
        await field('uses').fill('1');
        await expect(warning).toHaveCount(0);
        await expect(form.locator('#uses-source')).toContainText('3.04761');
        await apply();
        expect((await foreground('one')).precursor).toBeCloseTo((160 / 42) * 0.8, 12);
      },
    );
  }
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AH01–AH06 · shared submeter and per-run device coverage',
    async ({ page }, info) => {
      const dir = info.outputPath('AH');
      await mkdir(dir, { recursive: true });
      const original = 'tests/fixtures/AH.csv';
      const label = zh ? '下载' : 'Download';
      const form = page.locator('.table-workflow');
      const field = (key: string) => form.locator('[name=' + key + ']');
      const preview = form.locator('.run-preview');
      const evidence = page.locator('#workflow-evidence');
      const apply = async () => {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      };
      await page.goto((zh ? 'zh/' : '') + 'data/');
      const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      await expect(input).toBeEnabled();
      await input.setInputFiles(original);
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: /Quick Audit/ }).click();
      await field('energyMode').selectOption('meter');
      await field('limit-3').selectOption('below_loq');
      await field('source').fill('AH series synthetic');
      await field('target').fill('144');
      await field('boundary').fill('Lab preparation and treatment');
      await field('evidence').selectOption('scenario');
      for (const [i, name] of ['stirrer', 'pump'].entries()) {
        await field('deviceColumn').selectOption(name + '_Wh');
        await expect(field('deviceMeter').nth(i)).toHaveValue(name + '_meter_id');
        await field('deviceScope').nth(i).selectOption('add');
      }
      const warning = form.getByRole('alert').filter({ hasText: 'SP3' });
      await expect(warning).toContainText(/AH03.*SP3.*stirrer_Wh.*pump_Wh.*6 Wh/);
      await expect(form.locator('[type=submit]')).toBeDisabled();
      await warning.getByRole('button').click();
      await expect(preview).toContainText('0.144 kWh');
      await expect(preview).toContainText(zh ? '疑似重复计量' : 'Possible double count');
      await page.setViewportSize({ width: 360, height: 800 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(360);
      await preview.screenshot({ path: join(dir, 'repeat.png') });
      await page.setViewportSize({ width: 1366, height: 880 });
      await field('runScope').last().selectOption('duplicate');
      await expect(warning).toHaveCount(0);
      await expect(preview).toContainText('0.120 kWh');
      await preview.screenshot({ path: join(dir, 'AH03.png') });
      await field('deviceRun').selectOption('4');
      await expect(preview).toContainText('0.164 kWh');
      await expect(preview.locator('.meter-conflict')).toContainText('stirrer_Wh 6 Wh');
      await field('runScope').first().selectOption('included');
      await expect(preview).toContainText('0.140 kWh');
      await preview.screenshot({ path: join(dir, 'AH05.png') });
      await field('deviceRun').selectOption('1');
      await expect(preview.locator('.device-total')).toContainText('0.035 kWh');
      await expect(field('runScope').first()).toHaveValue('');
      await preview.screenshot({ path: join(dir, 'AH02.png') });
      await apply();
      await save(page, dir, 'campaigns.json', label);
      const path = join(dir, 'campaigns.json');
      const campaigns = JSON.parse(await readFile(path, 'utf8')).campaigns;
      for (const [i, value] of [0.033, 0.035, 0.03, 0.031, 0.035, null].entries()) {
        const items = campaigns[i].record.cycles[0].activities;
        expect(items).toHaveLength(1);
        expect(items[0].quantity).toMatchObject({ value, unit: 'kWh' });
      }
      expect(campaigns[2].record.cycles[0].activities[0].quantity.source).toContain('SP3');
      const report = cli('experimental_quality.py', [path]);
      expect(JSON.parse(report).issues).toHaveLength(14);
      await writeFile(join(dir, 'quality.json'), report);
      await evidence.setInputFiles(join(dir, 'quality.json'));
      await expect(page.locator('.audit-summary')).toBeVisible();
      const panel = page.locator('.research-project');
      await panel.locator('summary').click();
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
      const project = join(dir, 'project.json');
      await (await download).saveAs(project);
      await page.reload();
      await expect(page.locator('.workflow-task select')).toBeEnabled();
      await panel.locator('summary').click();
      await panel.locator('[name=project]').setInputFiles(project);
      await panel.locator('[name=original]').setInputFiles(original);
      await panel.locator('[type=submit]').click();
      for (const [index, expected] of [
        [2, 0.12],
        [4, 0.14],
        [1, 0.14],
      ] as const) {
        const folder = join(dir, 'AH0' + (index + 1));
        await mkdir(folder, { recursive: true });
        const row = page.locator('[data-audit-row="' + index + '"]');
        await expect(row).toBeVisible();
        if ((await row.getAttribute('open')) === null) await row.locator('summary').click();
        await row.getByRole('button', { name: /Guided LCA/ }).click();
        await expect(preview).toContainText(expected.toFixed(3) + ' kWh');
        await expect(field('runScope').last()).toHaveValue(index === 2 ? 'duplicate' : '');
        await expect(field('runScope').first()).toHaveValue(index === 4 ? 'included' : '');
        await apply();
        await expect(page.locator('.plan-check')).toHaveCount(0);
        for (const file of ['case.json', 'workflow.json']) await save(page, folder, file, label);
        cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
        const run = join(folder, 'runs', 'foreground-1');
        await evidence.setInputFiles(join(run, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        const fg = join(run, 'foreground.json');
        await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(fg);
        const csv = page.waitForEvent('download');
        await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
        const file = join(folder, 'mapping.csv');
        await (await csv).saveAs(file);
        const rows = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
          header: true,
          skipEmptyLines: true,
        }).data;
        expect(rows).toHaveLength(7);
        const hash = createHash('sha256')
          .update(await readFile(fg))
          .digest('hex');
        expect(rows.every((r) => r.foreground_sha256 === hash)).toBe(true);
        const power = rows.filter((r) => r.exchange_key === 'activity:treatment-energy');
        expect(power).toHaveLength(1);
        expect(Number(power[0].original_amount)).toBeCloseTo(expected / 4, 12);
        expect(Number(power[0].target_amount)).toBeCloseTo(expected, 12);
        if (index !== 1) await page.locator('.workflow-task select').selectOption('quick');
      }
    },
  );
}

for (const zh of [true, false]) {
  for (const omit of [false, true]) {
    test(
      (zh ? 'zh' : 'en') + ' AI01–AI06 · ' + (omit ? 'omitted pump' : 'meter difference'),
      async ({ page }, info) => {
        const dir = info.outputPath('AI');
        await mkdir(dir, { recursive: true });
        const original = join(dir, 'AI.csv');
        const data = await readFile('tests/fixtures/AI.csv', 'utf8');
        const parsed = Papa.parse<string[]>(data, { skipEmptyLines: true }).data;
        const net = parsed[0].indexOf('pump_Wh');
        if (omit) for (const row of parsed) row.splice(net, 1);
        await writeFile(original, omit ? Papa.unparse(parsed, { newline: '\n' }) + '\n' : data);
        const form = page.locator('.table-workflow');
        const field = (key: string) => form.locator('[name=' + key + ']');
        const preview = form.locator('.run-preview');
        const label = zh ? '下载' : 'Download';
        const note = zh ? '设备覆盖待核实 · pump' : 'Device coverage pending · pump';
        const evidence = page.locator('#workflow-evidence');
        const apply = async () => {
          for (const box of await form.getByRole('checkbox').all()) await box.check();
          await form.locator('[type=submit]').click();
          await expect(form).toHaveCount(0);
          await expect(page.locator('.device-warning').filter({ hasText: note })).toHaveCount(
            omit ? 1 : 0,
          );
        };
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(original);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        await field('limit-3').selectOption('below_loq');
        await field('source').fill('AI series synthetic');
        await field('target').fill('160');
        await field('boundary').fill('Lab preparation and treatment');
        await field('evidence').selectOption('scenario');
        await field('deviceColumn').selectOption('stirrer_Wh');
        await field('deviceScope').first().selectOption('add');
        const warning = form.locator('.device-coverage .device-warning');
        await expect(warning).toContainText(note);
        await field('deviceColumn').selectOption(omit ? 'pump_start_kWh' : 'pump_Wh');
        await expect(field('deviceMeter').last()).toHaveValue('pump_meter_id');
        await field('deviceScope').last().selectOption('add');
        await expect(warning).toHaveCount(0);
        if (!omit) {
          const conflict = form
            .getByRole('alert')
            .filter({ hasText: 'AI05' })
            .filter({ hasText: 'pump_Wh' });
          await expect(conflict).toContainText(/AI05.*5 Wh.*6 Wh.*1 Wh/);
          await conflict.getByRole('button', { name: /AI05/ }).click();
          await field('runScope').first().selectOption('included');
          await expect(preview).toContainText('0.156 kWh');
          await field('deviceSource').selectOption('difference');
          await expect(preview).toContainText('0.160 kWh');
          await preview.screenshot({ path: join(dir, 'AI05.png') });
        }
        await field('deviceRun').selectOption('2');
        await field('runScope').last().selectOption('duplicate');
        await field('deviceRun').selectOption('4');
        await field('runScope').first().selectOption('included');
        await field('deviceRun').selectOption('1');
        await expect(preview).toContainText('1.009 kWh − 1.005 kWh = 0.004 kWh');
        await expect(preview).toContainText('+4 Wh');
        await expect(preview).toContainText('0.152 kWh');
        await preview.screenshot({ path: join(dir, 'AI02.png') });
        await page.setViewportSize({ width: 360, height: 800 });
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBeLessThanOrEqual(360);
        await page.setViewportSize({ width: 1366, height: 880 });
        if (omit) {
          await form.locator('.device-row button').last().click();
          await expect(warning).toContainText(note);
          await expect(preview).toContainText('0.136 kWh');
        }
        await apply();
        await save(page, dir, 'campaigns.json', label);
        const path = join(dir, 'campaigns.json');
        const { campaigns } = JSON.parse(await readFile(path, 'utf8'));
        const readings = omit ? [31, 34, 34, 34, 34, 34] : [36, 38, 34, 34, 40, 37];
        for (const [i, wh] of readings.entries()) {
          const items = campaigns[i].record.cycles[0].activities;
          expect(items).toHaveLength(1);
          expect(items[0].quantity).toMatchObject({ value: wh / 1000, unit: 'kWh' });
          expect(items[0].quantity.source.includes(note)).toBe(omit);
        }
        const report = cli('experimental_quality.py', [path]);
        await writeFile(join(dir, 'quality.json'), report);
        await evidence.setInputFiles(join(dir, 'quality.json'));
        await expect(page.locator('.audit-summary')).toBeVisible();
        const row = page.locator('[data-audit-row="1"]');
        if ((await row.getAttribute('open')) === null) await row.locator('summary').click();
        await row.getByRole('button', { name: /Guided LCA/ }).click();
        const target = omit ? '0.136' : '0.152';
        await expect(preview).toContainText(target + ' kWh');
        if (!omit) await expect(field('deviceSource')).toHaveValue('difference');
        await apply();
        await expect(page.locator('.plan-check')).toHaveCount(0);
        for (const file of ['case.json', 'workflow.json']) await save(page, dir, file, label);
        cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
        const run = join(dir, 'runs', 'foreground-1');
        await evidence.setInputFiles(join(run, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        const panel = page.locator('.research-project');
        await panel.locator('summary').click();
        const download = page.waitForEvent('download');
        await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
        const project = join(dir, 'both.json');
        await (await download).saveAs(project);
        await page.reload();
        await expect(page.locator('.workflow-task select')).toBeEnabled();
        await panel.locator('summary').click();
        await panel.locator('[name=project]').setInputFiles(project);
        await panel.locator('[name=original]').setInputFiles(original);
        await panel.locator('[type=submit]').click();
        await page
          .getByLabel(/从 foreground.json|View amounts from/)
          .setInputFiles(join(run, 'foreground.json'));
        const csv = page.waitForEvent('download');
        await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
        const file = join(dir, 'mapping.csv');
        await (await csv).saveAs(file);
        const rows = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
          header: true,
          skipEmptyLines: true,
        }).data;
        expect(rows).toHaveLength(7);
        const power = rows.filter((r) => r.exchange_key === 'activity:treatment-energy');
        expect(power).toHaveLength(1);
        expect(Number(power[0].target_amount)).toBeCloseTo(Number(target), 12);
        expect(power[0].source.includes(note)).toBe(omit);
        // This fixture represents a system matching exactly the seven declared exchanges.
        const links = {
          schema_version: 'piezolca.foreground-links/1',
          foreground_sha256: power[0].foreground_sha256,
          system_name: 'AI02',
          system_uuid: 'AI-system',
          model_reference: {
            amount: 1,
            unit: 'service',
            unit_uuid: 'unit',
            property_uuid: 'property',
          },
          exchanges: rows.map((r) => ({
            exchange_key: r.exchange_key,
            status: 'linked',
            selected_provider: 'synthetic',
            actual_providers: ['synthetic'],
            waste_output: r.direction === 'output',
            model_amount: Number(r.target_amount),
            model_unit: r.target_unit,
          })),
        };
        await page
          .getByLabel(/导入本地连接报告|Open the local connection report/)
          .setInputFiles({
            name: 'links.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(links)),
          });
        await expect(page.locator('main')).toContainText(
          zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
        );
        await expect(page.locator('main')).toContainText(
          zh ? '已连接到预期过程 · 7/7' : 'Connected to intended provider · 7/7',
        );
        await expect(page.locator('.device-warning').filter({ hasText: note })).toHaveCount(
          omit ? 2 : 0,
        );
      },
    );
  }
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AJ01–AJ06 · submeter continuity and per-run reading sources',
    async ({ page }, info) => {
      const dir = info.outputPath('AJ');
      await mkdir(dir, { recursive: true });
      const original = 'tests/fixtures/AJ.csv';
      const corrected = join(dir, 'AJ-corrected.csv');
      // Synthetic bench log. Correct only the copied/misaligned P-A records.
      const data = Papa.parse<Record<string, string>>(await readFile(original, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      Object.assign(data[2], { pump_Wh: '3', pump_start_kWh: '5.011', pump_end_kWh: '5.014' });
      Object.assign(data[3], { pump_start_kWh: '5.014', pump_end_kWh: '5.018' });
      await writeFile(corrected, Papa.unparse(data, { newline: '\n' }) + '\n');
      const form = page.locator('.table-workflow');
      const field = (key: string) => form.locator('[name=' + key + ']');
      const preview = form.locator('.run-preview');
      const pump = page.locator('.meter-coverage[data-device="pump_Wh"]');
      const notice = pump.locator('.meter-continuity');
      const label = zh ? '下载' : 'Download';
      async function open(file: string) {
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const upload = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(upload).toBeEnabled();
        await upload.setInputFiles(file);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        await field('limit-3').selectOption('below_loq');
        await field('source').fill('AJ series synthetic');
        await field('target').fill('120');
        await field('boundary').fill('Lab preparation and treatment');
        await field('evidence').selectOption('scenario');
        await field('deviceColumn').selectOption('stirrer_Wh');
        await field('deviceScope').first().selectOption('add');
        await field('deviceColumn').selectOption('pump_Wh');
        await field('deviceScope').last().selectOption('add');
        await expect(pump).toContainText('5/6');
        await expect(pump.locator('.meter-skipped')).toContainText('AJ01');
      }
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      await open(original);
      await expect(notice).toContainText(zh ? '重复读数区间 6 Wh' : 'Repeated interval 6 Wh');
      await expect(notice.getByText(zh ? '读数重叠 2 Wh' : 'Overlap 2 Wh')).toBeVisible();
      await expect(notice).not.toContainText(/P-B|AJ05/);
      await pump.screenshot({ path: join(dir, 'intervals.png') });
      await notice.getByRole('button', { name: /AJ03/ }).click();
      await expect(preview).toContainText('0.1266666667 kWh');
      await open(corrected);
      await expect(notice).toHaveCount(0);
      await field('deviceSource').selectOption('difference');
      await expect(form.locator('[type=submit]')).toBeDisabled();
      await field('deviceRun').selectOption('0');
      await field('runSource').selectOption('net');
      await expect(preview).toContainText('+5 Wh');
      await expect(preview).toContainText('0.033 kWh');
      await field('deviceRun').selectOption('4');
      await field('deviceSource').selectOption('net');
      await expect(preview).toContainText(zh ? '不可用' : 'Unavailable');
      await field('runSource').selectOption('difference');
      await expect(preview).toContainText('+6 Wh');
      await expect(preview).toContainText('0.033 kWh');
      await field('deviceSource').selectOption('difference');
      await field('deviceRun').selectOption('0');
      await expect(field('runSource')).toHaveValue('net');
      await field('deviceRun').selectOption('5');
      await expect(preview).toContainText('+0 Wh');
      await expect(preview).toContainText('0.028 kWh');
      await field('deviceRun').selectOption('2');
      await expect(field('runSource')).toHaveValue('');
      await expect(preview).toContainText('0.1166666667 kWh');
      await preview.screenshot({ path: join(dir, 'AJ03.png') });
      await page.setViewportSize({ width: 360, height: 800 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(360);
      await page.setViewportSize({ width: 1366, height: 880 });
      await apply();
      const sources = page.locator('.run-sources');
      await sources.locator('summary').click();
      await expect(sources).toContainText(zh ? 'AJ01 · 采用净用电' : 'AJ01 · Using net reading');
      await expect(sources).toContainText(zh ? 'AJ05 · 采用起止差值' : 'AJ05 · Using difference');
      await save(page, dir, 'campaigns.json', label);
      const path = join(dir, 'campaigns.json');
      const { campaigns } = JSON.parse(await readFile(path, 'utf8'));
      expect(campaigns).toHaveLength(6);
      for (const [i, wh] of [33, 35, 35, 34, 33, 28].entries()) {
        const activities = campaigns[i].record.cycles[0].activities;
        expect(activities).toHaveLength(1);
        const { quantity } = activities[0];
        expect(quantity).toMatchObject({ unit: 'kWh', value: wh / 1000 });
        expect(quantity.source).toMatch(
          i === 0 ? /采用净用电|Using net reading/ : /采用起止差值|Using difference/,
        );
        if (i === 5) expect(quantity.source).toContain('· 0 Wh');
      }
      const report = cli('experimental_quality.py', [path]);
      await writeFile(join(dir, 'quality.json'), report);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles(join(dir, 'quality.json'));
      const row = page.locator('[data-audit-row="2"]');
      await expect(row.locator('summary')).toContainText('36 mg');
      await row.locator('summary').click();
      await row.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(preview).toContainText('0.1166666667 kWh');
      await apply();
      await expect(page.locator('.plan-check')).toHaveCount(0);
      for (const file of ['case.json', 'workflow.json']) await save(page, dir, file, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const run = join(dir, 'runs', 'foreground-1');
      await evidence.setInputFiles(join(run, 'workflow-state.json'));
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      const panel = page.locator('.research-project');
      await panel.locator('summary').click();
      const download = page.waitForEvent('download');
      await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
      const project = join(dir, 'both.json');
      await (await download).saveAs(project);
      await page.reload();
      await expect(page.locator('.workflow-task select')).toBeEnabled();
      await panel.locator('summary').click();
      await panel.locator('[name=project]').setInputFiles(project);
      await panel.locator('[name=original]').setInputFiles(corrected);
      await panel.locator('[type=submit]').click();
      await page
        .getByLabel(/从 foreground.json|View amounts from/)
        .setInputFiles(join(run, 'foreground.json'));
      const csv = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const file = join(dir, 'mapping.csv');
      await (await csv).saveAs(file);
      const rows = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const power = rows.filter((r) => r.exchange_key === 'activity:treatment-energy');
      expect(power).toHaveLength(1);
      expect(Number(power[0].original_amount)).toBe(0.035);
      expect(Number(power[0].target_amount)).toBeCloseTo((120 / 36) * 0.035, 12);
      await page.locator('.workflow-task select').selectOption('quick');
      await expect(sources).toContainText('AJ01');
      await expect(sources).toContainText('AJ05');
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AK01–AK06 · shared meters and mixed primary readings',
    async ({ page }, info) => {
      const dir = info.outputPath('AK');
      await mkdir(dir, { recursive: true });
      const original = 'tests/fixtures/AK.csv';
      const data = Papa.parse<Record<string, string>>(await readFile(original, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const form = page.locator('.table-workflow');
      const field = (key: string) => form.locator('[name=' + key + ']');
      const preview = form.locator('.run-preview');
      const warning = form.locator('.cross-meter');
      async function open(file: string) {
        await page.goto((zh ? 'zh/' : '') + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(file);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        for (const name of ['stirrer_Wh', 'pump_Wh']) {
          await field('deviceColumn').selectOption(name);
          await field('deviceScope').last().selectOption('add');
        }
      }
      async function trial(name: string, meter: string, start: string, end: string, wh: string) {
        Object.assign(data[1], {
          pump_meter_id: meter,
          pump_start_kWh: start,
          pump_end_kWh: end,
          pump_Wh: wh,
        });
        const file = join(dir, name + '.csv');
        await writeFile(file, Papa.unparse(data, { newline: '\n' }) + '\n');
        await open(file);
      }
      await trial('repeat', 'K-11', '5.000', '5.008', '8');
      await expect(warning).toContainText(zh ? '重复读数区间 8 Wh' : 'Repeated interval 8 Wh');
      await expect(warning).toContainText(/K-11.*stirrer_Wh.*AK01.*pump_Wh.*AK02/s);
      await warning.getByRole('button', { name: /AK02/ }).click();
      await field('target').fill('120');
      await expect(preview).toContainText('0.188 kWh');
      await warning.screenshot({ path: join(dir, 'repeat.png') });
      await trial('overlap', 'K-11', '5.006', '5.011', '5');
      await expect(warning).toContainText(zh ? '读数重叠 2 Wh' : 'Overlap 2 Wh');
      await warning.screenshot({ path: join(dir, 'overlap.png') });
      await trial('different', 'K-99', '5.000', '5.008', '8');
      await expect(warning).toHaveCount(0);
      await open(original);
      await expect(warning).toHaveCount(0);
      await field('source').fill('AK synthetic');
      await field('boundary').fill('Lab preparation and treatment');
      await field('target').fill('120');
      await field('limit-3').selectOption('below_loq');
      await field('evidence').selectOption('scenario');
      const choose = field('mainRunSource');
      await field('deviceRun').selectOption('0');
      await choose.selectOption('meter');
      await expect(preview).toContainText('34 Wh → 0.034 kWh');
      await preview.screenshot({ path: join(dir, 'AK01.png') });
      await field('deviceRun').selectOption('4');
      await expect(preview).toContainText(zh ? '电表用量缺测' : 'Meter reading missing');
      const confirmation = form.getByRole('checkbox').last();
      await confirmation.check();
      await choose.selectOption('difference');
      await expect(confirmation).not.toBeChecked();
      await expect(preview).toContainText('8.169 kWh − 8.133 kWh = 0.036 kWh');
      await expect(preview).toContainText('0.045 kWh');
      await expect(preview).toContainText('36 Wh');
      await preview.screenshot({ path: join(dir, 'AK05.png') });
      await page.setViewportSize({ width: 360, height: 800 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(360);
      await page.setViewportSize({ width: 1440, height: 900 });
      await field('deviceRun').selectOption('1');
      await expect(preview).toContainText('0.168 kWh');
      await preview.screenshot({ path: join(dir, 'AK02.png') });
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      await apply();
      const label = zh ? '下载' : 'Download';
      await save(page, dir, 'campaigns.json', label);
      const file = join(dir, 'campaigns.json');
      const { campaigns } = JSON.parse(await readFile(file, 'utf8'));
      expect(campaigns).toHaveLength(6);
      for (const [i, wh] of [46, 42, 41, 39, 45, 37].entries()) {
        const activities = campaigns[i].record.cycles[0].activities;
        expect(activities).toHaveLength(1);
        expect(activities[0].quantity).toMatchObject({ unit: 'kWh', value: wh / 1000 });
      }
      expect(campaigns[0].record.cycles[0].activities[0].quantity.source).toContain('34 Wh');
      expect(campaigns[4].record.cycles[0].activities[0].quantity.source).toContain(
        '8.169 kWh − 8.133 kWh',
      );
      const report = cli('experimental_quality.py', [file]);
      expect(JSON.parse(report).issues).toHaveLength(15);
      expect(JSON.parse(report).campaigns[3].campaign.apparent_removal_interval_mg).toEqual([
        39.9, 40,
      ]);
      await writeFile(join(dir, 'audit.json'), report);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles(join(dir, 'audit.json'));
      const row = page.locator('[data-audit-row="1"]');
      await expect(row.locator('summary')).toContainText('30 mg');
      await row.locator('summary').click();
      await row.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(preview).toContainText('0.168 kWh');
      await apply();
      await expect(page.locator('.plan-check')).toHaveCount(0);
      for (const name of ['case.json', 'workflow.json']) await save(page, dir, name, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const run = join(dir, 'runs', 'foreground-1');
      await evidence.setInputFiles(join(run, 'workflow-state.json'));
      await page
        .getByLabel(/从 foreground.json|View amounts from/)
        .setInputFiles(join(run, 'foreground.json'));
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const csv = join(dir, 'mapping.csv');
      await (await download).saveAs(csv);
      const rows = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const power = rows.filter((row) => row.exchange_key === 'activity:treatment-energy');
      expect(power).toHaveLength(1);
      expect(power[0]).toMatchObject({
        original_amount: '0.042',
        target_amount: '0.168',
        target_unit: 'kWh',
      });
      const panel = page.locator('.research-project');
      await panel.locator('summary').click();
      const project = join(dir, 'both.json');
      const saving = page.waitForEvent('download');
      await panel.getByRole('button', { name: /Save project|保存项目/ }).click();
      await (await saving).saveAs(project);
      await page.goto((zh ? '' : 'zh/') + 'workflows/');
      await expect(page.locator('.workflow-task select')).toBeEnabled();
      await panel.locator('summary').click();
      await panel.locator('[name=project]').setInputFiles(project);
      await panel.locator('[name=original]').setInputFiles(original);
      await panel.locator('[type=submit]').click();
      await expect(page.locator('.workflow-task select')).toHaveValue('guided');
      await page.locator('.workflow-task select').selectOption('quick');
      const sources = page.locator('.main-sources');
      await expect(sources).toContainText(zh ? 'AK01 · Using net reading' : 'AK01 · 采用净用电');
      await expect(sources).toContainText(zh ? 'AK05 · Using difference' : 'AK05 · 采用起止差值');
      const fifth = page.locator('[data-audit-row="4"]');
      await fifth.locator('summary').click();
      await fifth.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(choose).toHaveValue('difference');
      await expect(preview).toContainText('0.045 kWh');
    },
  );
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') +
      ' AL01–AL06 · channel identity and meter conflict through verified figure export',
    async ({ page }, info) => {
      const dir = info.outputPath('AL');
      await mkdir(dir, { recursive: true });
      const original = 'tests/fixtures/AL.csv';
      const prefix = zh ? 'zh/' : '';
      const label = zh ? '下载' : 'Download';
      const form = page.locator('.table-workflow');
      const field = (name: string) => form.locator('[name=' + name + ']');
      const preview = form.locator('.run-preview');
      const conflict = zh ? '用电差异' : 'Electricity conflict';
      const values = '40 Wh ≠ 4 Wh → 40 Wh';
      const warning = page.locator('.meter-notes').first();
      const evidence = page.locator('#workflow-evidence');
      async function open(file: string) {
        await page.goto(prefix + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(file);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        for (const name of ['stirrer', 'pump']) {
          await field('deviceColumn').selectOption(name + '_Wh');
          await expect(field('deviceChannel').last()).toHaveValue(name + '_channel');
          await field('deviceScope').last().selectOption('add');
        }
      }
      const rows = Papa.parse<Record<string, string>>(await readFile(original, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      for (const channel of ['A', 'B']) {
        Object.assign(rows[1], {
          pump_channel: channel,
          pump_start_kWh: '8.800',
          pump_end_kWh: '8.809',
          pump_Wh: '9',
        });
        const file = join(dir, 'channel-' + channel + '.csv');
        await writeFile(file, Papa.unparse(rows));
        await open(file);
        const shared = form.locator('.cross-meter');
        if (channel === 'A') {
          await expect(shared).toContainText(/L-22.*A.*9 Wh.*AL01.*AL02/s);
          await shared.screenshot({ path: join(dir, 'repeat.png') });
        } else {
          await expect(shared).toHaveCount(0);
          await field('deviceChannel').last().selectOption('');
          await expect(shared).toContainText('9 Wh');
          await field('deviceChannel').last().selectOption('pump_channel');
          await expect(shared).toHaveCount(0);
        }
      }
      // One physical instrument, a single ID column and independent main/pump registers.
      for (const row of rows) row.meter_channel = 'C';
      Object.assign(rows[1], {
        meter_id: 'L-22',
        meter_start_kWh: '8.800',
        meter_end_kWh: '8.809',
        meter_Wh: '9',
      });
      const combined = join(dir, 'shared-id.csv');
      await writeFile(combined, Papa.unparse(rows));
      await open(combined);
      await expect(form.locator('#source-meter_channel')).toHaveValue('meter_channel');
      await field('deviceMeter').last().selectOption('meter_id');
      await field('deviceChannel').last().selectOption('pump_channel');
      await expect(form.locator('.cross-meter')).toHaveCount(0);
      await field('deviceChannel').last().selectOption('');
      await expect(form).toContainText(zh ? '共用主表编号列时' : 'Map both channel columns');
      await open(original);
      await field('limit-3').selectOption('below_loq');
      await field('source').fill('AL series synthetic');
      await field('boundary').fill('Lab preparation and treatment');
      await field('target').fill('120');
      await field('evidence').selectOption('scenario');
      await field('deviceRun').selectOption('4');
      await field('mainRunSource').selectOption('difference');
      await field('deviceRun').selectOption('1');
      await expect(preview).toContainText(/40 Wh.*4 Wh.*36 Wh/s);
      await expect(preview.locator('.meter-alternatives')).toContainText('0.405 kWh / 0.225 kWh');
      await page.setViewportSize({ width: 360, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      await apply();
      await expect(warning).toContainText(values);
      await save(page, dir, 'campaigns.json', label);
      const campaigns = join(dir, 'campaigns.json');
      const quick = JSON.parse(await readFile(campaigns, 'utf8')).campaigns;
      expect(
        quick.map(
          (c: { record: { cycles: { activities: { quantity: { value: number } }[] }[] } }) =>
            c.record.cycles[0].activities[0].quantity.value,
        ),
      ).toEqual([0.049, 0.081, 0.048, 0.042, 0.044, 0.035]);
      const report = cli('experimental_quality.py', [campaigns]);
      await writeFile(join(dir, 'quality.json'), report);
      await evidence.setInputFiles(join(dir, 'quality.json'));
      await expect(warning).toContainText(conflict);
      const run = page.locator('[data-audit-row="1"]');
      await run.locator('summary').click();
      await expect(run.locator('.meter-notes')).toContainText(values);
      await run.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(preview).toContainText('0.405 kWh');
      await field('runSource').last().selectOption('difference');
      await expect(preview).toContainText(
        /(?:目标处理用电量|Treatment electricity for target) · 0.225 kWh/,
      );
      await preview.screenshot({ path: join(dir, 'corrected.png') });
      await field('runSource').last().selectOption('net');
      await apply();
      await expect(warning).toContainText(values);
      for (const file of ['case.json', 'workflow.json']) await save(page, dir, file, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const fg = join(dir, 'runs/foreground-1');
      await evidence.setInputFiles(join(fg, 'workflow-state.json'));
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      const project = page.locator('.research-project');
      await project.locator('summary').click();
      const saveProject = page.waitForEvent('download');
      await project.getByRole('button', { name: /Save project|保存项目/ }).click();
      const projectFile = join(dir, 'both.json');
      await (await saveProject).saveAs(projectFile);
      await page.reload();
      await expect(page.locator('.workflow-task select')).toBeEnabled();
      await project.locator('summary').click();
      await project.locator('[name=project]').setInputFiles(projectFile);
      await project.locator('[name=original]').setInputFiles(original);
      await project.locator('[type=submit]').click();
      await expect(warning).toContainText(values);
      const foreground = join(fg, 'foreground.json');
      await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(foreground);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const file = join(dir, 'mapping.csv');
      await (await download).saveAs(file);
      const mapping = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const power = mapping.find((r) => r.exchange_key === 'activity:treatment-energy');
      expect(power?.target_amount).toBe('0.405');
      expect(power?.source).toContain(values);
      // Synthetic replay only. Bind the bilingual source bytes in memory after checking all seven amounts.
      const fixture = async (name: string) =>
        JSON.parse(await readFile('tests/fixtures/al/' + name + '.json', 'utf8'));
      const links = await fixture('system');
      expect(mapping).toHaveLength(7);
      for (const r of mapping) {
        const e = links.exchanges.find(
          (x: { exchange_key: string }) => x.exchange_key === r.exchange_key,
        );
        expect(e.model_amount).toBeCloseTo(Number(r.target_amount), 12);
        expect(e.model_unit).toBe(r.target_unit);
      }
      links.foreground_sha256 = createHash('sha256')
        .update(await readFile(foreground))
        .digest('hex');
      const json = (name: string, data: unknown) => ({
        name,
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      });
      const linkFile = json('system.json', links);
      const impact = await fixture('impact');
      impact.foreground_links_sha256 = createHash('sha256').update(linkFile.buffer).digest('hex');
      await page
        .getByLabel(/导入本地连接报告|Open the local connection report/)
        .setInputFiles(linkFile);
      await expect(page.locator('main')).toContainText(
        zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
      );
      await expect(page.locator('main')).toContainText(
        zh ? '已连接到预期过程 · 7/7' : 'Connected to intended provider · 7/7',
      );
      await expect(page.locator('.device-warning.meter-notes')).toContainText(values);
      await page.goto(prefix + 'data/contributions/');
      const workbook = page.locator('input[accept=".xlsx"]');
      await expect(workbook).toBeEnabled();
      await workbook.setInputFiles('tests/fixtures/al/AL02-openLCA.xlsx');
      const chart = page.locator('svg:has(metadata)');
      await expect(chart).toContainText('0.27225');
      await expect(chart).not.toContainText(conflict);
      const panel = page.locator('.plot-evidence');
      await panel.locator('summary').click();
      const inputs = panel.locator('input');
      await inputs.nth(0).setInputFiles(foreground);
      await inputs.nth(1).setInputFiles(linkFile);
      await inputs.nth(2).setInputFiles(json('impact.json', impact));
      await expect(panel).toHaveAttribute('data-state', 'matched');
      await expect(chart).toContainText(conflict);
      const attached = page.locator('.plot-audit');
      await attached.locator('summary').click();
      await attached.locator('[name=project]').setInputFiles(projectFile);
      await attached.locator('[name=original]').setInputFiles(original);
      await attached.locator('[type=submit]').click();
      await expect(chart).toContainText('50 mg');
      await expect(chart).toContainText('7/7');
      await checkMeterExports(page,dir,label,'AL02',[values,conflict]);
      await panel.locator('button[type=reset]').click();
      await expect(chart).not.toContainText(conflict);
    },
  );
}


for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') +
      ' AM01–AM06 · separate batch electricity, check final readings and scale the selected source',
    async ({ page }, info) => {
      const dir = info.outputPath('AM');
      await mkdir(dir, { recursive: true });
      const prefix = zh ? 'zh/' : '';
      const original = 'tests/fixtures/AM.csv';
      const label = zh ? '下载' : 'Download';
      const table = Papa.parse<Record<string, string>>(await readFile(original, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const form = page.locator('.table-workflow');
      const select = (key: string) => form.locator('#source-' + key);
      const field = (name: string) => form.locator('[name=' + name + ']');
      const preview = form.locator('.run-preview');
      const batch = form.locator('.preparation-meter');
      const apply = form.locator('[type=submit]');
      const report = page.locator('#workflow-evidence');
      async function open(file: string, rename = false) {
        await page.goto(prefix + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(file);
        if (rename) await page.locator('input[value="prep_wh"]').fill('oven_net');
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        await expect(field('deviceColumn').locator('option[value^=prep_]')).toHaveCount(0);
      }
      async function confirm() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await apply.click();
        await expect(form).toHaveCount(0);
      }
      await open(original);
      await expect(batch).toContainText('OVEN-12');
      await expect(batch.getByRole('alert')).toHaveCount(0);
      await select('prep_kWh').selectOption('');
      await select('prep_start_kWh').selectOption('');
      await expect(batch).toContainText(zh ? '只有终值' : 'final reading alone');
      await expect(apply).toBeDisabled();
      await select('prep_kWh').selectOption('prep_end_kWh');
      await form.locator('#unit-prep_kWh').selectOption('kWh');
      await expect(form.locator('#prep-warning')).toContainText(
        zh ? '累计读数' : 'cumulative reading',
      );
      await expect(apply).toBeDisabled();
      await expect(field('deviceColumn').locator('option[value^=prep_]')).toHaveCount(0);

      table[1].prep_end_kWh = '3.050';
      const file = join(dir, 'oven.csv');
      await writeFile(file, Papa.unparse(table).replace('prep_Wh', 'prep_wh'));
      await open(file, true);
      await expect(select('prep_kWh')).toHaveValue('oven_net');
      await expect(form.locator('#unit-prep_kWh')).toHaveValue('Wh');
      await expect(field('deviceColumn').locator('option[value="oven_net"]')).toHaveCount(0);
      const warning = batch.getByRole('alert');
      await expect(warning).toContainText(/AM02.*OVEN-12.*B02.*500 Wh ≠ 50 Wh/);
      await expect(warning.locator('li')).toHaveCount(1);
      for (const name of ['stirrer', 'pump']) {
        await field('deviceColumn').selectOption(name + '_Wh');
        await field('deviceScope').last().selectOption('add');
      }
      await field('limit-3').selectOption('below_loq');
      await field('source').fill('AM synthetic lab');
      await field('boundary').fill('Lab preparation and treatment');
      await field('target').fill('160');
      await field('evidence').selectOption('scenario');
      await field('deviceRun').selectOption('4');
      await field('mainRunSource').selectOption('difference');
      await field('deviceRun').selectOption('1');
      await expect(preview).toContainText('0.236 kWh');
      await expect(preview.locator('.prep-target')).toContainText(/500 Wh.*0.08.*0.04 kWh/);
      await field('prepSource').selectOption('difference');
      await select('prep_batch_id').selectOption('');
      await expect(field('prepSource')).toHaveValue('difference');
      await select('prep_batch_id').selectOption('prep_batch_id');
      await expect(field('prepSource')).toHaveValue('difference');
      await expect(warning).toContainText('500 Wh ≠ 50 Wh → 50 Wh');
      await expect(preview.locator('.prep-target')).toContainText(/50 Wh.*0.08.*0.004 kWh/);
      await expect(preview).toContainText('0.236 kWh');
      await page.setViewportSize({ width: 360, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await confirm();
      await save(page, dir, 'campaigns.json', label);
      const campaigns = join(dir, 'campaigns.json');
      const quick = JSON.parse(await readFile(campaigns, 'utf8')).campaigns;
      expect(
        quick.map(
          (c: { record: { cycles: { activities: { quantity: { value: number } }[] }[] } }) =>
            c.record.cycles[0].activities[0].quantity.value,
        ),
      ).toEqual([0.053, 0.059, 0.056, 0.054, 0.057, 0.053]);
      expect(quick[1].record.preparation_activities[1].quantity).toMatchObject({
        value: 0.05,
        unit: 'kWh',
      });
      const result = cli('experimental_quality.py', [campaigns]);
      expect(JSON.parse(result).issues).toHaveLength(15);
      expect(
        JSON.parse(result).campaigns.map(
          (c: { campaign: { apparent_removal_interval_mg: number[] } }) =>
            c.campaign.apparent_removal_interval_mg.map((n) => Number(n.toFixed(4))),
        ),
      ).toEqual([
        [30, 30],
        [40, 40],
        [41, 41],
        [31.88, 32],
        [31, 31],
        [36, 36],
      ]);
      await writeFile(join(dir, 'quality.json'), result);
      await report.setInputFiles(join(dir, 'quality.json'));
      const audit = page.locator('[data-audit-row="1"]');
      await audit.locator('summary').click();
      await expect(audit.locator('.meter-notes')).toContainText('500 Wh ≠ 50 Wh → 50 Wh');
      await audit.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(field('prepSource')).toHaveValue('difference');
      await expect(field('uses')).toHaveValue('2');
      await expect(preview.locator('.prep-target')).toContainText('0.004 kWh');
      await expect(preview).toContainText('0.236 kWh');
      await confirm();
      for (const name of ['case.json', 'workflow.json']) await save(page, dir, name, label);
      cli('workflow_state.py', ['resume', join(dir, 'workflow.json'), 'foreground']);
      const fg = join(dir, 'runs/foreground-1');
      await report.setInputFiles(join(fg, 'workflow-state.json'));
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      await page
        .getByLabel(/从 foreground.json|View amounts from/)
        .setInputFiles(join(fg, 'foreground.json'));
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const csv = join(dir, 'mapping.csv');
      await (await download).saveAs(csv);
      const mapping = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      const power = mapping.filter((r) => r.exchange_key.endsWith('-energy'));
      expect(mapping).toHaveLength(7);
      expect(power).toHaveLength(2);
      expect(power[0]).toMatchObject({
        exchange_key: 'activity:prep-energy',
        original_basis: 'per_batch',
        original_amount: '0.05',
        original_unit: 'kWh',
        scale_factor: '0.08',
        target_amount: '0.004',
        target_unit: 'kWh',
      });
      expect(power[0].source).toContain('500 Wh ≠ 50 Wh → 50 Wh');
      expect(power[1]).toMatchObject({
        exchange_key: 'activity:treatment-energy',
        original_basis: 'per_run',
        original_amount: '0.059',
        scale_factor: '4',
        target_amount: '0.236',
        target_unit: 'kWh',
      });
      expect(power[1].source).not.toContain('prep_');

      const comparison = page.locator('.plan-check');
      const edit = page.getByRole('button', {
        name: zh ? '用此表准备另一份输入' : 'Prepare another input from this table',
      });
      await expect(comparison).toHaveCount(0);
      await edit.click();
      await field('uses').fill('4');
      await confirm();
      await expect(comparison).toContainText('0.004 kWh');
      await expect(comparison).toContainText('0.002 kWh');
      await expect(comparison).toContainText(zh ? '有效使用次数 4' : 'Effective uses 4');
      await edit.click();
      await field('uses').fill('2');
      await confirm();
      await expect(comparison).toHaveCount(0);
    },
  );
}

async function checkMeterExports(
  page: Page,
  dir: string,
  label: string,
  stem: string,
  warnings: string[],
) {
  for (const format of ['SVG', 'PNG']) {
    const event = page.waitForEvent('download');
    await page.getByRole('button', { name: label + ' ' + format, exact: true }).click();
    await (await event).saveAs(join(dir, stem + '.' + format.toLowerCase()));
  }
  const svg = await readFile(join(dir, stem + '.svg'), 'utf8');
  const png = await readFile(join(dir, stem + '.png'));
  const result = await page.evaluate(
    async ({ svg, png }) => {
      const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const lines = Array.from(xml.querySelectorAll('text'), (t) => t.textContent ?? '');
      const header = lines.join('');
      // Compare the exported PNG header with a fresh raster of the downloaded SVG.
      const images = await Promise.all(
        [
          'data:image/png;base64,' + png,
          'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg),
        ].map(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          return image;
        }),
      );
      const canvas = document.createElement('canvas');
      canvas.width = images[0].width;
      canvas.height = Math.min(480, images[0].height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('Missing 2D canvas');
      const strips = images.map((image) => {
        ctx.drawImage(image, 0, 0, images[0].width, images[0].height);
        return canvas.toDataURL();
      });
      return { header, lines, match: strips[0] === strips[1] };
    },
    { svg, png: png.toString('base64') },
  );
  for (const text of warnings) expect(result.header).toContain(text);
  if (stem === 'AP02') {
    for (const value of warnings)
      expect(result.lines).toContainEqual(expect.stringContaining(value));
  }
  if (stem === 'AO02') expect(result.lines).toContainEqual(expect.stringContaining('41.2–41.7 kWh'));
  if (stem === 'AN02') expect(result.lines).toContainEqual(expect.stringContaining('11.6–11.9 kWh'));
  expect(result.match).toBe(true);
}

for (const zh of [true, false]) {
  test(
    (zh ? 'zh' : 'en') + ' AN01–AN06 · per-batch devices and persistent B701 warning',
    async ({ page }, info) => {
      const dir = info.outputPath('AN');
      await mkdir(dir, { recursive: true });
      const prefix = zh ? 'zh/' : '';
      const label = zh ? '下载' : 'Download';
      const form = page.locator('.table-workflow');
      const field = (name: string) => form.locator('[name=' + name + ']');
      const preview = form.locator('.run-preview');
      const alert = form.locator('.preparation-meter [role=alert]');
      const warning = zh ? '同批制备用电冲突' : 'Preparation batch conflict';
      const values = 'AN01, AN03 = 600 Wh ≠ AN02 = 900 Wh';
      const file = 'tests/fixtures/AN.csv';
      const conflictFile = join(dir, 'AN-both.csv');
      // The synthetic model is bound to the uploaded CSV bytes, including its BOM
      // and CRLF line endings. Recreate that upload without changing any hashes.
      const lines = (await readFile(file, 'utf8')).split(/\r?\n/);
      lines[2] = lines[2]
        .replace(',12,18,600,', ',12,18,900,')
        .replace('11.600,B701', '11.900,B701');
      await writeFile(conflictFile, lines.join('\r\n'));
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      for (const conflict of [false, true]) {
        const folder = join(dir, conflict ? 'conflict' : 'normal');
        await mkdir(folder);
        await page.goto(prefix + 'data/');
        const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
        await expect(input).toBeEnabled();
        await input.setInputFiles(conflict ? conflictFile : file);
        await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
        await page.getByRole('button', { name: /Quick Audit/ }).click();
        await field('energyMode').selectOption('meter');
        await expect(field('deviceColumn').locator('option[value="prep_calciner_Wh"]')).toHaveCount(
          0,
        );
        for (const name of ['stirrer_Wh', 'pump_Wh']) {
          await field('deviceColumn').selectOption(name);
          await field('deviceScope').last().selectOption('add');
        }
        await expect(form.locator('.batch-devices .device-warning')).toContainText('prep_calciner');
        await expect(form.locator('.device-coverage .device-warning')).toHaveCount(0);
        await field('prepDeviceColumn').selectOption('prep_calciner_Wh');
        await field('prepDeviceScope').selectOption('add');
        await field('source').fill('AN synthetic oven log');
        await field('boundary').fill('Lab preparation and treatment');
        await field('target').fill('200');
        await field('evidence').selectOption('scenario');
        await field('deviceRun').selectOption('1');
        if (conflict) {
          await expect(alert).toContainText(warning);
          await expect(alert).toContainText(/B701.*OVEN-19.*600 Wh.*900 Wh/);
          // The same-batch check excludes AN04. Its batch B702 separately
          // overlaps the extended AN02 oven reading by 300 Wh.
          await expect(alert.locator('li').filter({ hasText: warning })).not.toContainText('AN04');
          await expect(alert).toContainText('OVEN-19 / B701 / B702 / 300 Wh');
          await page.setViewportSize({ width: 360, height: 800 });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(360);
          await page.setViewportSize({ width: 1440, height: 900 });
        } else {
          await expect(alert).toHaveCount(0);
          await expect(form.locator('.batch-total')).toContainText('1000 Wh');
          await field('prepDeviceScope').selectOption('included');
          await expect(form.locator('.batch-total')).toContainText('600 Wh');
          await field('prepDeviceScope').selectOption('add');
        }
        async function amounts() {
          await expect(preview).toContainText('0.240 kWh');
          await expect(preview.locator('.prep-target')).toContainText(
            conflict ? '0.130 kWh' : '0.100 kWh',
          );
          await expect(preview.locator('.target-total')).toContainText(
            conflict ? '0.370 kWh' : '0.340 kWh',
          );
        }
        await amounts();
        await apply();
        await save(page, folder, 'campaigns.json', label);
        const campaigns = join(folder, 'campaigns.json');
        const quick = JSON.parse(await readFile(campaigns, 'utf8')).campaigns[1].record;
        const electricity = quick.preparation_activities[1].quantity;
        expect(electricity).toMatchObject({ value: conflict ? 1.3 : 1, unit: 'kWh' });
        expect(electricity.source).toMatch(/prep_calciner_Wh.*400 Wh/);
        expect(quick.cycles[0].activities[0].quantity.value).toBe(0.06);
        const report = cli('experimental_quality.py', [campaigns]);
        expect(
          JSON.parse(report).campaigns.map(
            (r: { campaign: { apparent_removal_mg: number } }) => r.campaign.apparent_removal_mg,
          ),
        ).toEqual([45, 50, 55, 40, 47.5, 52.5]);
        const evidence = page.locator('#workflow-evidence');
        await writeFile(join(folder, 'quality.json'), report);
        await evidence.setInputFiles(join(folder, 'quality.json'));
        const audit = page.locator('[data-audit-row="1"]');
        await audit.locator('summary').click();
        if (conflict) await expect(audit.locator('.meter-notes')).toContainText(values);
        await audit.getByRole('button', { name: /Guided LCA/ }).click();
        await amounts();
        if (conflict) await expect(alert).toContainText(values);
        await apply();
        for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
        cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
        const fg = join(folder, 'runs/foreground-1');
        await evidence.setInputFiles(join(fg, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        const foreground = join(fg, 'foreground.json');
        await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(foreground);
        const csv = join(folder, 'mapping.csv');
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
        await (await download).saveAs(csv);
        const mapping = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
          header: true,
          skipEmptyLines: true,
        }).data;
        expect(mapping).toHaveLength(7);
        const energy = mapping.filter((r) => r.exchange_key.endsWith('-energy'));
        expect(energy).toHaveLength(2);
        expect(energy[0]).toMatchObject({
          exchange_key: 'activity:prep-energy',
          original_basis: 'per_batch',
          target_unit: 'kWh',
        });
        expect(energy[1]).toMatchObject({
          exchange_key: 'activity:treatment-energy',
          original_basis: 'per_run',
          target_amount: '0.24',
        });
        expect(Number(energy[0].target_amount)).toBeCloseTo(conflict ? 0.13 : 0.1, 12);
        expect(energy[1].source).not.toContain('prep_calciner');
        if (!conflict) {
          expect(energy[0].source).not.toContain(warning);
          continue;
        }
        expect(energy[0].source).toContain(values);
        // Native openLCA output for the exact two localized foregrounds. No digest rewriting.
        const files = 'tests/fixtures/an/with-overlap/' + (zh ? 'zh' : 'en');
        const links = join(files, 'system.json');
        expect(JSON.parse(await readFile(links, 'utf8')).foreground_sha256).toBe(
          createHash('sha256')
            .update(await readFile(foreground))
            .digest('hex'),
        );
        await page
          .getByLabel(/导入本地连接报告|Open the local connection report/)
          .setInputFiles(links);
        await expect(page.locator('main')).toContainText(
          zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
        );
        await expect(page.locator('.device-warning.meter-notes')).toContainText(values);
        await page.goto(prefix + 'data/contributions/');
        const workbook = page.locator('input[accept=".xlsx"]');
        await expect(workbook).toBeEnabled();
        await workbook.setInputFiles('tests/fixtures/an/AN02-openLCA.xlsx');
        const chart = page.locator('svg:has(metadata)');
        await expect(chart).toContainText('0.2604');
        await expect(chart).not.toContainText(warning);
        const panel = page.locator('.plot-evidence');
        await panel.locator('summary').click();
        const inputs = panel.locator('input');
        for (const [i, f] of [foreground, links, join(files, 'impact.json')].entries())
          await inputs.nth(i).setInputFiles(f);
        await expect(panel).toHaveAttribute('data-state', 'matched');
        await expect(chart).toContainText('7/7');
        await checkMeterExports(page, folder, label, 'AN02', [
          warning,
          'B701',
          values,
          'B702 / 300 Wh',
        ]);
      }
    },
  );
}

for (const zh of [true, false]) {
  const lang = zh ? 'zh' : 'en';
  const prefix = zh ? 'zh/' : '';
  const label = zh ? '下载' : 'Download';
  const warning = zh ? '同批干产量冲突' : 'Batch dry yield conflict';
  const values = 'AO01, AO03 = 8 g ≠ AO02 = 4 g';
  const repeated = zh ? '制备电表跨批重复计量' : 'Repeated preparation interval across batches';
  const overlap = zh ? '制备电表跨批读数重叠' : 'Overlapping preparation readings across batches';
  const pair = 'DRY-8 / B801 / B802 / ';

  async function openAO(page: Page, variant: 'normal' | 'different' | 'overlap' | 'review') {
    const lines = (await readFile('tests/fixtures/AO.csv', 'utf8')).split(/\r?\n/);
    if (variant === 'review') lines[2] = lines[2].replace(',400,8,12,', ',400,4,12,');
    const replacement = {
      normal: 'DRY-8,41.700,42.200',
      different: 'DRY-9,41.200,41.700',
      overlap: 'DRY-8,41.500,42.000',
      review: 'DRY-8,41.200,41.700',
    }[variant];
    const csv = lines.join('\r\n').replaceAll('DRY-8,41.700,42.200', replacement);
    return openBatch(page, 'AO-' + variant + '.csv', csv);
  }

  async function openBatch(page: Page, name: string, csv: string) {
    await page.goto(prefix + 'data/');
    const input = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    await expect(input).toBeEnabled();
    await input.setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    await page.getByRole('button', { name: /Quick Audit/ }).click();
    const form = page.locator('.table-workflow');
    await expect(form.locator('.preparation-meter')).toBeVisible();
    return { form, alerts: form.locator('.preparation-meter .meter-conflict') };
  }

  test(lang + ' AX01 · accept exactly 5 Wh of included devices and reject excess', async ({ page }) => {
    const text = (await readFile('tests/fixtures/AX.csv', 'utf8')).replace(',30,45,3,', ',30,10,3,');
    for (const excess of [true, false]) {
      const csv = excess ? text.replace('ST-802,2,', 'ST-802,2.001,') : text;
      const { form } = await openBatch(page, 'AX.csv', csv);
      for (const column of ['stirrer_Wh', 'pump_Wh']) {
        await form.locator('[name=deviceColumn]').selectOption(column);
        await form.locator('[name=deviceScope]').last().selectOption('included');
      }
      const alert = form.getByRole('alert').filter({ hasText: /AX01.*(exceed|超过主表)/ });
      if (excess) await expect(alert).toBeVisible();
      else {
        await expect(alert).toHaveCount(0);
        await form.locator('[name=target]').fill('96');
        await expect(form.locator('.run-preview')).toContainText('0.02 kWh');
        await expect(form.locator('.run-preview .target-total')).toContainText('0.1928 kWh');
      }
    }
  });

  test(lang + ' BA01–BA06 · detect net time and locate an impossible pause', async ({ page }) => {
    const csv = await readFile('tests/fixtures/BA.csv', 'utf8');
    const { form } = await openBatch(page, 'BA.csv', csv);
    const field = (name: string) => form.locator('[name=' + name + ']');
    await field('energyMode').selectOption('average');
    const review = form.locator('.row-review');
    const bad = review.getByRole('button', { name: /BA03/ });
    await expect(bad).toContainText(
      zh ? '暂停 40 min 超过总时长 32 min' : 'Pause 40 min exceeds elapsed time 32 min',
    );
    await expect(form.locator('[type=submit]')).toBeDisabled();
    await bad.click();
    await expect(field('deviceRun')).toHaveValue('2');
    await expect(form.locator('.run-preview')).toContainText('40 min');
    await expect(form.locator('.unused-columns')).not.toContainText(/time_basis|elapsed_min/);
    await field('deviceRun').selectOption('1');
    await expect(field('runDurationBasis')).toHaveValue('net');
    await field('runDurationBasis').selectOption('elapsed');
    await expect(review).toContainText(/BA02.*40 min.*30 min/);
    await field('runDurationBasis').selectOption('net');
    await expect(review).not.toContainText('BA02');
  });

  test(
    lang + ' BA02 and BA05 · keep manual duration choices across unit changes',
    async ({ page }) => {
      const csv = (await readFile('tests/fixtures/BA.csv', 'utf8'))
        .replace(',32,40,6,', ',32,8,6,')
        .replaceAll(',net,', ',,');
      const { form } = await openBatch(page, 'BA.csv', csv);
      const field = (name: string) => form.locator('[name=' + name + ']');
      await field('energyMode').selectOption('average');
      for (const column of ['stirrer_Wh', 'pump_Wh']) {
        await field('deviceColumn').selectOption(column);
        await field('deviceScope').last().selectOption('add');
      }
      await field('target').fill('96');
      for (const i of ['4', '1']) {
        await field('deviceRun').selectOption(i);
        await field('runDurationBasis').selectOption('net');
      }
      const total = form.locator('.run-preview .target-total');
      await expect(total).toContainText('0.216 kWh');
      await form.locator('#unit-standby_W').selectOption('kW');
      await form.locator('#unit-standby_W').selectOption('W');
      await expect(field('runDurationBasis')).toHaveValue('net');
      await expect(total).toContainText('0.216 kWh');
      await field('deviceRun').selectOption('4');
      await expect(field('runDurationBasis')).toHaveValue('net');
      await expect(total).toContainText('0.1458 kWh');
    },
  );

  test(lang + ' AZ01–AZ06 · mixed power bases and confirmed net duration', async ({ page }) => {
    const csv = await readFile('tests/fixtures/AZ.csv', 'utf8');
    const { form } = await openBatch(page, 'AZ.csv', csv.replace(',60,42,4,', ',60,32,4,'));
    const field = (name: string) => form.locator('[name=' + name + ']');
    await field('energyMode').selectOption('average');
    for (const column of ['stirrer_Wh', 'pump_Wh']) {
      await field('deviceColumn').selectOption(column);
      await field('deviceScope').last().selectOption('add');
    }
    await field('target').fill('96');
    const preview = form.locator('.run-preview');
    const total = preview.locator('.target-total');
    await form.locator('.reuse-review').getByRole('button', { name: /AZ02/ }).click();
    await expect(preview).toBeFocused();
    await expect(preview).toContainText(zh ? '已扣除暂停' : 'already excludes pauses');
    await expect(total).toContainText('0.186 kWh');
    await field('runDurationBasis').selectOption('net');
    await expect(preview).toContainText('32 + 10 = 42 min');
    await expect(form.locator('.reuse-review')).toHaveCount(0);
    await expect(total).toContainText('0.216 kWh');
    await field('deviceRun').selectOption('2');
    await expect(field('runDurationBasis')).toHaveValue('elapsed');
    await expect(total).toContainText('0.205 kWh');
    await field('runPowerBasis').selectOption('standby');
    await expect(preview).toContainText(zh ? '与原表记录' : 'original record');
    await expect(total).toContainText('0.1825 kWh');
    await field('runPowerBasis').selectOption('average');
    await expect(total).toContainText('0.205 kWh');
    await field('deviceRun').selectOption('1');
    await expect(field('runDurationBasis')).toHaveValue('net');
    await expect(total).toContainText('0.216 kWh');
  });

  test(
    lang + ' AY01–AY06 · actual treatment window, pause and downstream reuse',
    async ({ page }) => {
      const csv = await readFile('tests/fixtures/AY.csv', 'utf8');
      const { form } = await openBatch(page, 'AY.csv', csv);
      const early = zh ? '提前 10 分钟' : '10 minutes early';
      const warning = form.locator('.reuse-review li');
      await expect(warning).toHaveCount(1);
      await expect(warning).toContainText(early);
      await warning.getByRole('button', { name: /AY02/ }).click();
      const preview = form.locator('.run-preview');
      await expect(preview).toBeFocused();
      await expect(preview).toContainText(early);
      await form.locator('[name=energyMode]').selectOption('average');
      for (const column of ['stirrer_Wh', 'pump_Wh']) {
        await form.locator('[name=deviceColumn]').selectOption(column);
        await form.locator('[name=deviceScope]').last().selectOption('add');
      }
      await form.locator('[name=target]').fill('96');
      await form.locator('[name=deviceRun]').selectOption('3');
      await expect(preview).toContainText(early);
      await expect(preview.locator('.target-total')).toContainText('0.248 kWh');
      await expect(preview.locator('.power-gap')).toContainText('8 Wh');
      await expect(preview.locator('.power-gap')).toContainText('0.032 kWh');
      await form.locator('[name=pauseBasis]').selectOption('off');
      await expect(preview).toContainText('48 − 12 = 36 min');
      await expect(preview.locator('.power-gap')).toHaveCount(0);
      await expect(preview.locator('.target-total')).toContainText('0.216 kWh');
      const later = csv.replace('T09:10:00', 'T09:20:00');
      const changed = await openBatch(page, 'later.csv', later);
      const next = changed.form.locator('.reuse-review li');
      await expect(next).toHaveCount(1);
      await expect(next).toContainText('AY04');
      await expect(next).toContainText(zh ? '提前 5 分钟' : '5 minutes early');
      const fixed = await openBatch(page, 'fixed.csv', later.replace('T09:15:00', 'T09:23:00'));
      await expect(fixed.form.locator('.reuse-review')).toHaveCount(0);
    },
  );

  test(lang + ' AX01–AX06 · mixed electricity and the treatment time window', async ({ page }) => {
    const text = await readFile('tests/fixtures/AX.csv', 'utf8');
    const { form } = await openBatch(page, 'AX.csv', text);
    const gap = zh ? '缺口 35 分钟' : '35 min short';
    const warning = form.locator('.reuse-review li');
    await expect(warning).toHaveCount(1);
    await expect(warning).toContainText(gap);
    await warning.getByRole('button', { name: /AX02/ }).click();
    const preview = form.locator('.run-preview');
    await expect(preview).toBeFocused();
    await expect(preview).toContainText(gap);
    await expect(form.locator('[name=energyMode]')).toHaveValue('average');
    for (const column of ['stirrer_Wh', 'pump_Wh']) {
      await form.locator('[name=deviceColumn]').selectOption(column);
      await form.locator('[name=deviceScope]').last().selectOption('add');
    }
    await form.locator('[name=target]').fill('96');
    await warning.getByRole('button', { name: /AX04/ }).click();
    await expect(preview).toContainText(gap);
    await expect(preview).toContainText('0.120 kWh');
    await expect(preview.locator('.target-total')).toContainText('0.216 kWh');
    await form.locator('[name=deviceScope]').last().selectOption('included');
    await expect(preview.locator('.target-total')).toContainText('0.204 kWh');
    const later = text.replace('T09:25+08:00', 'T10:10+08:00');
    const changed = await openBatch(page, 'later.csv', later);
    const next = changed.form.locator('.reuse-review li');
    await expect(next).toHaveCount(1);
    await expect(next).toContainText('AX04');
    await expect(next).toContainText(zh ? '提前 30 分钟' : '30 minutes early');
    const fixed = await openBatch(
      page,
      'fixed.csv',
      later.replace('T09:40+08:00', 'T10:20+08:00').replace('T10:55+08:00', 'T11:35+08:00'),
    );
    await expect(fixed.form.locator('.reuse-review')).toHaveCount(0);
  });

  test(lang + ' AW01–AW06 · distinguish early recovery from missing offsets', async ({ page }) => {
    const csv = await readFile('tests/fixtures/AW.csv', 'utf8');
    const { form } = await openBatch(page, 'AW.csv', csv);
    const review = form.locator('.reuse-review');
    const findings = review.locator('li');
    const charge = form.locator('.charge-summary');
    const early = zh ? '提前 40 分钟' : '40 minutes early';
    const missing = zh ? '缺少时区' : 'missing time zone';
    await expect(findings).toHaveCount(2);
    await expect(review).toContainText(zh ? '时间待核 · 1' : 'Time pending · 1');
    const order = findings.filter({ hasText: early });
    await order.getByRole('button', { name: /AW02/ }).click();
    await expect(form.locator('.run-preview')).toBeFocused();
    await expect(charge).toContainText(
      zh ? '回收完成早于投加' : 'Recovery completed before dosing',
    );
    await expect(charge).toContainText('10:20+08:00');
    await expect(charge).toContainText('09:40+08:00');
    await order.getByRole('button', { name: /AW04/ }).click();
    await expect(charge).toContainText(early);
    await page.setViewportSize({ width: 360, height: 800 });
    await findings.filter({ hasText: missing }).getByRole('button', { name: /AW06/ }).click();
    await expect(form.locator('.run-preview')).toBeFocused();
    await expect(charge).toContainText(missing);
    await expect(charge).not.toContainText(zh ? '提前' : 'early');
    await expect(review).not.toContainText('AW03');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    const zoned = csv
      .replace('T09:40+08:00', 'T10:55+08:00')
      .replace('T10:05+08:00', 'T11:05+08:00')
      .replace('T08:40,', 'T08:40+08:00,');
    const corrected = await openBatch(page, 'AW-zone.csv', zoned);
    const remaining = corrected.form.locator('.reuse-review li');
    await expect(remaining).toHaveCount(1);
    await expect(remaining).toContainText('AW05');
    await expect(remaining).toContainText('AW06');
    await expect(remaining).toContainText(zh ? '提前 30 分钟' : '30 minutes early');
    const clean = await openBatch(page, 'AW-fixed.csv', zoned.replace('T08:40+08:00', 'T01:40Z'));
    await expect(clean.form.locator('.reuse-review')).toHaveCount(0);
  });

  test(
    lang + ' AV01–AV06 · reconcile disposition and offset-aware reuse times',
    async ({ page }) => {
      const csv = await readFile('tests/fixtures/AV.csv', 'utf8');
      const { form } = await openBatch(page, 'AV.csv', csv);
      const findings = form.locator('.reuse-review li');
      const charge = form.locator('.charge-summary');
      const early = zh ? '提前 35 分钟' : '35 minutes early';
      const left = '335 mg − 255 mg = 80 mg';
      await expect(findings).toHaveCount(2);
      const order = findings.filter({ hasText: early });
      await order.getByRole('button', { name: /AV02/ }).click();
      await expect(charge).toContainText('AV01 (2026-12-18T14:35:00+08:00) → AV02');
      await order.getByRole('button', { name: /AV04/ }).click();
      await expect(charge).toContainText(early);
      await expect(charge).toContainText(left);
      await expect(charge.locator('dd')).toHaveText(['250 mg', '420 mg', '60 mg']);
      await expect(findings.filter({ hasText: 'AV06' })).toHaveCount(0);
      const correct = csv.replace('14:00:00+08:00', '08:00:00Z');
      for (const record of [
        correct.replace(',255,0', ',335,0'),
        correct.replace('0.335,disposed', '0.335,retained'),
      ]) {
        const clean = await openBatch(page, 'AV-clear.csv', record);
        await expect(clean.form.locator('.reuse-review')).toHaveCount(0);
        await clean.form.locator('[name=deviceRun]').selectOption('5');
        const summary = clean.form.locator('.charge-summary');
        await expect(summary).toContainText('AV06');
        await expect(summary).not.toContainText(zh ? '不足以判断' : 'cannot establish');
      }
    },
  );

  test(
    lang + ' AU01–AU06 · check sparse dates and split recovery through AU04',
    async ({ page }) => {
      const csv = await readFile('tests/fixtures/AU.csv', 'utf8');
      const { form } = await openBatch(page, 'AU.csv', csv);
      const check = form.locator('.reuse-review');
      const charge = form.locator('.charge-summary');
      const over = '350 mg > 300 mg / Δ 50 mg';
      await expect(form.locator('#source-disposed_from_recovery_mg')).toHaveValue(
        'disposed_from_recovery_mg',
      );
      await expect(check.locator('li')).toHaveCount(5);
      await expect(check).toContainText(zh ? '时间待核 · 2' : 'Time pending · 2');
      await check.getByRole('button', { name: /AU06/ }).click();
      await expect(charge).toContainText(zh ? '提前 300 分钟' : '300 minutes early');
      await check.getByRole('button', { name: /AU01/ }).click();
      await expect(charge).toContainText(zh ? '处置 100 mg' : 'Disposed 100 mg');
      await expect(charge).toContainText(over);
      await check
        .locator('li')
        .filter({ hasText: '2026-12-10' })
        .getByRole('button', { name: /AU04/ })
        .click();
      await expect(form.locator('.run-preview')).toBeFocused();
      await expect(charge).toContainText('AU01 (2026-12-10) → AU02 → AU04 (2026-12-09)');
      await expect(charge).toContainText(zh ? '1 天' : '1 day early');
      await expect(charge).toContainText(over);
      await expect(charge.locator('dd')).toHaveText(['270 mg', '400 mg', '80 mg']);
      const fixed = csv
        .replace(',7.2,100', ',7.2,50')
        .replace('2026-12-09', '2026-12-12')
        .replace('T09:00:00', 'T15:00:00');
      const sparse = await openBatch(page, 'AU-sparse.csv', fixed);
      const pending = sparse.form.locator('.reuse-review li');
      await expect(pending).toHaveCount(2);
      await expect(pending.filter({ hasText: zh ? '时间待核' : 'Time pending' })).toHaveCount(2);
      const clean = await openBatch(
        page,
        'AU-fixed.csv',
        fixed.replace('AU02,,', 'AU02,2026-12-11,'),
      );
      await expect(clean.form.locator('.reuse-review')).toHaveCount(0);
      await expect(clean.form.locator('.charge-summary')).toContainText(
        zh ? '处置 50 mg' : 'Disposed 50 mg',
      );
    },
  );

  test(lang + ' AT01–AT06 · trace a split upstream and check dates by run ID', async ({ page }) => {
    const csv = await readFile('tests/fixtures/AT.csv', 'utf8');
    const { form } = await openBatch(page, 'AT.csv', csv);
    const check = form.locator('.reuse-review');
    const charge = form.locator('.charge-summary');
    await expect(check.locator('li')).toHaveCount(2);
    await check.getByRole('button', { name: /AT04/ }).click();
    await expect(form.locator('.run-preview')).toBeFocused();
    await expect(charge).toContainText(zh ? '上游复用待核对' : 'Upstream reuse needs review');
    await expect(charge).toContainText('AT02 → AT04');
    await expect(charge).toContainText('AT01 → AT02, AT03 / 370 mg > 300 mg / Δ 70 mg');
    await expect(charge.locator('dd')).toHaveText(['60 mg', '240 mg', '60 mg']);
    await check.getByRole('button', { name: /AT06/ }).click();
    await expect(charge).toContainText('AT05 (2026-12-13) → AT06 (2026-12-12)');
    await expect(charge).toContainText(zh ? '1 天' : '1 day early');
    await expect(charge).not.toContainText('Δ 70 mg');
    await expect(charge.locator('dd').first()).toHaveText('0 mg');
    const fixed = csv.replace(',70,AT01,150,', ',140,AT01,80,').replace('2026-12-12', '2026-12-14');
    const clean = await openBatch(page, 'AT-fixed.csv', fixed);
    await expect(clean.form.locator('.reuse-review')).toHaveCount(0);
  });

  test(
    lang +
      ' AS01–AS06 · locate a shared recovery overrun and a dose gap through audit and Guided LCA',
    async ({ page }, info) => {
      const folder = info.outputPath('AS');
      await mkdir(folder, { recursive: true });
      const csv = (await readFile('tests/fixtures/AS.csv', 'utf8'))
        .replace(',60,AS02,240,', ',60,AS01,240,')
        .replace(',120,AS03,180,', ',120,AS03,140,');
      const { form } = await openBatch(page, 'AS.csv', csv);
      const field = (name: string) => form.locator('[name=' + name + ']');
      const check = form.locator('.reuse-review');
      const charge = form.locator('.charge-summary');
      const expected = ['40 mg', '320 mg', '80 mg'];
      const over = 'AS01 → AS02, AS03 / 520 mg > 300 mg / Δ 220 mg';
      const gap = 'AS04 / 120 mg + 140 mg = 260 mg ≠ 300 mg / Δ 40 mg';
      await expect(form.locator('#source-reused_from_run')).toHaveValue('reused_from_run');
      await expect(form.locator('#source-reused_dry_mg')).toHaveValue('reused_dry_mg');
      await expect(check.locator('li')).toHaveCount(2);
      await expect(check).toContainText(zh ? '复用量超出回收量' : 'Reuse exceeds recovery');
      await expect(check).toContainText(over);
      await expect(check).toContainText(gap);
      await check
        .locator('li')
        .filter({ hasText: gap })
        .getByRole('button', { name: /AS04/ })
        .click();
      await expect(form.locator('.run-preview')).toBeFocused();
      await expect(field('deviceRun')).toHaveValue('3');
      await expect(charge).toContainText(gap);
      await check.getByRole('button', { name: /AS02/ }).click();
      await expect(charge.locator('dd')).toHaveText(expected);
      await expect(charge).toContainText('280 mg');
      await expect(charge).toContainText(over);
      await page.setViewportSize({ width: 360, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await field('deviceRun').selectOption('5');
      await expect(charge.locator('dd')).toHaveText(['0 mg', '200 mg', '100 mg']);
      await field('energyMode').selectOption('meter');
      for (const device of ['stirrer_Wh', 'pump_Wh']) {
        await field('deviceColumn').selectOption(device);
        await field('deviceScope').last().selectOption('add');
      }
      await field('prepDeviceColumn').selectOption('prep_calciner_Wh');
      await field('prepDeviceScope').selectOption('add');
      await field('source').fill('AS synthetic records');
      await field('boundary').fill('Lab preparation and treatment');
      await field('target').fill('96');
      await field('evidence').selectOption('scenario');
      async function apply() {
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      await apply();
      await save(page, folder, 'campaigns.json', label);
      const file = join(folder, 'campaigns.json');
      const input = JSON.parse(await readFile(file, 'utf8'));
      const doses = [400, 320, 300, 300, 250, 200];
      for (const [i, value] of doses.entries()) {
        expect(input.campaigns[i].record.initial_catalyst).toMatchObject({ value, unit: 'mg' });
      }
      const report = cli('experimental_quality.py', [file]);
      const quality = JSON.parse(report);
      expect(
        quality.campaigns.map(
          (c: { campaign: { apparent_removal_mg: number } }) => c.campaign.apparent_removal_mg,
        ),
      ).toEqual([28, 32, 34, 30, 36, 26]);
      await writeFile(join(folder, 'quality.json'), report);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles(join(folder, 'quality.json'));
      const row = (i: number) => page.locator('[data-audit-row="' + i + '"]');
      await expect(row(3).locator('.meter-notes')).toContainText(gap);
      await expect(row(5).locator('.charge-summary dd').first()).toHaveText('0 mg');
      const run = row(1);
      await run.locator('summary').click();
      await expect(run.locator('.meter-notes')).toContainText(over);
      await expect(run.locator('.charge-summary dd')).toHaveText(expected);
      await expect(run.locator('.charge-summary')).toContainText('fresh_catalyst_g');
      await expect(run.locator('.charge-summary')).toContainText('320 mg ÷ 4 = 80 mg');
      await expect(run.locator('.catalyst-review')).toContainText('320 mg − 240 mg');
      await run.getByRole('button', { name: /Guided LCA/ }).click();
      await expect(charge.locator('dd')).toHaveText(expected);
      await field('uses').fill('1');
      await expect(charge.locator('dd')).toHaveText(['40 mg', '320 mg', '320 mg']);
      await expect(charge).toContainText(over);
      await field('uses').fill('4');
      await expect(form.locator('.prep-target')).toContainText('0.096 kWh');
      await apply();
      await expect(page.locator('.charge-summary dd')).toHaveText(expected);
      for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
      const guided = JSON.parse(await readFile(join(folder, 'case.json'), 'utf8'));
      expect(guided.treatment.catalyst_dose).toEqual(input.campaigns[1].record.initial_catalyst);
      cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
      const fg = join(folder, 'runs/foreground-1');
      await evidence.setInputFiles(join(fg, 'workflow-state.json'));
      await page
        .getByLabel(/从 foreground.json|View amounts from/)
        .setInputFiles(join(fg, 'foreground.json'));
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const target = join(folder, 'mapping.csv');
      await (await download).saveAs(target);
      const rows = Papa.parse<Record<string, string>>(await readFile(target, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      expect(rows).toHaveLength(7);
      const amounts = Object.fromEntries(
        rows.map((r) => [r.exchange_key, Number(r.target_amount)]),
      );
      expect(amounts['activity:prep-energy']).toBeCloseTo(0.096, 12);
      expect(amounts['activity:treatment-energy']).toBeCloseTo(0.12, 12);
      expect(amounts['internal:dry-catalyst']).toBeCloseTo(0.24, 12);
      expect(rows.find((r) => r.exchange_key === 'activity:prep-energy')?.source).toContain(over);
    },
  );

  test(
    lang + ' AS01–AS06 · split one retained recovery exactly, distinguish zero from missing',
    async ({ page }) => {
      const csv = (await readFile('tests/fixtures/AS.csv', 'utf8'))
        .replace(',40,AS01,280,', ',180,AS01,140,')
        .replace(',60,AS02,240,', ',140,AS01,160,');
      const { form } = await openBatch(page, 'AS.csv', csv);
      const charge = form.locator('.charge-summary');
      await expect(charge).toContainText('AS01 → AS02, AS03');
      await expect(charge).toContainText(zh ? '已分配 300 mg' : 'Assigned 300 mg');
      await expect(form.locator('.reuse-review')).toHaveCount(0);
      await form.locator('[name=deviceRun]').selectOption('5');
      await expect(charge.locator('dd').first()).toHaveText('0 mg');
      await form.locator('#source-fresh_catalyst_g').selectOption('');
      await expect(charge.locator('dd').first()).toHaveText(zh ? '缺测' : 'Unknown');
      await expect(form.locator('.reuse-review')).toContainText('AS06');
    },
  );


  test(
    lang + ' AR01–AR06 · mixed dose preview, audit export and 0.540 kWh preparation',
    async ({ page }, info) => {
      const folder = info.outputPath('AR');
      await mkdir(folder, { recursive: true });
      const header = zh ? 'V_dose_mL' : 'Dosing volume (mL)';
      const csv = (await readFile('tests/fixtures/AR.csv', 'utf8')).replace('dose_volume_mL', header);
      const { form } = await openBatch(page, 'AR.csv', csv);
      const field = (name: string) => form.locator('[name=' + name + ']');
      await expect(form.locator('#source-dose_volume_L')).toHaveValue(header);
      await expect(form.locator('#unit-dose_volume_L')).toHaveValue('mL');
      await field('energyMode').selectOption('meter');
      for (const device of ['stirrer_Wh', 'pump_Wh']) {
        await field('deviceColumn').selectOption(device);
        await field('deviceScope').last().selectOption('add');
      }
      await field('prepDeviceColumn').selectOption('prep_calciner_Wh');
      await field('prepDeviceScope').selectOption('add');
      await field('source').fill('AR synthetic records');
      await field('boundary').fill('Lab preparation and treatment');
      await field('target').fill('90');
      await field('evidence').selectOption('scenario');
      const check = form.locator('.dose-check');
      await expect(check.locator('li')).toHaveCount(1);
      await expect(check).toContainText('AR02');
      await expect(check).toContainText(zh ? '相差 0.2 L' : 'Difference 0.2 L');
      await check.getByRole('button').click();
      await expect(field('deviceRun')).toHaveValue('1');
      await expect(form.locator('.run-preview')).toBeFocused();
      await page.setViewportSize({ width: 360, height: 800 });
      await expect(form.locator('.dose-difference')).toContainText('1.8 L ≠ 2 L');
      await expect(form.locator('.dose-difference')).toContainText('400 mg');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      const expected = [400, 360, 420, 300, 300, 270];
      for (const [index, value] of expected.entries()) {
        await field('deviceRun').selectOption(String(index));
        await expect(form.locator('.dose-used')).toContainText(
          (zh ? '采用干质量 ' : 'Dry mass used ') + value + ' mg',
        );
        await expect(form.locator('.dose-difference')).toHaveCount(index === 1 ? 1 : 0);
      }
      await field('deviceRun').selectOption('1');
      async function apply() {
        await expect(form.locator('.dose-preview')).toContainText('200 mg/L × 1.8 L = 360 mg');
        await expect(form.locator('.prep-target')).toContainText('0.540 kWh');
        for (const box of await form.getByRole('checkbox').all()) await box.check();
        await form.locator('[type=submit]').click();
        await expect(form).toHaveCount(0);
      }
      await apply();
      await save(page, folder, 'campaigns.json', label);
      const file = join(folder, 'campaigns.json');
      const input = JSON.parse(await readFile(file, 'utf8'));
      for (const [index, value] of expected.entries()) {
        const r = input.campaigns[index].record;
        expect(r.initial_catalyst).toMatchObject({ value, unit: 'mg' });
        expect(r.cycles[0].catalyst_loaded).toEqual(r.initial_catalyst);
      }
      const report = cli('experimental_quality.py', [file]);
      const quality = JSON.parse(report);
      expect(quality.input_sha256).toBe(
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
      );
      expect(
        quality.campaigns.map(
          (c: { campaign: { apparent_removal_mg: number } }) => c.campaign.apparent_removal_mg,
        ),
      ).toEqual([32, 30, 36, 21, 24, 21]);
      await writeFile(join(folder, 'quality.json'), report);
      const evidence = page.locator('#workflow-evidence');
      await evidence.setInputFiles(join(folder, 'quality.json'));
      const run = page.locator('[data-audit-row="1"]');
      await run.locator('summary').click();
      await run.getByRole('button', { name: /Guided LCA/ }).click();
      await apply();
      for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
      const guided = JSON.parse(await readFile(join(folder, 'case.json'), 'utf8'));
      expect(guided.treatment.catalyst_dose).toEqual(input.campaigns[1].record.initial_catalyst);
      cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
      const fg = join(folder, 'runs/foreground-1');
      await evidence.setInputFiles(join(fg, 'workflow-state.json'));
      await expect(page.locator('details[open] pre')).toContainText('PASS');
      await page
        .getByLabel(/从 foreground.json|View amounts from/)
        .setInputFiles(join(fg, 'foreground.json'));
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
      const target = join(folder, 'mapping.csv');
      await (await download).saveAs(target);
      const rows = Papa.parse<Record<string, string>>(await readFile(target, 'utf8'), {
        header: true,
        skipEmptyLines: true,
      }).data;
      expect(rows).toHaveLength(7);
      const amounts = Object.fromEntries(rows.map((r) => [r.exchange_key, Number(r.target_amount)]));
      expect(amounts['activity:prep-energy']).toBeCloseTo(0.54, 12);
      expect(amounts['activity:treatment-energy']).toBeCloseTo(0.12, 12);
      expect(amounts['internal:dry-catalyst']).toBeCloseTo(1.08, 12);
      expect(amounts['activity:feed']).toBe(6);
    },
  );

  test(
    lang + ' AR01–AR06 · competing dosing volumes and independent choices per run',
    async ({ page }, info) => {
      const data = Papa.parse<Record<string, string>>(
        await readFile('tests/fixtures/AR.csv', 'utf8'),
        { header: true, skipEmptyLines: true },
      ).data;
      for (const r of data) r['V_dose_mL'] = r.influent_volume_mL;
      data[0].catalyst_loading_mg_L = '210';
      data[1].catalyst_mg = '380';
      data[5].catalyst_loading_mg_L = '';
      const { form } = await openBatch(page, 'dual.csv', Papa.unparse(data));
      const field = (name: string) => form.locator('[name=' + name + ']');
      const source = form.locator('#source-dose_volume_L');
      await expect(source).toHaveValue('');
      expect(await source.evaluate((s: HTMLSelectElement) => s.validity.valueMissing)).toBe(true);
      await expect(form.locator('.dose-preview')).toHaveCount(0);
      await source.selectOption('dose_volume_mL');
      await field('energyMode').selectOption('meter');
      const choice = field('doseSource');
      const pick = field('doseRunSource');
      await expect(choice).toHaveValue('');
      await expect(form.locator('.dose-check')).toContainText('AR06');
      await expect(form.locator('.dose-check')).toContainText(
        zh ? '投加量将留空' : 'dose will be blank',
      );
      await field('deviceRun').selectOption('0');
      await pick.selectOption('mass');
      await expect(choice).toHaveValue('');
      await field('deviceRun').selectOption('1');
      await pick.selectOption('loading');
      await expect(choice).toHaveValue('auto');
      await page.setViewportSize({ width: 360, height: 800 });
      await expect(pick.locator('option:checked')).toHaveText(
        zh ? '360 mg · 换算' : '360 mg · Calculated',
      );
      await expect(form.locator('.dose-used')).toContainText('360 mg');
      await choice.selectOption('mass');
      await expect(form.locator('.dose-used')).toContainText('360 mg');
      await field('deviceRun').selectOption('0');
      await expect(pick).toHaveValue('mass');
      await expect(form.locator('.dose-used')).toContainText('400 mg');
      await field('source').fill('AR independent choices');
      await field('boundary').fill('Lab');
      await field('target').fill('90');
      await field('evidence').selectOption('scenario');
      const confirm = form.getByRole('checkbox').last();
      await confirm.check();
      await pick.selectOption('loading');
      await expect(confirm).not.toBeChecked();
      await expect(form.locator('.dose-used')).toContainText('420 mg');
      await pick.selectOption('mass');
      for (const box of await form.getByRole('checkbox').all()) await box.check();
      await form.locator('[type=submit]').click();
      const folder = info.outputPath('AR-overrides');
      await mkdir(folder, { recursive: true });
      await save(page, folder, 'campaigns.json', label);
      const result = JSON.parse(await readFile(join(folder, 'campaigns.json'), 'utf8'));
      expect(
        result.campaigns.map(
          (c: { record: { initial_catalyst: { value: number | null } } }) =>
            c.record.initial_catalyst.value,
        ),
      ).toEqual([400, 360, 420, 300, 300, null]);
    },
  );

  for (const short of [false, true])
    test(
      lang +
        ' AQ01–AQ06 · loading and ' +
        (short ? '200 mg batch overdraw' : 'actual balance at a larger target'),
      async ({ page }, info) => {
        const folder = info.outputPath('AQ');
        await mkdir(folder, { recursive: true });
        const { form, alerts } = await openBatch(page, 'AQ.csv', aqUpload(short));
        const field = (name: string) => form.locator('[name=' + name + ']');
        await expect(form.locator('#source-catalyst_loading_mg_L')).toHaveValue(aqLoading);
        await expect(form.locator('#unit-catalyst_loading_mg_L')).toHaveValue('mg/L');
        await expect(form.locator('#source-catalyst_g')).toHaveValue('');
        await field('energyMode').selectOption('meter');
        if (short) {
          await expect(alerts).toContainText(zh ? '可能超量领用' : 'Possible batch overdraw');
          await field('drawBasis').selectOption('shared');
          await expect(alerts).toContainText(zh ? '待核对' : 'Check withdrawals');
          await expect(alerts).not.toContainText('200 mg');
        } else {
          await form.locator('#source-catalyst_g').selectOption(aqLoading);
          await form.locator('#unit-catalyst_g').selectOption('mg');
          const warning = form.locator('#warning-catalyst_g');
          await expect(warning).toContainText('mg/L');
          await expect(warning.locator('..').getByRole('checkbox')).toHaveCount(0);
          await expect(form.locator('.dose-preview')).toHaveCount(0);
          await form.locator('#source-catalyst_g').selectOption('');
        }
        await field('drawBasis').selectOption('fresh');
        const message =
          'B1001 / AQ01, AQ02, AQ03 / 1200 mg > 1000 mg / ' + (zh ? '超出 ' : 'excess ') + '200 mg';
        for (const name of ['stirrer_Wh', 'pump_Wh']) {
          await field('deviceColumn').selectOption(name);
          await field('deviceScope').last().selectOption('add');
        }
        await field('prepDeviceColumn').selectOption('prep_calciner_Wh');
        await field('prepDeviceScope').selectOption('add');
        await field('source').fill('AQ synthetic records');
        await field('boundary').fill('Lab preparation and treatment');
        await field('target').fill('96');
        await field('evidence').selectOption('scenario');
        await field('deviceRun').selectOption('1');
        await page.setViewportSize({ width: 360, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          360,
        );
        await page.setViewportSize({ width: 1440, height: 900 });
        async function apply() {
          await expect(form.locator('.dose-preview')).toContainText('250 mg/L × 2 L = 500 mg');
          await expect(form.locator('.stock-preview')).toContainText(
            short ? message : '1200 mg ≤ 1200 mg',
          );
          if (short) await expect(alerts).toContainText(message);
          else await expect(alerts).toHaveCount(0);
          await expect(form.locator('.prep-target')).toContainText(
            short ? '0.900 kWh' : '0.750 kWh',
          );
          for (const box of await form.getByRole('checkbox').all()) await box.check();
          await form.locator('[type=submit]').click();
          await expect(form).toHaveCount(0);
        }
        await apply();
        await save(page, folder, 'campaigns.json', label);
        const input = join(folder, 'campaigns.json');
        const record = JSON.parse(await readFile(input, 'utf8')).campaigns[1].record;
        expect(record.initial_catalyst).toMatchObject({
          value: 500,
          unit: 'mg',
          evidence_class: 'scenario',
        });
        expect(record.initial_catalyst.source).toContain('250 mg/L × 2 L = 500 mg');
        expect(record.cycles[0].catalyst_loaded).toEqual(record.initial_catalyst);
        expect(record.cycles[0].catalyst_added.value).toBe(0);
        const report = cli('experimental_quality.py', [input]);
        const audit = JSON.parse(report);
        expect(audit.issues).toHaveLength(14);
        expect(
          audit.campaigns.map(
            (r: { campaign: { apparent_removal_mg: number } }) => r.campaign.apparent_removal_mg,
          ),
        ).toEqual([28, 32, 38, 27, 45, 16]);
        await writeFile(join(folder, 'quality.json'), report);
        const evidence = page.locator('#workflow-evidence');
        await evidence.setInputFiles(join(folder, 'quality.json'));
        const run = page.locator('[data-audit-row="1"]');
        await run.locator('summary').click();
        if (short) await expect(run.locator('.meter-notes')).toContainText(message);
        await run.getByRole('button', { name: /Guided LCA/ }).click();
        await apply();
        for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
        cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
        const guided = JSON.parse(await readFile(join(folder, 'case.json'), 'utf8'));
        expect(guided.treatment.catalyst_dose).toEqual(record.initial_catalyst);
        const fg = join(folder, 'runs/foreground-1');
        await evidence.setInputFiles(join(fg, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        await page
          .getByLabel(/从 foreground.json|View amounts from/)
          .setInputFiles(join(fg, 'foreground.json'));
        const saveCsv = page.waitForEvent('download');
        await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
        const csv = join(folder, 'mapping.csv');
        await (await saveCsv).saveAs(csv);
        const rows = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
          header: true,
          skipEmptyLines: true,
        }).data;
        expect(rows).toHaveLength(7);
        const prep = rows.find((r) => r.exchange_key === 'activity:prep-energy');
        expect(Number(prep?.target_amount)).toBeCloseTo(short ? 0.9 : 0.75, 12);
        expect(
          Number(rows.find((r) => r.exchange_key === 'activity:treatment-energy')?.target_amount),
        ).toBeCloseTo(0.12, 12);
        if (!short) {
          expect(prep?.source).not.toContain('1200 mg >');
          return;
        }
        expect(prep?.source).toContain(message);
        const fixture = 'tests/fixtures/aq';
        const links = join(fixture, lang, 'system.json');
        const foreground = join(fg, 'foreground.json');
        expect(JSON.parse(await readFile(links, 'utf8')).foreground_sha256).toBe(
          createHash('sha256')
            .update(await readFile(foreground))
            .digest('hex'),
        );
        await page
          .getByLabel(/导入本地连接报告|Open the local connection report/)
          .setInputFiles(links);
        await expect(page.locator('main')).toContainText(
          zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
        );
        await expect(page.locator('.device-warning.meter-notes')).toContainText(message);
        await page.goto(prefix + 'data/contributions/');
        const book = page.locator('input[accept=".xlsx"]');
        await expect(book).toBeEnabled();
        await book.setInputFiles(join(fixture, 'AQ02-openLCA.xlsx'));
        const chart = page.locator('svg:has(metadata)');
        await expect(chart).toContainText('0.5772');
        await expect(chart).not.toContainText('B1001');
        const panel = page.locator('.plot-evidence');
        await panel.locator('summary').click();
        for (const [i, file] of [foreground, links, join(fixture, lang, 'impact.json')].entries())
          await panel.locator('input').nth(i).setInputFiles(file);
        await expect(panel).toHaveAttribute('data-state', 'matched');
        await checkMeterExports(page, folder, label, 'AQ02', [
          '7/7',
          zh ? '同批催化剂超量领用' : 'Batch catalyst overdraw',
          message,
        ]);
      },
    );

  test(
    lang + ' AQ01–AQ06 · reconcile competing sources and reject a loading as a dry mass',
    async ({ page }) => {
      const csv = aqUpload().replace(aqLoading, aqLoading + ',catalyst_mg');
      const values = [400, 500, 300, 450, 500, 250];
      const rows = csv.trimEnd().split('\r\n');
      rows[2] = rows[2].replace(/,250$/, ',350');
      const { form, alerts } = await openBatch(
        page,
        'AQ-compare.csv',
        rows.map((r, i) => (i ? r + ',' + values[i - 1] : r)).join('\r\n'),
      );
      const field = (name: string) => form.locator('[name=' + name + ']');
      await field('energyMode').selectOption('meter');
      await field('deviceRun').selectOption('1');
      await expect(alerts).toContainText('AQ02 / 500 mg ≠ 700 mg / Δ 200 mg');
      const choice = field('doseSource');
      await expect(choice).toHaveValue('');
      expect(await choice.evaluate((el: HTMLSelectElement) => el.validity.valueMissing)).toBe(true);
      // Limit the preparation meter review to AQ01. AQ02 still disagrees on the dose source.
      const batchId = form.locator('#source-prep_batch_id');
      const run = form.getByLabel(zh ? '使用记录' : 'Records to use');
      await batchId.selectOption('');
      await run.selectOption('0');
      await field('energyMode').selectOption('average');
      await expect(choice).toHaveValue('');
      expect(await choice.evaluate((el: HTMLSelectElement) => el.validity.valueMissing)).toBe(true);
      await run.selectOption('1');
      await expect(alerts).toContainText('AQ02 / 500 mg ≠ 700 mg / Δ 200 mg');
      await batchId.selectOption('prep_batch_id');
      await field('energyMode').selectOption('meter');
      await run.selectOption('-1');
      await field('deviceRun').selectOption('1');
      await choice.selectOption('loading');
      await expect(alerts).toContainText('1400 mg > 1200 mg');
      await expect(form.locator('.dose-preview')).toContainText('700 mg');
      await choice.selectOption('mass');
      await expect(form.locator('.dose-preview')).toContainText(
        zh ? '采用干质量 500 mg' : 'Dry mass used 500 mg',
      );
      await expect(alerts).not.toContainText('1400 mg');
      await field('source').fill('AQ measurements');
      await field('boundary').fill('Lab');
      await field('target').fill('96');
      await field('evidence').selectOption('scenario');
      await form.locator('#source-catalyst_g').selectOption(aqLoading);
      await form.locator('#unit-catalyst_g').selectOption('mg');
      for (const box of await form.getByRole('checkbox').all()) await box.check();
      await form.locator('[type=submit]').click();
      await expect(form.locator('#unit-catalyst_g')).toBeFocused();
    },
  );

  test(
    lang + ' AO01–AO06 · screen physical batch intervals once, including 200 Wh partial overlap',
    async ({ page }) => {
      for (const variant of ['normal', 'different', 'overlap'] as const) {
        const { form, alerts } = await openAO(page, variant);
        if (variant !== 'overlap') {
          await expect(alerts).toHaveCount(0);
          continue;
        }
        await expect(alerts.locator('li')).toHaveCount(1);
        await expect(alerts).toContainText(overlap);
        await expect(alerts).toContainText(pair + '200 Wh');
        await expect(alerts).not.toContainText(repeated);
        await form.getByLabel(zh ? '使用记录' : 'Records to use').selectOption('4');
        await expect(alerts).toContainText(pair + '200 Wh');
        await form.locator('#source-prep_meter_id').selectOption('');
        await expect(alerts).toHaveCount(0);
      }
    },
  );

  const stage = zh ? '制备与处理跨阶段读数重叠' : 'Preparation and treatment overlap';
  const source = zh ? '同批制备设备来源不一致' : 'Preparation source differs within batch';
  test(
    lang + ' AP02 · single run retains the 15 Wh overlap with AP01 without batch IDs',
    async ({ page }) => {
      const { form, alerts } = await openBatch(page, 'single.csv', apUpload('firstOnly'));
      const run = form.getByLabel(zh ? '使用记录' : 'Records to use');
      const mode = form.locator('[name=energyMode]');
      await form.locator('#source-prep_batch_id').selectOption('');
      await run.selectOption('1');
      await mode.selectOption('meter');
      await expect(alerts).toContainText(stage);
      await expect(alerts).toContainText(/LAB-12.*AP01.*AP02.*15 Wh.*51.59–51.605 kWh/);
      await run.selectOption('2');
      await expect(alerts).toHaveCount(0);
      await run.selectOption('1');
      await mode.selectOption('average');
      await expect(alerts).toHaveCount(0);
      await mode.selectOption('difference');
      await expect(alerts).toContainText(/AP01.*AP02.*15 Wh/);
    },
  );

  test(
    lang + ' AP01–AP06 · adjacent readings, distinct meters and independent channels',
    async ({ page }) => {
      for (const variant of ['normal', 'separate'] as const) {
        const { form, alerts } = await openBatch(page, variant + '.csv', apUpload(variant));
        await form.locator('[name=energyMode]').selectOption('meter');
        await expect(alerts).toHaveCount(0);
      }
      const csv = apUpload('late')
        .trimEnd()
        .split('\r\n')
        .map((line, i) => line + (i ? ',A,B' : ',prep_meter_channel,meter_channel'))
        .join('\r\n');
      const { form, alerts } = await openBatch(page, 'channels.csv', csv);
      await form.locator('[name=energyMode]').selectOption('difference');
      await expect(form.locator('#source-prep_meter_channel')).toHaveValue('prep_meter_channel');
      await expect(alerts).toHaveCount(0);
      await form.locator('#source-prep_meter_channel').selectOption('');
      await expect(alerts).toContainText('30 Wh');
      await form.locator('#source-prep_meter_channel').selectOption('prep_meter_channel');
      await expect(alerts).toHaveCount(0);
    },
  );

  // The same end-to-end assertions apply to each original, independently bound workbook.
  for (const { variant, title, messages, prep, total, score } of [
    {
      variant: 'ao',
      title: 'AO01–AO06 · dry yield and 500 Wh conflict',
      messages: [warning, 'B801 / yield_g', values, repeated, pair + '500 Wh'],
      prep: 0.16,
      total: '0.340',
      score: '0.2384',
    },
    {
      variant: 'code',
      title: 'AP01–AP06 · LAB-012 source conflict 390 vs 690 Wh',
      messages: [
        source,
        'B901 / prep_Wh',
        'AP01, AP03 = 390 Wh (LAB-12',
        'AP02 = 690 Wh (LAB-012',
        '51.2–51.89 kWh',
      ],
      prep: 0.87,
      total: '0.978',
      score: '0.5415',
    },
    {
      variant: 'late',
      title: 'AP01–AP06 · 30 Wh across stages',
      messages: [stage, 'LAB-12 / B901', 'AP02 (meter_start_kWh)', '30 Wh', '51.59–51.62 kWh'],
      prep: 0.6,
      total: '0.708',
      score: '0.4065',
    },
    {
      variant: 'early',
      title: 'AP01–AP06 · 15 Wh across stages',
      messages: [stage, 'LAB-12 / B901', 'AP02 (meter_start_kWh)', '15 Wh', '51.59–51.605 kWh'],
      prep: 0.585,
      total: '0.693',
      score: '0.399',
    },
  ] as const)
    test(
      lang + ' ' + title + ' survive the CLI, 7/7 and figure exports',
      async ({ page }, info) => {
        const ao = variant === 'ao';
        const series = ao ? 'AO' : 'AP';
        const folder = info.outputPath(series);
        await mkdir(folder, { recursive: true });
        const { form, alerts } = ao
          ? await openAO(page, 'review')
          : await openBatch(page, variant + '.csv', apUpload(variant));
        const field = (name: string) => form.locator('[name=' + name + ']');
        await field('energyMode').selectOption('meter');
        for (const message of messages) await expect(alerts).toContainText(message);
        await expect(alerts.locator('li')).toHaveCount(ao ? 2 : 1);
        await page.setViewportSize({ width: 360, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          360,
        );
        await page.setViewportSize({ width: 1440, height: 900 });
        for (const name of ['stirrer_Wh', 'pump_Wh']) {
          await field('deviceColumn').selectOption(name);
          await field('deviceScope').last().selectOption('add');
        }
        await field('prepDeviceColumn').selectOption('prep_calciner_Wh');
        await field('prepDeviceScope').selectOption('add');
        await field('source').fill(series + ' synthetic preparation records');
        await field('boundary').fill('Lab preparation and treatment');
        await field('target').fill(ao ? '160' : '108');
        await field('evidence').selectOption('scenario');
        await field('deviceRun').selectOption('1');
        async function apply() {
          const preview = form.locator('.run-preview');
          await expect(preview).toContainText(ao ? '0.180 kWh' : '0.108 kWh');
          await expect(preview.locator('.prep-target')).toContainText(prep.toFixed(3) + ' kWh');
          await expect(preview.locator('.target-total')).toContainText(total + ' kWh');
          for (const box of await form.getByRole('checkbox').all()) await box.check();
          await form.locator('[type=submit]').click();
          await expect(form).toHaveCount(0);
        }
        await apply();
        await save(page, folder, 'campaigns.json', label);
        const report = cli('experimental_quality.py', [join(folder, 'campaigns.json')]);
        const audit = JSON.parse(report);
        expect(
          audit.campaigns.map(
            (r: { campaign: { apparent_removal_mg: number } }) => r.campaign.apparent_removal_mg,
          ),
        ).toEqual(ao ? [38, 40, 42, 36, 44, 46] : [33, 36, 39, 30, 42, 34.5]);
        expect(audit.issues).toHaveLength(14);
        await writeFile(join(folder, 'quality.json'), report);
        const evidence = page.locator('#workflow-evidence');
        await evidence.setInputFiles(join(folder, 'quality.json'));
        const run = page.locator('[data-audit-row="1"]');
        await run.locator('summary').click();
        for (const message of messages)
          await expect(run.locator('.meter-notes')).toContainText(message);
        await run.getByRole('button', { name: /Guided LCA/ }).click();
        for (const message of messages) await expect(alerts).toContainText(message);
        await apply();
        for (const name of ['case.json', 'workflow.json']) await save(page, folder, name, label);
        cli('workflow_state.py', ['resume', join(folder, 'workflow.json'), 'foreground']);
        const fg = join(folder, 'runs/foreground-1');
        await evidence.setInputFiles(join(fg, 'workflow-state.json'));
        await expect(page.locator('details[open] pre')).toContainText('PASS');
        const foreground = join(fg, 'foreground.json');
        await page.getByLabel(/从 foreground.json|View amounts from/).setInputFiles(foreground);
        const saveCsv = page.waitForEvent('download');
        await page.getByRole('button', { name: /目标映射表 CSV|target mapping CSV/ }).click();
        const csv = join(folder, 'mapping.csv');
        await (await saveCsv).saveAs(csv);
        const rows = Papa.parse<Record<string, string>>(await readFile(csv, 'utf8'), {
          header: true,
          skipEmptyLines: true,
        }).data;
        expect(rows).toHaveLength(7);
        const amounts = {
          'prep-energy': prep,
          'treatment-energy': ao ? 0.18 : 0.108,
          precursor: ao ? 2.4 : 3,
          wash: ao ? 0.6 : 0.75,
        };
        for (const [key, v] of Object.entries(amounts)) {
          const row = rows.find((r) => r.exchange_key === 'activity:' + key);
          expect(Number(row?.target_amount)).toBeCloseTo(v, 12);
          if (key === 'prep-energy')
            for (const message of messages) expect(row?.source).toContain(message);
        }
        const fixture = ao ? 'tests/fixtures/ao' : 'tests/fixtures/ap/' + variant;
        const dir = join(fixture, lang);
        const links = join(dir, 'system.json');
        expect(JSON.parse(await readFile(links, 'utf8')).foreground_sha256).toBe(
          createHash('sha256')
            .update(await readFile(foreground))
            .digest('hex'),
        );
        await page
          .getByLabel(/导入本地连接报告|Open the local connection report/)
          .setInputFiles(links);
        await expect(page.locator('main')).toContainText(
          zh ? '已连接到预期过程 · 7/7' : 'Connected to intended provider · 7/7',
        );
        await expect(page.locator('main')).toContainText(
          zh ? '用量一致 · 7/7' : 'Quantities matched · 7/7',
        );
        for (const message of messages)
          await expect(page.locator('.device-warning.meter-notes')).toContainText(message);
        await page.goto(prefix + 'data/contributions/');
        const book = page.locator('input[accept=".xlsx"]');
        await expect(book).toBeEnabled();
        await book.setInputFiles(join(fixture, series + '02-openLCA.xlsx'));
        const chart = page.locator('svg:has(metadata)');
        await expect(chart).toContainText(score);
        await expect(chart).not.toContainText(messages[0]);
        const panel = page.locator('.plot-evidence');
        await panel.locator('summary').click();
        for (const [i, f] of [foreground, links, join(dir, 'impact.json')].entries())
          await panel.locator('input').nth(i).setInputFiles(f);
        await expect(panel).toHaveAttribute('data-state', 'matched');
        await checkMeterExports(page, folder, label, series + '02', [
          zh ? '核算文件相符' : 'Calculation files agree',
          '7/7',
          ...messages,
        ]);
      },
    );
}
