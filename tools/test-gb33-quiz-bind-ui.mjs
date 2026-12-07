/**
 * GB-33-FIX1：問答綁定成功／失敗／鎖定／逾時 UI（靜態抽 handler，不打正式 API）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'modules/accounting/customer-finance-portal.html'), 'utf8');
const uiSrc = readFileSync(join(root, 'shared/js/customer_finance_ui.js'), 'utf8');

assert.match(html, /showBindSuccessCard_/);
assert.match(html, /refreshPortalAfterBind_/);
assert.match(html, /binding_saved === true/);
assert.match(html, /先亮成功卡，再背景刷新/);
assert.match(uiSrc, /setBusyRestoreText/);
assert.match(html, /連線逾時，請再試一次/);
assert.match(html, /resetQuizBindUi_\(\);\s*\n\s*if \(pnoKeep/);

const helperStart = html.indexOf('function showQuizFailActions_');
const helperEnd = html.indexOf("var bindUiMode = 'choose'");
assert.ok(helperStart >= 0 && helperEnd > helperStart);
const helpers = html.slice(helperStart, helperEnd);

const onclickStart = html.indexOf("    $('btnBindSubmit').onclick = function () {");
const onclickEnd = html.indexOf('    function fmtPortalDate', onclickStart);
assert.ok(onclickStart >= 0 && onclickEnd > onclickStart);
const handler = html.slice(onclickStart, onclickEnd);

function makeDom() {
  const elements = {};
  const messages = [];
  function element(id) {
    if (!elements[id]) {
      const classes = new Set(
        id === 'bindDoneCard' || id === 'bindQuizStepQuestions' || id === 'bindQuizFailActions'
          ? ['hidden']
          : []
      );
      if (id === 'bindFormCard' || id === 'bindQuizStepProject') {
        /* visible */
      }
      elements[id] = {
        value: id === 'bindSimpleProjectNo' ? '800' : '',
        textContent: id === 'btnBindSubmit' ? '開始核對' : '',
        disabled: false,
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
          toggle(name, value) {
            if (value) classes.add(name);
            else classes.delete(name);
          },
          contains: (name) => classes.has(name)
        },
        querySelectorAll() {
          return [];
        }
      };
    }
    return elements[id];
  }
  return { element, messages, elements };
}

async function runSimpleSubmit(opts) {
  const { element, messages } = makeDom();
  const quizBindState = opts.quizBindState || {
    challengeId: 'ch-1',
    questions: [{ type: 'road' }, { type: 'floor' }],
    projectNo: '800',
    lastWrong: null,
    step: opts.step || 'quiz'
  };
  let pending = Promise.resolve();
  let authCalls = 0;
  const authDelayMs = opts.authDelayMs || 0;
  const context = vm.createContext({
    $,
    staffPreview: false,
    session: { portal: { projects: [] } },
    bindUiMode: 'simple',
    quizBindState,
    showBindMsg: (...args) => messages.push(args),
    portalMockMode: () => '',
    collectQuizAnswers_: () => opts.answers || { road: '中華路', floor: '5' },
    renderQuizQuestions_() {},
    showQuizFailActions_(assistOnly) {
      element('bindQuizFailActions').classList.remove('hidden');
      element('btnQuizRetry').classList.toggle('hidden', !!assistOnly);
      element('btnBindSubmit').classList.add('hidden');
    },
    resetQuizBindUi_() {
      quizBindState.challengeId = '';
      quizBindState.questions = [];
      quizBindState.projectNo = '';
      quizBindState.lastWrong = null;
      quizBindState.step = 'project';
      element('bindQuizStepProject').classList.remove('hidden');
      element('bindQuizStepQuestions').classList.add('hidden');
      element('bindQuizFailActions').classList.add('hidden');
      element('btnBindSubmit').classList.remove('hidden');
      element('btnBindSubmit').textContent = '開始核對';
    },
    fillProjects() {},
    humanBindFail(err) {
      const msg = (err && err.message) || String(err || '');
      if (/abort|逾時|timeout/i.test(msg)) {
        return '連線逾時，請再試一次。若已答對，可關掉本頁重開綁定頁確認是否已綁上。';
      }
      return msg || '綁定暫時送不出去，請再試一次。這不代表沒綁成功，只是這次沒送到。';
    },
    CustomerFinanceUi: {
      setBusyRestoreText(btn, text) {
        if (btn) {
          btn.__restoreText = text;
          btn.textContent = text;
        }
      },
      runBtnAsync(button, fn) {
        if (button) button.__restoreText = button.textContent;
        pending = Promise.resolve()
          .then(fn)
          .finally(function () {
            if (button && button.__restoreText != null) button.textContent = button.__restoreText;
          });
        return pending;
      }
    },
    AccountingApi: {
      cfPortalSelfBindQuizStart: async () => opts.startRes || {
        success: true,
        challenge_id: 'ch-1',
        questions: [{ type: 'road', prompt: '路名', input: 'text' }, { type: 'floor', prompt: '樓層', input: 'text' }]
      },
      cfPortalSelfBindQuizSubmit: async () => {
        if (opts.submitError) throw opts.submitError;
        return opts.submitRes;
      },
      cfPortalAuth: async () => {
        authCalls += 1;
        if (authDelayMs) await new Promise((r) => setTimeout(r, authDelayMs));
        return { success: true, projects: [{ project_no: '800' }] };
      }
    }
  });
  function $(id) {
    return element(id);
  }
  context.$ = $;
  // inject helpers then handler
  vm.runInContext(helpers + '\n' + handler, context);
  element('btnBindSubmit').onclick();
  await pending;
  // give microtask for background refresh
  await new Promise((r) => setTimeout(r, authDelayMs ? Math.min(authDelayMs, 20) : 0));
  return { element, messages, authCalls, quizBindState };
}

