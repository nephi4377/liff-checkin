/**
 * 靜態契約：quote-editor-ai.js Codex 修正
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

test('匯入成功後清掉已匯入建議（用 suggestion_id）', () => {
  assert.match(src, /removeImportedSuggestions/);
  assert.match(src, /suggestion_id/);
  assert.match(src, /ensureSuggestionIds/);
  assert.doesNotMatch(
    src,
    /removeImportedSuggestions[\s\S]{0,400}it\.tab[\s\S]{0,80}it\.item[\s\S]{0,80}it\.qty/
  );
});

test('丟棄／done 後用 requestSeq 擋晚到結果', () => {
  assert.match(src, /requestSeq/);
  assert.match(src, /invalidateJobRequest/);
  assert.match(src, /isCurrentRequest/);
});

test('running 輪詢不送 try_fallback', () => {
  assert.match(src, /lastPollStatus !== 'running'/);
  assert.match(src, /try_fallback:\s*allowFallback/);
});

test('輪詢用 setTimeout 鏈不重疊', () => {
  assert.match(src, /setTimeout\(runOnce/);
  assert.doesNotMatch(src, /setInterval\(/);
});

test('衝突前先清已寫入項', () => {
  const idxClear = src.indexOf('removeImportedSuggestions(res.items)');
  const idxConflict = src.indexOf('res.conflict');
  assert.ok(idxClear > 0 && idxConflict > idxClear);
});

test('附件白名單與合計上限寫在前端', () => {
  assert.match(src, /pendingDocs/);
  assert.match(src, /MAX_ATTACH_TOTAL\s*=\s*5/);
  assert.match(src, /MAX_DOC_BYTES\s*=\s*8\s*\*\s*1024\s*\*\s*1024/);
  assert.match(src, /DOC_EXT_OK\s*=\s*\{\s*pdf:\s*1,\s*csv:\s*1,\s*xlsx:\s*1\s*\}/);
  assert.match(src, /DOC_EXT_BAD\s*=\s*\{\s*xlsm:\s*1/);
  assert.match(src, /attachments:\s*pendingDocs/);
  assert.match(src, /圖＋文件合計最多 5/);
});

test('重複 suggestion_id 會重生唯一 id', () => {
  assert.match(src, /var seen = \{\}/);
  assert.match(src, /seen\[sid\]/);
  const fnMatch = src.match(/function ensureSuggestionIds\(list\) \{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, '找不到 ensureSuggestionIds');
  const ensureSuggestionIds = new Function(`${fnMatch[0]}; return ensureSuggestionIds;`)();
  const out = ensureSuggestionIds([
    { suggestion_id: 'dup', item: 'A' },
    { suggestion_id: 'dup', item: 'B' },
    { suggestion_id: 'ok', item: 'C' },
    { item: 'D' },
  ]);
  assert.equal(out[0].suggestion_id, 'dup');
  assert.notEqual(out[1].suggestion_id, 'dup');
  assert.equal(out[2].suggestion_id, 'ok');
  assert.ok(out[3].suggestion_id);
  const ids = out.map((x) => x.suggestion_id);
  assert.equal(new Set(ids).size, ids.length);
});
