import { expect, test, type Page } from '@playwright/test';

const PAGE = '/learning/records/';
const writesByPage = new WeakMap<Page, string[]>();
const session = { ok: true, user: { userId: 'synthetic-mobile-layout-user' } };
const records = [
  {
    id: 'record-11111111-1111-4111-8111-111111111111', kind: 'record', title: '合成验收：CSV 表头',
    fields: { date: '2026-10-25', problem: '合成界面验收，不代表真实学习' }, sourceIds: [], noteIds: [],
    learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private', revision: 1,
  },
  {
    id: 'record-22222222-2222-4222-8222-222222222222', kind: 'record', title: '合成验收：单位标记',
    fields: { date: '2026-10-25', problem: '合成界面验收，不代表真实学习' }, sourceIds: [], noteIds: [],
    learningStatus: 'not-started', reviewStatus: 'pending', visibility: 'private', revision: 1,
  },
];

test.beforeEach(async ({ page, baseURL }) => {
  const hostname = baseURL ? new URL(baseURL).hostname : '';
  test.skip(!['127.0.0.1', 'localhost', '[::1]'].includes(hostname), 'Synthetic layout fixtures stay on loopback.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const writes: string[] = []; writesByPage.set(page, writes);
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  await page.route('**/api/**', route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.fulfill({ status: 405, json: { ok: false, error: 'Layout tests must not write API data.' } });
    return route.continue();
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [], cursor: null } }));
});

test.afterEach(async ({ page }) => {
  expect(writesByPage.get(page) || []).toEqual([]);
});

async function signedIn(page: Page, items = records) {
  await page.unroute('**/api/auth/me');
  await page.route('**/api/auth/me', route => route.fulfill({ json: session }));
  await page.unroute('**/api/study/items?*');
  await page.route('**/api/study/items?*', route => {
    const kind = new URL(route.request().url()).searchParams.get('kind');
    return route.fulfill({ json: { ok: true, items: kind === 'record' ? items : [], cursor: null } });
  });
}

test('anonymous and connected empty libraries make room for the first mobile editor fields', async ({ page }) => {
  for (const connected of [false, true]) {
    if (connected) await signedIn(page, []);
    await page.goto(PAGE);
    await expect(page.locator('#study-auth')).toContainText(connected ? '账户已连接' : '登录后');
    await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-controls', 'study-library-content');
    await expect(page.locator('#study-library-content')).toBeHidden();
    await expect(page.locator('#study-new')).toBeVisible();
    const title = await page.locator('#study-title').boundingBox();
    const problem = await page.locator('[name="field:problem"]').boundingBox();
    expect(title).not.toBeNull(); expect(problem).not.toBeNull();
    expect(title!.y).toBeLessThan(450);
    expect(problem!.y).toBeLessThan(800);
    if (!connected) {
      await expect(page.locator('#study-auth')).toContainText('当前输入仅留在此页');
      await expect(page.locator('#study-auth a[href="/login"]')).toBeVisible();
    }
  }
});

test('mobile widths and themes stay contained while keyboard and desktop resizing preserve the library choice', async ({ page }) => {
  await page.goto(PAGE);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('simulearn-theme', value), theme);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(PAGE);
      if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      else await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
      const toggle = page.locator('#study-library-toggle');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await toggle.focus(); await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#study-search')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.keyboard.press('Space');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#study-library-content')).toBeHidden();
    }
  }
  const title = 'PRIVATE SYNTHETIC MOBILE TITLE — 未保存';
  await page.locator('#study-title').fill(title);
  const toggle = page.locator('#study-library-toggle');
  await toggle.focus(); await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-title')).toHaveValue(title);
  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(toggle).toBeHidden();
  await expect(page.locator('#study-library-content')).toBeVisible();
  await expect(page.locator('#study-search')).toBeVisible();
  await expect(page.locator('#study-filter')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-library-content')).toBeHidden();
  await expect(page.locator('#study-title')).toHaveValue(title);
  await expect(page.locator('#study-save-state')).toContainText('未保存');
});

