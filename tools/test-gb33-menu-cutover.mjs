import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'modules', 'accounting', 'customer-finance-portal.html'),
  'utf8'
);

test('GB-33 cutover: ?bind=1 / unbound default to quiz simple mode', () => {
  assert.match(src, /function initialBindModeFromDeepLink\(\)/);
  assert.match(src, /if \(deepLink\.bindSimple \|\| deepLink\.bind\) return 'simple'/);
  assert.match(src, /return 'simple';\s*\}/);
  assert.match(src, /btnQuizGotoAssist/);
  assert.ok(src.includes("?bind_legacy=1"), 'legacy deep link retained');
  assert.ok(src.includes("id=\"bindChoiceCard\""), 'chooser UI retained for rollback');
});

test('GB-33 cutover: simple 預設仍 refreshAssistBindStatus，不硬藏 assistStatusCard', () => {
  const applyIdx = src.indexOf('function applyBindModeUi()');
  assert.ok(applyIdx >= 0);
  const chunk = src.slice(applyIdx, applyIdx + 2500);
  const simpleIdx = chunk.indexOf("mode === 'simple'");
  assert.ok(simpleIdx >= 0, '找不到 simple 分支');
  const nextElse = chunk.indexOf('} else {', simpleIdx);
  const simpleBranch = chunk.slice(simpleIdx, nextElse > simpleIdx ? nextElse : simpleIdx + 600);
  assert.match(simpleBranch, /refreshAssistBindStatus\(\)/);
  assert.equal(
    /assistStatusCard[\s\S]{0,80}classList\.add\('hidden'\)/.test(simpleBranch),
    false,
    'simple 分支不應硬藏 assistStatusCard'
  );
});
