import { expect, test, type Download, type Page } from '@playwright/test';

const PAGE = '/learning/records/';
const owner = { userId: 'synthetic-integrity-owner' };
const itemId = 'record-88888888-8888-4888-8888-888888888888';
type Kind = 'record' | 'source' | 'note';
type Item = { id: string; kind: Kind; title: string; fields: Record<string, string>; sourceIds: string[]; noteIds: string[]; learningStatus: string; reviewStatus: string; visibility: string; revision: number; updatedAt: string };
type SaveBody = { item: Item; revision?: number; publicConfirmed?: boolean };
type MockState = { lists: Record<Kind, Item[]>; details: Map<string, Item>; listGate?: Promise<void>; singleGate?: Promise<void>; listReads: number; singleReads: string[]; saveMode?: 'success' | 'reject'; saves: SaveBody[]; organize?: () => Promise<string> | string; aiCalls: number; writeRequests: string[]; forbidden: string[] };
const mocks = new WeakMap<Page, MockState>();
function record(overrides: Partial<Item> = {}): Item {
  return { id: itemId, kind: 'record', title: 'SYNTHETIC integrity fixture', fields: {}, sourceIds: [], noteIds: [], learningStatus: 'introduced', reviewStatus: 'draft', visibility: 'private', revision: 4, updatedAt: '2026-12-03T01:00:00.000Z', ...overrides };
}
function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
const inputText = (text: string) => text.replace(/[\r\n]/g, '');
const textareaText = (text: string) => text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
async function downloadText(download: Download) {
  const stream = await download.createReadStream(); expect(stream).not.toBeNull();
  const chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
async function exported(page: Page) {
  const pending = page.waitForEvent('download'); await page.locator('#study-export-json').click();
  return JSON.parse(await downloadText(await pending)) as { format: string; item: Item; references: Item[] };
}
async function seed(page: Page, item: Item, refs: { sources?: Item[]; notes?: Item[] } = {}) {
  const state = mocks.get(page)!;
  state.lists = { record: [item], source: refs.sources || [], note: refs.notes || [] };
  state.details.set(item.id, structuredClone(item));
  await page.goto(`${PAGE}?id=${item.id}`);
  await expect(page.locator('#study-title')).toHaveValue(inputText(item.title));
  await expect(page.locator('#study-save-state')).toContainText(`修订 ${item.revision}`);
}
async function settleResponse(page: Page, response: import('@playwright/test').Response) {
  await response.finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
}

test.beforeEach(async ({ page, baseURL }) => {
  const url = baseURL ? new URL(baseURL) : null;
  test.skip(!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'All integrity and AI fixtures are restricted to loopback.');
  await page.setViewportSize({ width: 1440, height: 1000 });
  page.on('dialog', dialog => dialog.accept());
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  const state: MockState = { lists: { record: [], source: [], note: [] }, details: new Map(), listReads: 0, singleReads: [], saves: [], aiCalls: 0, writeRequests: [], forbidden: [] };
  mocks.set(page, state);
  await page.route(/^https?:\/\/(?:www\.)?simulearn\.cn\//, route => { state.forbidden.push(`Production request: ${route.request().url()}`); return route.abort(); });
  await page.route('**/api/**', async route => {
    const request = route.request(), target = new URL(request.url()), method = request.method();
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname)) { state.forbidden.push(request.url()); await route.abort(); return; }
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (write) state.writeRequests.push(`${method} ${target.pathname}`);
    if (method === 'GET' && target.pathname === '/api/auth/me') { await route.fulfill({ json: { ok: true, user: owner } }); return; }
    if (method === 'GET' && target.pathname === '/api/auth/csrf-token') { await route.fulfill({ json: { ok: true, token: 'synthetic-integrity-csrf' } }); return; }
    if (method === 'GET' && target.pathname === '/api/study/items') {
      const kind = target.searchParams.get('kind') as Kind;
      const items = structuredClone(state.lists[kind] || []); state.listReads++;
      if (state.listGate) await state.listGate;
      await route.fulfill({ json: { ok: true, items, cursor: null } }); return;
    }
    const single = target.pathname.match(/^\/api\/study\/items\/([^/]+)$/);
    if (method === 'GET' && single) {
      state.singleReads.push(single[1]); const item = structuredClone(state.details.get(single[1]));
      if (state.singleGate) await state.singleGate;
      await route.fulfill(item ? { json: { ok: true, item } } : { status: 404, json: { ok: false, error: 'Synthetic missing item.' } }); return;
    }
    if ((method === 'PUT' && single || method === 'POST' && target.pathname === '/api/study/items') && state.saveMode) {
      const body = request.postDataJSON() as SaveBody; state.saves.push(structuredClone(body));
      if (state.saveMode === 'reject') { await route.fulfill({ status: 503, json: { ok: false, error: 'Synthetic save refusal; no storage writes.' } }); return; }
      const item = { ...body.item, id: body.item.id || itemId, revision: (body.item.revision || 0) + 1, updatedAt: '2026-12-03T02:00:00.000Z' };
      state.details.set(item.id, structuredClone(item));
      await route.fulfill({ json: { ok: true, item } }); return;
    }
    if (method === 'POST' && target.pathname === '/api/study/organize' && state.organize) {
      state.aiCalls++; const draft = await state.organize();
      await route.fulfill({ json: { ok: true, draft } }); return;
    }
    if (write) state.forbidden.push(`${method} ${target.pathname}`);
    await route.fulfill({ status: write ? 405 : 404, json: { ok: false, error: 'This suite never forwards API requests to any backend.' } });
  });
});

