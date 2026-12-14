/**
 * 靜態契約：quote-editor-ai.js Codex 修正
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'quote-editor-ai.js'),
  'utf8'
);

test('建議預設不打勾', () => {
  assert.doesNotMatch(src, /checkbox" checked/);
  assert.match(src, /checkbox" data-i=/);
});

test('匯入成功後清掉已匯入建議（用 suggestion_id）', () => {
  assert.match(src, /removeImportedSuggestions/);
  assert.match(src, /suggestion_id/);
  assert.match(src, /ensureSuggestionIds/);
  assert.doesNotMatch(
    src,
    /removeImportedSuggestions[\s\S]{0,400}it\.tab[\s\S]{0,80}it\.item[\s\S]{0,80}it\.qty/
  );
});

test('丟棄／done 後用 requestSeq 擋晚到結果', () => {
  assert.match(src, /requestSeq/);
  assert.match(src, /invalidateJobRequest/);
  assert.match(src, /isCurrentRequest/);
});

test('running 輪詢不送 try_fallback', () => {
  assert.match(src, /lastPollStatus !== 'running'/);
  assert.match(src, /try_fallback:\s*allowFallback/);
});

test('輪詢用 setTimeout 鏈不重疊', () => {
  assert.match(src, /setTimeout\(runOnce/);
  assert.doesNotMatch(src, /setInterval\(/);
});

test('衝突前先清已寫入項', () => {
  const idxClear = src.indexOf('removeImportedSuggestions(res.items)');
  const idxConflict = src.indexOf('res.conflict');
  assert.ok(idxClear > 0 && idxConflict > idxClear);
});

test('附件白名單與合計上限寫在前端', () => {
  assert.match(src, /pendingDocs/);
  assert.match(src, /MAX_ATTACH_TOTAL\s*=\s*5/);
  assert.match(src, /MAX_DOC_BYTES\s*=\s*8\s*\*\s*1024\s*\*\s*1024/);
  assert.match(src, /DOC_EXT_OK\s*=\s*\{\s*pdf:\s*1,\s*csv:\s*1,\s*xlsx:\s*1\s*\}/);
  assert.match(src, /DOC_EXT_BAD\s*=\s*\{\s*xlsm:\s*1/);
  assert.match(src, /attachments:\s*pendingDocs/);
  assert.match(src, /圖＋文件合計最多 5/);
});

test('重複 suggestion_id 會重生唯一 id', () => {
  assert.match(src, /var seen = \{\}/);
  assert.match(src, /seen\[sid\]/);
  const fnMatch = src.match(/function ensureSuggestionIds\(list\) \{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, '找不到 ensureSuggestionIds');
  const ensureSuggestionIds = new Function(`${fnMatch[0]}; return ensureSuggestionIds;`)();
  const out = ensureSuggestionIds([
    { suggestion_id: 'dup', item: 'A' },
    { suggestion_id: 'dup', item: 'B' },
    { suggestion_id: 'ok', item: 'C' },
    { item: 'D' },
  ]);
  assert.equal(out[0].suggestion_id, 'dup');
  assert.notEqual(out[1].suggestion_id, 'dup');
  assert.equal(out[2].suggestion_id, 'ok');
  assert.ok(out[3].suggestion_id);
  const ids = out.map((x) => x.suggestion_id);
  assert.equal(new Set(ids).size, ids.length);
});

// ——————————————————————————————————————————————
// GB-48 助理線：分空間寫入、價目表為準的標示、付費先問、多輪問答（試用連結）
// ——————————————————————————————————————————————
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, '..', 'quote-editor.html'), 'utf8');
const apiSrc = readFileSync(join(here, '..', '..', '..', 'shared', 'js', 'accounting_api.js'), 'utf8');

function loadHelpers() {
  const ctx = vm.createContext({});
  vm.runInContext(src, ctx);
  return ctx.QuoteEditorAi._helpers;
}

const ZONES = [
  { zone_id: 'z1', name: '客廳' },
  { zone_id: 'z2', name: '主臥' },
  { zone_id: 'z3', name: '主臥' },
  { zone_id: 'z4', name: '廚 房' },
];

test('E3 每項建議各自決定空間：助理指定且唯一吻合才採用，否則用預設空間', () => {
  const { resolveSuggestionZone } = loadHelpers();
  const plain = (o) => JSON.parse(JSON.stringify(o));
  assert.deepEqual(plain(resolveSuggestionZone({ zone_name: '客廳' }, ZONES, 'z2')), { zone_id: 'z1', from: 'ai' });
  assert.deepEqual(plain(resolveSuggestionZone({ zone_name: ' 廚房 ' }, ZONES, 'z2')), { zone_id: 'z4', from: 'ai' });
  // 同名空間有兩個：不亂猜，用預設
  assert.deepEqual(plain(resolveSuggestionZone({ zone_name: '主臥' }, ZONES, 'z1')), { zone_id: 'z1', from: 'default' });
  // 助理講了不存在的空間、或沒講：用預設
  assert.deepEqual(plain(resolveSuggestionZone({ zone_name: '陽台' }, ZONES, 'z2')), { zone_id: 'z2', from: 'default' });
  assert.deepEqual(plain(resolveSuggestionZone({}, ZONES, 'z2')), { zone_id: 'z2', from: 'default' });
  // 預設空間已經不存在：退到第一個空間；完全沒有空間：空字串（寫入會被擋）
  assert.deepEqual(plain(resolveSuggestionZone({}, ZONES, 'gone')), { zone_id: 'z1', from: 'default' });
  assert.deepEqual(plain(resolveSuggestionZone({ zone_name: '客廳' }, [], '')), { zone_id: '', from: 'default' });
});

test('E3 寫入時每項帶自己的空間，只給畫面用的欄位不送出', () => {
  const { buildImportItems } = loadHelpers();
  const out = JSON.parse(JSON.stringify(buildImportItems([
    { suggestion_id: 's1', item: '層板', unit_price: 500, _zone_id: 'z1', _zone_from: 'ai' },
    { suggestion_id: 's2', item: '電器櫃', unit_price: 18000, _zone_id: 'z2', _zone_from: 'user' },
    { suggestion_id: 's3', item: '沒空間' },
  ])));
  assert.deepEqual(out, [
    { suggestion_id: 's1', item: '層板', unit_price: 500, zone_id: 'z1' },
    { suggestion_id: 's2', item: '電器櫃', unit_price: 18000, zone_id: 'z2' },
    { suggestion_id: 's3', item: '沒空間', zone_id: '' },
  ]);
  // 有任何一項沒有空間就不送
  assert.match(src, /missingZone/);
  assert.match(src, /import_id:\s*lastResultJobId/);
  assert.match(src, /items:\s*importItems/);
});

test('E3 每列有自己的空間選單，且選單不在勾選用的 label 裡（點選單不會誤勾）', () => {
  assert.match(src, /select data-zone-i=/);
  const row = src.match(/'<label class="ai-suggest-row">'[\s\S]*?'<\/span><\/label>'/);
  assert.ok(row, '找不到建議列的 label');
  assert.doesNotMatch(row[0], /<select/);
  assert.match(src, /_zone_from = 'user'/);
});

test('E2 建議列標示單價來源：價目表價／被改成價目表價／助理估的價', () => {
  const { suggestionNotes } = loadHelpers();
  const texts = (s) => Array.from(suggestionNotes(s), (n) => n.text);
  assert.deepEqual(texts({ price_source: 'catalog', unit_price: 500 }), ['價目表單價']);
  assert.deepEqual(
    texts({ price_source: 'catalog', unit_price: 500, price_adjusted: true, ai_unit_price: 999 }),
    ['單價已改用價目表的 500（助理原本寫 999）']
  );
  assert.deepEqual(
    texts({ price_source: 'catalog', unit_price: 18000, unit: '座', unit_adjusted: true, ai_unit: '式' }),
    ['單位已改成價目表的「座」（助理原本寫「式」），請確認數量', '價目表單價']
  );
  assert.deepEqual(texts({ price_source: 'ai', unit_price: 8000 }), ['價目表沒有這項，這是助理估的價，請確認']);
  assert.deepEqual(
    texts({ price_source: 'ai', catalog_no_price: true, unit_price: 3000 }),
    ['價目表有這項但沒有標價，這是助理估的價，請確認']
  );
  // 舊資料沒有來源標記：不亂標
  assert.deepEqual(texts({ unit_price: 500 }), []);
});

test('E9 相容：後端說沒有新增時不顯示成功、不說已寫入；略過的項目也從清單拿掉', () => {
  assert.match(src, /var nothingAdded = Number\(res\.added\) === 0/);
  assert.match(src, /res\.message \|\| \(nothingAdded \? '沒有新增任何項目' : '已寫入草稿'\)/);
  assert.match(src, /removeImportedSuggestions\(res\.skipped\)/);
  // 後端已經說了要重新載入就不再重複加一次
  assert.match(src, /\/重新載入\/\.test\(conflictMsg\) \? conflictMsg : conflictMsg \+ '（請重新載入）'/);
  // 回應在路上掉了：不能說成一定沒寫入
  assert.match(src, /連線中斷，不確定有沒有寫入。請先按「重新載入」/);
});

test('E4 先問才花錢：只有按了確認才送 paid_confirm；一般輪詢不送', () => {
  const confirmFn = src.match(/async function confirmPaid\([\s\S]*?\n  \}\n/);
  assert.ok(confirmFn, '找不到 confirmPaid');
  assert.match(confirmFn[0], /paid_confirm:\s*true/);
  // 除了 confirmPaid 之外，其他地方不得送 paid_confirm
  assert.equal(src.split('paid_confirm').length - 1, 2, '只允許 confirmPaid 內一處送出＋一處註解');
  const pollFn = src.match(/function pollJob\([\s\S]*?\n    runOnce\(\);\n  \}/);
  assert.ok(pollFn);
  assert.doesNotMatch(pollFn[0], /paid_confirm/);
  // API 層：沒帶就送空字串
  assert.match(apiSrc, /paid_confirm:\s*payload\.paid_confirm \? '1' : ''/);
  // 畫面：詢問框預設隱藏，有「改用」與「繼續等」兩個選擇
  assert.match(html, /id="aiPaidBox"[^>]*hidden/);
  assert.match(html, /id="aiPaidYes">這次改用付費 AI</);
  assert.match(html, /id="aiPaidNo">繼續等公司電腦</);
});

test('E4 詢問文字講清楚大約多少錢、本月用了多少', () => {
  const { paidOfferText } = loadHelpers();
  assert.equal(
    paidOfferText({ est_twd: 1, spent_twd: 12.5, cap_twd: 300 }),
    '公司那台 AI 電腦現在沒辦法處理。要這一次改用付費 AI 嗎？（這次大約 NT$1；本月已用約 NT$12.5／上限 NT$300）'
  );
  assert.equal(paidOfferText({}), '公司那台 AI 電腦現在沒辦法處理。要這一次改用付費 AI 嗎？');
});

test('E6 多輪問答只在試用連結 assistant=chat 開啟，現行畫面不變', () => {
  const { isChatModeUrl } = loadHelpers();
  assert.equal(isChatModeUrl('?project_no=999&assistant=chat'), true);
  assert.equal(isChatModeUrl('?assistant=chat&layout=wide'), true);
  assert.equal(isChatModeUrl('?project_no=999'), false);
  assert.equal(isChatModeUrl('?assistant=chatty'), false);
  assert.equal(isChatModeUrl('?xassistant=chat'), false);
  assert.equal(isChatModeUrl(''), false);
  assert.match(src, /task_action:\s*chatMode \? 'quote\.chat' : 'quote\.suggest'/);
  // 對話區與問答說明預設隱藏；一問一答的說明預設顯示
  assert.match(html, /id="aiChatBox" hidden/);
  assert.match(html, /id="aiHintChat" hidden/);
  assert.doesNotMatch(html, /id="aiHintSuggest"[^>]*hidden/);
  // 對話內容一律跳脫後才放進畫面
  assert.match(src, /'<span class="ai-chat-text">' \+ escapeHtml\(m\.text\)/);
});

test('C3／E1 畫面說明已更新：助理看得到報價售價面、看不到成本', () => {
  assert.doesNotMatch(html, /目前看不到這份報價已有的內容/);
  assert.match(html, /只有售價，看不到成本/);
});

test('頁面載入的是新版助理程式與 API', () => {
  assert.match(html, /quote-editor-ai\.js\?v=quote-ai-7/);
  assert.match(html, /accounting_api\.js\?v=quote-ai-gb48/);
  assert.match(apiSrc, /action: 'quote_ai_history'/);
  assert.match(apiSrc, /import_id: payload\.import_id \|\| ''/);
  assert.match(apiSrc, /chat_since: payload\.chat_since \|\| ''/);
});