test('search and review filters keep an empty result reachable and recover the saved list when cleared', async ({ page }) => {
  await signedIn(page);
  await page.goto(PAGE);
  await expect(page.locator('#study-auth')).toContainText('账户已连接');
  const toggle = page.locator('#study-library-toggle');
  const list = page.locator('#study-list');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('.study-list-item')).toHaveCount(2);
  await page.locator('#study-search').fill('没有这个合成标题');
  await expect(list).toContainText('没有匹配的内容');
  await expect(list.locator('.study-list-item')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-search')).toBeVisible();
  await expect(page.locator('#study-filter')).toBeVisible();
  await page.locator('#study-filter').selectOption('reviewed');
  await page.locator('#study-search').fill('');
  await expect(list).toContainText('没有匹配的内容');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#study-filter').selectOption('');
  await expect(list.locator('.study-list-item')).toHaveCount(2);
  await expect(list).toContainText(records[0].title);
  await expect(list).not.toContainText('没有匹配的内容');
});

test('pending account reads, failures and retry stay visible instead of becoming an empty collapsed library', async ({ page }) => {
  await page.unroute('**/api/auth/me');
  let phase: 'pending' | 'failed' | 'ready' = 'pending';
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/me', async route => {
    if (phase === 'pending') await pending;
    if (phase === 'ready') return route.fulfill({ json: session });
    return route.fulfill({ status: 503, json: { ok: false, error: 'SYNTHETIC MOBILE READ FAILURE' } });
  });
  await page.unroute('**/api/study/items?*');
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: new URL(route.request().url()).searchParams.get('kind') === 'record' ? records : [], cursor: null } }));
  await page.goto(PAGE);
  await expect(page.locator('#study-auth')).toContainText('正在核对登录状态');
  await expect(page.locator('#study-auth')).toBeVisible();
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-library-content')).toBeVisible();
  phase = 'failed'; release();
  await expect(page.locator('#study-auth')).toContainText('SYNTHETIC MOBILE READ FAILURE');
  await expect(page.locator('#study-auth')).toBeVisible();
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'true');
  const retry = page.getByRole('button', { name: '重试读取', exact: true });
  await expect(retry).toBeVisible();
  await page.locator('#study-library-toggle').click();
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'false');
  await retry.click();
  await expect(page.locator('#study-auth')).toContainText('SYNTHETIC MOBILE READ FAILURE');
  await expect(retry).toBeVisible();
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'false');
  phase = 'ready'; await retry.click();
  await expect(page.locator('#study-auth')).toContainText('账户已连接');
  await expect(page.locator('#study-list .study-list-item')).toHaveCount(2);
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#study-library-toggle').click();
  await expect(page.locator('#study-library-content')).toBeVisible();
});

test('collapsing a dirty editor never bypasses the new-item or kind-switch confirmation', async ({ page }) => {
  await page.goto(PAGE);
  await expect(page.locator('#study-library-toggle')).toHaveAttribute('aria-expanded', 'false');
  const title = 'PRIVATE SYNTHETIC DIRTY TITLE';
  await page.locator('#study-title').fill(title);
  await page.locator('[name="field:problem"]').fill('PRIVATE SYNTHETIC UNSAVED QUESTION');
  const toggle = page.locator('#study-library-toggle');
  await toggle.click(); await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  for (const target of [page.locator('#study-new'), page.locator('[data-kind="source"]')]) {
    const dialogPromise = page.waitForEvent('dialog');
    const click = target.click();
    const dialog = await dialogPromise;
    expect(dialog.type()).toBe('confirm'); expect(dialog.message()).toContain('尚未保存');
    await dialog.dismiss(); await click;
    await expect(page.locator('#study-title')).toHaveValue(title);
    await expect(page.locator('[name="field:problem"]')).toHaveValue('PRIVATE SYNTHETIC UNSAVED QUESTION');
    await expect(page.locator('[data-kind="record"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-kind="source"]')).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('#study-save-state')).toContainText('未保存');
  }
});
