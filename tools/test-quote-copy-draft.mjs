import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const url = new URL('../modules/projects/js/quote-editor-main.js', import.meta.url);
const src = readFileSync(url, 'utf8').replace('  boot();', `  fixture = {
    setStaff: function (value) { staffView = value; projectNo = '999'; session = {}; },
    copy: newVersion
  };`);

function harness(opts = {}) {
  const calls = [];
  const confirms = [];
  const nodes = {
    statusLine: {},
    headerSub: {},
    versionNote: { value: '內部驗證' },
    btnNewVersion: {},
  };
  const window = {
    confirm(msg) { confirms.push(msg); return opts.confirm !== false; },
    QuoteEditorGridUi: {
      peekUnifiedRows: () => opts.rows || [],
      pendingDeletes: () => opts.deletes || [],
      hasPendingWrites: () => !!opts.pending,
    },
  };
  const ctx = {
    fixture: null,
    window,
    QuoteEditorGridUi: window.QuoteEditorGridUi,
    document: { getElementById: (id) => nodes[id] || null },
    AccountingApi: {
      async quoteEditorNewVersion(_session, pno, body) {
        calls.push({ pno, ...body });
        return opts.response || { success: true, staff: { quote: { quote_id: 'new', version: 3, status: 'draft' } } };
      },
    },
  };
  assert.notEqual(src, readFileSync(url, 'utf8'));
  vm.runInNewContext(src, ctx);
  ctx.fixture.setStaff({ quote: { status: 'draft', version: 2, quote_id: 'latest', draft_revision: 10 } });
  return { ...ctx.fixture, nodes, calls, confirms };
}

test('the actual page button forks the current saved draft', async () => {
  const h = harness();
  await h.nodes.btnNewVersion.onclick({ type: 'click' });
  assert.deepEqual(h.calls, [{
    pno: '999', copy_draft: true, base_quote_id: 'latest',
    source_quote_id: 'latest', draft_revision: 10, version_note: '內部驗證',
  }]);
  assert.match(h.nodes.statusLine.textContent, /原版保留/);
});

test('restoring an earlier version passes its ID and shows a stale-version conflict', async () => {
  const h = harness({ response: { success: false, conflict: true, message: '最新報價版本已變更' } });
  await h.copy('original', 1);
  assert.equal(h.calls[0].source_quote_id, 'original');
  assert.equal(h.calls[0].base_quote_id, 'latest');
  assert.match(h.confirms[0], /v1/);
  assert.match(h.nodes.statusLine.textContent, /重新載入/);
});

test('does not fork while local edits or autosaves remain, or when confirmation is cancelled', async () => {
  for (const opts of [{ rows: [{ item: '尚未存', dirty: true }] }, { deletes: ['a'] }, { pending: true }, { confirm: false }]) {
    const h = harness(opts);
    await h.copy();
    assert.equal(h.calls.length, 0);
  }
});
