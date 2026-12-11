import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readTable } from '../../src/lib/io/table';
import { readFile } from 'node:fs/promises';
async function ready(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
}
async function recordUnexpectedHttpRequests(page: Page) {
  const iconUrl = await page
    .locator('link[rel="icon"]')
    .evaluate((icon) => (icon as HTMLLinkElement).href);
  const pageOrigin = new URL(page.url()).origin;
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    // Chromium may fetch the page icon after Astro hydration.
    if (
      url.href === iconUrl &&
      url.origin === pageOrigin &&
      request.method() === 'GET' &&
      ['image', 'other'].includes(request.resourceType())
    ) {
      return;
    }
    requests.push(url.href);
  });
  return requests;
}
async function output(page: Page, type: 'CSV' | 'JSON') {
  const next = page.waitForEvent('download');
  await page.getByRole('button', { name: type + ' ↓' }).click();
  const path = await (await next).path();
  if (!path) throw Error('Download did not finish');
  return readFile(path, 'utf8');
}
for (const [tool, expected] of [
  ['removal', '15'],
  ['energy', '0.1'],
  ['preparation', '200'],
  ['conversion', '1000'],
])
  test(tool + ' exports, errors and reset', async ({ page }) => {
    await ready(page, 'tools/' + tool + '/');
    const requests = await recordUnexpectedHttpRequests(page);
    await page.getByRole('button', { name: 'Calculate', exact: true }).click();
    const section = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Result', exact: true }) });
    await expect(section.getByRole('cell', { name: expected, exact: true })).toBeVisible();
    const json = JSON.parse(await output(page, 'JSON'));
    expect(json.tool).toBe(tool);
    expect(json.rows.some((r: { value: number }) => r.value === Number(expected))).toBe(true);
    expect(await output(page, 'CSV')).toContain('functional_unit');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(section).toHaveCount(0);
    await page.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('BLOCKED');
    expect(requests).toEqual([]);
  });
