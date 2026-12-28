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

  function parseArchivesRaw(raw) {
    if (!raw) return [];
    var data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data;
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
    try {
      var raw = localStorage.getItem(ARCHIVES_LIST_KEY);
      var list = migrateLegacyArchiveIfNeeded(parseArchivesRaw(raw));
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

    var archives;
    try {
      archives = loadArchives().slice();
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
      var readBack = loadArchives();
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

  /**
   * 與「還原舊草稿」對齊的備份列：在 v2 畫面為切換前備份的最後一筆；
   * 在 v1 且已有安全備份時為倒數第二筆（舊 v1 草稿，非剛被換下的內容）。
   */
  function getArchiveForRestoreExport(isCurrentPricingV2) {
    var archives = loadArchives();
    if (!archives.length) return null;
    if (isCurrentPricingV2) {
      return archives[archives.length - 1];
    }
    if (archives.length >= 2) {
      return archives[archives.length - 2];
    }
    return archives[archives.length - 1];
  }

  /** 還原流程：安全備份後要套用的那一筆（與 getArchiveForRestoreExport(true) 相同草稿） */
  function getArchiveAfterSafetyRestoreTarget(archives) {
    if (!archives || archives.length < 2) return null;
    return archives[archives.length - 2];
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
    getLatestArchive: getLatestArchive,
    getArchiveForRestoreExport: getArchiveForRestoreExport,
    getArchiveAfterSafetyRestoreTarget: getArchiveAfterSafetyRestoreTarget,
  };
})(typeof window !== 'undefined' ? window : globalThis);