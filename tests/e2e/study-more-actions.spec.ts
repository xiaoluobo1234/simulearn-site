import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PAGE = '/learning/records/';
const writesByPage = new WeakMap<Page, string[]>();
const recordId = 'record-33333333-3333-4333-8333-333333333333';
const output = 'SYNTHETIC MORE-ACTIONS PREVIEW — not a real Python execution';
const original = JSON.stringify({
  schemaVersion: 1, executor: '用户当前浏览器 WebWorker', state: 'succeeded',
  code: readFileSync('public/downloads/python-lab/csv_check.py', 'utf8'),
  input: readFileSync('public/downloads/csv-checker/non-numeric.csv', 'utf8'),
  stdout: output, stderr: '', value: '',
  environment: 'CPython 3.14.2 · Pyodide 314.0.7 · WebAssembly / WebWorker',
  startedAt: '2026-10-25T01:00:00.000Z', finishedAt: '2026-10-25T01:00:01.000Z', elapsedMs: 1000,
  limitation: 'Synthetic local UI fixture. This file is not evidence of an actual execution.',
});

test.beforeEach(async ({ page, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Synthetic import fixtures stay on loopback.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const writes: string[] = []; writesByPage.set(page, writes);
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  await page.route('**/api/**', route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.fulfill({ status: 405, json: { ok: false, error: 'More-actions tests must not write API data.' } });
    return route.continue();
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [], cursor: null } }));
});

test.afterEach(async ({ page }) => { expect(writesByPage.get(page) || []).toEqual([]); });

async function selectResult(page: Page) {
  await page.locator('#study-result-file').setInputFiles({ name: 'synthetic-more-actions-result.json', mimeType: 'application/json', buffer: Buffer.from(original) });
  await expect(page.locator('#study-result-apply')).toBeEnabled();
}

test('mobile more actions start collapsed with the editor first and fit 360px in both themes', async ({ page }) => {
  await page.goto(PAGE);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('simulearn-theme', value), theme);
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto(PAGE);
    if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    else await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('#study-auth')).toContainText('登录后');
    const more = page.locator('#study-more-toggle');
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute('type', 'button');
    await expect(more).toHaveAttribute('aria-controls', 'study-import-tools');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#study-import-tools')).toBeHidden();
    await expect(page.locator('#study-title')).toBeVisible();
    const title = await page.locator('#study-title').boundingBox();
    expect(title).not.toBeNull(); expect(title!.y).toBeLessThan(450);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await more.click();
    await expect(page.locator('#study-import-tools')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test('keyboard disclosure and Escape restore focus without changing the dirty editor', async ({ page }) => {
  await page.goto(PAGE);
  const more = page.locator('#study-more-toggle');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  const title = 'PRIVATE SYNTHETIC DIRTY MORE-ACTIONS TITLE';
  await page.locator('#study-title').fill(title);
  await page.locator('[name="field:problem"]').fill('PRIVATE SYNTHETIC UNSAVED QUESTION');
  const dirtyState = await page.locator('#study-save-state').innerText();
  await more.focus(); await page.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-import-tools')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await page.locator('#study-result-import > summary').click();
  await page.locator('#study-result-file').focus();
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-import-tools')).toBeHidden();
  await expect(more).toBeFocused();
  await expect(page.locator('#study-title')).toHaveValue(title);
  await expect(page.locator('[name="field:problem"]')).toHaveValue('PRIVATE SYNTHETIC UNSAVED QUESTION');
  await expect(page.locator('#study-save-state')).toHaveText(dirtyState);
});

test('both import deep links and selecting a hidden file reveal the outer panel and requested tool', async ({ page }) => {
  for (const id of ['study-result-import', 'study-backup-import']) {
    await page.goto(`${PAGE}#${id}`);
    await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#study-import-tools')).toBeVisible();
    await expect(page.locator(`#${id}`)).toHaveAttribute('open', '');
  }
  await page.locator('#study-more-toggle').click();
  await page.evaluate(() => { location.hash = 'study-result-import'; });
  await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-result-file')).toBeVisible();
  await page.locator('#study-more-toggle').click();
  await page.evaluate(() => { location.hash = 'study-backup-import'; });
  await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-backup-file')).toBeVisible();
  for (const [input, tool] of [['study-result-file', 'study-result-import'], ['study-backup-file', 'study-backup-import']]) {
    await page.locator('#study-more-toggle').click();
    await expect(page.locator('#study-import-tools')).toBeHidden();
    await page.locator(`#${input}`).setInputFiles({ name: 'synthetic-invalid-preview.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
    await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`#${tool}`)).toHaveAttribute('open', '');
    await expect(page.locator(`#${input}`)).toBeVisible();
  }
  await expect(page.locator('#study-save-state')).toHaveText('尚未保存');
});

test('a valid CSV preview stays clean and survives closing more actions and changing desktop breakpoints', async ({ page }) => {
  const runtimes: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/vendor/pyodide/')) runtimes.push(request.url()); });
  await page.goto(PAGE);
  await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'false');
  await selectResult(page);
  await expect(page.locator('#study-import-tools')).toBeVisible();
  await expect(page.locator('#study-result-preview')).toBeVisible();
  await expect(page.locator('#study-result-metadata')).toContainText('未经核验');
  await expect(page.locator('#study-result-stdout')).toHaveText(output);
  await expect(page.locator('#study-title')).toHaveValue('');
  await expect(page.locator('#study-save-state')).toHaveText('尚未保存');
  const more = page.locator('#study-more-toggle');
  await more.click();
  await expect(page.locator('#study-import-tools')).toBeHidden();
  await expect(page.locator('#study-result-preview')).toHaveJSProperty('hidden', false);
  await more.click();
  await expect(page.locator('#study-result-preview')).toBeVisible();
  await expect(page.locator('#study-result-original')).toHaveText(original);
  await more.click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(more).toBeHidden();
  await expect(page.locator('#study-import-tools')).toBeVisible();
  await expect(page.locator('#study-result-preview')).toBeVisible();
  await page.locator('#study-result-file').focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-import-tools')).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await expect(page.locator('#study-result-apply')).toBeEnabled();
  await expect(page.locator('#study-result-original')).toHaveText(original);
  await expect(page.locator('#study-title')).toHaveValue('');
  await expect(page.locator('#study-save-state')).toHaveText('尚未保存');
  expect(runtimes).toEqual([]);
});

