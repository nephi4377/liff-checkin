/**
 * 個人工作台外加區：今日次數、我的派工（標完成／施工回報）、補卡捷徑。
 * 原則：這裡任何失敗都只顯示在本區，絕不碰打卡鈕與打卡流程。
 */
(function () {
  'use strict';

  var L = window.WorkbenchLogic;
  var TODO_GAS_URL =
    'https://script.google.com/macros/s/AKfycbwbEVAfoO9eRzcUSfESIwih1Poub657h_9jz5UcqTXbxsDQOZ3mjLm1nHZfn_WM2K8/exec';
  var ATTENDANCE_GAS_URL =
    'https://script.google.com/macros/s/AKfycbz5-DUPNNciVdvE5wrOogNgxYt8EpDZppAe9f2cUh8pW9y3i29fB6n0RA5r-A5KuAiz/exec';
  var KEY_DISPATCH = 'workbench_dispatch_cache';
  var KEY_WORKER_PREFIX = 'workbench_worker_id:';
  var FETCH_TIMEOUT_MS = 20000;

  var state = {
    user: null,
    idToken: '',
    workerId: '',
    workers: [],
    tasks: [],
    savedAt: 0,
    loading: false,
    rowBusy: {},
    rowError: {},
    serverPunches: null,
    pendingReport: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function setState(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'wb-state' + (kind ? ' is-' + kind : '');
  }

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (e) {
      /* 空間滿就不存，不影響畫面 */
    }
  }

  function withTimeout(promise) {
    return Promise.race([
      promise,
      new Promise(function (_, rej) {
        setTimeout(function () {
          rej(new Error('連線逾時'));
        }, FETCH_TIMEOUT_MS);
      })
    ]);
  }

  function postTodo(body) {
    return withTimeout(
      fetch(TODO_GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        cache: 'no-store'
      })
    ).then(function (res) {
      return res.text().then(function (text) {
        var data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          throw new Error('伺服器回應看不懂');
        }
        if (!data || data.success === false) throw new Error((data && data.message) || '伺服器沒有成功');
        return data;
      });
    });
  }

  function sourceParam() {
    try {
      return new URLSearchParams(window.location.search).get('source') ||
        (window.liff && liff.isInClient() ? 'richmenu' : 'unknown');
    } catch (e) {
      return 'unknown';
    }
  }

  // ---------------- 今日打卡次數 ----------------

  function renderToday() {
    var history = [];
    try {
      history = AppStorage.getHistory();
    } catch (e) {
      history = [];
    }
    var now = Date.now();
    var summary = L.summarizeToday(L.localTodayPunches(history, now), state.serverPunches);
    $('wb-today-text').textContent = L.describeToday(summary);
    var note = $('wb-today-note');
    if (summary.pendingSync) {
      note.textContent = '剛打的卡雲端還在寫入，稍後會出現在出勤紀錄。';
      note.classList.remove('hidden');
    } else {
      note.classList.add('hidden');
    }
  }

  function loadTodayFromServer(userId) {
    var stateEl = $('wb-today-state');
    setState(stateEl, '更新中', 'busy');
    var ymd = L.todayYmd(Date.now());
    var url = new URL(ATTENDANCE_GAS_URL);
    url.searchParams.append('page', 'attendance_api');
    url.searchParams.append('action', 'get_report');
    url.searchParams.append('startDate', ymd);
    url.searchParams.append('endDate', ymd);
    url.searchParams.append('userId', userId);
    url.searchParams.append('operatorId', userId);
    url.searchParams.append('source', sourceParam());
    withTimeout(fetch(url.toString(), { cache: 'no-store' }))
      .then(function (res) {
        return res.json();
      })
      .then(function (data) {
        var punches = L.serverTodayPunches(data, userId, Date.now());
        if (punches === null) throw new Error((data && data.message) || '讀不到出勤紀錄');
        state.serverPunches = punches;
        setState(stateEl, '已更新 ' + L.formatHm(Date.now()));
        renderToday();
      })
      .catch(function () {
        setState(stateEl, '雲端紀錄暫時讀不到，先顯示本機紀錄', 'error');
      });
  }

  // ---------------- 我的派工 ----------------

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function dispatchMsg(text, isError) {
    var el = $('wb-dispatch-msg');
    el.textContent = text || '';
    el.className = 'wb-note' + (isError ? ' is-error' : '');
  }

  function taskCard(t) {
    var busy = !!state.rowBusy[t.id];
    var err = state.rowError[t.id];
    var chips = '';
    if (t.caseNo) chips += '<span class="wb-chip">案號 ' + escapeHtml(t.caseNo) + '</span>';
    if (t.urgency === 'urgent') chips += '<span class="wb-chip wb-chip-urgent">急</span>';
    if (t.dueDate) chips += '<span class="wb-chip wb-chip-due">限期 ' + escapeHtml(t.dueDate) + '</span>';
    if (t.completed && t.completedAt) chips += '<span class="wb-chip wb-chip-due">' + L.formatHm(t.completedAt) + ' 完成</span>';
    var detail = [t.detail, t.workerNote ? '備註：' + t.workerNote : ''].filter(Boolean).join('\n');
    var doneLabel = busy ? '處理中…' : (t.completed ? '取消完成' : '標完成');
    return (
      '<li class="wb-task' + (t.completed ? ' is-done' : '') + '" data-task="' + escapeHtml(t.id) + '">' +
      (chips ? '<div class="wb-task-top">' + chips + '</div>' : '') +
      '<div class="wb-task-title">' + escapeHtml(t.title || '（沒有標題）') + '</div>' +
      (detail ? '<div class="wb-task-detail">' + escapeHtml(detail) + '</div>' : '') +
      '<div class="wb-task-actions">' +
      '<button type="button" class="wb-btn ' + (t.completed ? '' : 'wb-btn-done') + '" data-act="toggle"' +
      (busy || !state.idToken ? ' disabled' : '') + '>' + doneLabel + '</button>' +
      '<button type="button" class="wb-btn" data-act="report">施工回報</button>' +
      '</div>' +
      (err ? '<div class="wb-task-err" role="alert">' + escapeHtml(err) + '</div>' : '') +
      '</li>'
    );
  }

  function renderTasks() {
    var mine = L.sortTasks(L.pickMyTasks(state.tasks, state.workerId, Date.now()));
    var open = mine.filter(function (t) { return !t.completed; });
    var done = mine.filter(function (t) { return t.completed; });
    $('wb-task-list').innerHTML = open.map(taskCard).join('');
    $('wb-done-list').innerHTML = done.map(taskCard).join('');
    $('wb-done-count').textContent = String(done.length);
    $('wb-done-wrap').classList.toggle('hidden', !done.length);
    $('wb-worker-change').classList.toggle('hidden', !state.workerId || !state.workers.length);
    if (!state.workerId) return;
    if (!open.length && !done.length) {
      dispatchMsg(state.savedAt ? '目前沒有派給你的工作。' : '');
    } else if (!open.length) {
      dispatchMsg('派給你的工作都完成了。');
    } else {
      dispatchMsg('');
    }
  }

  function showWorkerPicker() {
    var wrap = $('wb-worker-pick');
    var sel = $('wb-worker-select');
    var list = (state.workers || []).filter(function (w) { return w && w.id && !w.archived; });
    if (!list.length) {
      wrap.classList.add('hidden');
      dispatchMsg('派工名單是空的，請聯絡派工人員。', true);
      return;
    }
    sel.innerHTML = '<option value="">請選擇</option>' + list.map(function (w) {
      return '<option value="' + escapeHtml(w.id) + '">' + escapeHtml(w.name || w.id) + '</option>';
    }).join('');
    wrap.classList.remove('hidden');
    dispatchMsg('第一次使用：選你在派工單上的名字，之後就不再問。');
  }

  /** 記住的派工名字綁 LINE 帳號：同一支手機換人用時不沿用前一人 */
  function workerKey() {
    return KEY_WORKER_PREFIX + ((state.user && state.user.userId) || '');
  }

  function resolveWorker() {
    var ids = (state.workers || []).map(function (w) { return w && w.id; });
    var saved = storageGet(workerKey()) || '';
    if (saved && ids.indexOf(saved) >= 0) return saved;
    var names = state.user ? [state.user.displayName] : [];
    return L.matchWorker(state.workers, names);
  }

  function saveCache() {
    var mine = L.pickMyTasks(state.tasks, state.workerId, Date.now()).map(L.slimTask);
    storageSet(KEY_DISPATCH, L.buildDispatchCache(mine, state.workerId, state.savedAt, state.user && state.user.userId));
  }

  function showCache() {
    var cache = L.readDispatchCache(storageGet(KEY_DISPATCH), Date.now(), state.user && state.user.userId);
    if (cache.state === 'fresh') {
      state.tasks = cache.tasks;
      state.savedAt = cache.savedAt;
      if (!state.workerId) state.workerId = cache.workerId || storageGet(workerKey()) || '';
      renderTasks();
      setState($('wb-dispatch-state'), '更新於 ' + L.formatHm(cache.savedAt));
    } else if (cache.state === 'expired') {
      dispatchMsg('上次的派工已超過 7 天，先不顯示，等更新。');
    }
  }

  function loadDispatch() {
    if (!state.idToken) {
      setState($('wb-dispatch-state'), '');
      if (!state.savedAt) dispatchMsg('需要 LINE 登入才能讀派工。', true);
      return;
    }
    if (state.loading) return;
    if (!L.isIdTokenFresh(state.idToken, Date.now(), 60)) {
      setState($('wb-dispatch-state'), state.savedAt ? '先顯示上次內容' : '');
      dispatchMsg(L.explainTodoError('LIFF 驗證失敗'), true);
      return;
    }
    state.loading = true;
    setState($('wb-dispatch-state'), '更新中', 'busy');
    postTodo(L.buildListRequest(state.idToken))
      .then(function (data) {
        state.workers = Array.isArray(data.workers) ? data.workers : [];
        state.tasks = (Array.isArray(data.tasks) ? data.tasks : []).map(L.slimTask);
        var deleted = Array.isArray(data.deletedIds) ? data.deletedIds : [];
        if (deleted.length) {
          state.tasks = state.tasks.filter(function (t) { return deleted.indexOf(t.id) < 0; });
        }
        state.savedAt = Date.now();
        state.workerId = resolveWorker();
        if (!state.workerId) {
          renderTasks();
          showWorkerPicker();
        } else {
          $('wb-worker-pick').classList.add('hidden');
          renderTasks();
          saveCache();
        }
        setState($('wb-dispatch-state'), '更新於 ' + L.formatHm(state.savedAt));
      })
      .catch(function (err) {
        var had = !!state.savedAt;
        setState($('wb-dispatch-state'), had ? '更新失敗，先顯示上次內容' : '讀取失敗', 'error');
        if (!had) dispatchMsg('派工讀不到：' + L.explainTodoError(err && err.message ? err.message : '請稍後再開一次') + '（打卡不受影響）', true);
      })
      .then(function () {
        state.loading = false;
      });
  }

  function findTask(id) {
    for (var i = 0; i < state.tasks.length; i++) if (state.tasks[i].id === id) return state.tasks[i];
    return null;
  }

  function toggleComplete(id) {
    var t = findTask(id);
    if (!t || state.rowBusy[id] || !state.idToken) return;
    if (!L.isIdTokenFresh(state.idToken, Date.now(), 60)) {
      state.rowError[id] = L.explainTodoError('LIFF 驗證失敗');
      renderTasks();
      return;
    }
    var next = !t.completed;
    state.rowBusy[id] = true;
    delete state.rowError[id];
    renderTasks();
    var now = Date.now();
    postTodo(L.buildCompleteRequest(state.idToken, t, next, now))
      .then(function (data) {
        var saved = data && data.task ? L.slimTask(data.task) : null;
        t.completed = saved ? saved.completed : next;
        t.completedAt = saved ? saved.completedAt : (next ? now : 0);
        saveCache();
      })
      .catch(function (err) {
        state.rowError[id] = '沒成功：' + L.explainTodoError(err && err.message) + '（打卡不受影響）';
      })
      .then(function () {
        delete state.rowBusy[id];
        renderTasks();
      });
  }

  function copyText(text) {
    if (!text) return Promise.resolve(false);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    return Promise.resolve(false);
  }

  function openReportSheet(id) {
    var t = findTask(id);
    if (!t) return;
    var link = L.buildReportLink(t);
    state.pendingReport = link;
    var textEl = $('wb-report-text');
    if (link.needsCase) {
      textEl.textContent = '這筆派工沒有案號。打開回報頁後，請在「案號」欄填這次施工的案號——一次回報只能歸一個案。';
      $('wb-report-sheet').classList.remove('hidden');
      return;
    }
    copyText(link.caseNo).then(function (ok) {
      textEl.textContent = (ok ? '案號 ' + link.caseNo + ' 已複製。' : '案號是 ' + link.caseNo + '。') +
        '打開回報頁後，在「案號」欄' + (ok ? '貼上' : '填入') + '；這次的照片只會歸到這一案。';
      $('wb-report-sheet').classList.remove('hidden');
    });
  }

  function closeReportSheet() {
    $('wb-report-sheet').classList.add('hidden');
    state.pendingReport = null;
  }

  function goReport() {
    var link = state.pendingReport;
    closeReportSheet();
    if (link) window.location.href = link.url;
  }

  function bindUi() {
    $('wb-appeal').setAttribute('href', L.buildAppealLink());
    function onListClick(ev) {
      var btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      var li = btn.closest('[data-task]');
      if (!li) return;
      var id = li.getAttribute('data-task');
      if (btn.getAttribute('data-act') === 'toggle') toggleComplete(id);
      else openReportSheet(id);
    }
    $('wb-task-list').addEventListener('click', onListClick);
    $('wb-done-list').addEventListener('click', onListClick);
    $('wb-report-go').addEventListener('click', goReport);
    $('wb-report-cancel').addEventListener('click', closeReportSheet);
    $('wb-worker-save').addEventListener('click', function () {
      var id = $('wb-worker-select').value;
      if (!id) {
        dispatchMsg('請先選一個名字。', true);
        return;
      }
      storageSet(workerKey(), id);
      state.workerId = id;
      $('wb-worker-pick').classList.add('hidden');
      renderTasks();
      saveCache();
    });
    $('wb-worker-change').addEventListener('click', function () {
      storageSet(workerKey(), '');
      state.workerId = '';
      renderTasks();
      showWorkerPicker();
    });
  }

  // ---------------- 打卡引擎呼叫的掛鉤 ----------------

  /** 打卡引擎呼叫的掛鉤一律吞掉錯誤：外加區壞了也不能拖垮打卡 */
  function safe(fn) {
    return function () {
      try {
        return fn.apply(null, arguments);
      } catch (e) {
        console.warn('[workbench]', e);
      }
    };
  }

  window.Workbench = {
    onHistoryChanged: safe(function () {
      renderToday();
    }),
    onLiffMissing: safe(function () {
      dispatchMsg('LINE 登入設定完成後才會顯示派工。');
    }),
    onCachedUser: safe(function (profile) {
      state.user = profile;
      showCache();
    }),
    onUserReady: safe(function (profile, idToken) {
      if (state.user && state.user.userId !== profile.userId) {
        state.tasks = [];
        state.savedAt = 0;
        state.workerId = '';
      }
      state.user = profile;
      state.idToken = idToken || '';
      if (!state.savedAt) showCache();
      loadDispatch();
      setTimeout(safe(function () {
        loadTodayFromServer(profile.userId);
      }), 1200);
    }),
    onUserFailed: safe(function () {
      if (!state.savedAt) showCache();
      if (!state.savedAt) dispatchMsg('LINE 身分沒確認，派工暫時讀不到。打卡請看上方提示。', true);
    })
  };

  try {
    bindUi();
    renderToday();
  } catch (e) {
    console.warn('[workbench] init', e);
  }
})();
