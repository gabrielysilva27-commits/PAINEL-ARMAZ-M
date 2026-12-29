import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = process.env.PAINEL_ASSET_PREVIEW_URL;
assert.ok(base, 'Set PAINEL_ASSET_PREVIEW_URL to the isolated Cloudflare preview URL');
const expectedApp = readFileSync(new URL('../bo/app-v2.js', import.meta.url), 'utf8');

async function fetchPath(path) {
  const url = new URL(path, base);
  const response = await fetch(url, { cache: 'no-store', redirect: 'follow' });
  assert.equal(response.status, 200, `Expected 200 for ${path}, received ${response.status}`);
  return response;
}

test('Production Worker serves the exact Portal BO frontend from the Worker-first route', async () => {
  const response = await fetchPath('/bo/app-v2.js');
  assert.match(response.headers.get('content-type') || '', /javascript/i);
  assert.equal(await response.text(), expectedApp);
});

test('Production Worker keeps the existing Portal HTML, styles and interview script available', async () => {
  for (const path of [
    '/',
    '/bo/index.html',
    '/bo/styles-v2.css',
    '/bo/interview-form.js',
    '/portal-pin.js',
  ]) {
    await fetchPath(path);
  }
});