for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' recalculation highlights only changed displayed amounts',
    async ({ page }) => {
      await ready(page, (zh ? 'zh/' : '') + 'tools/removal/?example=removal');
      const amount = (label: string) =>
        page
          .getByRole('row')
          .filter({
            has: page.getByRole('cell', { name: label, exact: true }),
          })
          .locator('.result-value');
      const mass = amount(zh ? '表观去除量' : 'Apparent removed mass');
      const percent = amount(zh ? '表观去除率' : 'Apparent removal');
      const volume = page.getByLabel(zh ? '进出水共同体积' : 'Common volume');
      const calculate = page.getByRole('button', { name: zh ? '计算' : 'Calculate', exact: true });
      const highlights = page.locator('.result-value.changed');
      await expect(mass).toHaveText('15');
      await expect(highlights).toHaveCount(0);
      await volume.fill('2');
      await calculate.click();
      await expect(mass).toHaveText('30');
      await expect(mass).toHaveClass(/changed/);
      await expect(percent).toHaveText('75');
      await expect(percent).not.toHaveClass(/changed/);
      await calculate.click();
      await expect(highlights).toHaveCount(0);
      await volume.fill('2.00000000001');
      await calculate.click();
      await expect(mass).toHaveText('30');
      await expect(highlights).toHaveCount(0);
      await page
        .getByRole('button', { name: zh ? '载入合成示例' : 'Load synthetic example' })
        .click();
      await calculate.click();
      await expect(mass).toHaveText('15');
      await expect(highlights).toHaveCount(0);
    },
  );
}
for (const tool of ['energy', 'preparation', 'conversion']) {
  test(tool + ' keeps the draft and calculated report across languages', async ({ page }) => {
    await ready(page, 'tools/' + tool + '/');
    await expect(page.locator('.result-sheet')).toHaveCount(0);
    await page.getByLabel('Source and assumptions').fill('Bench α');
    await page.getByLabel('System boundary').fill('Pilot B');
    if (tool === 'energy') {
      await page.getByRole('button', { name: 'Add segment' }).click();
      await page.getByLabel('Input power (W)').last().fill('250');
      await page.getByLabel('Duration (h)').last().fill('2');
    } else if (tool === 'preparation') {
      await page.getByRole('button', { name: 'Add flow' }).click();
      await page.getByLabel('Flow name').last().fill('water');
      await page.getByLabel('Flow unit').last().selectOption('mL');
      // Leave amount empty and linear scaling unconfirmed.
    } else {
      await page.getByLabel('From unit').selectOption('kWh');
      await page.getByLabel('To unit').selectOption('Wh');
      await page.getByLabel('Quantity', { exact: true }).fill('0.25');
    }
    await page.getByRole('link', { name: '中文', exact: true }).click();
    await expect(page.getByLabel('来源与假设')).toHaveValue('Bench α');
    await expect(page.getByLabel('系统边界')).toHaveValue('Pilot B');
    await expect(page.locator('.result-sheet')).toHaveCount(0);
    await page.getByRole('button', { name: '计算', exact: true }).click();
    const before = JSON.parse(await output(page, 'JSON'));
    if (tool === 'energy') expect(before.rows[0].value).toBe(0.6);
    if (tool === 'preparation')
      expect(before.rows.at(-1)).toEqual({ quantity: 'water', value: null, unit: 'mL' });
    if (tool === 'conversion') expect(before.rows[0].value).toBe(250);
    await page.getByRole('link', { name: 'English', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Result', exact: true })).toBeVisible();
    const after = JSON.parse(await output(page, 'JSON'));
    expect(after.inputs).toEqual(before.inputs);
    expect(after.rows).toEqual(before.rows);
    expect(after.source).toBe('Bench α');
    expect(after.boundary).toBe('Pilot B');
    expect(new URL(page.url()).search).toBe('');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.getByRole('link', { name: '中文', exact: true }).click();
    await expect(page.getByLabel('来源与假设')).toHaveValue('');
    await expect(page.locator('.result-sheet')).toHaveCount(0);
  });
}

test('preparation keeps edits entered before hydration when switching languages', async ({
  page,
}) => {
  const calculator = Promise.withResolvers<void>();
  await page.route('**/_astro/Calculator.*.js', async (route) => {
    await calculator.promise;
    await route.continue();
  });
  try {
    await page.goto('tools/preparation/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('astro-island[ssr]')).toHaveCount(1);
    await page.getByLabel('Source and assumptions').fill('Bench α');
    await page.getByLabel('System boundary').fill('Pilot B');
    await page.getByLabel('Effective dry yield (g)').fill('8');
    await page.getByLabel('Target catalyst mass (g)').fill('125');
    await page.getByLabel('Flow name').fill('substrate');
    await page.getByLabel('Amount (blank = unknown)').fill('12');
    await page.getByLabel('Flow unit').selectOption('mL');
    await page.getByLabel('Linear scaling supported').uncheck();
  } finally {
    calculator.resolve();
  }
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add flow' }).click();
  await page.getByLabel('Flow name').last().fill('water');
  await page.getByLabel('Flow unit').last().selectOption('mL');
  await page.getByRole('link', { name: '中文', exact: true }).click();
  await expect(page.getByLabel('来源与假设')).toHaveValue('Bench α');
  await expect(page.getByLabel('系统边界')).toHaveValue('Pilot B');
  await expect(page.getByLabel('有效干产量 (g)')).toHaveValue('8');
  await expect(page.getByLabel('目标催化剂质量 (g)')).toHaveValue('125');
  await expect(page.getByLabel('流名称').first()).toHaveValue('substrate');
  await expect(page.getByLabel('用量（空白为未知）').first()).toHaveValue('12');
  await expect(page.getByLabel('流单位').first()).toHaveValue('mL');
  await expect(page.getByLabel('已确认可线性缩放').first()).not.toBeChecked();
  await expect(page.getByLabel('流名称').last()).toHaveValue('water');
  await expect(page.locator('.result-sheet')).toHaveCount(0);

  await page.getByRole('button', { name: '计算', exact: true }).click();
  const before = JSON.parse(await output(page, 'JSON'));
  expect(before).toMatchObject({
    source: 'Bench α',
    boundary: 'Pilot B',
    inputs: {
      dry_yield_g: '8',
      target_g: '125',
      flows: [
        { name: 'substrate', amount: '12', unit: 'mL', linear: false },
        { name: 'water', amount: '', unit: 'mL', linear: false },
      ],
    },
    rows: [
      { quantity: 'factor', value: 15.625, unit: '1' },
      { quantity: 'substrate', value: null, unit: 'mL' },
      { quantity: 'water', value: null, unit: 'mL' },
    ],
  });
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Result', exact: true })).toBeVisible();
  expect(JSON.parse(await output(page, 'JSON'))).toEqual({
    ...before,
    warning: expect.any(String),
  });
});

test('invalid removal draft stays local to the current calculator tab', async ({
  page,
  context,
}) => {
  await ready(page, 'tools/removal/');
  await expect(page.locator('.result-sheet')).toHaveCount(0);
  const source = 'study-draft-123';
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url() + (request.postData() || '')));
  await page.getByLabel('Source and assumptions').fill(source);
  await page.getByLabel('Observation basis').selectOption('unconfirmed');
  await page.getByLabel('Optional measured electricity').fill('');
  await page.getByRole('button', { name: 'Calculate', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('exact observations');
  await page.getByRole('link', { name: '中文', exact: true }).click();
  await expect(page.getByLabel('来源与假设')).toHaveValue(source);
  await expect(page.getByLabel('观测依据')).toHaveValue('unconfirmed');
  await expect(page.getByLabel('实测用电，可留空 (kWh)')).toHaveValue('');
  await expect(page.getByRole('alert')).toContainText('精确观测');
  await expect(page.locator('.result-sheet')).toHaveCount(0);
  expect(requests.every((request) => !request.includes(source))).toBe(true);
  expect(
    await page.evaluate(() =>
      [
        location.href,
        JSON.stringify(history.state),
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
      ].join(' '),
    ),
  ).not.toContain(source);
  const fresh = await context.newPage();
  await ready(fresh, 'zh/tools/removal/');
  await expect(fresh.getByLabel('来源与假设')).toHaveValue('合成示例');
  await expect(fresh.locator('.result-sheet')).toHaveCount(0);
});

test('local data, inert text, preview, mapping confirmation, downloads and reset', async ({
  page,
}) => {
  await ready(page, 'zh/data/');
  const requests = await recordUnexpectedHttpRequests(page);
  await page.getByLabel('本地数据文件').setInputFiles({
    name: '合成.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      '\uFEFF来源,用量,备注\r\n"甲,乙",,"<b>记录</b>\n=附注"\r\n=1+1,-2,below_loq',
    ),
  });
  await expect(page.getByRole('cell', { name: '<b>记录</b> =附注' })).toBeVisible();
  await page.getByLabel('来源', { exact: true }).fill('source');
  await expect(page.getByRole('button', { name: 'JSON ↓' })).toBeDisabled();
  await page.getByRole('button', { name: '确认映射' }).click();
  const body = JSON.parse(await output(page, 'JSON'));
  expect(body.rows[1]).toEqual(['=1+1', '-2', 'below_loq']);
  expect(body.originalHeaders[0]).toBe('来源');
  expect(body.headers[0]).toBe('source');
  expect(await output(page, 'CSV')).toContain("'=1+1");
  await page.getByRole('button', { name: '重置' }).click();
  await expect(page.getByRole('table')).toHaveCount(0);
  for (const [name, data] of [
    ['bad.json', '{}'],
    ['bad.csv', 'a,b\n1'],
    ['large.csv', 'a'.repeat(1048577)],
  ]) {
    await page
      .getByLabel('本地数据文件')
      .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
    await expect(page.getByRole('alert')).toBeVisible();
  }
  expect(requests).toEqual([]);
});

for (const lang of ['en', 'zh'] as const) {
  test(lang + ' calculator errors describe and focus the rejected field', async ({ page }) => {
    const zh = lang === 'zh';
    const open = (tool: string) => ready(page, (zh ? 'zh/' : '') + 'tools/' + tool + '/');
    const calculate = () =>
      page.getByRole('button', { name: zh ? '计算' : 'Calculate', exact: true }).click();
    async function rejected(field: string, reason: string) {
      await calculate();
      const control = page.locator('#calc-' + field);
      const message = page.locator('#calc-' + field + '-error');
      await expect(control).toBeFocused();
      await expect(control).toHaveAttribute('aria-invalid', 'true');
      await expect(control).toHaveAttribute('aria-describedby', 'calc-' + field + '-error');
      await expect(message).toContainText(reason);
      await expect(control).toHaveAccessibleDescription((await message.textContent()) ?? '');
      await expect(page.locator('.result-sheet')).toHaveCount(0);
    }

    await open('energy');
    await page.getByRole('button', { name: zh ? '添加时段' : 'Add segment' }).click();
    await page.locator('#calc-segment-1-power').fill('-1');
    await rejected('segment-1-power', zh ? '不能为负' : 'cannot be negative');
    await page.locator('#calc-segment-1-power').fill('200');
    await rejected('segment-1-hours', zh ? '请填写' : 'Enter a value');
    await page.locator('#calc-segment-1-hours').fill('2');
    await calculate();
    await expect(page.locator('[aria-invalid=true]')).toHaveCount(0);
    await expect(page.getByRole('cell', { name: '0.5', exact: true })).toBeVisible();

    await open('removal');
    await page.locator('#calc-volume').fill('0');
    await rejected('volume', zh ? '大于零' : 'greater than zero');
    await page.locator('#calc-volume').fill('1');
    await page.locator('#calc-cout').fill('21');
    await rejected('cout', zh ? '出水浓度高于进水' : 'Effluent exceeds influent');
    await page.locator('#calc-cout').fill('5');
    await page.locator('#calc-goal').fill('0');
    await rejected('goal', zh ? '大于零' : 'greater than zero');
    await page.locator('#calc-goal').fill('');
    await page.locator('#calc-energy').fill('x');
    await rejected('energy', zh ? '十进制数' : 'decimal number');
    await page.locator('#calc-energy').fill('');
    await calculate();
    await expect(page.getByText('1 L × (20 − 5) mg/L = 15 mg')).toBeVisible();

    await open('preparation');
    await page.getByRole('button', { name: zh ? '添加投入' : 'Add flow' }).click();
    await rejected('flow-1-name', zh ? '请填写' : 'Enter a value');
    await page.locator('#calc-flow-1-name').fill('water');
    await page.locator('#calc-flow-1-amount').fill('1e999');
    await rejected('flow-1-amount', zh ? '超出' : 'numeric range');
    await page.locator('#calc-flow-1-amount').fill('');
    await calculate();
    await expect(page.getByRole('cell', { name: zh ? '不可用' : 'Unavailable' })).toBeVisible();

    await open('conversion');
    await page.locator('#calc-to').selectOption('kWh');
    await rejected('to', zh ? '同量纲' : 'same dimension');
    await page.locator('#calc-to').selectOption('mg');
    await page.locator('#calc-source').fill('');
    await page.locator('#calc-boundary').fill('');
    await rejected('source', zh ? '请填写' : 'Enter a value');
    await page.locator('#calc-source').fill('Synthetic');
    await rejected('boundary', zh ? '请填写' : 'Enter a value');
    await page.locator('#calc-boundary').fill('Lab');
    await calculate();
    await expect(page.getByRole('cell', { name: '1000', exact: true })).toBeVisible();
  });
}

for (const lang of ['en', 'zh']) {
  test(lang + ' calculator downloads identify the build commit', async ({ page }) => {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    for (const tool of ['removal', 'energy', 'preparation', 'conversion']) {
      await ready(page, (lang === 'zh' ? 'zh/' : '') + 'tools/' + tool + '/');
      await page
        .getByRole('button', { name: lang === 'zh' ? '计算' : 'Calculate', exact: true })
        .click();
      const report = JSON.parse(await output(page, 'JSON'));
      expect(report).toMatchObject({
        schemaVersion: 'piezolca.web-calculation/1',
        tool,
        build_git_sha: sha,
      });
      const table = readTable(await output(page, 'CSV'), 'csv');
      expect(table.headers.at(-1)).toBe('build_git_sha');
      expect(table.rows).toHaveLength(report.rows.length);
      for (const row of table.rows) expect(row.at(-1)).toBe(sha);
    }
  });
}

for (const lang of ['en', 'zh']) {
  test(lang + ' data preview pages preserve the complete mapped export', async ({ page }) => {
    const zh = lang === 'zh';
    await page.setViewportSize({ width: 360, height: 800 });
    await ready(page, zh ? 'zh/data/' : 'data/');
    const rows = Array.from({ length: 41 }, (_, i) => ['sample-' + (i + 1), String(i)]);
    const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
    const upload = (records: string[][]) =>
      file.setInputFiles({
        name: 'samples.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(['sample,amount', ...records.map((r) => r.join(','))].join('\n')),
      });
    await upload(rows);
    const preview = page.getByRole('region', { name: zh ? '数据预览' : 'Data preview' });
    const next = page.getByRole('button', { name: zh ? '下一页' : 'Next page', exact: true });
    const previous = page.getByRole('button', {
      name: zh ? '上一页' : 'Previous page',
      exact: true,
    });
    const first = page.getByRole('button', { name: zh ? '第一页' : 'First page', exact: true });
    const last = page.getByRole('button', { name: zh ? '最后一页' : 'Last page', exact: true });
    await expect(previous).toBeDisabled();
    await expect(preview.locator('tbody tr')).toHaveCount(20);
    await page.getByLabel('sample', { exact: true }).fill('specimen');
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    await next.click();
    await expect(preview.getByRole('rowheader', { name: '21', exact: true })).toBeVisible();
    await expect(preview.getByRole('cell', { name: 'sample-40', exact: true })).toBeVisible();
    await previous.click();
    await expect(first).toBeDisabled();
    await last.click();
    await expect(page.getByRole('status')).toHaveText(zh ? '第 41–41 行，共 41 行' : 'Rows 41–41 of 41');
    await expect(next).toBeDisabled();
    await expect(preview.locator('tbody tr')).toHaveCount(1);
    await expect(preview.getByRole('cell', { name: 'sample-41' })).toBeVisible();
    await expect(preview.getByRole('columnheader', { name: 'specimen' })).toBeVisible();
    const json = JSON.parse(await output(page, 'JSON'));
    expect(json.headers).toEqual(['specimen', 'amount']);
    expect(json.rows).toEqual(rows);
    const csv = readTable(await output(page, 'CSV'), 'csv');
    expect(csv.headers).toEqual(json.headers);
    expect(csv.rows).toEqual(rows);
    await first.click();
    await expect(preview.getByRole('rowheader', { name: '1', exact: true })).toBeVisible();
    await last.click();
    await upload(rows.slice(0, 20));
    await expect(preview.locator('tbody tr')).toHaveCount(20);
    await expect(next).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'JSON ↓' })).toBeDisabled();
    await page.getByRole('button', { name: zh ? '重置' : 'Reset', exact: true }).click();
    await expect(preview).toHaveCount(0);
  });
}

