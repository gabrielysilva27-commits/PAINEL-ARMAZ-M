import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../bo/app-v2.js', import.meta.url), 'utf8');
const api = readFileSync(new URL('../supabase/functions/bo-api/index.ts', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../supabase/migrations/20261229123000_bo_atomic_edit.sql', import.meta.url), 'utf8');
const ctApi = readFileSync(new URL('../control-tower/supabase/functions/control-tower-operational-api/index.ts', import.meta.url), 'utf8');
const ctSql = readFileSync(new URL('../control-tower/supabase/migrations/20261229124500_ct_bo_atomic_edit.sql', import.meta.url), 'utf8');

test('Portal edit sends the original revision and status', () => {
  assert.match(ui, /update_occurrence',\{id:editingOccurrence\.id,expected_revision:Number\(editingOccurrence\.revision\),expected_status:editingOccurrence\.status,occurrence\}/);
});

test('Portal API uses the single transactional RPC for header and items', () => {
  const start = api.indexOf('async function updateOccurrence(');
  const end = api.indexOf('\nasync function cancelOccurrence(', start);
  assert.ok(start >= 0 && end > start);
  const block = api.slice(start, end);
  assert.match(block, /bo_update_occurrence_atomic/);
  assert.doesNotMatch(block, /from\("bo_occurrence_items"\)\.delete\(/);
  assert.doesNotMatch(block, /from\("bo_occurrence_items"\)\.insert\(/);
  assert.match(block, /expected_revision/);
  assert.match(block, /expected_status/);
});

test('Database function locks the row and rejects stale edits before replacing items', () => {
  assert.match(sql, /for update/i);
  assert.match(sql, /revision is distinct from p_expected_revision/i);
  assert.match(sql, /status is distinct from p_expected_status/i);
  assert.match(sql, /delete from public\.bo_occurrence_items/i);
  assert.match(sql, /insert into public\.bo_occurrence_items/i);
  assert.match(sql, /revoke all on function/i);
  assert.match(sql, /grant execute .*to service_role/is);
});

test('CONTROL TOWER direct API also uses its atomic transaction', () => {
  const start = ctApi.indexOf('async function updateOccurrence(');
  const end = ctApi.indexOf('\nasync function cancelOccurrence(', start);
  assert.ok(start >= 0 && end > start);
  const block = ctApi.slice(start, end);
  assert.match(block, /ct_ops_bo_update_occurrence_atomic/);
  assert.doesNotMatch(block, /from\("ct_ops_bo_occurrence_items"\)\.delete\(/);
  assert.doesNotMatch(block, /from\("ct_ops_bo_occurrence_items"\)\.insert\(/);
  assert.match(block, /expected_revision/);
  assert.match(block, /expected_status/);
});

test('CONTROL TOWER database function has row lock, revision guard, and service-only access', () => {
  assert.match(ctSql, /for update/i);
  assert.match(ctSql, /revision is distinct from p_expected_revision/i);
  assert.match(ctSql, /status is distinct from p_expected_status/i);
  assert.match(ctSql, /delete from public\.ct_ops_bo_occurrence_items/i);
  assert.match(ctSql, /insert into public\.ct_ops_bo_occurrence_items/i);
  assert.match(ctSql, /revoke all on function/i);
  assert.match(ctSql, /grant execute .*to service_role/is);
});

test('Portal deployment keeps the active shadow-sync and request-limit protections', () => {
  assert.match(api, /import 'jsr:@supabase\/functions-js\/edge-runtime\.d\.ts';/);
  assert.match(api, /async function recordShadowRead\(/);
  assert.match(api, /ct_sync_get_secret/);
  assert.match(api, /content-length/);
  assert.match(api, /Number\(\(error as any\)\?\.status\)\|\|500/);
});
