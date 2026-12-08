/**
 * Hub：報價解析器下方之「線上報價單」連結與 #/quote-editor、#/quote-list 路由
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appJs = readFileSync(join(root, 'spa/app.js'), 'utf8');
const dashJs = readFileSync(join(root, 'spa/Dashboard.js'), 'utf8');

test('app.js registers quote-editor iframe route with cache bust', () => {
  assert.match(appJs, /'#\/quote-editor':\s*\{[^}]*quote-editor\.html\?v=quote-all-projects-2a/);
});

test('app.js registers quote-list route', () => {
  assert.match(appJs, /'#\/quote-list':\s*\{[^}]*quote-list\.html/);
});

test('Dashboard stacks 線上報價單 card directly under budget parser', () => {
  const blockStart = dashJs.indexOf('<!-- 4. 報價單解析器');
  assert.ok(blockStart > 0, 'parser block comment missing');
  const block = dashJs.slice(blockStart, blockStart + 3200);
  const parserIdx = block.indexOf('報價單解析器');
  const editorIdx = block.indexOf('>線上報價單<');
  assert.ok(parserIdx >= 0 && editorIdx > parserIdx, 'quote card appears after parser in card block');
  assert.match(dashJs, /md:col-span-2 flex flex-col gap-3/);
  assert.match(dashJs, /openQuoteEditor/);
  assert.doesNotMatch(dashJs, /QUOTE_EDITOR_ROLLOUT_PROJECT/);
  assert.match(dashJs, /quoteEditorCardVisible/);
  assert.doesNotMatch(dashJs, /目前開放測試案 999/);
  assert.match(dashJs, /#\/quote-editor\?project_no=/);
  assert.match(dashJs, /#\/quote-list/);
});
