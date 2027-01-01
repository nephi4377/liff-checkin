/**
 * 線上合約：逐頁看 → 簽名 → 送出
 */
import { EsignContractApi } from './esign-contract-api.js';

const LIFF_ID = typeof ESIGN_CONTRACT_LIFF_ID !== 'undefined'
  ? ESIGN_CONTRACT_LIFF_ID
  : '2007974938-d2y1uA1G';
const HANDOFF_KEY = 'tanxin_esign_handoff_v1';
const STAFF_TOKEN_KEY = 'tanxin_accounting_liff_token_v1';
const OPERATOR_KEY = 'tanxin_operator_v1';

function qs(name) {
  return new URLSearchParams(location.search).get(name) || '';
}

function isLocalHost() {
  const h = location.hostname;
  return h === '127.0.0.1' || h === 'localhost';
}

function el(id) {
  return document.getElementById(id);
}

function setStatus(text, tone) {
  const box = el('statusLine');
  if (!box) return;
  box.textContent = text || '';
  box.dataset.tone = tone || '';
}

function show(id, on) {
  const node = el(id);
  if (!node) return;
  node.classList.toggle('hidden', !on);
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fillTemplate(s, fields) {
  return String(s || '').replace(/\{\{(\w+)\}\}/g, (_, k) =>
    fields[k] != null && fields[k] !== '' ? fields[k] : '＿＿＿'
  );
}

function customerLiffUrl(projectNo) {
  return (
    'https://liff.line.me/' +
    LIFF_ID +
    '?esign_contract=1&project_no=' +
    encodeURIComponent(projectNo || '')
  );
}

function readJsonStore(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function readHandoff(projectNo) {
  const rec = readJsonStore(HANDOFF_KEY);
  if (!rec || !rec.liff_id_token) return null;
  if (String(rec.project_no || '') !== String(projectNo || '')) return null;
  if (rec.ts && Date.now() - rec.ts > 30 * 60 * 1000) return null;
  return rec;
}

function readStaffSession() {
  let token = '';
  try {
    token = sessionStorage.getItem(STAFF_TOKEN_KEY) || '';
  } catch (e) {}
  const op = readJsonStore(OPERATOR_KEY);
  if (!token && !(op && op.userId)) return null;
  return {
    userId: (op && op.userId) || '',
    display_name: (op && (op.displayName || op.userName)) || '同事',
    liff_id_token: token,
  };
}

function isStaffPreviewParam() {
  const v = qs('staff_preview');
  return v === '1' || v === 'true' || qs('preview') === '1';
}

function makePad(canvas) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let dirty = false;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(1, Math.floor(rect.width * dpr));
    const nextH = Math.max(1, Math.floor(180 * dpr));
    if (canvas.width === nextW && canvas.height === nextH) return;
    const wasDirty = dirty;
    let snap = null;
    if (wasDirty && canvas.width > 1 && canvas.height > 1) {
      snap = document.createElement('canvas');
      snap.width = canvas.width;
      snap.height = canvas.height;
      snap.getContext('2d').drawImage(canvas, 0, 0);
    }
    canvas.width = nextW;
    canvas.height = nextH;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c2430';
    dirty = false;
    if (snap) {
      ctx.drawImage(snap, 0, 0, rect.width, 180);
      dirty = true;
    }
  }

  function pos(ev) {
    const r = canvas.getBoundingClientRect();
    const t = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }

  function start(ev) {
    ev.preventDefault();
    drawing = true;
    const p = pos(ev);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(ev) {
    if (!drawing) return;
    ev.preventDefault();
    const p = pos(ev);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    dirty = true;
  }
  function end(ev) {
    if (!drawing) return;
    ev.preventDefault();
    drawing = false;
  }

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  canvas.addEventListener('mouseup', end);
  canvas.addEventListener('mouseleave', end);
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', end);
  resize();
  window.addEventListener('resize', resize);

  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      dirty = false;
    },
    isDirty() {
      return dirty;
    },
    toDataUrl() {
      return canvas.toDataURL('image/png');
    },
    resize,
  };
}