for (const lang of ['en', 'zh']) {
  test(
    lang + ' data workbench keeps its last page, mapping and exports across languages',
    async ({ page, baseURL }) => {
      const zh = lang === 'zh';
      const from = new URL(zh ? 'zh/data/' : 'data/', baseURL).href;
      const to = new URL(zh ? 'data/' : 'zh/data/', baseURL).href;
      const inputHeaders = ['sample', 'volume', 'source'];
      const mappedHeaders = ['specimen_id', 'volume_mL', 'source'];
      const rows = Array.from({ length: 41 }, (_, i) => [
        'S-' + String(i + 1).padStart(3, '0'),
        String((i + 1) * 10),
        '合成数据',
      ]);
      await page.setViewportSize({ width: 360, height: 800 });
      await ready(page, from);
      await page.getByLabel(zh ? '本地数据文件' : 'Local data file').setInputFiles({
        name: 'samples.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from([inputHeaders, ...rows].map((row) => row.join(',')).join('\r\n')),
      });
      await page.getByLabel('sample', { exact: true }).fill(mappedHeaders[0]);
      await page.getByLabel('volume', { exact: true }).fill(mappedHeaders[1]);
      await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
      await page.getByRole('button', { name: zh ? '最后一页' : 'Last page' }).click();
      await expect(page.getByRole('rowheader', { name: '41', exact: true })).toBeVisible();

      await page.locator('a.language').click();
      await expect(page).toHaveURL(to);
      const preview = page.getByRole('region', { name: zh ? 'Data preview' : '数据预览' });
      await expect(preview.locator('tbody tr')).toHaveCount(1);
      await expect(preview.getByRole('rowheader')).toHaveText('41');
      await expect(preview.getByRole('cell')).toHaveText(rows[40]);
      await expect(page.getByLabel('sample', { exact: true })).toHaveValue(mappedHeaders[0]);
      await expect(page.getByLabel('volume', { exact: true })).toHaveValue(mappedHeaders[1]);
      const json = JSON.parse(await output(page, 'JSON'));
      expect(json.originalHeaders).toEqual(inputHeaders);
      expect(json.headers).toEqual(mappedHeaders);
      expect(json.rows).toEqual(rows);
      const csv = readTable(await output(page, 'CSV'), 'csv');
      expect(csv.headers).toEqual(mappedHeaders);
      expect(csv.rows).toEqual(rows);

      // An invalid edit stays unconfirmed when returning to the original language.
      await page.getByLabel('sample', { exact: true }).fill(mappedHeaders[1]);
      await page.getByRole('button', { name: zh ? 'Confirm mapping' : '确认映射' }).click();
      await page.locator('a.language').click();
      await expect(page).toHaveURL(from);
      await expect(page.getByLabel('sample', { exact: true })).toHaveAccessibleDescription(
        zh
          ? '原列“sample”、“volume”均映射为“volume_mL”。'
          : 'Source columns “sample”, “volume” map to “volume_mL”.',
      );
      await expect(page.getByLabel('sample', { exact: true })).toHaveValue(mappedHeaders[1]);
      await expect(page.getByRole('rowheader')).toHaveText('41');
      await expect(page.getByRole('button', { name: 'JSON ↓' })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'CSV ↓' })).toBeDisabled();
    },
  );
}