test.afterEach(async ({ page }) => {
  const state = mocks.get(page);
  if (!state) return;
  expect(state.forbidden).toEqual([]);
  expect(state.writeRequests).toHaveLength(state.saves.length + state.aiCalls);
});

test('unedited unknown selects, exact title/project strings and CRLF fields survive JSON export and a controlled save', async ({ page }) => {
  const fields = { recordType: 'Imported historical type', executor: '明确旧环境 7.2', reproduction: '历史复现声明', project: '  ORIGINAL\r\nPROJECT  ', raw: 'raw\r\nline two\rline three', body: '# body\r\n\r\nunchanged', problem: 'question\r\noriginal', customField: 'not rendered\r\nkeep exactly' };
  const item = record({ title: '  ORIGINAL\r\nTITLE  ', fields });
  await seed(page, item);
  const complete = page.locator('.study-details').filter({ has: page.locator('[name="field:executor"]') });
  await complete.locator(':scope > summary').click();
  for (const key of ['recordType', 'executor', 'reproduction']) await expect(page.locator(`[name="field:${key}"]`)).toHaveValue(fields[key as keyof typeof fields]);
  await expect(page.locator('[name="field:raw"]')).toHaveValue(textareaText(fields.raw));
  const json = await exported(page); expect(json.item.title).toBe(item.title); expect(json.item.fields).toEqual(fields);
  const state = mocks.get(page)!; state.saveMode = 'success'; await page.locator('#study-save').click();
  await expect(page.locator('#study-message')).toContainText('已保存到你的账户');
  expect(state.saves).toHaveLength(1); expect(state.saves[0].item.title).toBe(item.title); expect(state.saves[0].item.fields).toEqual(fields);
  expect((await exported(page)).item.fields).toEqual(fields);
});

test('missing keys stay absent, explicit empty selects stay empty, and real edits survive a mocked refusal then save', async ({ page }) => {
  const cases: Record<string, string>[] = [
    { recordType: '', executor: '', reproduction: '', raw: '', body: '', project: '' },
    { raw: 'original\r\nraw', body: 'original\r\nbody', customOnly: 'keep this non-rendered field' },
  ];
  for (const fields of cases) {
    await seed(page, record({ fields }));
    expect((await exported(page)).item.fields).toEqual(fields);
    if (Object.hasOwn(fields, 'executor')) for (const key of ['recordType', 'executor', 'reproduction']) await expect(page.locator(`[name="field:${key}"]`)).toHaveValue('');
    else for (const key of ['recordType', 'executor', 'reproduction', 'problem', 'project']) expect(Object.hasOwn((await exported(page)).item.fields, key)).toBe(false);
  }
  await page.locator('.study-details').filter({ has: page.locator('[name="field:executor"]') }).locator(':scope > summary').click();
  await page.locator('#study-title').fill('  edited title  ');
  await page.locator('[name="field:problem"]').fill('actual new question');
  await page.locator('[name="field:recordType"]').selectOption('实验');
  await page.locator('[name="field:executor"]').selectOption('用户本机');
  await page.locator('[name="field:reproduction"]').selectOption('已运行待核对');
  const expected = { ...cases[1], problem: 'actual new question', recordType: '实验', executor: '用户本机', reproduction: '已运行待核对' };
  const state = mocks.get(page)!; state.saveMode = 'reject'; await page.locator('#study-save').click();
  await expect(page.locator('#study-save-state')).toContainText('保存失败');
  expect((await exported(page)).item.fields).toEqual(expected); expect(state.saves[0].item.title).toBe('edited title');
  state.saveMode = 'success'; await page.locator('#study-save').click();
  await expect(page.locator('#study-message')).toContainText('已保存到你的账户');
  expect(state.saves).toHaveLength(2); expect(state.saves[1].item.fields).toEqual(expected); expect(state.saves[1].item.title).toBe('edited title');
});