async function ensureAuth() {
  const projectNo = qs('project_no');
  if (!projectNo) throw new Error('這條連結沒有案號，請跟添心同事要正確的連結。');
  const previewOnly = isStaffPreviewParam();
  const staffSign = qs('staff') === '1' && !previewOnly;

  if (isLocalHost() && qs('dev') === '1') {
    if (previewOnly) {
      return {
        mode: 'staff_preview',
        staff_preview: true,
        project_no: projectNo,
        userId: qs('uid') || 'Ustaffstaffstaffstaffstaffstaffst',
        display_name: '本機員工預覽',
        device_ua: navigator.userAgent || '',
      };
    }
    if (staffSign) {
      return {
        mode: 'staff',
        staff: '1',
        project_no: projectNo,
        userId: qs('uid') || 'Ustaffstaffstaffstaffstaffstaffst',
        display_name: '本機測試員工',
        device_ua: navigator.userAgent || '',
      };
    }
    return {
      mode: 'customer',
      project_no: projectNo,
      uid: qs('uid') || 'Uboundboundboundboundboundboundb',
      display_name: '本機測試客戶',
      device_ua: navigator.userAgent || '',
    };
  }

  if (previewOnly || staffSign) {
    const staff = readStaffSession();
    if (staff && (staff.liff_id_token || staff.userId)) {
      return {
        mode: previewOnly ? 'staff_preview' : 'staff',
        staff_preview: previewOnly || undefined,
        staff: staffSign ? '1' : undefined,
        project_no: projectNo,
        userId: staff.userId,
        display_name: staff.display_name,
        liff_id_token: staff.liff_id_token || '',
        device_ua: navigator.userAgent || '',
      };
    }
    throw new Error('請從主控台的「線上合約」打開預覽或公司簽名。');
  }

  const handoff = readHandoff(projectNo);
  if (handoff) {
    return {
      mode: 'customer',
      project_no: projectNo,
      uid: handoff.uid || '',
      display_name: handoff.display_name || '',
      liff_id_token: handoff.liff_id_token,
      device_ua: navigator.userAgent || '',
    };
  }

  if (!window.liff) {
    location.replace(customerLiffUrl(projectNo));
    return null;
  }
  try {
    await liff.init({ liffId: LIFF_ID, withLoginOnExternalBrowser: true });
    if (!liff.isLoggedIn()) {
      location.replace(customerLiffUrl(projectNo));
      return null;
    }
    const profile = await liff.getProfile();
    const idToken = liff.getIDToken && liff.getIDToken();
    if (!idToken) {
      location.replace(customerLiffUrl(projectNo));
      return null;
    }
    return {
      mode: 'customer',
      project_no: projectNo,
      uid: profile.userId,
      display_name: profile.displayName || '',
      liff_id_token: idToken,
      device_ua: navigator.userAgent || '',
    };
  } catch (e) {
    location.replace(customerLiffUrl(projectNo));
    return null;
  }
}

function humanizeContractMessage(msg) {
  const m = String(msg || '').trim();
  if (!m) return '現在無法繼續，請稍後再試，或聯絡添心同事。';
  if (m.indexOf('LINE') >= 0 || m.indexOf('liff') >= 0 || m.indexOf('liff_id_token') >= 0) {
    return '請用 LINE 打開同事傳來的連結，不要用一般瀏覽器直接開。';
  }
  if (m.indexOf('綁定') >= 0 || m.indexOf('無權') >= 0) {
    return '您的 LINE 還沒綁定這個案子。請先在官方 LINE 完成綁定，或請同事確認連結是否正確。';
  }
  if (m.indexOf('尚未標記寄出') >= 0 || m.indexOf('尚未寄出') >= 0) {
    return '同事還沒把這份合約準備好。請先聯絡添心，請同事處理後再打開。';
  }
  if (m.indexOf('缺少') >= 0 && m.indexOf('token') >= 0) {
    return '請用 LINE 打開同事傳來的連結。';
  }
  if (m.indexOf('尚未正式開放') >= 0 || m.indexOf('正式開關') >= 0) {
    return '這個案子目前不能線上簽約。請聯絡添心同事。';
  }
  if (m.indexOf('驗證失敗') >= 0 || m.indexOf('驗證模組') >= 0) {
    return '請用 LINE 重新打開同事傳來的連結。';
  }
  if (m.indexOf('雜湊') >= 0 || m.indexOf('hash') >= 0) {
    return '合約內容有更新，請重新打開連結再看一次。';
  }
  return m;
}

