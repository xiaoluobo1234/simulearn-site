import { expect, test, type Download, type Page } from '@playwright/test';

const PAGE = '/learning/records/';
const recordId = 'record-55555555-5555-4555-8555-555555555555';
const fieldNames = ['field:recordType', 'field:project', 'field:date', 'field:uncertainties', 'field:evidence'];
const writesByPage = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Synthetic supplement fixtures stay on loopback.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const writes: string[] = []; writesByPage.set(page, writes);
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(request.url());
  });
  await page.route('**/api/**', route => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) return route.fulfill({ status: 405, json: { ok: false, error: 'Supplement tests must not write API data.' } });
    return route.continue();
  });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: null } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: [], cursor: null } }));
});

test.afterEach(async ({ page }) => { expect(writesByPage.get(page) || []).toEqual([]); });

async function textOf(download: Download) {
  const stream = await download.createReadStream(); expect(stream).not.toBeNull();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
async function exported(page: Page) {
  const pending = page.waitForEvent('download'); await page.locator('#study-export-json').click();
  return JSON.parse(await textOf(await pending));
}
async function uniqueFields(page: Page) {
  for (const name of fieldNames) {
    const field = page.locator(`#study-form [name="${name}"]`);
    await expect(field).toHaveCount(1); await expect(field).toBeEnabled();
  }
}
async function confirmAction(page: Page, action: () => Promise<unknown>, accept: boolean) {
  const pending = page.waitForEvent('dialog'); const click = action();
  const dialog = await pending; expect(dialog.type()).toBe('confirm'); expect(dialog.message()).toContain('尚未保存');
  if (accept) await dialog.accept(); else await dialog.dismiss();
  await click;
}

test('mobile starts with the question, attempt and result before collapsed supplemental fields in both themes', async ({ page }) => {
  await page.goto(PAGE);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => localStorage.setItem('simulearn-theme', value), theme);
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 }); await page.goto(PAGE);
      if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      else await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
      const supplement = page.locator('#study-supplement');
      await expect(supplement).toBeVisible(); await expect(supplement).toHaveJSProperty('open', false);
      await uniqueFields(page);
      for (const name of fieldNames) await expect(page.locator(`[name="${name}"]`)).toBeHidden();
      const quickFields = page.locator('[data-section="record"] > .study-quick-grid > label');
      await expect(quickFields).toHaveCount(3);
      expect(await quickFields.evaluateAll(labels => labels.map(label => label.querySelector('[name]')?.getAttribute('name')))).toEqual(['field:problem', 'field:attempts', 'field:actualOutput']);
      const question = await page.locator('[name="field:problem"]').boundingBox();
      const attempt = await page.locator('[name="field:attempts"]').boundingBox();
      const result = await page.locator('[name="field:actualOutput"]').boundingBox();
      const extra = await supplement.boundingBox();
      expect(question).not.toBeNull(); expect(attempt).not.toBeNull(); expect(result).not.toBeNull(); expect(extra).not.toBeNull();
      expect(question!.y).toBeLessThan(attempt!.y); expect(attempt!.y).toBeLessThan(result!.y);
      expect(result!.y + result!.height).toBeLessThanOrEqual(extra!.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await supplement.locator(':scope > summary').click();
      for (const name of fieldNames) await expect(page.locator(`[name="${name}"]`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

test('native keyboard disclosure and desktop round trips preserve the open choice and do not dirty the form', async ({ page }) => {
  await page.goto(PAGE);
  const supplement = page.locator('#study-supplement'), summary = supplement.locator(':scope > summary');
  await expect(supplement).toHaveJSProperty('open', false);
  const state = await page.locator('#study-save-state').innerText();
  await summary.focus(); await page.keyboard.press('Enter');
  await expect(supplement).toHaveJSProperty('open', true);
  await expect(page.locator('[name="field:date"]')).toBeVisible();
  await page.keyboard.press('Space'); await expect(supplement).toHaveJSProperty('open', false);
  await expect(page.locator('#study-save-state')).toHaveText(state);
  await page.keyboard.press('Enter');
  await page.locator('[name="field:date"]').focus();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(supplement).toBeHidden();
  for (const name of fieldNames) await expect(page.locator(`[name="${name}"]`)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(supplement).toBeVisible();
  await expect(supplement).toHaveJSProperty('open', true);
  await expect(page.locator('[name="field:date"]')).toBeVisible();
  await summary.focus(); await page.keyboard.press('Space');
  await expect(supplement).toHaveJSProperty('open', false);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('[name="field:recordType"]')).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(supplement).toHaveJSProperty('open', false);
  await expect(page.locator('[name="field:recordType"]')).toBeHidden();
  await expect(page.locator('#study-save-state')).toHaveText(state);
  await uniqueFields(page);
});

test('API fields, unknown record types and edits export exactly across mobile and desktop layouts', async ({ page }) => {
  const fields = {
    recordType: '  SYNTHETIC UNKNOWN TYPE  ', project: 'PRIVATE PROJECT\r\nORIGINAL LINE', date: ' 2026-10-25 ',
    uncertainties: 'PRIVATE ORIGINAL QUESTION\r\n<script>never execute</script>\r仍未解决',
    evidence: 'https://example.invalid/synthetic-source\r\n<img src=x onerror="never_execute()">\r原始附件说明',
    body: 'SYNTHETIC SOFTWARE ACCEPTANCE ONLY',
  };
  const item = { id: recordId, kind: 'record', title: '合成账户记录：补充字段保留', fields, sourceIds: [], noteIds: [], learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private', revision: 3 };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { ok: true, user: { userId: 'synthetic-supplement-owner' } } }));
  await page.route('**/api/study/items?*', route => route.fulfill({ json: { ok: true, items: new URL(route.request().url()).searchParams.get('kind') === 'record' ? [item] : [], cursor: null } }));
  await page.route(`**/api/study/items/${recordId}`, route => route.fulfill({ json: { ok: true, item } }));
  await page.goto(`${PAGE}?id=${recordId}`);
  await expect(page.locator('#study-title')).toHaveValue(item.title);
  const supplement = page.locator('#study-supplement');
  await expect(supplement).toHaveJSProperty('open', false);
  const date = page.locator('[name="field:date"]'), type = page.locator('[name="field:recordType"]');
  await expect(type).toHaveValue(fields.recordType);
  expect(await type.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).toContain(fields.recordType);
  expect((await exported(page)).item.fields).toEqual(fields);
  await supplement.locator(':scope > summary').click();
  await page.locator('[name="field:project"]').fill('EDITED SYNTHETIC PROJECT');
  await date.fill('2026-10-26');
  const uncertainties = 'EDITED QUESTION\n<script>still plain text</script>\n仍待核对';
  const evidence = 'https://example.invalid/edited-source\n<img src=x onerror="never_execute()">\n第二条来源';
  await page.locator('[name="field:uncertainties"]').fill(uncertainties);
  await page.locator('[name="field:evidence"]').fill(evidence);
  await expect(page.locator('#study-supplement script, #study-supplement img')).toHaveCount(0);
  await supplement.locator(':scope > summary').click();
  const expected = { ...fields, project: 'EDITED SYNTHETIC PROJECT', date: '2026-10-26', uncertainties, evidence };
  expect((await exported(page)).item.fields).toEqual(expected);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(supplement).toBeHidden();
  const dateBox = await date.boundingBox(), problemBox = await page.locator('[name="field:problem"]').boundingBox();
  expect(dateBox).not.toBeNull(); expect(problemBox).not.toBeNull(); expect(dateBox!.y).toBeLessThan(problemBox!.y);
  const desktopQuickFields = page.locator('[data-section="record"] > .study-quick-grid > label');
  await expect(desktopQuickFields).toHaveCount(6);
  expect(await desktopQuickFields.evaluateAll(labels => labels.map(label => label.querySelector('[name]')?.getAttribute('name')))).toEqual(['field:date', 'field:problem', 'field:attempts', 'field:actualOutput', 'field:uncertainties', 'field:evidence']);
  await expect(page.locator('[name="field:uncertainties"]')).toHaveValue(uncertainties);
  await expect(page.locator('[name="field:evidence"]')).toHaveValue(evidence);
  await uniqueFields(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(supplement).toHaveJSProperty('open', false);
  expect((await exported(page)).item.fields).toEqual(expected);
  await expect(page.locator('[name="field:uncertainties"]')).toBeHidden();
  await expect(page.locator('[name="field:evidence"]')).toBeHidden();
  await uniqueFields(page);
});

test('source and note editors stay isolated and a closed supplement never bypasses dirty-switch confirmation', async ({ page }) => {
  await page.goto(PAGE);
  const supplement = page.locator('#study-supplement');
  await supplement.locator(':scope > summary').click();
  await page.locator('[name="field:project"]').fill('PRIVATE RECORD PROJECT');
  await page.locator('[name="field:date"]').fill('2026-10-24');
  await page.locator('[name="field:uncertainties"]').fill('PRIVATE RECORD QUESTION\n仍未解决');
  await page.locator('[name="field:evidence"]').fill('PRIVATE RECORD EVIDENCE\nhttps://example.invalid/private');
  await page.locator('#study-title').fill('PRIVATE UNSAVED RECORD');
  await supplement.locator(':scope > summary').click();
  await confirmAction(page, () => page.locator('[data-kind="source"]').click(), false);
  await expect(page.locator('[data-kind="record"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#study-title')).toHaveValue('PRIVATE UNSAVED RECORD');
  await expect(page.locator('[name="field:project"]')).toHaveValue('PRIVATE RECORD PROJECT');
  await expect(page.locator('[name="field:uncertainties"]')).toHaveValue('PRIVATE RECORD QUESTION\n仍未解决');
  await expect(page.locator('[name="field:evidence"]')).toHaveValue('PRIVATE RECORD EVIDENCE\nhttps://example.invalid/private');
  await expect(supplement).toHaveJSProperty('open', false);
  await confirmAction(page, () => page.locator('[data-kind="source"]').click(), true);
  await expect(supplement).toBeHidden();
  await page.locator('#study-title').fill('SYNTHETIC SOURCE');
  await page.locator('[name="source:project"]').fill('SOURCE PROJECT ONLY');
  const source = await exported(page);
  expect(source.item.kind).toBe('source'); expect(source.item.fields.project).toBe('SOURCE PROJECT ONLY');
  expect(source.item.fields).not.toHaveProperty('recordType'); expect(source.item.fields).not.toHaveProperty('date');
  expect(source.item.fields).not.toHaveProperty('uncertainties'); expect(source.item.fields).not.toHaveProperty('evidence');
  await confirmAction(page, () => page.locator('[data-kind="note"]').click(), true);
  await expect(supplement).toBeHidden();
  await page.locator('#study-title').fill('SYNTHETIC NOTE');
  await page.locator('[name="note:project"]').fill('NOTE PROJECT ONLY');
  const note = await exported(page);
  expect(note.item.kind).toBe('note'); expect(note.item.fields.project).toBe('NOTE PROJECT ONLY');
  expect(note.item.fields).not.toHaveProperty('recordType'); expect(note.item.fields).not.toHaveProperty('date');
  expect(note.item.fields).not.toHaveProperty('uncertainties'); expect(note.item.fields).not.toHaveProperty('evidence');
  await confirmAction(page, () => page.locator('[data-kind="record"]').click(), true);
  await expect(supplement).toBeVisible(); await expect(supplement).toHaveJSProperty('open', false);
  await expect(page.locator('[name="field:project"]')).toHaveValue('');
  await expect(page.locator('[name="field:date"]')).toHaveValue('');
  await expect(page.locator('[name="field:recordType"]')).toHaveValue('学习过程');
  await expect(page.locator('[name="field:uncertainties"]')).toHaveValue('');
  await expect(page.locator('[name="field:evidence"]')).toHaveValue('');
});

test('a restored backup keeps all five fields in a closed supplement and exports without saving to an account', async ({ page }) => {
  const fields = {
    recordType: 'SYNTHETIC BACKUP CUSTOM TYPE', project: '  ORIGINAL BACKUP PROJECT  ', date: '2026-10-20',
    uncertainties: 'BACKUP QUESTION\r\n<script>never execute</script>\r保留原始问题',
    evidence: 'https://example.invalid/backup-source\r\n<img src=x onerror="never_execute()">\r保留原始来源',
    body: 'SYNTHETIC BACKUP BODY',
  };
  const main = { kind: 'record', title: '合成备份：补充字段', fields, sourceIds: [], noteIds: [], learningStatus: 'independent', reviewStatus: 'reviewed', visibility: 'public' };
  await page.goto(PAGE);
  await expect(page.locator('#study-supplement')).toHaveJSProperty('open', false);
  await page.locator('#study-backup-file').setInputFiles({ name: 'synthetic-supplement-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'simulearn-study-v1', item: main, references: [] })) });
  await expect(page.locator('#study-backup-apply')).toBeEnabled();
  await page.locator('#study-backup-apply').click();
  await expect(page.locator('#study-title')).toHaveValue(main.title);
  await expect(page.locator('#study-supplement')).toHaveJSProperty('open', false);
  for (const name of fieldNames) await expect(page.locator(`[name="${name}"]`)).toBeHidden();
  await uniqueFields(page);
  const restored = await exported(page);
  expect(restored.item.fields).toMatchObject(fields);
  expect(restored.item.id).toBeUndefined();
  expect(restored.item).toMatchObject({ learningStatus: 'not-started', reviewStatus: 'draft', visibility: 'private' });
  await expect(page.locator('#study-save-state')).toContainText('未保存');
});