test('unrendered reference IDs retain their original order while a visible unchecked reference is removed', async ({ page }) => {
  const sourceA = 'source-11111111-1111-4111-8111-111111111111', sourceMissing = 'source-22222222-2222-4222-8222-222222222222', sourceB = 'source-33333333-3333-4333-8333-333333333333';
  const noteA = 'note-11111111-1111-4111-8111-111111111111', noteMissing = 'note-22222222-2222-4222-8222-222222222222', noteB = 'note-33333333-3333-4333-8333-333333333333';
  const item = record({ sourceIds: [sourceA, sourceMissing, sourceB], noteIds: [noteA, noteMissing, noteB] });
  await seed(page, item, { sources: [record({ id: sourceA, kind: 'source' }), record({ id: sourceB, kind: 'source' })], notes: [record({ id: noteA, kind: 'note' }), record({ id: noteB, kind: 'note' })] });
  const unedited = (await exported(page)).item; expect(unedited.sourceIds).toEqual(item.sourceIds); expect(unedited.noteIds).toEqual(item.noteIds);
  await page.locator('[data-references] > summary').click();
  await page.locator(`[data-ref="source"][value="${sourceA}"]`).uncheck();
  await page.locator(`[data-ref="note"][value="${noteB}"]`).uncheck();
  const edited = (await exported(page)).item; expect(edited.sourceIds).toEqual([sourceMissing, sourceB]); expect(edited.noteIds).toEqual([noteA, noteMissing]);
  const state = mocks.get(page)!; state.saveMode = 'success'; await page.locator('#study-save').click();
  await expect(page.locator('#study-message')).toContainText('已保存到你的账户');
  expect(state.saves[0].item.sourceIds).toEqual([sourceMissing, sourceB]); expect(state.saves[0].item.noteIds).toEqual([noteA, noteMissing]);
});

test('a late requested item cannot replace edits, a fresh item or a switched content kind', async ({ page }) => {
  const state = mocks.get(page)!;
  for (const action of ['edit', 'new', 'kind']) {
    const gate = deferred(); state.singleGate = gate.promise; state.singleReads = [];
    state.lists = { record: [], source: [], note: [] }; state.details.set(itemId, record({ title: 'STALE REQUESTED ITEM', fields: { problem: 'STALE QUESTION' } }));
    await page.goto(`${PAGE}?id=${itemId}`); await expect.poll(() => state.singleReads.length).toBe(1);
    if (action === 'edit') { await page.locator('#study-title').fill('NEW UNSAVED TITLE'); await page.locator('[name="field:problem"]').fill('NEW UNSAVED QUESTION'); }
    if (action === 'new') await page.locator('#study-new').click();
    if (action === 'kind') await page.locator('[data-kind="note"]').click();
    const response = page.waitForResponse(value => value.url().endsWith(`/api/study/items/${itemId}`)); gate.release(); await settleResponse(page, await response);
    await expect(page.locator('#study-title')).toHaveValue(action === 'edit' ? 'NEW UNSAVED TITLE' : '');
    await expect(page.locator('[name="field:problem"]')).toHaveValue(action === 'edit' ? 'NEW UNSAVED QUESTION' : '');
    await expect(page.locator('#study-kind-label')).toContainText(action === 'kind' ? '知识笔记' : '学习记录');
    const json = (await exported(page)).item; expect(json.id).toBeUndefined(); expect(json.kind).toBe(action === 'kind' ? 'note' : 'record');
  }
});