function showAuthGuide(text, on) {
  show('authGuidePanel', on);
  if (el('authGuideText')) el('authGuideText').textContent = text || '';
}

function buildPages(contract, record) {
  const fields = (record && record.case_fields) || {};
  const pages = [];
  const summary = [
    '案號：' + (fields.project_no || (record && record.project_no) || '—'),
    '案名：' + (fields.project_name || '—'),
    '地址：' + (fields.project_address || '—'),
    '客人：' + (fields.party_a_name || '—'),
    '電話：' + (fields.party_a_phone || '—'),
    '開工：' + (fields.start_date || '—') + '　工期：' + (fields.work_days || '—') + ' 天',
    '總價：' + (fields.total_amount || '—'),
  ];
  const pays = (record && record.payment_schedule) || [];
  if (pays.length) {
    summary.push('');
    summary.push('付款方式：');
    pays.forEach((r, i) => {
      const amt = fields['payment_' + (i + 1) + '_amount'] || '';
      summary.push(
        '第' + r.stage + '期　' + (r.name || '') + '　' + r.ratio + '%' + (amt ? '　$' + amt : '')
      );
    });
  }
  pages.push({
    title: (contract && contract.title) || '工程承攬契約書',
    body: fillTemplate((contract && contract.preamble) || '', fields) + '\n\n' + summary.join('\n'),
  });
  ((contract && contract.articles) || []).forEach((a) => {
    pages.push({
      title: '第' + a.no + '條　' + (a.title || ''),
      body: fillTemplate(a.body || '', fields),
    });
  });
  return pages;
}

function renderPage(pages, index) {
  const page = pages[index];
  if (!page) return;
  if (el('pageNum')) el('pageNum').textContent = String(index + 1);
  if (el('pageTotal')) el('pageTotal').textContent = String(pages.length);
  if (el('pageTitle')) el('pageTitle').textContent = page.title;
  if (el('pageBody')) el('pageBody').textContent = page.body;
  if (el('btnPrev')) el('btnPrev').disabled = index <= 0;
  if (el('btnNext')) {
    el('btnNext').textContent = index >= pages.length - 1 ? '看完了' : '下一頁';
  }
}

function renderEarlyReviewBanner(record) {
  if (!record) {
    show('earlyReviewBanner', false);
    return false;
  }
  const locked = !!(record.locked || record.party_a_signed || record.ready_at);
  const days = record.review_elapsed_days;
  const needEarly =
    !locked &&
    record.sent_at &&
    record.first_opened_at &&
    !record.review_satisfied &&
    !record.voluntary_early_ack &&
    typeof days === 'number' &&
    days >= 0 &&
    days < (record.review_days || 7);
  show('earlyReviewBanner', needEarly);
  if (needEarly && el('earlyReviewText')) {
    el('earlyReviewText').textContent =
      '依規定要先看滿 ' +
      (record.review_days || 7) +
      ' 天。目前大約過了 ' +
      days +
      ' 天。若您已經看完、同意現在簽約，請勾選下面這格。';
  }
  return needEarly;
}

function statusText(record, auth) {
  if (record && record.paper_opted) return '已改用紙本';
  if (record && record.locked) return '雙方都簽好了';
  if (auth.mode === 'staff_preview') return '這是預覽，不能簽名';
  if (auth.mode === 'staff') return '請簽公司這邊';
  if (record && record.party_a_signed) return '您已簽名，等公司簽名';
  if (record && record.can_sign_party_a) return '請簽名後送出';
  return '請一頁一頁看合約';
}

