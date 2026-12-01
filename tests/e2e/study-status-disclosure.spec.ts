import { expect, test, type Download, type Page } from '@playwright/test';

const PAGE = '/learning/records/';
const recordId = 'record-77777777-7777-4777-8777-777777777777';
const owner = { userId: 'synthetic-status-disclosure-owner' };
const forbiddenWrites = new WeakMap<Page, string[]>();
const allowedMocks = new WeakMap<Page, Set<string>>();
type Statuses = { learningStatus: string; reviewStatus: string; visibility: string };
const initial: Statuses = { learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private' };

test.beforeEach(async ({ page, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Synthetic status fixtures stay on loopback.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const writes: string[] = []; forbiddenWrites.set(page, writes); allowedMocks.set(page, new Set());
  page.on('request', request => {
    const path = new URL(request.url()).pathname, method = request.method(), key = `${method} ${path}`;
    if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !allowedMocks.get(page)?.has(key)) writes.push(key);
  });
  await page.route('**/api/**', route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.fulfill({ status: 405, json: { ok: false, error: 'This test only permits explicitly mocked writes.' } });
    return route.continue();
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/api/auth/csrf-token', route => route.fulfill({ json: { ok: true, token: 'synthetic-status-disclosure-token' } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [], cursor: null } }));
});

test.afterEach(async ({ page }) => { expect(forbiddenWrites.get(page) || []).toEqual([]); });

function allowMock(page: Page, method: string, path: string) { allowedMocks.get(page)!.add(`${method} ${path}`); }
async function textOf(download: Download) {
  const stream = await download.createReadStream(); expect(stream).not.toBeNull();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
async function exported(page: Page, format: 'json' | 'md' = 'json') {
  const pending = page.waitForEvent('download'); await page.locator(format === 'json' ? '#study-export-json' : '#study-export').click();
  return textOf(await pending);
}
async function expectStatuses(page: Page, expected: Statuses) {
  for (const [name, value] of Object.entries(expected)) {
    const field = page.locator(`#study-form [name="${name}"]`);
    await expect(field).toHaveCount(1); await expect(field).toBeEnabled(); await expect(field).toHaveValue(value);
  }
}
async function connectItem(page: Page, statuses: Statuses, fields: Record<string, string> = { body: 'SYNTHETIC STATUS FIXTURE' }) {
  const item = { id: recordId, kind: 'record', title: '合成状态记录', fields, sourceIds: [], noteIds: [], revision: 3, createdAt: '2026-10-24T01:00:00.000Z', updatedAt: '2026-10-25T01:00:00.000Z', ...statuses };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: owner } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: new URL(route.request().url()).searchParams.get('kind') === 'record' ? [item] : [], cursor: null } }));
  await page.route(`**/api/study/items/${recordId}`, route => route.fulfill({ json: { ok: true, item } }));
  return item;
}

test('all mobile content kinds start with compact status controls and earlier save/export actions in both themes', async ({ page }) => {
  await page.goto(PAGE);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('simulearn-theme', value), theme);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 }); await page.goto(PAGE);
      if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      else await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
      const toggle = page.locator('#study-status-toggle');
      await expect(toggle).toBeVisible(); await expect(toggle).toHaveAttribute('type', 'button');
      await expect(toggle).toHaveAttribute('aria-controls', 'study-status-content');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#study-status-content')).toBeHidden();
      await expectStatuses(page, initial);
      await expect(page.locator('#study-save')).toBeVisible(); await expect(page.locator('#study-export-json')).toBeVisible();
      const collapsedTop = await page.locator('.study-editor-actions').evaluate(node => node.getBoundingClientRect().top + scrollY);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await toggle.click();
      await expect(page.locator('#study-status-content')).toBeVisible();
      const expandedTop = await page.locator('.study-editor-actions').evaluate(node => node.getBoundingClientRect().top + scrollY);
      expect(expandedTop - collapsedTop).toBeGreaterThan(100);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await toggle.click();
    }
  }
  for (const kind of ['source', 'note', 'record']) {
    await page.locator(`[data-kind="${kind}"]`).click();
    await expect(page.locator('#study-status-toggle')).toBeVisible();
    await expect(page.locator('#study-status-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#study-status-content')).toBeHidden();
    await expectStatuses(page, initial);
  }
});

