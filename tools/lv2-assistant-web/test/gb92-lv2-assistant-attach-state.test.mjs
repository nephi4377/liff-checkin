import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPerJobAttachFileStore,
  resolveApprovedInputFileId,
} from '../lv2-assistant-attach-state.mjs';
import {
  buildDropboxHomeHref,
  normalizeCompanyDropboxPath,
} from '../lv2-assistant-dropbox-home.mjs';
import { resolveJobLinkHrefs } from '../lv2-assistant-display.mjs';

test('每筆工作：approved_input 從 input_file_ids 最後一筆解析', () => {
  assert.equal(resolveApprovedInputFileId({ input_file_ids: ['id:A', 'id:B'] }), 'id:B');
  assert.equal(resolveApprovedInputFileId({ approved_input_file_id: 'id:X', input_file_ids: ['id:A'] }), 'id:X');
  assert.equal(resolveApprovedInputFileId({}), '');
});

test('每筆工作 store：切換 job 不沿用另一筆 file_id', () => {
  const store = createPerJobAttachFileStore();
  store.remember('job-a', 'id:FILE-A');
  store.remember('job-b', 'id:FILE-B');
  assert.equal(store.getForJob('job-a', { job_id: 'job-a', input_file_ids: ['id:FILE-A'] }), 'id:FILE-A');
  assert.equal(store.getForJob('job-b', { job_id: 'job-b', input_file_ids: ['id:FILE-B'] }), 'id:FILE-B');
  assert.equal(store.getForJob('job-c', { job_id: 'job-c', input_file_ids: [] }), '');
});

test('Dropbox home：僅公司暫存路徑、拒絕 rlkey', () => {
  const p = '/添心內部/Lv2公務暫存/2026/PRJ/gb92-1/out';
  assert.equal(normalizeCompanyDropboxPath(p), p);
  assert.equal(normalizeCompanyDropboxPath('https://evil.com/x?rlkey=z'), '');
  assert.equal(
    normalizeCompanyDropboxPath('/添心設計/設計圖/PRJ-SYNTH-A/平面圖.pdf'),
    '/添心設計/設計圖/PRJ-SYNTH-A/平面圖.pdf',
  );
  const href = buildDropboxHomeHref(p);
  assert.ok(href.startsWith('https://www.dropbox.com/home/'));
  assert.ok(!href.includes('rlkey'));
});

test('成果連結：dropbox_path 組開啟成果 home 連結', () => {
  const out = '/添心內部/Lv2公務暫存/2026/P1/gb92-x/out';
  const links = resolveJobLinkHrefs({
    job_id: 'gb92-x',
    status: 'done',
    output_dropbox_path: out,
    result_links: [{ file_id: 'id:OUT', dropbox_path: out }],
  });
  assert.equal(links.resultHrefs.length, 1);
  assert.equal(links.resultHrefs[0].label, '開啟成果');
  assert.ok(links.resultHrefs[0].href.includes('dropbox.com/home'));
  assert.ok(links.resultAccessNoteZh.includes('公司授權 Dropbox'));
});