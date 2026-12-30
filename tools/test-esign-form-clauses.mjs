/**
 * 裝修事項說明（form_layout: clauses）範本與畫面測試
 */
import { existsSync, readFileSync } from 'node:fs';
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
