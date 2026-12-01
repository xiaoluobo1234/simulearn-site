import { expect, test, type Download, type Page } from '@playwright/test';

const PAGE = '/learning/records/';
const recordId = 'record-66666666-6666-4666-8666-666666666666';
const owner = { userId: 'synthetic-body-disclosure-owner' };
const forbiddenWrites = new WeakMap<Page, string[]>();
const normalize = (text: string) => text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
const literal = (text: string) => normalize(text).split('\n').map(line => `    ${line}`).join('\n');

test.beforeEach(async ({ page, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Synthetic draft and AI fixtures stay on loopback.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const writes: string[] = []; forbiddenWrites.set(page, writes);
  page.on('request', request => {
    const path = new URL(request.url()).pathname, method = request.method();
    if (path.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !(path === '/api/study/organize' && method === 'POST')) writes.push(`${method} ${path}`);
  });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname, method = route.request().method();
    if (path === '/api/study/organize' && method === 'POST') return route.fulfill({ status: 503, json: { ok: false, error: 'No synthetic AI responder configured.' } });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) return route.fulfill({ status: 405, json: { ok: false, error: 'Body-disclosure tests must not write account data.' } });
    return route.continue();
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/api/auth/csrf-token', route => route.fulfill({ json: { ok: true, token: 'synthetic-body-disclosure-token' } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [], cursor: null } }));
});

test.afterEach(async ({ page }) => { expect(forbiddenWrites.get(page) || []).toEqual([]); });

async function signedIn(page: Page) {
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: owner } }));
}
async function downloaded(download: Download) {
  const stream = await download.createReadStream(); expect(stream).not.toBeNull();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
async function exported(page: Page, format: 'json' | 'md' = 'json') {
  const pending = page.waitForEvent('download');
  await page.locator(format === 'json' ? '#study-export-json' : '#study-export').click();
  return downloaded(await pending);
}
function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

test('mobile keeps core fields before a keyboard disclosure while desktop and source/note bodies remain visible', async ({ page }) => {
  await page.goto(PAGE);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('simulearn-theme', value), theme);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 }); await page.goto(PAGE);
      if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      else await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
      const toggle = page.locator('#study-body-toggle');
      await expect(toggle).toBeVisible(); await expect(toggle).toHaveAttribute('type', 'button');
      await expect(toggle).toHaveAttribute('aria-controls', 'study-body-content');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#study-body-content')).toBeHidden();
      await expect(page.locator('[name="field:raw"]')).toHaveCount(1);
      await expect(page.locator('[name="field:body"]')).toHaveCount(1);
      const core = page.locator('[data-section="record"] > .study-quick-grid > label');
      await expect(core).toHaveCount(3);
      const output = await page.locator('[name="field:actualOutput"]').boundingBox(), section = await page.locator('#study-body-section').boundingBox();
      expect(output).not.toBeNull(); expect(section).not.toBeNull(); expect(output!.y + output!.height).toBeLessThan(section!.y);
      const clean = await page.locator('#study-save-state').innerText();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await toggle.focus(); await page.keyboard.press('Enter');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#study-body')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.keyboard.press('Space');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#study-save-state')).toHaveText(clean);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('#study-body-toggle')).toBeHidden();
  await expect(page.locator('#study-body')).toBeVisible();
  await expect(page.locator('[name="field:raw"]')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#study-body-content')).toBeHidden();
  for (const [kind, heading] of [['source', '资料补充说明'], ['note', '知识笔记正文']]) {
    await page.locator(`[data-kind="${kind}"]`).click();
    await expect(page.locator('#study-body-heading')).toHaveText(heading);
    await expect(page.locator('#study-body-toggle')).toBeHidden();
    await expect(page.locator('#study-body-content')).toBeVisible();
    await expect(page.locator('#study-body')).toBeVisible();
    await expect(page.locator('[name="field:raw"]')).toBeHidden();
    await expect(page.locator('#study-organize')).toBeHidden();
  }
  await page.locator('[data-kind="record"]').click();
  await expect(page.locator('#study-body-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#study-body-content')).toBeHidden();
});