test('GB-33-FIX1 答對：立刻顯示綁定成功卡，不需等 cfPortalAuth', async () => {
  const f = await runSimpleSubmit({
    authDelayMs: 200,
    submitRes: {
      success: true,
      project_no: '800',
      rich_menu_sync: { success: true, verified: true, richMenuId: 'member' }
    }
  });
  assert.equal(f.element('bindDoneCard').classList.contains('hidden'), false);
  assert.equal(f.element('bindFormCard').classList.contains('hidden'), true);
  assert.match(f.element('bindDoneHeading').textContent, /綁定成功/);
  assert.match(f.element('bindDoneText').textContent, /案件 800/);
  assert.equal(f.authCalls, 1, '背景仍會刷新案件');
});

test('GB-33-FIX1 答錯：顯示失敗提示與再試／協助', async () => {
  const f = await runSimpleSubmit({
    submitRes: {
      success: false,
      message: '核對未通過，請再試或請設計師協助',
      wrong_answers: { road: 'x', floor: 'y' },
      assist_only: false
    }
  });
  assert.equal(f.element('bindDoneCard').classList.contains('hidden'), true);
  assert.equal(f.messages.at(-1)[1], 'err');
  assert.match(f.messages.at(-1)[0], /核對未通過/);
  assert.equal(f.element('bindQuizFailActions').classList.contains('hidden'), false);
});

test('GB-33-FIX1 鎖定／僅協助：隱藏再試', async () => {
  const f = await runSimpleSubmit({
    submitRes: {
      success: false,
      locked: true,
      assist_only: true,
      message: '請改走請設計師協助'
    }
  });
  assert.equal(f.element('bindDoneCard').classList.contains('hidden'), true);
  assert.equal(f.element('btnQuizRetry').classList.contains('hidden'), true);
  assert.equal(f.element('bindQuizFailActions').classList.contains('hidden'), false);
});

test('GB-33-FIX1 逾時：明確提示且不開成功卡', async () => {
  const err = new Error('連線逾時，請再試一次');
  err.name = 'AbortError';
  const f = await runSimpleSubmit({ submitError: err });
  assert.equal(f.element('bindDoneCard').classList.contains('hidden'), true);
  assert.equal(f.messages.at(-1)[1], 'err');
  assert.match(f.messages.at(-1)[0], /逾時/);
});

test('GB-33-FIX1 選單未確認但已寫入：不當答錯，並回到案號可重開', async () => {
  const f = await runSimpleSubmit({
    submitRes: {
      success: false,
      binding_saved: true,
      project_no: '800',
      message: '案場資料已記錄，但 LINE 選單尚未確認完成。請重試，不會重複綁定。'
    }
  });
  assert.equal(f.element('bindDoneCard').classList.contains('hidden'), true);
  assert.equal(f.element('bindQuizFailActions').classList.contains('hidden'), true);
  assert.equal(f.quizBindState.step, 'project');
  assert.equal(f.element('bindSimpleProjectNo').value, '800');
  assert.equal(f.element('btnBindSubmit').classList.contains('hidden'), false);
  assert.equal(f.element('btnBindSubmit').textContent, '開始核對');
  assert.match(f.messages.at(-1)[0], /選單尚未確認|案場已記錄|案場資料已記錄/);
});

test('GB-33-FIX1 出題步驟會把按鈕改成送出答案', async () => {
  const f = await runSimpleSubmit({ step: 'project' });
  assert.equal(f.quizBindState.step, 'quiz');
  assert.equal(f.element('btnBindSubmit').textContent, '送出答案');
  assert.equal(f.element('bindQuizStepQuestions').classList.contains('hidden'), false);
});