test('keyboard disclosure is clean and selected values, focus and expansion survive desktop round trips', async ({ page }) => {
  await page.goto(PAGE);
  const toggle = page.locator('#study-status-toggle');
  const clean = await page.locator('#study-save-state').innerText();
  await toggle.focus(); await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Space'); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-save-state')).toHaveText(clean);
  await page.keyboard.press('Enter');
  const chosen = { learningStatus: 'explain', reviewStatus: 'pending', visibility: 'pending' };
  for (const [name, value] of Object.entries(chosen)) await page.locator(`[name="${name}"]`).selectOption(value);
  const dirty = await page.locator('#study-save-state').innerText();
  await toggle.click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(toggle).toBeHidden(); await expect(page.locator('#study-status-content')).toBeVisible();
  await expectStatuses(page, chosen);
  await page.locator('[name="learningStatus"]').focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await expect(toggle).toBeFocused();
  await expectStatuses(page, chosen);
  await toggle.click(); await page.locator('[name="reviewStatus"]').focus();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-status-content')).toBeVisible();
  await expectStatuses(page, chosen); await expect(page.locator('#study-save-state')).toHaveText(dirty);
});

test('closed API statuses export unchanged while restored backup declarations reset to private drafts', async ({ page }) => {
  const statuses = { learningStatus: 'independent', reviewStatus: 'pending', visibility: 'pending' };
  const item = await connectItem(page, statuses);
  await page.goto(`${PAGE}?id=${recordId}`); await expect(page.locator('#study-title')).toHaveValue(item.title);
  await expect(page.locator('#study-status-content')).toBeHidden(); await expectStatuses(page, statuses);
  const json = JSON.parse(await exported(page)); expect(json.item).toMatchObject(statuses);
  const md = await exported(page, 'md');
  expect(md).toContain('个人学习状态：能独立修改并复现'); expect(md).toContain('内容审核状态：待复核'); expect(md).toContain('公开状态：待公开');
  const declared = { ...item, title: '合成备份状态声明', reviewStatus: 'reviewed', visibility: 'public' };
  await page.locator('#study-backup-file').setInputFiles({ name: 'synthetic-status-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'simulearn-study-v1', item: declared, references: [] })) });
  await expect(page.locator('#study-backup-apply')).toBeEnabled(); await page.locator('#study-backup-apply').click();
  await expect(page.locator('#study-status-content')).toBeHidden(); await expectStatuses(page, initial);
  const restored = JSON.parse(await exported(page)); expect(restored.item).toMatchObject(initial);
  expect(JSON.parse(restored.item.fields.studyBackupArchive).imports[0].declaredItem).toMatchObject({ learningStatus: 'independent', reviewStatus: 'reviewed', visibility: 'public' });
  const restoredMd = await exported(page, 'md');
  expect(restoredMd).toContain('个人学习状态：未开始'); expect(restoredMd).toContain('内容审核状态：草稿'); expect(restoredMd).toContain('公开状态：私人');
});

test('explicit save submits the selected closed statuses and a mocked refusal preserves the editor', async ({ page }) => {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: owner } }));
  const posted: any[] = [];
  allowMock(page, 'POST', '/api/study/items');
  await page.route('**/api/study/items', route => {
    posted.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { ok: false, error: 'SYNTHETIC REJECTED SAVE' } });
  });
  await page.goto(PAGE); await expect(page.locator('#study-auth')).toContainText('账户已连接');
  await page.locator('#study-title').fill('PRIVATE SYNTHETIC UNSAVED STATUS RECORD');
  await page.locator('[name="field:problem"]').fill('SYNTHETIC SAVE REQUEST ONLY');
  await page.locator('#study-status-toggle').click();
  const statuses = { learningStatus: 'explain', reviewStatus: 'pending', visibility: 'pending' };
  for (const [name, value] of Object.entries(statuses)) await page.locator(`[name="${name}"]`).selectOption(value);
  await page.locator('#study-status-toggle').click(); await page.locator('#study-save').click();
  await expect(page.locator('#study-message')).toContainText('SYNTHETIC REJECTED SAVE');
  expect(posted).toHaveLength(1); expect(posted[0].item).toMatchObject(statuses); expect(posted[0].expectedOwner).toBe(owner.userId);
  expect(posted[0].publicConfirmed).toBeUndefined();
  await expect(page.locator('#study-status-content')).toBeHidden(); await expectStatuses(page, statuses);
  await expect(page.locator('#study-title')).toHaveValue('PRIVATE SYNTHETIC UNSAVED STATUS RECORD');
  await expect(page.locator('#study-save-state')).toContainText('保存失败');
  expect(JSON.parse(await exported(page)).item).toMatchObject(statuses);
});

