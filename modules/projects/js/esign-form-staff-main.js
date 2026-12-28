/**
 * 線上簽署表格 — 員工開單／查已簽
 */
function el(id) {
  return document.getElementById(id);
}

function setStatus(msg) {
  if (el('statusLine')) el('statusLine').textContent = msg || '';
}

function clientUrl(formId) {
  const base = location.origin + '/modules/projects/esign-form.html?form_id=' + encodeURIComponent(formId || '');
  return base;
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

  const templates = [{ id: 'startup-mandate', label: '工程專案啟動委任書' }];
  try {
    const res = await AccountingApi.esignFormTemplateList(session);
    if (res && res.success && Array.isArray(res.templates) && res.templates.length) {
      templates.length = 0;
      res.templates.forEach((t) => {
        templates.push({ id: t.template_id || t.id, label: t.title || t.template_id });
      });
    }
  } catch (_) {
    /* 後端未部署時沿用本機預設範本 */
  }

  const sel = el('templateSelect');
  if (sel) {
    sel.innerHTML = templates
      .map((t) => '<option value="' + t.id + '">' + t.label + '</option>')
      .join('');
  }

  let lastFormId = '';

  async function refreshList() {
    const listEl = el('recordList');
    if (!listEl) return;
    listEl.textContent = '載入中…';
    const tid = sel && sel.value ? sel.value : 'startup-mandate';
    const pno = el('projectNo') && el('projectNo').value ? String(el('projectNo').value).trim() : '';
    try {
      const res = await AccountingApi.esignFormStaffList(session, {
        template_id: tid,
        project_no: pno,
        limit: 30,
      });
      if (!res || !res.success) {
        listEl.textContent = (res && res.message) || '尚無法讀取紀錄（後端可能尚未部署）';
        return;
      }
      const rows = res.records || res.items || [];
      if (!rows.length) {
        listEl.textContent = '目前沒有已簽紀錄。';
        return;
      }
      listEl.innerHTML = rows
        .map((r) => {
          const printHref =
            './esign-form.html?form_id=' +
            encodeURIComponent(r.form_id || r.record_id || '') +
            '&staff_print=1';
          return (
            '<div class="row">' +
            '甲方：' +
            (r.display_name || r.party_a_name || '—') +
            '｜案號：' +
            (r.project_no || '—') +
            '｜簽署：' +
            (r.signed_at || '—') +
            ' <a href="' +
            printHref +
            '" target="_blank" rel="noopener">列印</a></div>'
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
      const res = await AccountingApi.esignFormStaffCreate(session, {
        template_id: tid,
        project_no: pno,
      });
      if (!res || !res.success) {
        setStatus((res && res.message) || '建立失敗');
        return;
      }
      lastFormId = res.form_id || (res.record && res.record.form_id) || '';
      const link = res.client_link || clientUrl(lastFormId);
      if (el('clientLink')) el('clientLink').textContent = link;
      setStatus(res.message || '已建立連結');
      await refreshList();
    } catch (e) {
      setStatus((e && e.message) || '建立失敗');
    }
  };

  el('btnCopy').onclick = async () => {
    const text = (el('clientLink') && el('clientLink').textContent) || '';
    if (!text || text.indexOf('form_id=') < 0) {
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