import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../bo/app-v2.js', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../cloudflare/painel-armaz-m/index.js', import.meta.url), 'utf8');

test('Static asset bridge embeds the exact current Portal BO frontend', () => {
  assert.ok(worker.includes(JSON.stringify(app)));
});

test('Static asset bridge intercepts only the versioned BO app and avoids caching', () => {
  assert.match(worker, /url\.pathname !== "\/bo\/app-v2\.js"/);
  assert.match(worker, /"cache-control": "no-store"/);
  assert.match(worker, /"content-type": "application\/javascript; charset=utf-8"/);
  assert.match(worker, /"x-content-type-options": "nosniff"/);
});

test('Static asset bridge does not replace the remaining static asset bundle', () => {
  assert.match(worker, /Only \/bo\/app-v2\.js is routed to this handler/);
  assert.match(worker, /Not Found/);
});
