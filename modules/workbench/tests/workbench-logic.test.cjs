const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../workbench-logic.js');

// 2026-12-14 10:00 台北 = 02:00Z
const NOW = Date.UTC(2026, 11, 14, 2, 0, 0);
const DAY = 86400000;

test('台北日期與時刻', () => {
  assert.equal(L.todayYmd(NOW), '2026-12-14');
  assert.equal(L.formatHm(NOW), '10:00');
  assert.equal(L.todayYmd(Date.UTC(2026, 11, 13, 16, 30)), '2026-12-14'); // 台北 00:30
});

test('LIFF ID：設定檔優先；空白時才收網址參數；只收本公司 channel', () => {
  assert.equal(L.resolveLiffId('?liffId=2007974938-AbCd1234', ''), '2007974938-AbCd1234');
  assert.equal(L.resolveLiffId('?liffId=2007974938-AbCd1234', '2007974938-Zz998877'), '2007974938-Zz998877');
  assert.equal(L.resolveLiffId('?liffId=1234567890-EvilAbcd', ''), '');
  assert.equal(L.resolveLiffId('?liffId=<script>', ''), '');
  assert.equal(L.resolveLiffId('', ''), '');
  assert.equal(L.resolveLiffId('', '1234567890-EvilAbcd'), '');
});

test('派工快取：7 天內顯示、超過 7 天不顯示、壞資料當空', () => {
  const tasks = [{ id: 't1' }];
  const fresh = L.readDispatchCache(L.buildDispatchCache(tasks, 'ops-ende', NOW - 6 * DAY), NOW);
  assert.equal(fresh.state, 'fresh');
  assert.deepEqual(fresh.tasks, tasks);
  assert.equal(fresh.workerId, 'ops-ende');
  const old = L.readDispatchCache(L.buildDispatchCache(tasks, 'ops-ende', NOW - 7 * DAY - 1), NOW);
  assert.equal(old.state, 'expired');
  assert.deepEqual(old.tasks, []);
  assert.equal(L.readDispatchCache('{bad', NOW).state, 'empty');
  assert.equal(L.readDispatchCache(null, NOW).state, 'empty');
  assert.equal(L.readDispatchCache(L.buildDispatchCache(tasks, '', NOW + DAY), NOW).state, 'expired');
  const other = L.buildDispatchCache(tasks, 'ops-ende', NOW, 'U_other');
  assert.equal(L.readDispatchCache(other, NOW, 'U_me').state, 'empty');
  assert.equal(L.readDispatchCache(other, NOW, 'U_other').state, 'fresh');
});

test('對派工名字：唯一命中才算', () => {
  const workers = [
    { id: 'ops-ende', name: '恩德' },
    { id: 'ops-ayong', name: '阿勇' },
    { id: 'ops-old', name: '老王', archived: true }
  ];
  assert.equal(L.matchWorker(workers, ['恩德']), 'ops-ende');
  assert.equal(L.matchWorker(workers, ['阿勇 Yong']), 'ops-ayong');
  assert.equal(L.matchWorker(workers, ['老王']), '');
  assert.equal(L.matchWorker(workers, ['小明']), '');
  assert.equal(L.matchWorker([...workers, { id: 'x', name: '恩德' }], ['恩德']), '');
  assert.equal(L.matchWorker(workers, []), '');
});

test('我的派工：只留派給我、未刪；完成的只留今天完成', () => {
  const tasks = [
    { id: 'a', assigneeId: 'ops-ende', title: '進行中' },
    { id: 'b', assigneeId: 'ops-ayong', title: '別人的' },
    { id: 'c', assigneeId: 'ops-ende', completed: true, completedAt: NOW - 3600000 },
    { id: 'd', assigneeId: 'ops-ende', completed: true, completedAt: NOW - DAY },
    { id: 'e', assigneeId: 'ops-ende', trashedAt: NOW },
    { id: 'f', assigneeId: 'ops-ende', completed: true }
  ];
  assert.deepEqual(L.pickMyTasks(tasks, 'ops-ende', NOW).map((t) => t.id), ['a', 'c']);
  assert.deepEqual(L.pickMyTasks(tasks, '', NOW), []);
});

test('排序：未完成在前，置頂、急件、限期早、派工順序', () => {
  const sorted = L.sortTasks([
    { id: 'done', completed: true, pinned: true },
    { id: 'late', dueDate: '2026-12-20', order: 0 },
    { id: 'soon', dueDate: '2026-12-15', order: 5 },
    { id: 'urgent', urgency: 'urgent' },
    { id: 'pin', pinned: true, urgency: 'low' },
    { id: 'nodue', order: 1 }
  ]);
  assert.deepEqual(sorted.map((t) => t.id), ['pin', 'urgent', 'soon', 'late', 'nodue', 'done']);
});

test('標完成：沿用派工頁 todo_update，工務只送完成欄位', () => {
  const req = L.buildCompleteRequest('tok', { id: 'task-1', title: '不要送' }, true, NOW);
  assert.deepEqual(req, {
    action: 'todo_update',
    liff_id_token: 'tok',
    clientRole: 'worker',
    task: { id: 'task-1', completed: true, completedAt: NOW }
  });
  assert.deepEqual(L.buildCompleteRequest('tok', { id: 'task-1' }, false, NOW).task, {
    id: 'task-1', completed: false, completedAt: ''
  });
  assert.deepEqual(L.buildListRequest('tok'), { action: 'todo_list', liff_id_token: 'tok' });
});