for (const lang of ['en', 'zh']) {
  test(
    lang + ' failed replacements keep the confirmed last page; delimiter choices are explicit',
    async ({ page }) => {
      const zh = lang === 'zh';
      await page.setViewportSize({ width: 360, height: 800 });
      await ready(page, zh ? 'zh/data/' : 'data/');
      const file = page.getByLabel(zh ? '本地数据文件' : 'Local data file');
      const upload = (name: string, csv: string) =>
        file.setInputFiles({
          name,
          mimeType: 'text/csv',
          buffer: Buffer.from(csv),
        });
      const confirm = page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' });
      const rows = Array.from({ length: 41 }, (_, i) => ['S' + (i + 1), String(i + 1)]);
      await upload('study.csv', ['sample,volume', ...rows.map((row) => row.join(','))].join('\n'));
      const sample = page.getByLabel('sample', { exact: true });
      await sample.fill('specimen_id');
      await confirm.click();
      await page.getByRole('button', { name: zh ? '最后一页' : 'Last page' }).click();
      await upload('broken.csv', 'sample,volume\nS1,10,extra');
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('broken.csv');
      await expect(alert).toContainText(zh ? '列数不一致' : 'Incorrect column count');
      const preview = page.getByRole('region', { name: zh ? '数据预览' : 'Data preview' });
      await expect(preview.getByRole('rowheader')).toHaveText('41');
      await expect(sample).toHaveValue('specimen_id');
      const headers = ['specimen_id', 'volume'];
      expect(JSON.parse(await output(page, 'JSON'))).toMatchObject({ headers, rows });
      expect(readTable(await output(page, 'CSV'), 'csv')).toEqual({ headers, rows });

      const raw = 'sample;volume;note\nS1;10;"quoted;value"';
      const choices = page.getByRole('region', {
        name: zh ? '选择 CSV 分隔符' : 'Choose the CSV separator',
      });
      await upload('choices.csv', raw);
      await expect(
        choices
          .getByRole('table', { name: zh ? '逗号' : 'Comma', exact: true })
          .getByRole('columnheader'),
      ).toHaveCount(1);
      await expect(
        choices
          .getByRole('table', { name: zh ? '分号' : 'Semicolon', exact: true })
          .getByRole('columnheader'),
      ).toHaveCount(3);
      await expect(preview.getByRole('rowheader')).toHaveText('41');
      await choices.getByRole('button', { name: zh ? '取消导入' : 'Cancel import' }).click();
      await expect(choices).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'JSON ↓' })).toBeEnabled();

      await upload('choices.csv', raw);
      await choices.getByRole('button', { name: zh ? '按逗号导入' : 'Import with comma' }).click();
      await expect(preview.getByRole('cell')).toHaveText('S1;10;"quoted;value"');
      await upload('choices.csv', raw);
      await choices
        .getByRole('button', { name: zh ? '按分号导入' : 'Import with semicolon' })
        .click();
      await expect(preview.getByRole('rowheader')).toHaveText('1');
      await expect(preview.getByRole('cell')).toHaveText(['S1', '10', 'quoted;value']);
      await expect(page.getByRole('button', { name: 'JSON ↓' })).toBeDisabled();
      await confirm.click();
      expect(JSON.parse(await output(page, 'JSON'))).toMatchObject({
        headers: ['sample', 'volume', 'note'],
        rows: [['S1', '10', 'quoted;value']],
      });
    },
  );
}