test('API and backup raw/draft bytes export from a closed body and survive reopening, resizing and new items', async ({ page }) => {
  const fields = { raw: 'PRIVATE RAW\r\n<script>never execute</script>\r原始转写', body: '# PRIVATE DRAFT\r\n<img src=x onerror="never_execute()">\r仍待本人核对' };
  const item = { id: recordId, kind: 'record', title: '合成正文恢复记录', fields, sourceIds: [], noteIds: [], learningStatus: 'introduced', reviewStatus: 'draft', visibility: 'private', revision: 2 };
  await signedIn(page);
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: new URL(route.request().url()).searchParams.get('kind') === 'record' ? [item] : [], cursor: null } }));
  await page.route(`**/api/study/items/${recordId}`, route => route.fulfill({ json: { ok: true, item } }));
  await page.goto(`${PAGE}?id=${recordId}`);
  await expect(page.locator('#study-title')).toHaveValue(item.title);
  await expect(page.locator('#study-body-content')).toBeHidden();
  await expect(page.locator('#study-body-content-badge')).toBeVisible();
  await expect(page.locator('#study-body-content-badge')).toHaveText('含内容');
  expect(JSON.parse(await exported(page)).item.fields).toEqual(fields);
  const apiMarkdown = normalize(await exported(page, 'md'));
  expect(apiMarkdown).toContain(normalize(fields.raw)); expect(apiMarkdown).toContain(normalize(fields.body));
  await page.locator('#study-body-toggle').click();
  await expect(page.locator('[name="field:raw"]')).toHaveValue(normalize(fields.raw));
  await expect(page.locator('#study-body')).toHaveValue(normalize(fields.body));
  await expect(page.locator('#study-body-content script, #study-body-content img')).toHaveCount(0);
  await page.locator('#study-body-toggle').click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('#study-body')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#study-body-content')).toBeHidden();
  expect(JSON.parse(await exported(page)).item.fields).toEqual(fields);
  await page.locator('#study-new').click();
  await expect(page.locator('#study-body-content-badge')).toBeHidden();
  await expect(page.locator('#study-body')).toHaveValue('');
  await expect(page.locator('[name="field:raw"]')).toHaveValue('');
  const main = { kind: 'record', title: '合成备份正文', fields, sourceIds: [], noteIds: [], learningStatus: 'independent', reviewStatus: 'reviewed', visibility: 'public' };
  await page.locator('#study-backup-file').setInputFiles({ name: 'synthetic-body-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'simulearn-study-v1', item: main, references: [] })) });
  await expect(page.locator('#study-backup-apply')).toBeEnabled(); await page.locator('#study-backup-apply').click();
  await expect(page.locator('#study-body-content')).toBeHidden();
  await expect(page.locator('#study-body-content-badge')).toBeVisible();
  const restored = JSON.parse(await exported(page));
  expect(restored.item.fields).toMatchObject(fields);
  expect(restored.item).toMatchObject({ learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private' });
  const backupMarkdown = await exported(page, 'md');
  expect(backupMarkdown).toContain(literal(fields.raw)); expect(backupMarkdown).toContain(literal(fields.body));
  await page.locator('#study-body-toggle').click();
  await expect(page.locator('#study-body')).toHaveValue(normalize(fields.body));
  await expect(page.locator('[name="field:raw"]')).toHaveValue(normalize(fields.raw));
});

test('mock AI stays a preview until explicit application opens the draft and keeps raw text and learning state', async ({ page }) => {
  await signedIn(page);
  const calls: { raw?: string; expectedOwner?: string }[] = [];
  await page.route('**/api/study/organize', route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, draft: 'SYNTHETIC AI PROPOSAL — pending human checks' } });
  });
  await page.goto(PAGE); await expect(page.locator('#study-auth')).toContainText('账户已连接');
  await page.locator('[name="field:problem"]').fill('SYNTHETIC QUESTION: 未运行实验');
  await page.locator('#study-status-toggle').click();
  await page.locator('[name="learningStatus"]').selectOption('introduced');
  await page.locator('[name="reviewStatus"]').selectOption('pending');
  await page.locator('[name="visibility"]').selectOption('pending');
  await page.locator('#study-body-toggle').click();
  const raw = 'PRIVATE ORIGINAL RAW\n实际输出尚未产生';
  await page.locator('[name="field:raw"]').fill(raw);
  await page.locator('#study-body').fill('ORIGINAL MANUAL DRAFT');
  await page.locator('#study-organize').click();
  await expect(page.locator('#study-ai-dialog')).toBeVisible();
  await expect(page.locator('#study-body')).toHaveValue('ORIGINAL MANUAL DRAFT');
  await expect(page.locator('[name="field:raw"]')).toHaveValue(raw);
  await expect(page.locator('[name="reviewStatus"]')).toHaveValue('pending');
  await page.locator('#study-ai-draft').fill('MANUALLY CHECKED SYNTHETIC AI DRAFT');
  await page.locator('#study-apply-ai').click();
  await expect(page.locator('#study-ai-dialog')).toBeHidden();
  await expect(page.locator('#study-body-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#study-body')).toBeVisible(); await expect(page.locator('#study-body')).toBeFocused();
  await expect(page.locator('#study-body')).toHaveValue('MANUALLY CHECKED SYNTHETIC AI DRAFT');
  await expect(page.locator('[name="field:raw"]')).toHaveValue(raw);
  await expect(page.locator('[name="learningStatus"]')).toHaveValue('introduced');
  await expect(page.locator('[name="reviewStatus"]')).toHaveValue('draft');
  await expect(page.locator('[name="visibility"]')).toHaveValue('private');
  await expect(page.locator('#study-save-state')).toContainText('未保存');
  expect(calls).toHaveLength(1); expect(calls[0].raw).toContain(raw); expect(calls[0].expectedOwner).toBe(owner.userId);
});