function syncUi(record, auth, opts) {
  opts = opts || {};
  const reviewBlocked = !!opts.reviewBlocked;
  const finishedPages = !!opts.finishedPages;
  const locked = !!(record && record.locked);
  const paper = !!(record && record.paper_opted);
  const previewOnly = auth.mode === 'staff_preview' || !!auth.staff_preview;
  const canA =
    !reviewBlocked &&
    !previewOnly &&
    !!(record && record.can_sign_party_a) &&
    auth.mode === 'customer';
  const canB =
    !reviewBlocked &&
    !previewOnly &&
    !!(record && record.can_sign_party_b) &&
    auth.mode === 'staff';
  const unsignedCustomer =
    auth.mode === 'customer' &&
    !reviewBlocked &&
    !previewOnly &&
    !locked &&
    !paper &&
    !(record && record.party_a_signed) &&
    !(record && record.status === 'signed');
  const showReview =
    unsignedCustomer &&
    finishedPages &&
    !(record && record.ready_at) &&
    !opts.reviewingPages;
  const canPaper = unsignedCustomer && (finishedPages || !!(record && record.ready_at) || canA);
  show('reviewActions', showReview);
  if (el('btnReady')) el('btnReady').disabled = !showReview;
  if (el('btnPaper')) el('btnPaper').disabled = !showReview;
  show('signPartyA', canA && !opts.reviewingPages);
  show('signPartyB', canB);
  show('paperWhileSign', canPaper && !showReview && !(record && record.party_a_signed));
  const showAfter =
    paper || (record && (record.party_a_signed || record.party_b_signed || record.status === 'signed'));
  show('afterSign', !!showAfter);
  if (el('doneMsg')) {
    if (paper) el('doneMsg').textContent = '已改用紙本。請跟同事約時間簽紙本。';
    else if (record && record.status === 'signed')
      el('doneMsg').textContent = '雙方都簽好了。可以再看或列印。';
    else if (record && record.party_a_signed)
      el('doneMsg').textContent = '您已簽名，等公司簽名。';
    else el('doneMsg').textContent = '';
  }
  if (el('btnPaper2')) {
    el('btnPaper2').classList.toggle(
      'hidden',
      locked || paper || (record && record.status === 'signed')
    );
  }
}

function buildPrintHtml(print) {
  const fields = print.case_fields || {};
  const arts = (print.articles || [])
    .map(
      (a) =>
        `<section><h3>第${escapeHtml(String(a.no))}條　${escapeHtml(a.title || '')}</h3><p>${escapeHtml(
          fillTemplate(a.body, fields)
        ).replace(/\n/g, '<br/>')}</p></section>`
    )
    .join('');
  const sigA =
    print.party_a && print.party_a.signature_data_url
      ? `<img alt="客人簽名" src="${print.party_a.signature_data_url}" style="max-width:280px;border:1px solid #ccc"/>`
      : '（尚未）';
  const sigB =
    print.party_b && print.party_b.signature_data_url
      ? `<img alt="公司簽名" src="${print.party_b.signature_data_url}" style="max-width:280px;border:1px solid #ccc"/>`
      : '（尚未）';
  return `
    <h1>${escapeHtml(print.title || '工程承攬契約書')}</h1>
    <pre>${escapeHtml(fillTemplate(print.preamble || '', fields))}</pre>
    ${arts}
    <h2>簽名</h2>
    <p>客人：${escapeHtml((print.party_a && print.party_a.display_name) || '')}</p>
    ${sigA}
    <p>公司：${escapeHtml((print.party_b && print.party_b.display_name) || '')}</p>
    ${sigB}
  `;
}

