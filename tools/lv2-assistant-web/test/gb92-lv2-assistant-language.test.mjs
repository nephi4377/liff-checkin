import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderChatThreads } from '../lv2-assistant-chat-ui.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FORBIDDEN = [
  /job_id/i,
  /冪等/,
  /\bLv2\b/,
  /\bDot\b/,
  /agt_/,
  /\bprocessing\b/i,
  /\btimed_out\b/i,
  /\brevoked\b/i,
  /權限\s*\d/,
  /\bLIFF\b/,
  /隔離\s*HUB/,
  /\bCI\b/,
  /postMessage/,
  /合成 harness/,
  /in-memory/,
  /#\/lv2-assistant/,
  /合成員工甲/,
  /Dropbox/i,
  /憑證/,
  /\bAPI\b/,
  /\btoken\b/i,
  /content_hash/i,
  /content_sha256/i,
  /manifest/i,
];

function visibleText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('員工頁可見文字不含內部用語', () => {
  const formal = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  const text = visibleText(formal);
  for (const re of FORBIDDEN) {
    assert.doesNotMatch(text, re, `正式頁可見文字不應出現 ${re}`);
  }
  const container = { innerHTML: '' };
  renderChatThreads(container, []);
  const empty = visibleText(container.innerHTML);
  for (const re of FORBIDDEN) {
    assert.doesNotMatch(empty, re, `空白對話不應出現 ${re}`);
  }
  renderChatThreads(container, [{
    job_id: 'gb92-lang-1',
    status: 'failed',
    instruction_text: '請整理會議重點',
    error_message: '處理失敗，請再送一次或換個說法。',
    input_file_ids: [],
    project_id: 'unspecified',
    case_unspecified: true,
  }]);
  const failed = visibleText(container.innerHTML);
  for (const re of FORBIDDEN) {
    assert.doesNotMatch(failed, re, `失敗對話不應出現 ${re}`);
  }
  assert.match(failed, /處理失敗/);
  assert.match(text, /公司檔案連結/);
  assert.doesNotMatch(formal, /boot\.message \|\| boot\.code/);
  assert.doesNotMatch(formal, /r\.message \|\| r\.code/);
  assert.doesNotMatch(formal, /登入憑證/);
  assert.match(formal, /FILE_TOO_LARGE_MESSAGE/);
  assert.doesNotMatch(formal, /超過 3 MB/);
  assert.doesNotMatch(formal, /content_base64/);
  const uploadCopy = readFileSync(join(here, '../lv2-assistant-direct-upload.mjs'), 'utf8');
  assert.match(uploadCopy, /這個檔案太大，請改貼 Dropbox 連結/);
  assert.doesNotMatch(text, /content_hash/);
  assert.doesNotMatch(text, /附件清單/);
});

test('員工畫面不顯示代碼或英文狀態', async () => {
  const { employeeFacingText } = await import('../lv2-assistant-display.mjs');
  assert.equal(employeeFacingText('PERMISSION_TOO_LOW'), '這次沒有完成。請再試一次。');
  assert.equal(employeeFacingText('須以 liff_id_token 驗證'), '登入已過期，請重新整理主控台或重新登入。');
  assert.equal(employeeFacingText('主控台 API 逾時'), '這次沒有完成。請再試一次。');
  assert.equal(employeeFacingText('這則已經完成。'), '這則已經完成。');
});

test('正式頁與模擬頁都會帶上尚未加入的連結', () => {
  const formal = readFileSync(join(here, '../../../modules/lv2-assistant/index.html'), 'utf8');
  const harness = readFileSync(join(here, '../harness/lv2-assistant-sim-ui.html'), 'utf8');
  for (const html of [formal, harness]) {
    assert.match(html, /includePendingDropboxLink/);
    assert.match(html, /takePendingDropboxLink/);
    assert.match(html, /pendingPayloadAttachItems/);
  }
});

test('重新整理可還原輸入草稿', async () => {
  const { createMemorySubmitStore } = await import('../lv2-assistant-submit-session.mjs');
  const { readComposerDraft, writeComposerDraft } = await import('../lv2-assistant-composer.mjs');
  const store = createMemorySubmitStore();
  writeComposerDraft(store, 'U_DRAFT', {
    instruction_text: '幫我整理今天的會議重點',
    urls: ['https://www.dropbox.com/scl/fi/abc/a.pdf'],
  });
  const draft = readComposerDraft(store, 'U_DRAFT');
  assert.equal(draft.instruction_text, '幫我整理今天的會議重點');
  assert.deepEqual(draft.urls, ['https://www.dropbox.com/scl/fi/abc/a.pdf']);
});
