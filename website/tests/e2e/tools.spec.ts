import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
async function ready(page: Page, path: string) {
  await page.goto(path);
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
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
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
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
    expect(requests.filter((url) => /^https?:/.test(url))).toEqual([]);
  });
test('local data, inert text, preview, mapping confirmation, downloads and reset', async ({
  page,
}) => {
  await ready(page, 'zh/data/');
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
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
  expect(requests.filter((url) => /^https?:/.test(url))).toEqual([]);
});