async function boot() {
  setStatus('載入中…', 'busy');
  show('pagePanel', false);
  show('reviewActions', false);
  show('signPartyA', false);
  show('signPartyB', false);
  show('afterSign', false);
  show('paperWhileSign', false);
  show('earlyReviewBanner', false);

  let auth;
  try {
    auth = await ensureAuth();
    if (!auth) return;
  } catch (e) {
    const msg = humanizeContractMessage(e.message || '無法確認身分');
    setStatus(msg, 'err');
    showAuthGuide(msg, true);
    return;
  }

  let data;
  let reviewBlocked = false;
  try {
    data = await EsignContractApi.get(auth);
  } catch (e) {
    const msg = humanizeContractMessage(e.message || '載入失敗');
    setStatus(msg, 'err');
    showAuthGuide(msg, auth.mode === 'customer');
    return;
  }
  if (!data.success) {
    const msg = humanizeContractMessage(data.message || '無法打開合約');
    setStatus(msg, 'err');
    showAuthGuide(msg, auth.mode === 'customer');
    return;
  }

  showAuthGuide('', false);

  if (auth.mode === 'customer' && !(data.record && data.record.locked)) {
    try {
      const opened = await EsignContractApi.open(auth);
      if (opened.success) {
        data.record = opened.record;
      } else {
        reviewBlocked = true;
        if (opened.record) data.record = opened.record;
        const msg = humanizeContractMessage(opened.message || '無法開始看合約');
        setStatus(msg, 'err');
        showAuthGuide(msg, true);
      }
    } catch (eOpen) {
      reviewBlocked = true;
      const msg = humanizeContractMessage(eOpen.message || '打開失敗');
      setStatus(msg, 'err');
      showAuthGuide(msg, true);
    }
  }

  const pages = buildPages(data.contract, data.record);
  let pageIndex = 0;
  let finishedPages = !!(data.record && (data.record.ready_at || data.record.party_a_signed || data.record.locked));
  let reviewingPages = false;
  const padA = makePad(el('canvasA'));
  const padB = makePad(el('canvasB'));

  function paint() {
    const signingNow =
      auth.mode === 'customer' && data.record && data.record.can_sign_party_a && !data.record.party_a_signed;
    const showPages =
      reviewingPages || (!signingNow && (!finishedPages || auth.mode !== 'customer'));
    show('pagePanel', showPages);
    if (showPages) renderPage(pages, pageIndex);
    const canReturnFromPages =
      showPages &&
      finishedPages &&
      auth.mode === 'customer' &&
      !(data.record && data.record.party_a_signed);
    show('btnBackToSign', canReturnFromPages);
    if (el('btnBackToSign')) {
      el('btnBackToSign').textContent = signingNow ? '回到簽名' : '回到看完';
    }
    if (
      finishedPages &&
      auth.mode === 'customer' &&
      !reviewingPages &&
      !(data.record && (data.record.ready_at || data.record.party_a_signed))
    ) {
      renderEarlyReviewBanner(data.record);
    } else {
      show('earlyReviewBanner', false);
    }
    syncUi(data.record, auth, { reviewBlocked, finishedPages, reviewingPages });
    if (padA && el('signPartyA') && !el('signPartyA').classList.contains('hidden')) padA.resize();
    if (padB && el('signPartyB') && !el('signPartyB').classList.contains('hidden')) padB.resize();
  }

  function reopenPages() {
    reviewingPages = true;
    pageIndex = 0;
    paint();
    setStatus('可以再看一次合約。看完請回到原來的步驟。', '');
  }

  function closeReviewPages() {
    reviewingPages = false;
    paint();
    setStatus(statusText(data.record, auth), data.record && data.record.locked ? 'ok' : '');
  }

  paint();
  if (!reviewBlocked) setStatus(statusText(data.record, auth), data.record && data.record.locked ? 'ok' : '');

  el('btnPrev').onclick = () => {
    if (pageIndex <= 0) return;
    pageIndex -= 1;
    paint();
    setStatus(statusText(data.record, auth), '');
  };
  el('btnNext').onclick = () => {
    if (pageIndex < pages.length - 1) {
      pageIndex += 1;
      paint();
      return;
    }
    finishedPages = true;
    reviewingPages = false;
    paint();
    if (auth.mode === 'staff_preview') setStatus('預覽結束。客人會在這裡簽名。', 'ok');
    else if (auth.mode === 'staff') setStatus('請簽公司這邊', '');
    else if (data.record && data.record.can_sign_party_a) setStatus('請簽名後送出', 'ok');
    else if (auth.mode === 'customer') setStatus('已看完，可以簽名。', 'ok');
  };
  el('btnReviewPages').onclick = reopenPages;
  if (el('btnReviewReady')) el('btnReviewReady').onclick = reopenPages;
  if (el('btnReviewSignA')) el('btnReviewSignA').onclick = reopenPages;
  if (el('btnBackToSign')) el('btnBackToSign').onclick = closeReviewPages;

  async function refreshHashBody(extra) {
    return Object.assign(
      {},
      auth,
      {
        contract_content_hash: data.contract_content_hash,
        device_ua: auth.device_ua,
      },
      extra || {}
    );
  }

  el('btnReady').onclick = async () => {
    const needEarly = renderEarlyReviewBanner(data.record);
    if (needEarly && !(el('earlyCheck') && el('earlyCheck').checked) && !data.record.voluntary_early_ack) {
      setStatus('若要現在簽約，請先勾選「我已經看完，同意現在簽約」', 'warn');
      return;
    }
    el('btnReady').disabled = true;
    setStatus('處理中…', 'busy');
    try {
      if (needEarly && el('earlyCheck') && el('earlyCheck').checked && !data.record.voluntary_early_ack) {
        const ack = await EsignContractApi.ackEarly(
          await refreshHashBody({ voluntary_early_ack: true })
        );
        if (!ack.success) {
          setStatus(humanizeContractMessage(ack.message || '還不能簽名'), 'err');
          el('btnReady').disabled = false;
          return;
        }
        data.record = ack.record;
      }
      const res = await EsignContractApi.ready(await refreshHashBody());
      if (!res.success) {
        setStatus(humanizeContractMessage(res.message || '還不能簽名'), 'err');
        el('btnReady').disabled = false;
        return;
      }
      data.record = res.record;
      finishedPages = true;
      reviewingPages = false;
      paint();
      setStatus('請簽名後送出', 'ok');
    } catch (e) {
      setStatus(humanizeContractMessage(e.message || '送出失敗'), 'err');
      el('btnReady').disabled = false;
    }
  };

  async function doPaper() {
    setStatus('處理中…', 'busy');
    try {
      const res = await EsignContractApi.paperOpt(auth);
      if (!res.success) {
        setStatus(humanizeContractMessage(res.message || '無法改用紙本'), 'err');
        return;
      }
      data.record = res.record;
      paint();
      setStatus('已改用紙本', 'ok');
    } catch (e) {
      setStatus(humanizeContractMessage(e.message || '無法改用紙本'), 'err');
    }
  }
  el('btnPaper').onclick = doPaper;
  el('btnPaper2').onclick = doPaper;
  if (el('btnPaperSign')) el('btnPaperSign').onclick = doPaper;

  el('btnClearA').onclick = () => padA && padA.clear();
  el('btnClearB').onclick = () => padB && padB.clear();

  el('btnSignA').onclick = async () => {
    if (!padA || !padA.isDirty()) {
      setStatus('請先簽名', 'warn');
      return;
    }
    el('btnSignA').disabled = true;
    setStatus('送出中…', 'busy');
    try {
      const res = await EsignContractApi.signPartyA(
        await refreshHashBody({ signature_data_url: padA.toDataUrl() })
      );
      if (!res.success) {
        setStatus(humanizeContractMessage(res.message || '簽名失敗'), 'err');
        el('btnSignA').disabled = false;
        return;
      }
      data.record = res.record;
      paint();
      setStatus('已送出簽名', 'ok');
    } catch (e) {
      setStatus(humanizeContractMessage(e.message || '簽名失敗'), 'err');
      el('btnSignA').disabled = false;
    }
  };

  el('btnSignB').onclick = async () => {
    if (!padB || !padB.isDirty()) {
      setStatus('請先簽名', 'warn');
      return;
    }
    el('btnSignB').disabled = true;
    setStatus('送出中…', 'busy');
    try {
      const res = await EsignContractApi.signPartyB(
        await refreshHashBody({ signature_data_url: padB.toDataUrl() })
      );
      if (!res.success) {
        setStatus(humanizeContractMessage(res.message || '簽名失敗'), 'err');
        el('btnSignB').disabled = false;
        return;
      }
      data.record = res.record;
      paint();
      setStatus('雙方都簽好了', 'ok');
    } catch (e) {
      setStatus(humanizeContractMessage(e.message || '簽名失敗'), 'err');
      el('btnSignB').disabled = false;
    }
  };

  el('btnPrint').onclick = async () => {
    setStatus('準備列印…', 'busy');
    try {
      const res = await EsignContractApi.print(auth);
      if (!res.success) {
        setStatus(humanizeContractMessage(res.message || '無法列印'), 'err');
        return;
      }
      el('printArea').innerHTML = buildPrintHtml(res.print);
      setStatus('可以列印', 'ok');
      window.print();
    } catch (e) {
      setStatus(humanizeContractMessage(e.message || '無法列印'), 'err');
    }
  };
}

boot();
