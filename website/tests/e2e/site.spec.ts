import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const pages = [
  '',
  'workflows',
  'tools',
  'data',
  'ecosystem',
  'learn',
  'validation',
  'about',
  'tools/removal',
  'tools/energy',
  'tools/preparation',
  'tools/conversion',
];
for (const width of [360, 1440])
  test('navigation, language, reflow and keyboard at ' + width, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    for (const slug of pages) {
      const path = slug ? slug + '/' : './';
      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);
      const current = page.url();
      await page.getByRole('link', { name: '中文', exact: true }).click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.getByRole('link', { name: 'English', exact: true }).click();
      expect(page.url()).toBe(current);
    }
    await page.goto('./');
    // macOS WebKit's default link traversal uses Option-Tab.
    await page.keyboard.press(
      browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab',
    );
    await expect(page.locator('.skip')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
    await page.getByRole('link', { name: 'Start a workflow' }).click();
    await expect(page.getByLabel('Research task')).toBeVisible();
    expect(errors).toEqual([]);
  });
test('accessibility scan, software search and evidence limits', async ({ page }) => {
  for (const path of [
    './',
    'workflows/',
    'data/',
    'tools/preparation/',
    'zh/ecosystem/',
    'validation/',
  ]) {
    await page.goto(path);
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations.map((x) => x.id),
    ).toEqual([]);
  }
  await expect(page.getByText('Real case · PARTIAL', { exact: true })).toBeVisible();
  await page.goto('ecosystem/');
  await page.getByLabel('Search resources').fill('Brightway');
  await expect(page.getByRole('heading', { name: 'Brightway', exact: true })).toBeVisible();
  await page.getByLabel('Category').selectOption('data');
  await expect(page.getByRole('status')).toContainText('No matching');
});
test('direct page refresh and 404 recovery', async ({ page }) => {
  await page.goto('zh/tools/energy/');
  await page.reload();
  await expect(page.getByRole('heading', { name: '实测用电' })).toBeVisible();
  const r = await page.goto('missing-page/');
  expect(r?.status()).toBe(404);
  await page.getByRole('link', { name: '中文首页', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
});