for (const lang of ['en', 'zh']) {
  test(
    lang + ' duplicate mappings identify the columns, focus the edited field and recover',
    async ({ page }, testInfo) => {
      const zh = lang === 'zh';
      await page.setViewportSize({ width: 360, height: 800 });
      await ready(page, zh ? 'zh/data/' : 'data/');
      const rows = Array.from({ length: 41 }, (_, i) => [
        'S' + (i + 1),
        String((i + 1) * 10),
        '合成,示例',
      ]);
      const headers = ['sample', 'volume', 'note'];
      const source = { schemaVersion: 'piezolca.web-table/1', headers, rows };
      await page
        .locator('input[type=file]')
        .setInputFiles({
          name: 'study.json',
          mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(source)),
        });
      const confirm = page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' });
      const fields = headers.map((name) => page.getByRole('textbox', { name, exact: true }));
      const jsonButton = page.getByRole('button', { name: 'JSON ↓' });
      const csvButton = page.getByRole('button', { name: 'CSV ↓' });
      const corrected = ['specimen_id', 'volume_mL', 'note'];
      await fields[0].fill(corrected[0]);
      await fields[1].fill(corrected[1]);
      await confirm.click();
      await page.getByRole('button', { name: zh ? '最后一页' : 'Last page' }).click();
      for (const index of [1, 0]) {
        const destination = corrected[1 - index];
        const message = zh
          ? '原列“sample”、“volume”均映射为“' + destination + '”。'
          : 'Source columns “sample”, “volume” map to “' + destination + '”.';
        await fields[index].fill(' ' + destination + ' ');
        await confirm.click();
        await expect(fields[index]).toBeFocused();
        for (const field of fields.slice(0, 2)) {
          await expect(field).toHaveAttribute('aria-invalid', 'true');
          await expect(field).toHaveAccessibleDescription(message);
          const errorId = await field.getAttribute('aria-describedby');
          await expect(page.locator('[id="' + errorId + '"]')).toBeVisible();
        }
        await expect(fields[2]).not.toHaveAttribute('aria-invalid', 'true');
        await expect(jsonButton).toBeDisabled();
        await expect(csvButton).toBeDisabled();
        await fields[index].fill(corrected[index]);
        await expect(page.locator('input[aria-invalid=true]')).toHaveCount(0);
        await expect(jsonButton).toBeDisabled();
        await confirm.click();
        await expect(page.getByRole('rowheader')).toHaveText('41');
        const json = await output(page, 'JSON');
        const csv = await output(page, 'CSV');
        expect(JSON.parse(json)).toMatchObject({
          headers: corrected,
          originalHeaders: headers,
          rows,
        });
        expect(readTable(csv, 'csv')).toEqual({ headers: corrected, rows });
        await testInfo.attach('corrected-' + headers[index] + '.json', {
          body: json,
          contentType: 'application/json',
        });
        await testInfo.attach('corrected-' + headers[index] + '.csv', {
          body: csv,
          contentType: 'text/csv',
        });
      }
    },
  );
}

