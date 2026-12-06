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