test('an unchanged new-item or kind action during delayed lists prevents loading the original URL item', async ({ page }) => {
  const state = mocks.get(page)!;
  for (const action of ['new', 'kind']) {
    const gate = deferred(); state.listGate = gate.promise; state.singleGate = undefined; state.listReads = 0; state.singleReads = [];
    state.lists = { record: [record({ title: 'OLD LIST ITEM' })], source: [], note: [] }; state.details.set(itemId, record({ title: 'OLD URL ITEM' }));
    await page.goto(`${PAGE}?id=${itemId}`); await expect.poll(() => state.listReads).toBe(3);
    if (action === 'new') await page.locator('#study-new').click(); else await page.locator('[data-kind="source"]').click();
    const responses = ['record', 'source', 'note'].map(kind => page.waitForResponse(value => new URL(value.url()).pathname === '/api/study/items' && new URL(value.url()).searchParams.get('kind') === kind));
    gate.release(); for (const response of await Promise.all(responses)) await settleResponse(page, response);
    await expect(page.locator('#study-auth')).toContainText('账户已连接');
    expect(state.singleReads).toEqual([]); await expect(page.locator('#study-title')).toHaveValue('');
    expect((await exported(page)).item.kind).toBe(action === 'kind' ? 'source' : 'record');
  }
});

test('a changed draft during an in-flight synthetic AI request keeps its newer body and never opens an old proposal', async ({ page }) => {
  const gate = deferred(), state = mocks.get(page)!; state.organize = async () => { await gate.promise; return 'STALE SYNTHETIC AI PROPOSAL'; };
  await seed(page, record({ fields: { problem: 'Synthetic question', body: 'ORIGINAL BODY' } }));
  await page.locator('#study-organize').click(); await expect.poll(() => state.aiCalls).toBe(1);
  await page.locator('#study-body').fill('NEW MANUAL BODY DURING REQUEST');
  const response = page.waitForResponse(value => value.url().endsWith('/api/study/organize')); gate.release(); await settleResponse(page, await response);
  await expect(page.locator('#study-organize')).toBeEnabled(); await expect(page.locator('#study-ai-dialog')).toBeHidden();
  await expect(page.locator('#study-ai-status')).toContainText('旧整理建议未应用'); await expect(page.locator('#study-ai-status')).toBeVisible();
  await expect(page.locator('#study-body')).toHaveValue('NEW MANUAL BODY DURING REQUEST');
  expect((await exported(page)).item.fields.body).toBe('NEW MANUAL BODY DURING REQUEST');
});

test('a displayed AI proposal cannot overwrite a real background edit, while a same-value change keeps the next proposal valid', async ({ page }) => {
  const state = mocks.get(page)!; state.organize = () => 'SYNTHETIC GUARDED PROPOSAL';
  await seed(page, record({ fields: { problem: 'Synthetic question', body: 'ORIGINAL BODY' } }));
  await page.locator('#study-organize').click(); await expect(page.locator('#study-ai-dialog')).toBeVisible();
  await page.locator('#study-body').evaluate(node => { (node as HTMLTextAreaElement).value = 'REAL BACKGROUND EDIT'; node.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#study-apply-ai').click(); await expect(page.locator('#study-ai-dialog')).toBeHidden();
  await expect(page.locator('#study-body')).toHaveValue('REAL BACKGROUND EDIT'); await expect(page.locator('#study-ai-status')).toContainText('旧整理建议未应用'); await expect(page.locator('#study-ai-status')).toBeVisible();
  await page.locator('#study-organize').click(); await expect(page.locator('#study-ai-dialog')).toBeVisible();
  await page.locator('#study-body').dispatchEvent('change'); await page.locator('#study-apply-ai').click();
  await expect(page.locator('#study-ai-dialog')).toBeHidden(); await expect(page.locator('#study-body')).toHaveValue('SYNTHETIC GUARDED PROPOSAL');
  expect(state.aiCalls).toBe(2); await expect(page.locator('[name="reviewStatus"]')).toHaveValue('draft'); await expect(page.locator('[name="visibility"]')).toHaveValue('private');
});

test('a focused mobile library toggle moves to search on desktop without changing the editor or its data', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(PAGE); await expect(page.locator('#study-auth')).toContainText('账户已连接');
  await page.locator('#study-title').fill('UNSAVED RESIZE TITLE'); await page.locator('[name="field:problem"]').fill('UNSAVED RESIZE QUESTION');
  const toggle = page.locator('#study-library-toggle'); await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await toggle.focus(); await expect(toggle).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 1000 }); await expect(toggle).toBeHidden(); await expect(page.locator('#study-search')).toBeFocused();
  const json = (await exported(page)).item; expect(json.title).toBe('UNSAVED RESIZE TITLE'); expect(json.fields.problem).toBe('UNSAVED RESIZE QUESTION');
  await page.locator('#study-search').focus();
  await page.setViewportSize({ width: 390, height: 844 }); await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await expect(page.locator('#study-library-content')).toBeHidden(); await expect(toggle).toBeFocused();
  expect((await exported(page)).item.fields.problem).toBe('UNSAVED RESIZE QUESTION');
});