test('施工回報：一次一案；沒有案號要先填', () => {
  assert.deepEqual(L.buildReportLink({ caseNo: '812' }), { url: L.REPORT_LIFF_URL, caseNo: '812', needsCase: false });
  assert.equal(L.buildReportLink({ caseNo: '案812-A' }).caseNo, '812');
  assert.equal(L.buildReportLink({ caseNo: '9999' }).needsCase, true);
  assert.equal(L.buildReportLink({}).needsCase, true);
  assert.equal(L.buildAppealLink(), 'https://liff.line.me/2007974938-2nPKg3J0#/my-personal');
});

test('精簡派工欄位', () => {
  const s = L.slimTask({ id: 1, caseNo: 812, title: 'x', urgency: 'urgent', extra: 'drop' });
  assert.equal(s.id, '1');
  assert.equal(s.caseNo, '812');
  assert.equal(s.extra, undefined);
});

test('今日次數：本機略過失敗與非今天；雲端取 punches', () => {
  const history = [
    { timestamp: NOW - 3600000, message: '打卡成功！\n預計下班：17:30' },
    { timestamp: NOW - 1800000, message: '打卡失敗' },
    { timestamp: NOW - DAY, message: '打卡成功！' }
  ];
  const local = L.localTodayPunches(history, NOW);
  assert.equal(local.length, 1);
  const report = { records: { U1: { dailyData: { '2026-12-14': { punches: [{ time: '08:31' }, { time: '09:00' }] } } } } };
  assert.deepEqual(L.serverTodayPunches(report, 'U1', NOW), ['08:31', '09:00']);
  assert.deepEqual(L.serverTodayPunches({ records: {} }, 'U1', NOW), []);
  assert.equal(L.serverTodayPunches(null, 'U1', NOW), null);
});

test('今日次數：同一次打卡的兩筆本機紀錄只算一次', () => {
  const t = NOW - 600000;
  const history = [
    { timestamp: t + 300, message: '打卡成功！', pageInstance: 'p1' },
    { timestamp: t, message: '打卡成功！', pageInstance: 'p1' },
    { timestamp: t - 3600000 + 10, message: '打卡成功！\n(紀錄已暫存，雲端將自動補傳)', pageInstance: null },
    { timestamp: t - 3600000, message: '打卡成功！\n(紀錄已暫存，雲端將自動補傳)', pageInstance: null }
  ];
  assert.equal(L.localTodayPunches(history, NOW).length, 2);
});

test('今日次數合併：雲端為準，比雲端最後一筆還晚的本機卡算「寫入中」', () => {
  assert.deepEqual(L.summarizeToday([NOW - 600000], ['08:31']), { count: 2, last: '09:50', pendingSync: true });
  assert.deepEqual(L.summarizeToday([NOW - 600000], ['08:31', '09:50']), { count: 2, last: '09:50', pendingSync: false });
  assert.deepEqual(L.summarizeToday([], ['08:00', '17:40']), { count: 2, last: '17:40', pendingSync: false });
  assert.deepEqual(L.summarizeToday([NOW - 600000], null), { count: 1, last: '09:50', pendingSync: false });
  assert.deepEqual(L.summarizeToday([NOW - 600000], []), { count: 1, last: '09:50', pendingSync: true });
  // 雲端記按下時間、本機記回應時間，跨分鐘也算同一次
  assert.deepEqual(L.summarizeToday([NOW - 600000], ['09:49']), { count: 1, last: '09:49', pendingSync: false });
  assert.deepEqual(L.summarizeToday([NOW - 600000 - 3600000, NOW - 600000], ['08:48', '09:49']), { count: 2, last: '09:49', pendingSync: false });
  assert.deepEqual(L.summarizeToday([NOW - 600000], ['09:40']), { count: 2, last: '09:50', pendingSync: true });
  assert.equal(L.describeToday(L.summarizeToday([], null)), '今天還沒打卡');
  assert.equal(L.describeToday(L.summarizeToday([], ['08:00', '17:40'])), '今天已打 2 次，最後 17:40');
});

function jwt(exp) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return b({ alg: 'HS256' }) + '.' + b({ exp }) + '.sig';
}

test('ID token 到期判斷', () => {
  assert.equal(L.isIdTokenFresh(jwt(NOW / 1000 + 3600), NOW, 60), true);
  assert.equal(L.isIdTokenFresh(jwt(NOW / 1000 + 30), NOW, 60), false);
  assert.equal(L.isIdTokenFresh('not-a-jwt', NOW, 60), false);
  assert.equal(L.isIdTokenFresh('', NOW, 60), false);
});

test('標完成錯誤轉人話', () => {
  assert.match(L.explainTodoError('權限不足（寫入需權限 ≥ 2）'), /派工權限/);
  assert.match(L.explainTodoError('LIFF 驗證失敗'), /重新開啟工作台/);
  assert.match(L.explainTodoError('找不到任務'), /已被刪除或改派/);
  assert.equal(L.explainTodoError('其他'), '其他');
});