for (const lang of ['en', 'zh']) {
  const zh = lang === 'zh';
  const energy = zh ? '未填写用电量。' : 'Electricity use was not entered.';
  const mass = zh
    ? '表观去除量为零，无法按质量归一化。'
    : 'Apparent removed mass is zero, so electricity cannot be normalized by mass.';
  const scale = zh
    ? '每批表观去除量为零，无法折算达到目标所需的运行次数。'
    : 'Apparent removed mass per batch is zero, so the runs needed to reach the target cannot be calculated.';
  const target = zh ? '未填写目标表观去除量。' : 'Target apparent removal was not entered.';
  const influent = zh
    ? '进水浓度为零，无法计算表观去除率。'
    : 'Influent concentration is zero, so the apparent removal percentage is undefined.';
  const quantities = ['mass', 'percent', 'intensity', 'runs', 'serviceEnergy'];
  const units = ['mg', '%', 'kWh/g', '1', 'kWh/FU'];
  const cases = [
    {
      name: 'missing-electricity',
      cin: '20',
      cout: '5',
      electricity: '',
      goal: '150',
      values: [15, 75, null, 10, null],
      reasons: [[], [], [energy], [], [energy]],
    },
    {
      name: 'zero-removal',
      cin: '20',
      cout: '20',
      electricity: '0.1',
      goal: '150',
      values: [0, 0, null, null, null],
      reasons: [[], [], [mass], [scale], [scale]],
    },
    {
      name: 'both',
      cin: '20',
      cout: '20',
      electricity: '',
      goal: '150',
      values: [0, 0, null, null, null],
      reasons: [[], [], [energy, mass], [scale], [energy, scale]],
    },
    {
      name: 'zero-influent',
      cin: '0',
      cout: '0',
      electricity: '0.1',
      goal: '150',
      values: [0, null, null, null, null],
      reasons: [[], [influent], [mass], [scale], [scale]],
    },
    {
      name: 'missing-target',
      cin: '20',
      cout: '5',
      electricity: '0',
      goal: '',
      values: [15, 75, 0, null, null],
      reasons: [[], [], [], [target], [target]],
    },
    {
      name: 'measured-zero',
      cin: '20',
      cout: '5',
      electricity: '0',
      goal: '150',
      values: [15, 75, 0, 10, 0],
      reasons: [[], [], [], [], []],
    },
  ];
  for (const item of cases) {
    test(
      lang + ' removal explains unavailable results and preserves exported values · ' + item.name,
      async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 360, height: 800 });
        await ready(page, zh ? 'zh/tools/removal/' : 'tools/removal/');
        await page.locator('#calc-cin').fill(item.cin);
        await page.locator('#calc-cout').fill(item.cout);
        await page.locator('#calc-energy').fill(item.electricity);
        await page.locator('#calc-goal').fill(item.goal);
        await page.getByRole('button', { name: zh ? '计算' : 'Calculate', exact: true }).click();
        const rows = page.locator('.result-sheet tbody tr');
        await expect(rows).toHaveCount(5);
        for (const [index, value] of item.values.entries()) {
          const cell = rows.nth(index).getByRole('cell').nth(1);
          await expect(cell.locator('.result-value')).toHaveText(
            value === null ? (zh ? '不可用' : 'Unavailable') : String(value),
          );
          await expect(cell.locator('small')).toHaveText(item.reasons[index]);
        }
        const json = await output(page, 'JSON');
        const csv = await output(page, 'CSV');
        const report = JSON.parse(json);
        expect(report.rows).toEqual(
          quantities.map((quantity, i) => ({ quantity, value: item.values[i], unit: units[i] })),
        );
        const table = readTable(csv, 'csv');
        expect(table.headers.slice(0, 3)).toEqual(['quantity', 'value', 'unit']);
        expect(table.rows.map((row) => row.slice(0, 3))).toEqual(
          quantities.map((q, i) => [
            q,
            item.values[i] === null ? '' : String(item.values[i]),
            units[i],
          ]),
        );
        await testInfo.attach(item.name + '.json', { body: json, contentType: 'application/json' });
        await testInfo.attach(item.name + '.csv', { body: csv, contentType: 'text/csv' });
      },
    );
  }
}

