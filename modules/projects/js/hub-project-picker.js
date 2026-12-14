/**
 * Hub「線上報價單／線上合約」選案：可見條件、路由目標、清單合併與搜尋。
 * 給 Dashboard 與 quote-list 共用；純函式、不打後端。
 */
(function (root) {
  var STATUS_LABEL = {
    draft: '草稿',
    pending_approval: '待核准',
    sent: '已核准（客人可見）',
    confirmed: '客人已確認'
  };

  function staffCardVisible(permission) {
    return Number(permission || 0) >= 2;
  }

  function normalizeProjectId(raw) {
    var id = String(raw == null ? '' : raw).trim();
    return id && /^\d+$/.test(id) ? id : '';
  }

  /** 有案號 → 直接編輯；沒案號 → 選案清單 */
  function quoteEntryHash(projectIdRaw) {
    var id = normalizeProjectId(projectIdRaw);
    if (id) return '#/quote-editor?project_no=' + encodeURIComponent(id);
    return '#/quote-list';
  }

  /** 有案號 → 直接開合約；沒案號 → 同一選案頁（purpose=esign） */
  function esignEntryHash(projectIdRaw) {
    var id = normalizeProjectId(projectIdRaw);
    if (id) {
      return '#/esign-contract?project_no=' + encodeURIComponent(id) + '&tab=esignc';
    }
    return '#/quote-list?purpose=esign';
  }

  function statusLabel(status) {
    var st = String(status || '').trim();
    if (!st) return '尚未建立';
    return STATUS_LABEL[st] || st;
  }

  function normalizeHubProject(p) {
    if (!p) return null;
    var id = normalizeProjectId(p.id || p.project_no || p['案號']);
    if (!id) {
      var raw = String(p.id || p.project_no || p['案號'] || '').trim();
      if (!raw) return null;
      id = raw;
    }
    var name = String(
      p.name || p.client_name || p['案場名稱'] || p.siteName || p['案名'] || ''
    ).trim();
    return { project_no: id, name: name };
  }

  /**
   * 把 HUB 案件清單與 quote_editor_list_projects 狀態合併。
   * 成功取到狀態且該案沒有草稿 →「尚未建立」；
   * 狀態查詢失敗／逾時 →「狀態未知」（opts.statusUnavailable）。
   * opts.missingStatusLabel 可覆寫缺狀態時的標籤（例如載入中）。
   */
  function mergeProjectsWithQuoteStatus(hubProjects, statusRows, opts) {
    opts = opts || {};
    var missingLabel = opts.missingStatusLabel
      || (opts.statusUnavailable ? '狀態未知' : '尚未建立');
    var byNo = {};
    (statusRows || []).forEach(function (row) {
      if (!row) return;
      var pno = String(row.project_no || '').trim();
      if (!pno) return;
      byNo[pno] = row;
    });
    var out = [];
    var seen = {};
    (hubProjects || []).forEach(function (raw) {
      var n = normalizeHubProject(raw);
      if (!n || seen[n.project_no]) return;
      seen[n.project_no] = true;
      var st = byNo[n.project_no];
      out.push({
        project_no: n.project_no,
        name: n.name,
        status: st ? String(st.status || '') : '',
        status_label: st
          ? (st.status_label || statusLabel(st.status))
          : missingLabel,
        updated_at: st ? String(st.updated_at || '') : '',
        version: st ? Number(st.version || 0) : 0
      });
    });
    return out;
  }

  function filterProjects(list, query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return list || [];
    return (list || []).filter(function (row) {
      var no = String(row.project_no || '').toLowerCase();
      var name = String(row.name || '').toLowerCase();
      var st = String(row.status_label || row.status || '').toLowerCase();
      return no.indexOf(q) >= 0 || name.indexOf(q) >= 0 || st.indexOf(q) >= 0;
    });
  }

  var STATUS_GROUPS = ['all', 'has', 'draft', 'pending_approval', 'sent', 'confirmed', 'none'];

  function statusGroupOf(row) {
    var st = String((row && row.status) || '').trim();
    if (!st) return 'none';
    if (st === 'draft' || st === 'pending_approval' || st === 'sent' || st === 'confirmed') return st;
    return 'draft';
  }

  function filterByStatusGroup(list, group) {
    var g = String(group || 'all');
    if (g === 'all' || STATUS_GROUPS.indexOf(g) < 0) return list || [];
    return (list || []).filter(function (row) {
      var cur = statusGroupOf(row);
      return g === 'has' ? cur !== 'none' : cur === g;
    });
  }

  function countByStatusGroup(list) {
    var out = { all: 0, has: 0, draft: 0, pending_approval: 0, sent: 0, confirmed: 0, none: 0 };
    (list || []).forEach(function (row) {
      var g = statusGroupOf(row);
      out.all += 1;
      out[g] += 1;
      if (g !== 'none') out.has += 1;
    });
    return out;
  }

  function editorHashForProject(projectNo) {
    return '#/quote-editor?project_no=' + encodeURIComponent(String(projectNo || '').trim());
  }

  function esignHashForProject(projectNo) {
    return '#/esign-contract?project_no=' +
      encodeURIComponent(String(projectNo || '').trim()) +
      '&tab=esignc';
  }

  var api = {
    staffCardVisible: staffCardVisible,
    normalizeProjectId: normalizeProjectId,
    quoteEntryHash: quoteEntryHash,
    esignEntryHash: esignEntryHash,
    statusLabel: statusLabel,
    normalizeHubProject: normalizeHubProject,
    mergeProjectsWithQuoteStatus: mergeProjectsWithQuoteStatus,
    filterProjects: filterProjects,
    statusGroupOf: statusGroupOf,
    filterByStatusGroup: filterByStatusGroup,
    countByStatusGroup: countByStatusGroup,
    editorHashForProject: editorHashForProject,
    esignHashForProject: esignHashForProject
  };

  root.HubProjectPicker = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof self !== 'undefined' ? self : this);
