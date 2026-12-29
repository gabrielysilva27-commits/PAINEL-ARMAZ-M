import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync(new URL('../bo/app-v2.js', import.meta.url), 'utf8');
const api = readFileSync(new URL('../supabase/functions/bo-api/index.ts', import.meta.url), 'utf8');
const sql = readFileSync(new URL('../supabase/migrations/20261229123000_bo_atomic_edit.sql', import.meta.url), 'utf8');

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
