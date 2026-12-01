import { expect, test } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await context.route('https://fonts.googleapis.com/**', route => route.abort());
  await context.route('https://fonts.gstatic.com/**', route => route.abort());
  await context.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
});

test('content review filters combine title and type, support empty results and retain the selected item link', async ({ page }) => {
  await page.goto('/content-status/');
  const visibleItems = page.locator('[data-review-title]:visible');
  await expect(visibleItems).toHaveCount(25);
  await page.getByLabel('内容类型').selectOption('lab');
  await expect(visibleItems).toHaveCount(3);
  await page.getByLabel('搜索内容').fill('Python');
  await expect(visibleItems).toHaveCount(1);
  await expect(page.locator('#review-count')).toHaveText('1 / 25 项');
  await expect(visibleItems.getByRole('link', { name: '审核', exact: true })).toHaveAttribute('href', '/content-status/review/?item=lab%3Apython');
  const details = visibleItems.locator('details');
  await expect(details).not.toHaveAttribute('open', '');
  await details.locator('summary').focus(); await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(details).toContainText('src/pages/labs/python.astro');
  await page.getByLabel('搜索内容').fill('没有这个教学内容');
  await expect(visibleItems).toHaveCount(0); await expect(page.locator('#review-empty')).toBeVisible();
  await page.getByLabel('搜索内容').fill(''); await page.getByLabel('内容类型').selectOption('all');
  await expect(visibleItems).toHaveCount(25); await expect(page.locator('#review-empty')).toBeHidden();
});

test('review worksheet keeps findings visible while evidence and restore controls expand on demand', async ({ page }) => {
  await page.goto('/content-status/review/');
  await expect(page.locator('#review-reviewer')).toBeVisible();
  await expect(page.locator('.worksheet-basis')).not.toHaveAttribute('open', '');
  await page.locator('.worksheet-basis > summary').focus(); await page.keyboard.press('Space');
  await expect(page.locator('#review-basis-current')).toBeVisible();
  await expect(page.locator('#review-import')).not.toHaveAttribute('open', '');
  await page.locator('#review-import > summary').click();
  await expect(page.locator('#review-import-file')).toBeVisible();
  await expect(page.locator('#review-conclusion-state')).toContainText('未登记');
});

test('record import tools open with keyboard, deep links and file selection without hiding the editor', async ({ page }) => {
  await page.goto('/learning/records/');
  const imports = page.locator('#study-result-import');
  const backup = page.locator('#study-backup-import');
  await expect(imports).not.toHaveAttribute('open', ''); await expect(backup).not.toHaveAttribute('open', '');
  await imports.locator(':scope > summary').focus(); await page.keyboard.press('Enter');
  await expect(page.locator('#study-result-file')).toBeVisible();
  await imports.locator(':scope > summary').click();
  await page.locator('#study-result-file').setInputFiles({ name: 'invalid-result.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(imports).toHaveAttribute('open', '');
  await expect(page.locator('#study-result-apply')).toBeDisabled();
  await expect(page.locator('#study-title')).toBeVisible();
  await page.goto('/learning/records/#study-backup-import');
  await expect(backup).toHaveAttribute('open', '');
  await expect(page.locator('#study-backup-file')).toBeVisible();
});

test('long saved task titles wrap inside the mobile learning card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = 'engineering-reference-'.repeat(9);
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: { userId: 'local-layout-fixture' } } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [{ kind: 'record', id: 'record-11111111-1111-4111-8111-111111111111', title, updatedAt: '2026-10-25T01:00:00Z', fields: { nextTask: '核对输入', doneWhen: '保留实际输出' } }], cursor: null } }));
  await page.goto('/learning/');
  await expect(page.locator('#next-task-title')).toHaveText(title);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for (const theme of ['light', 'dark']) {
  test(`learning and review workspaces fit mobile and desktop in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem('simulearn-theme', value), theme);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ['/learning/', '/learning/start/', '/learning/records/', '/content-status/', '/content-status/review/']) {
        await page.goto(path);
        await expect(page.locator('h1')).toBeVisible();
        const size = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
        expect(size.content, `${path} at ${width}px`).toBeLessThanOrEqual(size.width);
      }
    }
    expect(errors).toEqual([]);
  });
}
