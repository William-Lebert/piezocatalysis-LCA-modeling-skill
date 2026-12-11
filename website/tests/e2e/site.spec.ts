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
  'developer',
  'developer/xiaoyu-pu',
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
      await expect(page).toHaveURL(current);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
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
    'developer/',
    'zh/developer/',
    'developer/xiaoyu-pu/',
    'zh/developer/xiaoyu-pu/',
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

for (const lang of ['en', 'zh'] as const) {
  test(lang + ' resource directory keeps filters entered before hydration', async ({ page }) => {
    const zh = lang === 'zh';
    const search = page.getByRole('searchbox', { name: zh ? '搜索资源' : 'Search resources' });
    const category = page.getByRole('combobox', { name: zh ? '类别' : 'Category' });
    const cards = page.getByRole('article');
    // Hold the site's scripts so both native controls receive real input before React starts.
    const scripts = Promise.withResolvers<void>();
    await page.route('**/_astro/*.js', async (route) => {
      await scripts.promise;
      await route.continue();
    });
    try {
      await page.goto(zh ? 'zh/ecosystem/' : 'ecosystem/', { waitUntil: 'commit' });
      await search.fill('Brightway');
      await category.selectOption({ label: zh ? '数据库' : 'Databases' });
    } finally {
      scripts.resolve();
    }

    const status = page.getByRole('status');
    await expect(status).toHaveText(zh ? '未找到匹配资源。' : 'No matching resources.');
    await expect(cards).toHaveCount(0);
    await expect(search).toHaveValue('Brightway');
    await expect(category).toHaveValue('data');

    await category.selectOption({ label: zh ? '软件' : 'Software' });
    await expect(cards).toHaveCount(1);
    await expect(cards.getByRole('heading')).toHaveText('Brightway');
    await expect(status).toHaveCount(0);
  });
}

