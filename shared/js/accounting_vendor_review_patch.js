/**
 * 請款審核：廠商預覽 vs 已存快照（避免預覽覆寫後 readPatch 以為沒改）
 * Browser：window.AccountingVendorReviewPatch
 * Node 測試：module.exports
 */
(function (root) {
  'use strict';

  function str_(v) {
    return String(v == null ? '' : v).trim();
  }

  /** 載入／綁定時鎖定「已存原始廠商」（預覽不可蓋） */
  function ensureSavedVendorSnapshot(item) {
    if (!item || typeof item !== 'object') return item;
    if (item._savedVendorId == null) item._savedVendorId = str_(item.vendor_id);
    if (item._savedVendorName == null) {
      item._savedVendorName = str_(item.party_name || item.vendor_name);
    }
    return item;
  }

  /** 儲存／核准成功後，把快照更新成目前已存狀態 */
  function markSavedVendorSnapshot(item) {
    if (!item || typeof item !== 'object') return item;
    item._savedVendorId = str_(item.vendor_id);
    item._savedVendorName = str_(item.party_name || item.vendor_name);
    return item;
  }

  function savedVendorId(item) {
    if (!item) return '';
    if (item._savedVendorId != null) return str_(item._savedVendorId);
    return str_(item.vendor_id);
  }

  function savedVendorName(item) {
    if (!item) return '';
    if (item._savedVendorName != null) return str_(item._savedVendorName);
    return str_(item.party_name || item.vendor_name);
  }

  /**
   * 選廠商後的畫面預覽：可改目前顯示欄，但不可動 _savedVendor*
   */
  function applyVendorPreviewFields(item, hit) {
    if (!item || !hit) return item;
    ensureSavedVendorSnapshot(item);
    item.vendor_id = str_(hit.vendor_id);
    item.party_name = hit.name || item.party_name;
    item.bank_code = hit.bank_code || '';
    item.branch_name = hit.branch_name || '';
    item.account_no = hit.account_no || '';
    item.account_name = hit.account_name || hit.name || '';
    return item;
  }

  /**
   * 依面板目前選取值，相對「已存快照」決定要不要帶 vendor 欄
   * @returns {{ vendor_id?: string, vendor_name?: string }}
   */
  function buildVendorFieldsForPatch(item, vid, vname) {
    var out = {};
    vid = str_(vid);
    vname = str_(vname);
    var origVid = savedVendorId(item);
    var origName = savedVendorName(item);
    if (vid && vid !== origVid) {
      out.vendor_id = vid;
      if (vname) out.vendor_name = vname;
    } else if (!vid && vname && vname !== origName) {
      out.vendor_name = vname;
    }
    return out;
  }

  var api = {
    ensureSavedVendorSnapshot: ensureSavedVendorSnapshot,
    markSavedVendorSnapshot: markSavedVendorSnapshot,
    savedVendorId: savedVendorId,
    savedVendorName: savedVendorName,
    applyVendorPreviewFields: applyVendorPreviewFields,
    buildVendorFieldsForPatch: buildVendorFieldsForPatch
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.AccountingVendorReviewPatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
