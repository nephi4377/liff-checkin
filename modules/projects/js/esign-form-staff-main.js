/**
 * 線上簽署表格 — 員工開單／查已簽（對齊 esign_form_*）
 */
function el(id) {
  return document.getElementById(id);
}

function setStatus(msg) {
  if (el('statusLine')) el('statusLine').textContent = msg || '';
}

function clientUrl(recordId, token) {
  return (
    location.origin +
    '/modules/projects/esign-form.html?record_id=' +
    encodeURIComponent(recordId || '') +
    '&token=' +
    encodeURIComponent(token || '')
  );
}

async function boot() {
  if (!window.AccountingApi || !AccountingApi.initSession) {
    setStatus('無法驗證身分（介面尚未載入）');
    return;
  }
  let session;
  try {
    session = await AccountingApi.initSession({
      minPermission: 2,
      deniedMsg: '權限不足（線上簽署表格需權限 ≥ 2）',
    });
  } catch (e) {
    setStatus((e && e.message) || '請用員工 LINE 登入');
    return;
  }

  const templates = [
    { id: 'startup-mandate', label: '工程專案啟動委任書', version: '2026-1224' },
    { id: 'change-order', label: '工程異動單（追加／減項）', version: '2026-1229' },
    { id: 'acceptance-checklist', label: '添心設計會驗後缺失待改善清單', version: '2026-1229' },
    { id: 'quote-confirmation-v32', label: '報價確認書（v3.2）', version: '2026-1229' },
  ];
  try {
    const res = await AccountingApi.esignFormTemplates(session);
    if (res && res.success && Array.isArray(res.templates) && res.templates.length) {
      templates.length = 0;
      res.templates.forEach((t) => {
        templates.push({
          id: t.template_id || t.id,
          label: t.title || t.template_id,
          version: t.version || '',
        });
      });
    }
  } catch (_) {
    /* 後端未部署時沿用預設 */
  }

  const sel = el('templateSelect');
  if (sel) {
    sel.innerHTML = templates
      .map(
        (t) =>
          '<option value="' +
          t.id +
          '" data-version="' +
          (t.version || '') +
          '">' +
          t.label +
          '</option>'
      )
      .join('');
  }

  let lastLink = { record_id: '', share_token: '', url: '' };

  async function refreshList() {
    const listEl = el('recordList');
    if (!listEl) return;
    listEl.textContent = '載入中…';
    const pno = el('projectNo') && el('projectNo').value ? String(el('projectNo').value).trim() : '';
    try {
      const res = await AccountingApi.esignFormList(session, { project_no: pno, limit: 30 });
      if (!res || !res.success) {
        listEl.textContent = (res && res.message) || '尚無法讀取紀錄（後端可能尚未部署）';
        return;
      }
      const rows = res.records || [];
      if (!rows.length) {
        listEl.textContent = '目前沒有紀錄。';
        return;
      }
      listEl.innerHTML = rows
        .map((r) => {
          return (
            '<div class="row">' +
            'record_id：' +
            (r.record_id || '—') +
            '｜案號：' +
            (r.project_no || '—') +
            '｜' +
            (r.status_label || r.status || '—') +
            '｜甲方：' +
            (r.party_a_name || '—') +
            '｜簽署：' +
            (r.party_a_signed_at || '—') +
            '</div>'
          );
        })
        .join('');
    } catch (e) {
      listEl.textContent = (e && e.message) || '讀取失敗';
    }
  }

  el('btnCreate').onclick = async () => {
    const tid = sel && sel.value;
    const pno = el('projectNo') && el('projectNo').value ? String(el('projectNo').value).trim() : '';
    if (pno && !/^\d+$/.test(pno)) {
      setStatus('案號請只填數字，或留空');
      return;
    }
    setStatus('建立中…');
    try {
      const res = await AccountingApi.esignFormCreateLink(session, {
        template_id: tid,
        project_no: pno,
      });
      if (!res || !res.success) {
        setStatus((res && res.message) || '建立失敗');
        return;
      }
      const rid = res.record_id || '';
      const tok = res.share_token || '';
      const link = res.client_link || clientUrl(rid, tok);
      lastLink = { record_id: rid, share_token: tok, url: link };
      if (el('clientLink')) el('clientLink').textContent = link;
      setStatus('已建立連結（record_id／share_token 已對齊後端）');
      await refreshList();
    } catch (e) {
      setStatus((e && e.message) || '建立失敗');
    }
  };

  el('btnCopy').onclick = async () => {
    const text = (el('clientLink') && el('clientLink').textContent) || lastLink.url || '';
    if (!text || text.indexOf('record_id=') < 0) {
      setStatus('請先建立連結');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus('已複製連結');
    } catch (_) {
      window.prompt('請手動複製：', text);
    }
  };

  if (el('btnPreview') && sel) {
    sel.onchange = () => {
      const tid = sel.value || 'startup-mandate';
      el('btnPreview').href = './esign-form.html?template=' + encodeURIComponent(tid) + '&preview=1';
    };
  }

  await refreshList();
}

boot();