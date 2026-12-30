/**
 * 裝修事項說明（form_layout: clauses）範本與畫面測試
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgreementHtml,
  buildClausesHtml,
  buildClausesPrintHtml,
  buildDateHtml,
  figureUrl,
} from '../modules/projects/js/esign-form-clauses.js';
import { isRealIsoDate, isRealRocDate } from '../modules/projects/js/esign-form-dates.js';
import { verifiedFigureUrl } from '../modules/projects/js/esign-form-figures.js';
import { signedGate, withPrintMark } from '../modules/projects/js/esign-form-integrity.js';
import { signPadScale } from '../modules/projects/js/esign-form-sign-pad-scale.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const forms = join(root, 'modules/projects/data/esign-forms');
const NAME = 'renovation-notes-2026-1230-draft.json';
const tpl = JSON.parse(readFileSync(join(forms, NAME), 'utf8'));

test('18 clauses in order, paint clauses 14–16 marked draft', () => {
  assert.deepEqual(tpl.articles.map((a) => a.no), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.deepEqual(tpl.articles.filter((a) => a.draft).map((a) => a.no), [14, 15, 16]);
  assert.equal(tpl.draft, true);
  assert.equal((buildClausesHtml(tpl).match(/<details/g) || []).length, 18);
  assert.equal((buildClausesHtml(tpl).match(/class="draft"/g) || []).length, 3);
});

test('every figure file exists', () => {
  const figs = tpl.articles.flatMap((a) => a.figures || []);
  assert.equal(figs.length, 24);
  figs.forEach((f) => {
    assert.ok(figureUrl(f.src), f.src);
    assert.ok(existsSync(join(forms, f.src)), f.src);
  });
});

test('fields start blank and hold no case data', () => {
  assert.deepEqual(tpl.fields.map((f) => f.type), ['checkbox', 'signature', 'date']);
  assert.doesNotMatch(buildAgreementHtml(tpl, {}, false), /checked/);
  assert.match(buildDateHtml(tpl, {}, false), /value=""/);
});

test('template text is escaped and foreign image paths are dropped', () => {
  const evil = {
    articles: [
      { no: 1, title: '<b>x</b>', body: '<script>1</script>', figures: [{ src: 'https://x.test/a.png', caption: 'c' }] },
    ],
  };
  const html = buildClausesHtml(evil);
  assert.doesNotMatch(html, /<script>|<b>|<img/);
  assert.equal(figureUrl('../../a.png'), '');
});

test('print output carries all clauses, the stage table and the answers', () => {
  const html = buildClausesPrintHtml(
    tpl,
    { agree_read: true, signed_date: '2026-12-30' },
    'data:image/png;base64,AAAA',
    ''
  );
  assert.equal((html.match(/class="print-clause"/g) || []).length, 18);
  assert.equal((html.match(/class="stage"/g) || []).length, 3);
  assert.match(html, /■ 我已閱讀並同意/);
  assert.match(html, /日期：2026-12-30/);
  assert.match(html, /class="sig-img"/);
});

test('frontend template matches backend copy when present', (t) => {
  const back = ['../backend_gas', '../Backend_GAS']
    .map((d) => join(root, d, 'project-console/data/esign-form-' + NAME))
    .find((p) => existsSync(p));
  if (!back) {
    t.skip('no backend checkout');
    return;
  }
  assert.deepEqual(tpl, JSON.parse(readFileSync(back, 'utf8')));
});

test('signature scale fits every stroke by width and height, never enlarges', () => {
  assert.equal(signPadScale([], 300, 180), 1);
  assert.equal(signPadScale([[{ x: 100, y: 90 }]], 300, 180), 1);
  assert.equal(signPadScale([[{ x: 600, y: 90 }]], 300, 180), 0.5);
  assert.equal(signPadScale([[{ x: 100, y: 90 }], [{ x: 200, y: 360 }]], 600, 180), 0.5);
});

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

test('every figure in every template is pinned by hash and file name', () => {
  const lock = JSON.parse(readFileSync(join(forms, 'figures.lock.json'), 'utf8'));
  readdirSync(forms)
    .filter((n) => n.endsWith('.json') && n !== 'figures.lock.json')
    .flatMap((n) => JSON.parse(readFileSync(join(forms, n), 'utf8')).articles.flatMap((a) => a.figures || []))
    .forEach((f) => {
      assert.equal(sha256(readFileSync(join(forms, f.src))), f.sha256, f.src);
      assert.ok(f.src.includes('-' + f.sha256.slice(0, 8) + '.'), f.src);
      assert.equal(lock[f.src], f.sha256, f.src);
    });
});

// 已簽表單會一直引用當時的圖檔，所以 lock 裡的檔案不能刪、不能改；換圖要用新檔名。
test('locked figure files are never removed or replaced', () => {
  const lock = JSON.parse(readFileSync(join(forms, 'figures.lock.json'), 'utf8'));
  assert.ok(Object.keys(lock).length >= 24);
  Object.entries(lock).forEach(([src, hash]) => {
    assert.ok(existsSync(join(forms, src)), src);
    assert.equal(sha256(readFileSync(join(forms, src))), hash, src);
  });
});

test('signed figures are shown only when the bytes match the signed hash', async (t) => {
  const bytes = Buffer.from('fake image');
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async () => new Response(bytes, { headers: { 'content-type': 'image/webp' } });
  assert.match(await verifiedFigureUrl('x', sha256(bytes)), /^blob:/);
  assert.equal(await verifiedFigureUrl('x', sha256('other')), '');
  globalThis.fetch = async () => new Response('', { status: 404 });
  assert.equal(await verifiedFigureUrl('x', sha256('')), '');
  globalThis.fetch = async () => {
    throw new Error('offline');
  };
  assert.equal(await verifiedFigureUrl('x', sha256(bytes)), '');
});

test('only real calendar dates pass', () => {
  ['2026-12-30', '2028-02-29', '2000-02-29'].forEach((d) => assert.equal(isRealIsoDate(d), true, d));
  ['2026-02-29', '2026-02-30', '2100-02-29', '2026-04-31', '2026-13-01', '2026-1-1', '0000-01-01', '', null].forEach((d) =>
    assert.equal(isRealIsoDate(d), false, String(d))
  );
  assert.equal(isRealRocDate('117', '2', '29'), true);
  assert.equal(isRealRocDate('１１５', '１', '１'), true);
  assert.equal(isRealRocDate('115', '2', '29'), false);
  assert.equal(isRealRocDate('2026', '1', '1'), false);
  assert.equal(isRealRocDate('115', '某月', '1'), false);
});

test('only a fully verified signed form prints without conditions', () => {
  const sig = { signature_status: 'ok', signature_data_url: 'data:image/png;base64,AAAA' };
  const level = (o) => signedGate({ ...sig, ...o }).level;
  assert.equal(level({ integrity_status: 'verified' }), 'ok');
  assert.equal(level({ integrity_status: 'unverified' }), 'ack');
  ['mismatch', 'unavailable', 'no_snapshot', undefined, 'something-new'].forEach((s) =>
    assert.equal(level({ integrity_status: s }), 'block', String(s))
  );
  ['verified', 'unverified'].forEach((s) => {
    assert.equal(level({ integrity_status: s, signature_status: 'unreadable', signature_data_url: '' }), 'block');
    assert.equal(level({ integrity_status: s, signature_status: 'mismatch', signature_data_url: '' }), 'block');
  });
  ['unverified', 'no_snapshot', undefined].forEach((s) =>
    assert.match(signedGate({ ...sig, integrity_status: s }).message, /未能驗證原始內容/)
  );
});

test('an unverified printout is marked, a verified one carries its digest', () => {
  const d = 'a'.repeat(64);
  assert.ok(withPrintMark('<p>x</p>', 'ok', d).includes(d));
  assert.ok(!withPrintMark('<p>x</p>', 'ok', '<b>').includes('<b>'));
  const marked = withPrintMark('<p>x</p>', 'ack', d);
  assert.equal(marked.split('未能驗證原始內容，僅供參考').length - 1, 3);
  assert.ok(!marked.includes(d));
});
