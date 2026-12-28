/**
 * 窗簾估價 — 草稿 localStorage（獨立備份陣列，不覆寫舊備份）
 */
(function (global) {
  'use strict';

  var DRAFT_KEY = 'cq_curtain_draft_v1';
  /** @deprecated 單筆備份；讀取時會併入 ARCHIVES_LIST_KEY */
  var ARCHIVE_DRAFT_KEY = 'cq_curtain_draft_v1_archived';
  var ARCHIVES_LIST_KEY = 'cq_curtain_draft_archives_v1';

  function draftPayloadFromState(state) {
    return {
      savedAt: new Date().toISOString(),
      quoteTitle: state.quoteTitle,
      customerName: state.customerName,
      installFeeMode: state.installFeeMode,
      pricingBaseline: state.pricingBaseline,
      windows: state.windows,
    };
  }

  function parseArchivesRawLoose(raw) {
    if (!raw) return [];
    try {
      var data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data;
    } catch (e) {
      return [];
    }
  }

  /**
   * 嚴格讀取備份清單；若 key 已有 raw 但無法解析或非陣列，不回傳空陣列（避免誤覆寫）。
   * @returns {{ ok: true, archives: object[] } | { ok: false, code: string, message: string }}
   */
  function readArchivesListStrict() {
    var raw;
    try {
      raw = localStorage.getItem(ARCHIVES_LIST_KEY);
    } catch (e) {
      return {
        ok: false,
        code: 'STORAGE',
        message: '無法讀取備份清單：' + (e && e.message ? e.message : String(e)),
      };
    }
    if (raw === null || raw === '') {
      return { ok: true, archives: [] };
    }
    var data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return {
        ok: false,
        code: 'ARCHIVES_CORRUPT',
        message:
          '備份清單資料損壞（無法解析 JSON），已中止操作且未改動原始備份。請匯出瀏覽器資料後再試。',
      };
    }
    if (!Array.isArray(data)) {
      return {
        ok: false,
        code: 'ARCHIVES_INVALID',
        message:
          '備份清單格式異常（非陣列），已中止操作且未改動原始備份。請勿手動編輯 localStorage。',
      };
    }
    var list = migrateLegacyArchiveIfNeeded(data.slice());
    list.sort(function (a, b) {
      return String(a.archivedAt).localeCompare(String(b.archivedAt));
    });
    return { ok: true, archives: list };
  }

  function migrateLegacyArchiveIfNeeded(archives) {
    try {
      var legacyRaw = localStorage.getItem(ARCHIVE_DRAFT_KEY);
      if (!legacyRaw) return archives;
      var legacy = JSON.parse(legacyRaw);
      if (!legacy || !legacy.draft) return archives;
      var id = 'arch-legacy-' + (legacy.archivedAt || '0');
      var exists = archives.some(function (a) { return a.id === id; });
      if (!exists) {
        archives.push({
          id: id,
          archivedAt: legacy.archivedAt || new Date().toISOString(),
          draft: legacy.draft,
        });
      }
      return archives;
    } catch (e) {
      return archives;
    }
  }

  function loadArchives() {
    var res = readArchivesListStrict();
    if (res.ok) return res.archives;
    try {
      var raw = localStorage.getItem(ARCHIVES_LIST_KEY);
      var list = migrateLegacyArchiveIfNeeded(parseArchivesRawLoose(raw));
      list.sort(function (a, b) {
        return String(a.archivedAt).localeCompare(String(b.archivedAt));
      });
      return list;
    } catch (e) {
      return [];
    }
  }

  function writeArchivesList(archives) {
    var json = JSON.stringify(archives);
    localStorage.setItem(ARCHIVES_LIST_KEY, json);
    return json;
  }

  function verifyArchiveEntry(archives, id, expectedDraft) {
    var entry = archives.find(function (a) { return a.id === id; });
    if (!entry || !entry.draft) return false;
    try {
      return JSON.stringify(entry.draft) === JSON.stringify(expectedDraft);
    } catch (e) {
      return false;
    }
  }

  /**
   * 以完整 state 快照追加一筆獨立備份；讀回驗證成功才回傳 ok。
   * @returns {{ ok: boolean, id?: string, code?: string, message?: string }}
   */
  function appendIndependentArchive(state) {
    var expectedDraft;
    try {
      expectedDraft = draftPayloadFromState(state);
      JSON.stringify(expectedDraft);
    } catch (e) {
      return {
        ok: false,
        code: 'SERIALIZE',
        message: '草稿無法序列化，備份已中止：' + (e && e.message ? e.message : String(e)),
      };
    }

    var id = 'arch-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    var entry = {
      id: id,
      archivedAt: new Date().toISOString(),
      draft: expectedDraft,
    };

    var strictRead = readArchivesListStrict();
    if (!strictRead.ok) {
      return {
        ok: false,
        code: strictRead.code,
        message: strictRead.message,
      };
    }

    var archives;
    try {
      archives = strictRead.archives.slice();
      archives.push(entry);
      writeArchivesList(archives);
    } catch (e) {
      var name = e && e.name ? e.name : '';
      var isQuota =
        name === 'QuotaExceededError' ||
        (e && String(e.message || '').toLowerCase().indexOf('quota') >= 0);
      return {
        ok: false,
        code: isQuota ? 'QUOTA' : 'STORAGE',
        message: isQuota
          ? '瀏覽器儲存空間已滿，無法備份草稿。請匯出或清除其他網站資料後再試；目前報價內容已完整保留。'
          : '無法寫入備份：' + (e && e.message ? e.message : String(e)),
      };
    }

    try {
      var readBackRes = readArchivesListStrict();
      if (!readBackRes.ok) {
        return {
          ok: false,
          code: 'VERIFY',
          message: readBackRes.message || '備份讀回驗證失敗，已中止切換以保留目前草稿。',
        };
      }
      var readBack = readBackRes.archives;
      if (!verifyArchiveEntry(readBack, id, expectedDraft)) {
        return {
          ok: false,
          code: 'VERIFY',
          message: '備份寫入後驗證失敗，已中止切換以保留目前草稿。',
        };
      }
    } catch (e) {
      return {
        ok: false,
        code: 'VERIFY',
        message: '備份讀回驗證失敗，已中止切換以保留目前草稿。',
      };
    }

    return { ok: true, id: id };
  }

  function loadDraft() {
    try {
      var raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function saveDraft(state) {
    try {
      var payload = draftPayloadFromState(state);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch (e) { /* ignore */ }
  }

  /** @deprecated 請改用 appendIndependentArchive(state) */
  function archiveCurrentDraft() {
    var draft = loadDraft();
    if (!draft) return false;
    return appendIndependentArchive({
      quoteTitle: draft.quoteTitle,
      customerName: draft.customerName,
      installFeeMode: draft.installFeeMode,
      pricingBaseline: draft.pricingBaseline,
      windows: draft.windows,
    }).ok;
  }

  function getLatestArchive() {
    var list = loadArchives();
    return list.length ? list[list.length - 1] : null;
  }

  function getArchiveById(id) {
    if (!id) return null;
    var list = loadArchives();
    return list.find(function (a) { return a.id === id; }) || null;
  }

  /** 備份下拉選單顯示用（時間 · 版別 · 摘要） */
  function formatArchiveSelectLabel(entry) {
    if (!entry) return '';
    var draft = entry.draft || {};
    var baseline = draft.pricingBaseline;
    var P = typeof globalThis !== 'undefined' && globalThis.CQ_PRICING_PARAMS;
    var v2Token = P && P.PRICING_BASELINE_DEFAULT;
    var ver =
      baseline === v2Token || baseline === 'pricing-v2-gb89-decision'
        ? 'v2'
        : 'v1';
    var title = draft.quoteTitle || '（無標題）';
    var at = entry.archivedAt || '';
    var stamp = at ? at.slice(0, 16).replace('T', ' ') : '（無時間）';
    return stamp + ' · ' + ver + ' · ' + title;
  }

  global.CQ_PERSIST = {
    DRAFT_KEY: DRAFT_KEY,
    ARCHIVE_DRAFT_KEY: ARCHIVE_DRAFT_KEY,
    ARCHIVES_LIST_KEY: ARCHIVES_LIST_KEY,
    draftPayloadFromState: draftPayloadFromState,
    loadDraft: loadDraft,
    saveDraft: saveDraft,
    clearDraft: clearDraft,
    archiveCurrentDraft: archiveCurrentDraft,
    appendIndependentArchive: appendIndependentArchive,
    loadArchives: loadArchives,
    readArchivesListStrict: readArchivesListStrict,
    getLatestArchive: getLatestArchive,
    getArchiveById: getArchiveById,
    formatArchiveSelectLabel: formatArchiveSelectLabel,
  };
})(typeof window !== 'undefined' ? window : globalThis);