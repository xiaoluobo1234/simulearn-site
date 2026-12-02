import { expect, test } from '@playwright/test';

// UI-only release fixtures exercise existing main routes, never production data.
test.beforeEach(async ({ context, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Synthetic learning records stay on loopback.');
  await context.route('https://fonts.googleapis.com/**', route => route.abort());
  await context.route('https://fonts.gstatic.com/**', route => route.abort());
  await context.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
});

test('overview uses existing main destinations and leaves its practice template proposed', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  await page.goto('/learning/');
  await expect(page.getByText('项目状态 · 拟开展')).toBeVisible();
  await expect(page.locator('.hero-actions a').first()).toHaveAttribute('href', '/learning/records/');
  await expect(page.locator('.project-actions a').first()).toHaveAttribute('href', '/learning/records?project=csv-checker');
  await expect(page.locator('.project-actions a[download]')).toHaveAttribute('href', '/downloads/csv-checker-sample.csv');
  const paths = await page.locator('.study-overview a').evaluateAll(links => links.map(link => new URL((link as HTMLAnchorElement).href).pathname));
  const existing = new Set(['/', '/learning/', '/learning/records', '/learning/records/', '/login', '/downloads/csv-checker-sample.csv', '/domains/tools/kp/file-io', '/domains/tools/kp/error-handling', '/domains/tools/kp/functions', '/domains/tools/kp/loops-for-while', '/tools', '/cases', '/failures']);
  expect(paths.filter(path => !existing.has(path))).toEqual([]);
  expect(writes).toEqual([]);
});

test('weekly plan and task detail expand with the keyboard while the primary action stays visible', async ({ page }) => {
  await page.goto('/learning/');
  const plan = page.locator('.learning-plan');
  await expect(plan.locator('.week-card').first()).toBeHidden();
  await plan.locator(':scope > summary').focus();
  await page.keyboard.press('Enter');
  await expect(plan.locator('.week-card')).toHaveCount(4);
  await expect(plan.locator('.week-card').first()).toBeVisible();
  await page.keyboard.press('Space');
  await expect(plan.locator('.week-card').first()).toBeHidden();
  const task = page.locator('.task-detail');
  await task.locator('summary').focus(); await page.keyboard.press('Enter');
  await expect(task.locator('.completion')).toBeVisible();
  await expect(page.locator('.hero-actions a').first()).toBeVisible();
});

test('recent records retain the existing account read flow and render saved text literally', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: { userId: 'local-interface-release' } } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [{ id: 'record-11111111-1111-4111-8111-111111111111', title: '<img src=x onerror=alert(1)>保存的尝试', fields: { nextTask: '下一次只核对表头' }, updatedAt: '2026-12-02T01:00:00Z' }], cursor: null } }));
  await page.goto('/learning/');
  await expect(page.locator('#desk-title')).toHaveText('已保存 1 条学习记录');
  await expect(page.locator('#recent-records a')).toHaveAttribute('href', '/learning/records?id=record-11111111-1111-4111-8111-111111111111');
  await expect(page.locator('#recent-records')).toContainText('<img src=x onerror=alert(1)>保存的尝试');
  await expect(page.locator('#recent-records')).toContainText('下一次只核对表头');
  await expect(page.locator('#recent-records img')).toHaveCount(0);
  expect(writes).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  test(`learning overview fits mobile and desktop in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('simulearn-theme', value), theme);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    for (const width of [360, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/learning/');
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.hero-actions a').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.locator('.learning-plan > summary').click();
      await expect(page.locator('.week-card').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    expect(errors).toEqual([]);
  });
}
