import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';

test('the interface release keeps pending teaching pages and generated review assets unavailable', async ({ request }) => {
  for (const path of [
    '/learning/start/', '/content-status/', '/content-status/review/',
    '/learning/projects/linear-static/', '/learning/projects/csv-checker/',
    '/labs/python/', '/labs/assembly/', '/labs/convergence/',
    '/cases/benchmarks/uniform-bar/', '/cases/benchmarks/stepped-bar/', '/cases/benchmarks/cantilever-beam/',
    '/diagnostic/rigid-body/', '/diagnostic/nonconvergence/', '/diagnostic/stress-singularity/',
    '/diagnostic/units/', '/diagnostic/force-balance/', '/diagnostic/boundary/',
    '/downloads/content-review.json', '/downloads/content-review.md',
    '/generated/learning-evidence.json',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
  }
  for (const path of ['/learning/', '/learning/records/', '/domains/tools/kp/file-io/', '/cae/']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
  }
  // This route already exists in main; its original body must remain unchanged.
  const point = await request.get('/api/knowledge/structural/supports-and-reactions');
  expect(point.status()).toBe(200);
  const data = await point.json();
  expect(data.content.title).toBe('约束与支反力');
  expect(createHash('sha256').update(data.content.aiContent).digest('hex')).toBe('252129a499ca267bfb522ec6e3702ddbee719a52ee6e09239507dbf23d56f38d');
});