test('saved result sources remain discoverable from the outer badge and clear when a new item is opened', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  const item = {
    id: recordId, kind: 'record', title: '合成已保存记录：含导入来源', revision: 2,
    fields: { csvResultOriginal: original, csvResultMetadata: '{"trust":"unverified-imported-file"}' },
    sourceIds: [], noteIds: [], learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private',
  };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: { userId: 'synthetic-more-actions-owner' } } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: new URL(route.request().url()).searchParams.get('kind') === 'record' ? [item] : [], cursor: null } }));
  await page.route(`**/api/study/items/${recordId}`, route => route.fulfill({ json: { ok: true, item } }));
  await page.goto(`${PAGE}?id=${recordId}`);
  await expect(page.locator('#study-title')).toHaveValue(item.title);
  await expect(page.locator('#study-save-state')).toContainText('修订 2');
  await expect(page.locator('#study-more-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-more-badge')).toBeVisible();
  await expect(page.locator('#study-more-badge')).toHaveText('含导入来源');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.locator('#study-more-toggle').click();
  await expect(page.locator('#study-result-badge')).toBeVisible();
  await page.locator('#study-result-import > summary').click();
  await page.locator('#study-result-retained > summary').click();
  await expect(page.locator('#study-result-retained-original')).toBeVisible();
  await expect(page.locator('#study-result-retained-original')).toHaveText(original);
  await expect(page.locator('#study-result-retained-metadata')).toContainText('unverified-imported-file');
  await page.locator('#study-new').click();
  await expect(page.locator('#study-title')).toHaveValue('');
  await expect(page.locator('#study-more-badge')).toBeHidden();
  await expect(page.locator('#study-result-badge')).toBeHidden();
  const backup = JSON.stringify({ format: 'simulearn-study-v1', item: { kind: 'record', title: 'Synthetic backup without references', fields: { body: 'SYNTHETIC BACKUP SOURCE' }, sourceIds: [], noteIds: [], learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private' }, references: [] });
  await page.locator('#study-backup-file').setInputFiles({ name: 'synthetic-empty-references.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await expect(page.locator('#study-backup-apply')).toBeEnabled();
  await page.locator('#study-backup-apply').click();
  await expect(page.locator('#study-title')).toHaveValue('Synthetic backup without references');
  await expect(page.locator('#study-backup-retained-summary')).toContainText('0 份未绑定');
  await expect(page.locator('#study-backup-badge')).toBeHidden();
  await page.locator('#study-more-toggle').click();
  await expect(page.locator('#study-more-badge')).toBeVisible();
  await expect(page.locator('#study-more-badge')).toHaveText('含导入来源');
});
