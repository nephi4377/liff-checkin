/**
 * 個人工作台（獨立頁）純邏輯：派工快取、派工篩選、今日次數、補卡／回報連結。
 * 打卡送出與離場說明的組法「不在這裡」——那段直接沿用舊打卡頁原文（見 index.html），
 * 由 tests/checkin-contract.test.cjs 逐段比對鎖住。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorkbenchLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY_MS = 86400000;
  var DISPATCH_CACHE_MAX_AGE_MS = 7 * DAY_MS;
  /** 只收本公司 LINE channel 的 LIFF，避免別頻道身分寫進共用的打卡身分快取 */
  var LIFF_ID_RE = /^2007974938-[A-Za-z0-9]{8}$/;
  var REPORT_LIFF_URL = 'https://liff.line.me/2007974938-gOrjlzna';
  var APPEAL_HUB_URL = 'https://liff.line.me/2007974938-2nPKg3J0#/my-personal';

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /** Asia/Taipei 固定 UTC+8（無夏令時間） */
  function taipeiParts(ms) {
    var d = new Date(Number(ms) + 8 * 3600000);
    return {
      ymd: d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()),
      hm: pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes())
    };
  }

  function todayYmd(nowMs) {
    return taipeiParts(nowMs).ymd;
  }

  function formatHm(ms) {
    return taipeiParts(ms).hm;
  }

  /** 設定檔優先；設定檔還空著時才接受 ?liffId=（給剛建好 LIFF 時先測） */
  function resolveLiffId(search, configured) {
    var cfg = String(configured || '').trim();
    if (LIFF_ID_RE.test(cfg)) return cfg;
    var fromUrl = '';
    try {
      fromUrl = String(new URLSearchParams(search || '').get('liffId') || '').trim();
    } catch (e) {
      fromUrl = '';
    }
    return LIFF_ID_RE.test(fromUrl) ? fromUrl : '';
  }

  // ---------- 派工快取 ----------

  /** 快取超過 7 天沒成功更新 → 不顯示舊單；換了 LINE 帳號也不顯示 */
  function readDispatchCache(raw, nowMs, userId) {
    if (!raw) return { state: 'empty', tasks: [], savedAt: 0 };
    var obj = raw;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
      } catch (e) {
        return { state: 'empty', tasks: [], savedAt: 0 };
      }
    }
    if (!obj || !Array.isArray(obj.tasks) || !obj.savedAt) {
      return { state: 'empty', tasks: [], savedAt: 0 };
    }
    if (userId && obj.userId && String(obj.userId) !== String(userId)) {
      return { state: 'empty', tasks: [], savedAt: 0 };
    }
    var age = Number(nowMs) - Number(obj.savedAt);
    if (!(age >= 0) || age > DISPATCH_CACHE_MAX_AGE_MS) {
      return { state: 'expired', tasks: [], savedAt: Number(obj.savedAt) };
    }
    return { state: 'fresh', tasks: obj.tasks, savedAt: Number(obj.savedAt), workerId: obj.workerId || '' };
  }

  function buildDispatchCache(tasks, workerId, nowMs, userId) {
    return JSON.stringify({ tasks: tasks || [], workerId: workerId || '', userId: userId || '', savedAt: Number(nowMs) });
  }

  // ---------- 派工：我是誰、我的單 ----------

  function normName(s) {
    return String(s || '').replace(/\s+/g, '').toLowerCase();
  }

  /**
   * 依 LINE 名稱對派工名單（workers: [{id,name,archived}]）。
   * 只回唯一命中；多筆或沒有 → ''（交給人選一次）。
   */
  function matchWorker(workers, names) {
    var list = (workers || []).filter(function (w) {
      return w && w.id && !w.archived;
    });
    var cands = (names || []).map(normName).filter(Boolean);
    if (!cands.length) return '';
    var exact = list.filter(function (w) {
      return cands.indexOf(normName(w.name)) >= 0;
    });
    if (exact.length === 1) return exact[0].id;
    if (exact.length > 1) return '';
    var partial = list.filter(function (w) {
      var wn = normName(w.name);
      if (wn.length < 2) return false;
      return cands.some(function (c) {
        return c.indexOf(wn) >= 0 || (c.length >= 2 && wn.indexOf(c) >= 0);
      });
    });
    return partial.length === 1 ? partial[0].id : '';
  }

  function isLiveTask(t) {
    return !!(t && t.id && !t.trashedAt && !t.deletedAt);
  }

  /** 只留：派給我、未刪、未進垃圾桶；完成的只留「今天完成」 */
  function pickMyTasks(tasks, workerId, nowMs) {
    if (!workerId) return [];
    var today = todayYmd(nowMs);
    return (tasks || []).filter(function (t) {
      if (!isLiveTask(t) || String(t.assigneeId || '') !== String(workerId)) return false;
      if (!t.completed) return true;
      return !!t.completedAt && todayYmd(t.completedAt) === today;
    });
  }

  function urgencyRank(u) {
    if (u === 'urgent') return 0;
    if (u === 'low') return 2;
    return 1;
  }

  /** 未完成在前；置頂→急→有限期且較早→派工順序 */
  function sortTasks(tasks) {
    return (tasks || []).slice().sort(function (a, b) {
      if (!!a.completed !== !!b.completed) return a.completed ? 1 : -1;
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      var ur = urgencyRank(a.urgency) - urgencyRank(b.urgency);
      if (ur) return ur;
      var ad = a.dueDate || '9999-99-99';
      var bd = b.dueDate || '9999-99-99';
      if (ad !== bd) return ad < bd ? -1 : 1;
      return (Number(a.order) || 0) - (Number(b.order) || 0);
    });
  }

  /** 精簡成工作台要顯示的欄位（快取也只存這些） */
  function slimTask(t) {
    return {
      id: String(t.id),
      caseNo: t.caseNo != null && t.caseNo !== '' ? String(t.caseNo) : '',
      title: String(t.title || ''),
      detail: t.detail ? String(t.detail) : '',
      workerNote: t.workerNote ? String(t.workerNote) : '',
      dueDate: t.dueDate ? String(t.dueDate) : '',
      urgency: t.urgency || 'normal',
      pinned: !!t.pinned,
      order: Number(t.order) || 0,
      completed: !!t.completed,
      completedAt: t.completedAt ? Number(t.completedAt) : 0,
      trashedAt: t.trashedAt ? Number(t.trashedAt) : 0,
      assigneeId: String(t.assigneeId || '')
    };
  }

  /** 與派工頁同一支 todo_update；工務只改完成欄位 */
  function buildCompleteRequest(idToken, task, completed, nowMs) {
    var patch = { id: String(task.id), completed: !!completed };
    patch.completedAt = completed ? Number(nowMs) : '';
    return {
      action: 'todo_update',
      liff_id_token: idToken,
      clientRole: 'worker',
      task: patch
    };
  }

  function buildListRequest(idToken) {
    return { action: 'todo_list', liff_id_token: idToken };
  }

  // ---------- 施工回報 / 補卡 ----------

  /** 案號只取數字（與施工回報頁同規則）；9999 是案場代號不算 */
  function normalizeCaseNo(raw) {
    var digits = String(raw || '').replace(/[^\d]/g, '');
    if (!digits || digits === '9999') return '';
    return digits;
  }

  function buildReportLink(task) {
    var caseNo = normalizeCaseNo(task && task.caseNo);
    return { url: REPORT_LIFF_URL, caseNo: caseNo, needsCase: !caseNo };
  }

  function buildAppealLink() {
    return APPEAL_HUB_URL;
  }

  // ---------- 今日打卡次數（單鍵語意） ----------

  /**
   * 舊頁的本機紀錄：失敗的不算，只算今天。
   * 打卡引擎在案場成功時會寫兩筆（送出後一筆、結算再一筆），同一 pageInstance 只算一次；
   * 沒有 pageInstance（離線開頁）時，同一分鐘只算一次。
   */
  function localTodayPunches(history, nowMs) {
    var today = todayYmd(nowMs);
    var seen = {};
    return (history || []).filter(function (r) {
      if (!r || !r.timestamp) return false;
      var msg = String(r.message || '');
      if (msg.indexOf('失敗') >= 0 || msg.indexOf('錯誤') >= 0) return false;
      return todayYmd(r.timestamp) === today;
    }).map(function (r) {
      return { ts: Number(r.timestamp), key: r.pageInstance ? 'p:' + r.pageInstance : 'm:' + Math.floor(Number(r.timestamp) / 60000) };
    }).sort(function (a, b) {
      return a.ts - b.ts;
    }).filter(function (x) {
      if (seen[x.key]) return false;
      seen[x.key] = true;
      return true;
    }).map(function (x) {
      return x.ts;
    });
  }

  /** LIFF ID token（JWT）是否還有效；解不開當過期 */
  function isIdTokenFresh(token, nowMs, skewSec) {
    try {
      var part = String(token || '').split('.')[1];
      if (!part) return false;
      var b64 = part.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var json = atob(b64);
      var exp = Number(JSON.parse(json).exp) || 0;
      return exp * 1000 > Number(nowMs) + (Number(skewSec) || 60) * 1000;
    } catch (e) {
      return false;
    }
  }

  /** 後端錯誤轉人話（標完成用） */
  function explainTodoError(message) {
    var m = String(message || '');
    if (m.indexOf('權限不足') >= 0) return '你的帳號目前不能標完成（需要派工權限），請找派工人員協助。';
    if (m.indexOf('LIFF') >= 0 || m.indexOf('liff_id_token') >= 0) return 'LINE 登入過期了，請關閉後重新開啟工作台。';
    if (m.indexOf('找不到任務') >= 0) return '這筆派工已被刪除或改派，請重新開啟工作台。';
    return m || '請再按一次';
  }

  /** 從出勤報表（get_report）取我今天的打卡時間 HH:mm 清單 */
  function serverTodayPunches(reportResult, userId, nowMs) {
    if (!reportResult || !reportResult.records) return null;
    var mine = reportResult.records[userId];
    if (!mine || !mine.dailyData) return [];
    var day = mine.dailyData[todayYmd(nowMs)];
    if (!day || !Array.isArray(day.punches)) return [];
    return day.punches.map(function (p) {
      return String((p && p.time) || '');
    }).filter(function (t) {
      return /^\d{2}:\d{2}$/.test(t);
    }).sort();
  }

  function hmToMin(hm) {
    var m = /^(\d{2}):(\d{2})$/.exec(hm || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
  }

  /**
   * 合併本機與雲端：雲端是準的，但背景佇列有延遲。
   * 雲端記「按下的時間」、本機記「收到回應的時間」，可能跨分鐘：
   * 每筆雲端卡吸收一筆落在它之後 0～2 分鐘的本機卡；
   * 沒被吸收、又比雲端最後一筆晚的本機卡，才算「還在寫入」。
   * 回傳 { count, last, pendingSync }。
   */
  function summarizeToday(localMs, serverHms) {
    var local = (localMs || []).map(formatHm).sort();
    if (!Array.isArray(serverHms)) {
      return { count: local.length, last: local.length ? local[local.length - 1] : '', pendingSync: false };
    }
    var used = local.map(function () { return false; });
    serverHms.forEach(function (hm) {
      var s = hmToMin(hm);
      for (var i = 0; i < local.length; i++) {
        var d = hmToMin(local[i]) - s;
        if (!used[i] && d >= 0 && d <= 2) {
          used[i] = true;
          return;
        }
      }
    });
    var serverLast = serverHms.length ? serverHms[serverHms.length - 1] : '';
    var pending = local.filter(function (hm, i) {
      return !used[i] && hm > serverLast;
    });
    var count = serverHms.length + pending.length;
    var last = pending.length ? pending[pending.length - 1] : serverLast;
    return { count: count, last: last, pendingSync: pending.length > 0 };
  }

  function describeToday(summary) {
    if (!summary || !summary.count) return '今天還沒打卡';
    return '今天已打 ' + summary.count + ' 次，最後 ' + summary.last;
  }

  return {
    DISPATCH_CACHE_MAX_AGE_MS: DISPATCH_CACHE_MAX_AGE_MS,
    REPORT_LIFF_URL: REPORT_LIFF_URL,
    APPEAL_HUB_URL: APPEAL_HUB_URL,
    todayYmd: todayYmd,
    formatHm: formatHm,
    resolveLiffId: resolveLiffId,
    readDispatchCache: readDispatchCache,
    buildDispatchCache: buildDispatchCache,
    matchWorker: matchWorker,
    pickMyTasks: pickMyTasks,
    sortTasks: sortTasks,
    slimTask: slimTask,
    buildCompleteRequest: buildCompleteRequest,
    buildListRequest: buildListRequest,
    normalizeCaseNo: normalizeCaseNo,
    buildReportLink: buildReportLink,
    buildAppealLink: buildAppealLink,
    localTodayPunches: localTodayPunches,
    isIdTokenFresh: isIdTokenFresh,
    explainTodoError: explainTodoError,
    serverTodayPunches: serverTodayPunches,
    summarizeToday: summarizeToday,
    describeToday: describeToday
  };
});
