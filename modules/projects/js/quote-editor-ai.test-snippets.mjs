/**
 * 靜態契約：quote-editor-ai.js Codex #10 修正
 * 不需 DOM；讀原始碼斷言。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'quote-editor-ai.js'),
  'utf8'
);

test('建議預設不打勾', () => {
  assert.doesNotMatch(src, /checkbox" checked/);
  assert.match(src, /checkbox" data-i=/);
});

test('匯入成功後清掉已匯入建議', () => {
  assert.match(src, /removeImportedSuggestions/);
  assert.match(src, /removeImportedSuggestions\(items\)/);
});

test('丟棄後用 requestSeq 擋晚到結果', () => {
  assert.match(src, /requestSeq/);
  assert.match(src, /bumpRequestSeq/);
  assert.match(src, /isCurrentRequest/);
  assert.match(src, /btnDiscard[\s\S]*bumpRequestSeq/);
});

test('running 輪詢不送 try_fallback', () => {
  assert.match(src, /lastPollStatus !== 'running'/);
  assert.match(src, /try_fallback:\s*allowFallback/);
});