test('reviewed records still require a separate checked public draft before the only mocked publication request', async ({ page }) => {
  const statuses = { learningStatus: 'introduced', reviewStatus: 'reviewed', visibility: 'private' };
  const item = await connectItem(page, statuses, { raw: 'PRIVATE SYNTHETIC RAW', body: 'PRIVATE BODY MUST NOT AUTO-FILL PUBLIC DRAFT' });
  const published: any[] = [];
  allowMock(page, 'PUT', `/api/study/items/${recordId}`);
  await page.route(`**/api/study/items/${recordId}`, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ok: true, item } });
    const body = route.request().postDataJSON(); published.push(body);
    return route.fulfill({ json: { ok: true, item: { ...body.item, id: recordId, revision: 4 } } });
  });
  await page.goto(`${PAGE}?id=${recordId}`); await expect(page.locator('#study-title')).toHaveValue(item.title);
  await expect(page.locator('#study-status-content')).toBeHidden();
  await page.locator('#study-publish').click(); await expect(page.locator('#study-public-dialog')).toBeVisible();
  await expect(page.locator('#study-public-body')).toHaveValue(''); await expect(page.locator('#study-public-confirm')).not.toBeChecked();
  await page.locator('#study-confirm-publish').click(); await expect(page.locator('#study-public-error')).toContainText('本人核对确认');
  await page.locator('#study-public-body').fill('SYNTHETIC PUBLIC DRAFT WITHOUT CONSENT');
  await page.locator('#study-confirm-publish').click(); await expect(page.locator('#study-public-error')).toContainText('本人核对确认');
  expect(published).toEqual([]);
  await page.locator('#study-public-dialog').getByRole('button', { name: '取消', exact: true }).click();
  await expectStatuses(page, statuses); expect(published).toEqual([]);
  await page.locator('#study-publish').click(); await expect(page.locator('#study-public-body')).toHaveValue('');
  await page.locator('#study-public-body').fill('SYNTHETIC PUBLIC DRAFT'); await page.locator('#study-public-confirm').check();
  await page.locator('#study-public-body').fill('SYNTHETIC PUBLIC DRAFT — EDITED');
  await expect(page.locator('#study-public-confirm')).not.toBeChecked(); expect(published).toEqual([]);
  await page.locator('#study-public-confirm').check(); await page.locator('#study-confirm-publish').click();
  await expect(page.locator('#study-public-dialog')).toBeHidden();
  expect(published).toHaveLength(1); expect(published[0]).toMatchObject({ publicConfirmed: true, expectedOwner: owner.userId, revision: 3 });
  expect(published[0].item).toMatchObject({ learningStatus: 'introduced', reviewStatus: 'reviewed', visibility: 'public', fields: { publicBody: 'SYNTHETIC PUBLIC DRAFT — EDITED', raw: item.fields.raw, body: item.fields.body } });
  await expect(page.locator('#study-status-content')).toBeHidden();
  await expectStatuses(page, { ...statuses, visibility: 'public' });
  await page.locator('#study-save').click();
  await expect(page.locator('#study-message')).toContainText('预览公开稿');
  expect(published).toHaveLength(1);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('#study-status-toggle').click();
  await expect(page.locator('[name="visibility"]')).toBeVisible();
  await expect(page.locator('[name="visibility"]')).toHaveValue('public');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('mock AI application resets only review and visibility while learning stays unchanged in the closed status panel', async ({ page }) => {
  const statuses = { learningStatus: 'explain', reviewStatus: 'pending', visibility: 'pending' };
  const item = await connectItem(page, statuses, { problem: 'SYNTHETIC AI QUESTION', raw: 'SYNTHETIC ORIGINAL RAW', body: 'SYNTHETIC MANUAL DRAFT' });
  const calls: any[] = [];
  allowMock(page, 'POST', '/api/study/organize');
  await page.route('**/api/study/organize', route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, draft: 'SYNTHETIC AI PROPOSAL — NOT A REAL MODEL CALL' } });
  });
  await page.goto(`${PAGE}?id=${recordId}`); await expect(page.locator('#study-title')).toHaveValue(item.title);
  await expect(page.locator('#study-status-content')).toBeHidden();
  await page.locator('#study-body-toggle').click(); await page.locator('#study-organize').click();
  await expect(page.locator('#study-ai-dialog')).toBeVisible(); await expectStatuses(page, statuses);
  await page.locator('#study-apply-ai').click();
  await expect(page.locator('#study-ai-dialog')).toBeHidden();
  await expect(page.locator('#study-status-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-status-content')).toBeHidden();
  const applied = { learningStatus: 'explain', reviewStatus: 'draft', visibility: 'private' };
  await expectStatuses(page, applied); expect(JSON.parse(await exported(page)).item).toMatchObject(applied);
  await expect(page.locator('[name="field:raw"]')).toHaveValue(item.fields.raw);
  expect(calls).toHaveLength(1);
});
