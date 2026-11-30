/**
 * 選材：客人燈箱＋設計師上傳防呆（原始碼契約）。
 * Run: node --test tools/test-material-lightbox-upload-guard.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const portal = readFileSync(join(root, 'modules/accounting/customer-finance-portal.html'), 'utf8');
const designer = readFileSync(join(root, 'modules/projects/designer-material-selection.html'), 'utf8');
const api = readFileSync(join(root, 'shared/js/accounting_api.js'), 'utf8');

test('客人選材：縮圖版面仍是 88×88（不改原版面）', () => {
  assert.match(portal, /\.mat-photo\s*\{\s*width:\s*88px;\s*height:\s*88px/);
});

test('客人選材：大圖燈箱可關、觸控縮放、左右換圖', () => {
  assert.match(portal, /function openMatLightbox\(urls,\s*initialIndex,\s*trigger\)/);
  assert.match(portal, /aria-label',\s*'選材照片大圖'/);
  assert.match(portal, /雙指縮放/);
  assert.match(portal, /e\.key === 'Escape'/);
  assert.match(portal, /kind: 'pinch'/);
  assert.match(portal, /kind: scale > 1 \? 'pan' : 'swipe'/);
  assert.match(portal, /data-action="reset"/);
  assert.match(portal, /siblings\.map\(function \(photo\)/);
});

test('設計師新增：上傳失敗再試＋作廢，不可殘留空白列', () => {
  assert.match(designer, /async function uploadPhotosWithRetry_/);
  assert.match(designer, /async function abortCreatedMaterial_/);
  assert.match(designer, /for \(attempt = 0; attempt < 2; attempt\+\+\)/);
  assert.match(designer, /照片沒傳成功，已取消這筆選材/);
  assert.match(designer, /請到列表把沒有照片的那筆按「作廢」/);
  assert.match(designer, /if \(createdMid\) \{\s*await abortCreatedMaterial_/);
});

test('abortCreatedMaterial_：先 await loadList 再 showMsg，取消說明不被列表洗掉', () => {
  const start = designer.indexOf('async function abortCreatedMaterial_');
  const end = designer.indexOf("$('btnSave').onclick", start);
  assert.ok(start >= 0 && end > start, '找不到 abortCreatedMaterial_');
  const body = designer.slice(start, end);
  assert.match(body, /await loadList\(\)/);
  assert.match(body, /showMsg\(abortMsg\)/);
  const listIdx = body.indexOf('await loadList()');
  const msgIdx = body.lastIndexOf('showMsg(abortMsg)');
  assert.ok(msgIdx > listIdx, 'showMsg(abortMsg) 必須在 await loadList() 之後');
});

test('選材上傳逾時約 120 秒', () => {
  assert.match(
    api,
    /margin_material_upload_photo[\s\S]{0,280}120000/
  );
});