test('failure and stale-response notices remain visible when the body is closed during an AI request', async ({ page }) => {
  await signedIn(page);
  const failure = deferred(), stale = deferred(); let calls = 0;
  await page.route('**/api/study/organize', async route => {
    const index = ++calls;
    await (index === 1 ? failure.promise : stale.promise);
    if (index === 1) return route.fulfill({ status: 503, json: { ok: false, error: 'SYNTHETIC ORGANIZE FAILURE' } });
    return route.fulfill({ json: { ok: true, draft: 'STALE SYNTHETIC DRAFT MUST NOT APPLY' } });
  });
  try {
    await page.goto(PAGE); await expect(page.locator('#study-auth')).toContainText('账户已连接');
    await page.locator('[name="field:problem"]').fill('SYNTHETIC FIRST QUESTION');
    await page.locator('#study-body-toggle').click(); await page.locator('#study-body').fill('KEEP MANUAL DRAFT');
    await page.locator('#study-organize').click(); await expect.poll(() => calls).toBe(1);
    await page.locator('#study-body-toggle').click();
    await expect(page.locator('#study-body-content')).toBeHidden();
    await expect(page.locator('#study-ai-status')).toBeVisible();
    failure.release();
    await expect(page.locator('#study-ai-status')).toContainText('SYNTHETIC ORGANIZE FAILURE');
    await expect(page.locator('#study-ai-status')).toBeVisible(); await expect(page.locator('#study-ai-dialog')).toBeHidden();
    await expect(page.locator('#study-body')).toHaveValue('KEEP MANUAL DRAFT');
    await page.locator('#study-body-toggle').click(); await expect(page.locator('#study-organize')).toBeEnabled();
    await page.locator('#study-organize').click(); await expect.poll(() => calls).toBe(2);
    await page.locator('#study-body-toggle').click();
    await page.locator('[name="field:problem"]').fill('UPDATED QUESTION WHILE SYNTHETIC AI WAS PENDING');
    stale.release();
    await expect(page.locator('#study-ai-status')).toContainText('旧整理建议未应用');
    await expect(page.locator('#study-ai-status')).toBeVisible();
    await expect(page.locator('#study-body-content')).toBeHidden();
    await expect(page.locator('#study-ai-dialog')).toBeHidden();
    await expect(page.locator('#study-body')).toHaveValue('KEEP MANUAL DRAFT');
  } finally { failure.release(); stale.release(); }
});

test('cancelling AI preview restores reachable focus for both closed and open body panels', async ({ page }) => {
  await signedIn(page);
  const waiting = deferred(); let calls = 0;
  await page.route('**/api/study/organize', async route => {
    calls++; await waiting.promise;
    return route.fulfill({ json: { ok: true, draft: 'SYNTHETIC CANCELLED PROPOSAL' } });
  });
  try {
    await page.goto(PAGE); await expect(page.locator('#study-auth')).toContainText('账户已连接');
    await page.locator('[name="field:problem"]').fill('SYNTHETIC CANCELLATION QUESTION');
    await page.locator('#study-body-toggle').click();
    await page.locator('[name="field:raw"]').fill('KEEP RAW TEXT'); await page.locator('#study-body').fill('KEEP ORIGINAL BODY');
    await page.locator('#study-organize').click(); await expect.poll(() => calls).toBe(1);
    await page.locator('#study-body-toggle').click(); waiting.release();
    await expect(page.locator('#study-ai-dialog')).toBeVisible();
    await page.locator('#study-ai-dialog').getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.locator('#study-ai-dialog')).toBeHidden();
    await expect(page.locator('#study-body-toggle')).toBeFocused();
    await expect(page.locator('#study-body-content')).toBeHidden();
    await expect(page.locator('#study-body')).toHaveValue('KEEP ORIGINAL BODY');
    await page.locator('#study-body-toggle').click();
    await expect(page.locator('#study-organize')).toBeEnabled(); await page.locator('#study-organize').click();
    await expect(page.locator('#study-ai-dialog')).toBeVisible();
    await page.locator('#study-ai-dialog').getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.locator('#study-ai-dialog')).toBeHidden(); await expect(page.locator('#study-organize')).toBeFocused();
    await expect(page.locator('#study-organize')).toBeVisible();
    await expect(page.locator('#study-body')).toHaveValue('KEEP ORIGINAL BODY');
    await expect(page.locator('[name="field:raw"]')).toHaveValue('KEEP RAW TEXT');
    expect(calls).toBe(2);
  } finally { waiting.release(); }
});