for (const lang of ['en', 'zh'] as const) {
  const zh = lang === 'zh';
  const prefix = zh ? 'zh/' : '';

  test(lang + ' value types distinguish cells without changing exports', async ({ page }, info) => {
    await ready(page, prefix + 'data/');
    const values = [null, 'null', 0, '0', '', false];
    const rows = values.map((value) => [value]);
    const file = { schemaVersion: 'piezolca.web-table/1', headers: ['raw'], rows };
    await page.locator('input[type=file]').setInputFiles({
      name: 'types.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(file)),
    });
    await page.getByRole('textbox', { name: 'raw', exact: true }).fill('sample');
    await page.getByRole('button', { name: zh ? '确认映射' : 'Confirm mapping' }).click();
    const cells = page.locator('.scroll tbody td');
    const plain = ['null', 'null', '0', '0', '', 'false'];
    await expect(cells).toHaveText(plain);
    const originalJson = await output(page, 'JSON');
    const originalCsv = await output(page, 'CSV');
    expect(JSON.parse(originalJson)).toEqual({
      ...file,
      headers: ['sample'],
      originalHeaders: ['raw'],
    });
    expect(readTable(originalCsv, 'csv')).toEqual({
      headers: ['sample'],
      rows: [[''], ['null'], ['0'], ['0'], [''], ['false']],
    });
    await info.attach('data.json', { body: originalJson, contentType: 'application/json' });
    await info.attach('data.csv', { body: originalCsv, contentType: 'text/csv' });

    const toggle = page.getByRole('checkbox', { name: zh ? '显示值类型' : 'Show value types' });
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(cells).toHaveText(
      zh
        ? [
            '缺失值 · null',
            '文本 · "null"',
            '数值 · 0',
            '文本 · "0"',
            '空字符串 · ""',
            '布尔值 · false',
          ]
        : [
            'Missing · null',
            'Text · "null"',
            'Number · 0',
            'Text · "0"',
            'Empty string · ""',
            'Boolean · false',
          ],
    );
    expect(await output(page, 'JSON')).toBe(originalJson);
    expect(await output(page, 'CSV')).toBe(originalCsv);
    await toggle.uncheck();
    await expect(cells).toHaveText(plain);
    await page.locator('input[type=file]').setInputFiles({
      name: 'exported.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(originalCsv),
    });
    await expect(page.getByText('exported.csv', { exact: false })).toBeVisible();
    await toggle.check();
    const empty = zh ? '空字符串 · ""' : 'Empty string · ""';
    const text = zh ? '文本' : 'Text';
    await expect(cells).toHaveText([
      empty,
      text + ' · "null"',
      text + ' · "0"',
      text + ' · "0"',
      empty,
      text + ' · "false"',
    ]);
  });

  test(
    lang + ' preparation explains each unavailable flow and preserves exports',
    async ({ page }, info) => {
      await ready(page, prefix + 'tools/preparation/');
      const missing = zh ? '未填写该投入的用量。' : 'No amount was entered for this input.';
      const linear = zh
        ? '未确认该投入可线性缩放。'
        : 'Linear scaling is unconfirmed for this input.';
      const flows = [
        { name: 'missing', amount: '', linear: true, value: null, reasons: [missing] },
        { name: 'unconfirmed', amount: '20', linear: false, value: null, reasons: [linear] },
        { name: 'both', amount: '', linear: false, value: null, reasons: [missing, linear] },
        { name: 'zero', amount: '0', linear: true, value: 0, reasons: [] },
        { name: 'measured', amount: '2', linear: true, value: 20, reasons: [] },
      ];
      for (const [i, flow] of flows.entries()) {
        if (i) await page.getByRole('button', { name: zh ? '添加投入' : 'Add flow' }).click();
        await page.locator('#calc-flow-' + i + '-name').fill(flow.name);
        await page.locator('#calc-flow-' + i + '-amount').fill(flow.amount);
        await page.locator('#calc-flow-' + i + '-linear').setChecked(flow.linear);
      }
      await page.getByRole('button', { name: zh ? '计算' : 'Calculate', exact: true }).click();
      const results = [
        { quantity: 'factor', value: 10, unit: '1' },
        ...flows.map(({ name, value }) => ({ quantity: name, value, unit: 'g' })),
      ];
      const json = await output(page, 'JSON');
      const csv = await output(page, 'CSV');
      expect(JSON.parse(json).rows).toEqual(results);
      expect(readTable(csv, 'csv').rows.map((r) => r.slice(0, 3))).toEqual(
        results.map(({ quantity, value, unit }) => [
          quantity,
          value === null ? '' : String(value),
          unit,
        ]),
      );
      await info.attach('preparation.json', { body: json, contentType: 'application/json' });
      await info.attach('preparation.csv', { body: csv, contentType: 'text/csv' });
      for (const { name, value, reasons } of flows) {
        const row = page
          .locator('.result-sheet tr')
          .filter({ has: page.getByRole('cell', { name, exact: true }) });
        const cell = row.getByRole('cell').nth(1);
        await expect(cell.locator('.result-value')).toHaveText(
          value === null ? (zh ? '不可用' : 'Unavailable') : String(value),
        );
        await expect(cell.locator('small')).toHaveText(reasons);
      }
    },
  );
}