test('developer entry points open the team and its first member in the corresponding language', async ({
  page,
  baseURL,
}) => {
  for (const zh of [false, true]) {
    const prefix = zh ? 'zh/' : '';
    const label = zh ? '开发者' : 'Developers';
    const teamTitle = zh ? '开发团队' : 'Development team';
    const url = new URL(prefix + 'developer/', baseURL).href;
    const detail = new URL('xiaoyu-pu/', url).href;
    await page.goto(prefix + 'about/');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link').last()).toHaveText(label);
    await expect(nav.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'href',
      new URL(url).pathname,
    );
    await page.getByRole('main').getByRole('link', { name: teamTitle }).click();
    await expect(page).toHaveURL(url);
    await expect(nav.locator('a[aria-current="page"]')).toHaveText(label);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(teamTitle);
    const roster = page.getByRole('list', { name: zh ? '团队成员' : 'Team members' });
    const lead = roster.getByRole('link').first();
    await expect(lead).toContainText('Xiaoyu Pu');
    await expect(lead).toContainText(zh ? '项目主导人' : 'Project lead');
    await expect(lead).toHaveAttribute('href', new URL(detail).pathname);
    await expect(
      page.getByRole('heading', { name: zh ? '研究方向' : 'Research Interests' }),
    ).toHaveCount(0);
    if (zh) {
      await lead.focus();
      await page.keyboard.press('Enter');
    } else {
      await lead.click({ position: { x: 4, y: 4 } });
    }
    await expect(page).toHaveURL(detail);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Xiaoyu Pu');
    const profiles = page.getByRole('list', { name: zh ? '学术联系' : 'Academic profiles' });
    await expect(profiles.getByRole('link')).toHaveCount(2);
    await expect(profiles.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
      'href',
      'https://github.com/William-Lebert',
    );
    await expect(profiles.getByRole('link', { name: /ORCID/ })).toHaveAttribute(
      'href',
      'https://orcid.org/0009-0002-3687-7560',
    );
    await expect(page.locator('.category h3')).toHaveCount(4);
    await expect(page.locator('.category dt')).toHaveCount(7);
    await expect(page.getByRole('figure')).toContainText(
      zh ? '概念性联系' : 'conceptual relationships',
    );
    await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
    await expect(page).toHaveURL(new URL((zh ? '' : 'zh/') + 'developer/xiaoyu-pu/', baseURL).href);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Xiaoyu Pu');
    await page.getByRole('link', { name: zh ? 'Back to the team' : '返回开发团队' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      zh ? 'Development team' : '开发团队',
    );
    await page.goto(prefix || './');
    await page.getByRole('contentinfo').getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await page.goto(prefix + 'about/developer/');
    await expect(page).toHaveURL(url);
  }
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

for (const language of ['en', 'zh']) {
  test(language + ' overview opens the editable worked removal example', async ({ page }) => {
    const zh = language === 'zh';
    await page.goto(zh ? 'zh/' : './');
    const figure = page.getByRole('figure');
    await expect(figure).toContainText(zh ? '合成示例' : 'Synthetic example');
    await expect(figure).toContainText('15 mg');
    await figure
      .getByRole('link', { name: zh ? '查看计算过程' : 'Inspect the calculation' })
      .click();
    const equation = page.locator('.formula code').last();
    await expect(equation).toHaveText('1 L × (20 − 5) mg/L = 15 mg');
    const mass = page.getByRole('row').filter({
      has: page.getByRole('cell', {
        name: zh ? '表观去除量' : 'Apparent removed mass',
        exact: true,
      }),
    });
    await expect(mass.getByRole('cell').nth(1)).toHaveText('15');
    await page.getByLabel(zh ? '体积单位' : 'Volume unit').selectOption('mL');
    await page.getByLabel(zh ? '进出水共同体积' : 'Common volume').fill('2000');
    await expect(mass).toHaveCount(0);
    await expect(page.getByText('1 L × (20 − 5) mg/L = 15 mg')).toHaveCount(0);
    await page.getByRole('button', { name: zh ? '计算' : 'Calculate', exact: true }).click();
    await expect(equation).toHaveText('2 L × (20 − 5) mg/L = 30 mg');
    await expect(mass.getByRole('cell').nth(1)).toHaveText('30');
    await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
    await expect(page.getByLabel(zh ? 'Common volume' : '进出水共同体积')).toHaveValue('2000');
    await expect(equation).toHaveText('2 L × (20 − 5) mg/L = 30 mg');
    await page.goBack();
    await expect(page.getByLabel(zh ? '体积单位' : 'Volume unit')).toHaveValue('mL');
    await expect(equation).toHaveText('2 L × (20 − 5) mg/L = 30 mg');
    await page.goForward();
    await expect(equation).toHaveText('2 L × (20 − 5) mg/L = 30 mg');
  });
}

for (const zh of [false, true]) {
  test(
    (zh ? 'zh' : 'en') + ' home effluent demo carries its value into the calculator',
    async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(zh ? 'zh/' : './');
      const slider = page.getByRole('slider');
      const figure = page.getByRole('figure');
      await expect(slider).toHaveValue('5');
      await slider.focus();
      await slider.press('Home');
      await expect(figure.locator('[data-mass]')).toHaveText('20');
      await slider.press('End');
      await expect(figure.locator('[data-mass]')).toHaveText('0');
      await slider.press('ArrowLeft');
      await expect(slider).toHaveAttribute('aria-valuetext', '19 mg/L');
      await expect(figure.locator('[data-mass]')).toHaveText('1');
      await expect(figure.locator('.plot-row').last().locator('.track span')).toHaveCSS(
        'transition-duration',
        '0s',
      );
      await page.getByRole('link', { name: zh ? 'English' : '中文', exact: true }).click();
      await expect(slider).toHaveValue('19');
      await expect(figure.locator('[data-cout]')).toHaveText('19');
      await figure.getByRole('link').click();
      await expect(page.locator('#calc-cout')).toHaveValue('19');
      await expect(page.locator('.formula code').last()).toHaveText('1 L × (20 − 19) mg/L = 1 mg');
      await page.locator('#calc-cout').fill('10');
      await page.getByRole('button', { name: zh ? 'Calculate' : '计算', exact: true }).click();
      await expect(page.locator('.formula code').last()).toHaveText('1 L × (20 − 10) mg/L = 10 mg');
    },
  );
}
