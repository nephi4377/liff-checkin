/**
 * 通用線上簽署表格（GB-95）— 對齊後端 EsignForm
 */
import {
  bindClauseToggle,
  buildAgreementHtml,
  buildClausesHtml,
  buildClausesPrintHtml,
  buildDateHtml,
  isClauseLayout,
} from './esign-form-clauses.js';
import { isRealIsoDate, isRealRocDate } from './esign-form-dates.js';
import { lockFigures } from './esign-form-figures.js';
import { signedGate, withPrintMark } from './esign-form-integrity.js';
import { signPadScale } from './esign-form-sign-pad-scale.js';

/** 預覽站的網址帶子路徑，讀不到 /shared/js/config.js；預覽又不送後端，所以用到才載入。 */
async function esignFormApi() {
  return (await import('./esign-form-api.js')).EsignFormApi;
}

const TEMPLATE_FILES = {
  'startup-mandate': './data/esign-forms/startup-mandate-2026-1224.json',
  'renovation-notes': './data/esign-forms/renovation-notes-2026-1230-draft.json',
};

function qs(name) {
  return new URLSearchParams(location.search).get(name) || '';
}

function el(id) {
  return document.getElementById(id);
}

function setStatus(text, tone) {
  const box = el('statusLine');
  if (!box) return;
  box.textContent = text || '';
  box.dataset.tone = tone || '';
  const near = el('submitStatus');
  if (near) {
    near.textContent = tone === 'warn' || tone === 'err' ? text || '' : '';
    near.dataset.tone = tone || '';
  }
}

function show(id, on) {
  const node = el(id);
  if (node) node.classList.toggle('hidden', !on);
}

function isLocalHost() {
  const h = location.hostname;
  return h === '127.0.0.1' || h === 'localhost';
}

/** 預覽只讀範本、不送後端；正式站不開放。 */
function isPreviewHost() {
  return isLocalHost() || /^raw(cdn)?\.githack\.com$/.test(location.hostname);
}

function isPreview() {
  const v = qs('preview');
  return v === '1' || v === 'true';
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rocDateParts(d) {
  const tz = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  return { y: tz.getFullYear() - 1911, m: tz.getMonth() + 1, d: tz.getDate() };
}

function defaultRocValues() {
  const roc = rocDateParts(new Date());
  return {
    roc_year: String(roc.y),
    roc_month: String(roc.m),
    roc_day: String(roc.d),
  };
}

function fillTemplate(str, values, escapeValues) {
  return String(str || '').replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const raw = values[k];
    const text =
      raw != null && String(raw).trim() !== '' ? String(raw).trim() : '＿＿＿';
    return escapeValues ? escapeHtml(text) : text;
  });
}

const PAD_HEIGHT = 180;

function makePad(canvas) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let dirty = false;
  let lastWidth = 0;
  let strokes = [];
  let scale = 1;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width > 2 ? rect.width : canvas.parentElement
      ? canvas.parentElement.clientWidth
      : 320;
    // 手機捲動、鍵盤彈出也會觸發 resize；寬度沒變就不重設，免得簽名被清掉。
    if (w < 2 || Math.abs(w - lastWidth) < 1) return;
    lastWidth = w;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(PAD_HEIGHT * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c2430';
    scale = signPadScale(strokes, w, PAD_HEIGHT);
    strokes.forEach((pts) => {
      ctx.beginPath();
      pts.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p.x * scale, p.y * scale));
      ctx.stroke();
    });
  }

  function pos(ev) {
    const r = canvas.getBoundingClientRect();
    const t = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }

  function toStored(p) {
    return { x: p.x / scale, y: p.y / scale };
  }

  function start(ev) {
    ev.preventDefault();
    drawing = true;
    const p = pos(ev);
    strokes.push([toStored(p)]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(ev) {
    if (!drawing) return;
    ev.preventDefault();
    const p = pos(ev);
    strokes[strokes.length - 1].push(toStored(p));
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    dirty = true;
    if (el('submitStatus')) el('submitStatus').textContent = '';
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
  window.addEventListener('resize', resize);

  return {
    resize,
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      strokes = [];
      scale = 1;
      dirty = false;
    },
    isDirty() {
      return dirty;
    },
    toDataUrl() {
      return canvas.toDataURL('image/png');
    },
  };
}

let signPad = null;

function ensureSignPad() {
  const canvas = el('signCanvas');
  if (!canvas) return null;
  if (!signPad) signPad = makePad(canvas);
  show('signSection', true);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => signPad.resize());
  });
  return signPad;
}

async function loadLocalTemplate(templateId) {
  const path = TEMPLATE_FILES[templateId];
  if (!path) throw new Error('找不到範本：' + templateId);
  const res = await fetch(path);
  if (!res.ok) throw new Error('範本載入失敗');
  return res.json();
}

function isChecked(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

function collectAnswers(root) {
  const answers = {};
  if (!root) return answers;
  root.querySelectorAll('[data-field-key]').forEach((inp) => {
    const key = inp.getAttribute('data-field-key');
    if (!key) return;
    if (inp.type === 'checkbox') answers[key] = inp.checked;
    else answers[key] = inp.value;
  });
  return answers;
}

/** @returns {string} 要給客人看的提示；全部正確時為空字串 */
function validateTemplate(tpl, answers) {
  const fields = tpl.fields || [];
  const has = (key) => String(answers[key] || '').trim() !== '';
  const rocKeys = ['roc_year', 'roc_month', 'roc_day'];
  const badRoc =
    rocKeys.every((k) => fields.some((f) => f.key === k) && has(k)) &&
    !isRealRocDate(...rocKeys.map((k) => answers[k]));
  let missing = false;
  let badDate = badRoc;
  fields.forEach((f) => {
    if (f.type === 'signature') return;
    const inp = document.querySelector('.wrap [data-field-key="' + f.key + '"]');
    const wrap = inp && inp.closest('label.field, label.check');
    let valid = true;
    if (f.required) valid = f.type === 'checkbox' ? !!answers[f.key] : has(f.key);
    if (f.required_if && answers[f.required_if]) valid = has(f.key);
    if (!valid) missing = true;
    if (f.type === 'date' && has(f.key) && !isRealIsoDate(answers[f.key])) {
      valid = false;
      badDate = true;
    }
    if (badRoc && rocKeys.includes(f.key)) valid = false;
    if (wrap) wrap.classList.toggle('invalid', !valid);
  });
  const firstInvalid = document.querySelector('.wrap .invalid');
  if (firstInvalid) firstInvalid.scrollIntoView({ block: 'center' });
  if (missing) return '請完成紅框必填欄位';
  if (badDate) return '日期不正確，請確認年月日';
  const referral = fields.filter((f) => f.required_group === 'referral' && f.type === 'checkbox');
  if (referral.length && !referral.some((f) => answers[f.key])) {
    return '請至少勾選一項「如何得知添心設計」';
  }
  return '';
}

function renderPartyBFixed(pb) {
  if (!pb) return '';
  const bank =
    (pb.bank && pb.bank.display) ||
    (pb.bank ? '匯款帳號：(' + pb.bank.code + ')' + pb.bank.branch + '-' + pb.bank.account : '');
  return (
    '<div class="party-b">' +
    '<div>' +
    escapeHtml(pb.name || '') +
    '</div>' +
    '<div>負責人：' +
    escapeHtml(pb.owner || '') +
    '</div>' +
    '<div>統一編號：' +
    escapeHtml(pb.tax_id || '') +
    '</div>' +
    '<div>地址：' +
    escapeHtml(pb.address || '') +
    '</div>' +
    '<div>電話：' +
    escapeHtml(pb.phone || '') +
    '</div>' +
    '<div>' +
    escapeHtml(bank) +
    '</div>' +
    '</div>'
  );
}

function renderClauseForm(root, tpl, values, readOnly) {
  const agreement = buildAgreementHtml(tpl, values, readOnly);
  const date = buildDateHtml(tpl, values, readOnly);
  // 簽完後簽名區會整塊收起，同意與日期改放在條文下方才看得到。
  root.innerHTML = buildClausesHtml(tpl) + (readOnly ? agreement + date : '');
  bindClauseToggle(root);
  show('formRoot', true);
  el('signTop').innerHTML = readOnly ? '' : agreement;
  el('signBottom').innerHTML = readOnly ? '' : date;
  el('signTitle').innerHTML = '客戶簽名<span class="req">*</span>';
  el('signSection').querySelectorAll('input').forEach((inp) => {
    inp.addEventListener('change', () => {
      const lab = inp.closest('label');
      if (lab) lab.classList.remove('invalid');
      el('submitStatus').textContent = '';
    });
  });
}

function renderFormTemplate(tpl, values, readOnly) {
  const root = el('formRoot');
  if (!root || !tpl) return;
  if (isClauseLayout(tpl)) {
    renderClauseForm(root, tpl, values || {}, readOnly);
    return;
  }
  values = Object.assign({}, defaultRocValues(), values || {});
  const parts = [];

  const pre = fillTemplate(tpl.preamble || '', values, true);
  parts.push('<pre class="preamble">' + pre + '</pre>');

  (tpl.articles || []).forEach((art) => {
    parts.push('<section class="article">');
    parts.push(
      '<h3>第' +
        escapeHtml(String(art.no)) +
        '條　' +
        escapeHtml(art.title || '') +
        '</h3>'
    );
    parts.push('<div class="body">' + fillTemplate(art.body || '', values, true) + '</div>');
    const fields = (tpl.fields || []).filter((f) => f.article === art.no && f.type !== 'signature');
    fields.forEach((f) => parts.push(renderFieldControl(f, values, readOnly)));
    parts.push('</section>');
  });

  const partyFields = (tpl.fields || []).filter(
    (f) => f.party === 'a' && !f.article && f.type !== 'signature'
  );
  parts.push('<div class="cols"><div>');
  parts.push('<h3 style="margin:0.5rem 0">' + escapeHtml(tpl.closing_block_title || '立委任書人') + '</h3>');
  partyFields.forEach((f) => parts.push(renderFieldControl(f, values, readOnly)));
  parts.push('</div><div><h3 style="margin:0.5rem 0">乙方</h3>');
  parts.push(renderPartyBFixed(tpl.party_b_fixed));
  parts.push('</div></div>');

  root.innerHTML = parts.join('\n');
  show('formRoot', true);

  if (!readOnly) {
    root.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const lab = inp.closest('label.field');
        if (lab) lab.classList.remove('invalid');
      });
    });
  }
}

function renderFieldControl(f, values, readOnly) {
  const key = f.key;
  if (f.type === 'checkbox') {
    const checked = isChecked(values[key]);
    return (
      '<label class="check"><input type="checkbox" data-field-key="' +
      escapeHtml(key) +
      '" ' +
      (checked ? 'checked ' : '') +
      (readOnly ? 'disabled ' : '') +
      '/><span>' +
      escapeHtml(f.label || key) +
      '</span></label>'
    );
  }
  const val = String(values[key] ?? '');
  const req = f.required ? '<span class="req">*</span>' : '';
  return (
    '<label class="field"><span>' +
    escapeHtml(f.label || key) +
    req +
    '</span><input type="' +
    (f.type === 'tel' ? 'tel' : 'text') +
    '" data-field-key="' +
    escapeHtml(key) +
    '" data-required="' +
    (f.required ? '1' : '0') +
    '" value="' +
    escapeHtml(val) +
    '" ' +
    (readOnly ? 'disabled' : '') +
    '/></label>'
  );
}

/** 附圖還沒載完就列印會印出空白格；signed 時附圖須與簽署時相同才列印。 */
async function printArea(signed) {
  if (signed && (await lockFigures(el('printArea')))) {
    setStatus('附圖讀不到，或和簽署時不同，暫時不能列印；請重新整理，仍不行請聯絡添心同仁', 'err');
    return;
  }
  const imgs = Array.from(el('printArea').querySelectorAll('img'));
  await Promise.all(imgs.map((img) => img.decode().catch(() => {})));
  window.print();
}

function buildPrintHtml(tpl, answers, sigUrl, signedAt) {
  if (isClauseLayout(tpl)) return buildClausesPrintHtml(tpl, answers, sigUrl, signedAt);
  const values = Object.assign({}, answers || {});
  let html = '<h1>' + escapeHtml(tpl.title || '') + '</h1>';
  html += '<pre style="white-space:pre-wrap;font-family:inherit">';
  html += fillTemplate(tpl.preamble || '', values, true);
  html += '</pre>';
  (tpl.articles || []).forEach((art) => {
    html += '<h3>第' + escapeHtml(String(art.no)) + '條　' + escapeHtml(art.title || '') + '</h3>';
    html += '<p>' + fillTemplate(art.body || '', values, true) + '</p>';
    (tpl.fields || [])
      .filter((f) => f.article === art.no && f.type === 'checkbox' && values[f.key])
      .forEach((f) => {
        let line = '■ ' + escapeHtml(f.label || f.key);
        const detailKey = f.key.replace(/_web$/, '_web_name').replace(/_friend$/, '_friend_name');
        if (values[detailKey]) line += '：' + escapeHtml(values[detailKey]);
        if (f.key === 'referral_other' && values.referral_other_text) {
          line += '：' + escapeHtml(values.referral_other_text);
        }
        html += '<p>' + line + '</p>';
      });
  });
  html += '<div style="display:flex;gap:24px;margin-top:16px">';
  html += '<div><strong>【立委任書人】</strong><br/>姓名：' + escapeHtml(values.party_a_name || '');
  html += '<br/>地址：' + escapeHtml(values.party_a_address || '');
  html += '<br/>電話：' + escapeHtml(values.party_a_phone || '');
  if (sigUrl && String(sigUrl).indexOf('data:image/') === 0) {
    html += '<br/><img class="sig-img" src="' + escapeHtml(sigUrl) + '" alt="簽名"/>';
  }
  html += '</div><div><strong>乙方</strong><br/>';
  const pb = tpl.party_b_fixed || {};
  html +=
    escapeHtml(pb.name || '') +
    '<br/>負責人：' +
    escapeHtml(pb.owner || '') +
    '<br/>統編：' +
    escapeHtml(pb.tax_id || '') +
    '<br/>' +
    escapeHtml(pb.address || '') +
    '<br/>' +
    escapeHtml(pb.phone || '') +
    '</div></div>';
  html +=
    '<p>民國' +
    escapeHtml(values.roc_year || '') +
    '年' +
    escapeHtml(values.roc_month || '') +
    '月' +
    escapeHtml(values.roc_day || '') +
    '日</p>';
  if (signedAt) html += '<p style="font-size:10pt;color:#555">簽署時間（台北）：' + escapeHtml(signedAt) + '</p>';
  return html;
}

function linkContext() {
  const shareToken = qs('token') || qs('share_token') || '';
  return {
    record_id: qs('record_id') || '',
    share_token: shareToken,
    token: shareToken,
    device_ua: navigator.userAgent || '',
  };
}

/** 已簽表單的答案：以簽署時的快照為準。 */
function signedAnswers(form) {
  return (form.snapshot && form.snapshot.filled && form.snapshot.filled.answers) || form.prefilled || {};
}

/** 簽完後的畫面：內容、答案、簽名都用後端保存的那一份；能不能列印看核對結果。 */
async function showSigned(form, message, ctx) {
  const gate = signedGate(form);
  const sig = form.signature_data_url || '';
  const signedAt = form.party_a_signed_at || '';
  el('printArea').innerHTML = '';
  renderFormTemplate(form.template, signedAnswers(form), true);
  show('signSection', false);
  show('doneSection', true);
  el('doneMsg').textContent = message;
  show('signedSig', !!sig);
  if (sig) el('signedSigImg').src = sig;
  el('signedAt').textContent = signedAt ? '簽署時間（台北）：' + signedAt : '';

  const tell = (text, tone) => {
    setStatus(text || '已簽署', text ? tone : 'ok');
    el('integrityNote').textContent = text;
    el('integrityNote').dataset.tone = tone;
  };
  tell(gate.message, gate.level === 'ack' ? 'warn' : 'err');
  const ack = el('ackUnverified');
  const btn = el('btnPrint');
  ack.checked = false;
  show('ackRow', gate.level === 'ack');
  btn.disabled = true;
  const figuresOk = !(await lockFigures(el('formRoot')));
  if (!figuresOk && gate.level !== 'block') {
    show('ackRow', false);
    tell('部分附圖讀不到，或和簽署時不同，不能列印；請重新整理，仍不行請聯絡添心同仁', 'err');
  }
  const refresh = () => {
    btn.disabled = !figuresOk || !(gate.level === 'ok' || (gate.level === 'ack' && ack.checked));
  };
  ack.onchange = refresh;
  refresh();

  btn.onclick = async () => {
    btn.disabled = true;
    el('printArea').innerHTML = '';
    setStatus('列印前核對中…', '');
    const latest = await esignFormApi().then((api) => api.get(ctx)).catch(() => null);
    if (!latest || !latest.success || !latest.form || !latest.form.locked) {
      setStatus('暫時無法核對，這次沒有列印，請稍後再按一次', 'err');
      el('integrityNote').textContent = '暫時無法核對，這次沒有列印，請稍後再按一次';
      el('integrityNote').dataset.tone = 'err';
      refresh();
      return;
    }
    const now = latest.form;
    if (signedGate(now).level !== gate.level || now.integrity_digest !== form.integrity_digest) {
      await showSigned(now, '列印前核對發現狀態有變，已更新畫面，這次沒有列印。', ctx);
      return;
    }
    tell(gate.message, 'warn');
    el('printArea').innerHTML = withPrintMark(
      buildPrintHtml(now.template, signedAnswers(now), now.signature_data_url, now.party_a_signed_at || ''),
      gate.level,
      now.integrity_digest
    );
    await printArea(true);
    refresh();
  };
}

async function boot() {
  const preview = isPreview() && isPreviewHost();

  if (preview) {
    const tid = qs('template') || 'startup-mandate';
    let tpl;
    try {
      tpl = await loadLocalTemplate(tid);
    } catch (e) {
      setStatus(e.message || '預覽載入失敗', 'err');
      return;
    }
    if (el('formTitle')) el('formTitle').textContent = tpl.title || '線上簽署表格';
    if (el('formSub')) {
      el('formSub').textContent =
        (tpl.subtitle ? tpl.subtitle + '。' : '') + '預覽模式：可試填與試簽，不會送出到後端。';
    }
    renderFormTemplate(tpl, {}, false);
    const pad = ensureSignPad();
    setStatus('預覽模式（未開單）', 'ok');
    el('btnClearSign').onclick = () => pad && pad.clear();
    el('btnSubmit').onclick = () => {
      const answers = collectAnswers(document.querySelector('.wrap'));
      const problem = validateTemplate(tpl, answers);
      if (problem) {
        setStatus(problem, 'warn');
        return;
      }
      if (!pad || !pad.isDirty()) {
        setStatus('請先完成手寫簽名', 'warn');
        return;
      }
      if (!isClauseLayout(tpl)) {
        setStatus('預覽：欄位與簽名完成（未送出）', 'ok');
        return;
      }
      el('btnSubmit').disabled = true;
      el('btnSubmit').textContent = '送出中…';
      setStatus('送出中…', '');
      const sig = pad.toDataUrl();
      setTimeout(() => {
        show('signSection', false);
        el('doneMsg').textContent = '預覽完成：欄位與簽名都有填好。這是測試頁，沒有送出任何資料。';
        show('doneSection', true);
        el('btnPrint').onclick = () => {
          el('printArea').innerHTML = buildPrintHtml(tpl, answers, sig, '');
          printArea();
        };
        setStatus('預覽完成（未送出）', 'ok');
        el('doneSection').scrollIntoView({ block: 'center' });
      }, 600);
    };
    el('btnPrint').onclick = () => {
      const answers = collectAnswers(document.querySelector('.wrap'));
      answers.party_a_name = answers.party_a_name || '（預覽）';
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, pad.toDataUrl(), '');
      printArea();
    };
    show('doneSection', !isClauseLayout(tpl));
    if (el('doneMsg')) el('doneMsg').textContent = '預覽模式：可用上方「列印／另存 PDF」。';
    return;
  }

  const ctx = linkContext();
  if (!ctx.record_id || !ctx.share_token) {
    setStatus('連結不完整（需要 record_id 與 token），請向添心同事索取正確連結', 'err');
    return;
  }

  let data;
  try {
    data = await (await esignFormApi()).get(ctx);
  } catch (e) {
    setStatus(e.message || '載入失敗', 'err');
    return;
  }
  if (!data.success || !data.form) {
    setStatus(data.message || '無法開啟表格', 'err');
    return;
  }

  const form = data.form;
  const tpl = form.template;
  if (el('formTitle')) el('formTitle').textContent = tpl.title || '線上簽署表格';
  if (tpl.subtitle && el('formSub')) el('formSub').textContent = tpl.subtitle;

  if (form.locked) {
    await showSigned(form, '此表格已完成簽署並鎖定，無法再修改。', ctx);
    return;
  }

  renderFormTemplate(tpl, form.prefilled || {}, false);
  const pad = ensureSignPad();
  setStatus('請填寫並簽名後送出', '');
  el('btnClearSign').onclick = () => pad && pad.clear();

  el('btnSubmit').onclick = async () => {
    const answers = collectAnswers(document.querySelector('.wrap'));
    const problem = validateTemplate(tpl, answers);
    if (problem) {
      setStatus(problem, 'warn');
      return;
    }
    if (!pad || !pad.isDirty()) {
      setStatus('請先完成手寫簽名', 'warn');
      return;
    }
    el('btnSubmit').disabled = true;
    setStatus('送出中…', '');
    const sig = pad.toDataUrl();
    const body = Object.assign({}, ctx, {
      contract_content_hash: form.contract_content_hash,
      signature_data_url: sig,
      answers,
    });
    let res;
    try {
      res = await (await esignFormApi()).submit(body);
    } catch (eSub) {
      res = { success: false, message: eSub.message };
    }
    if (res.success) {
      const signed = res.form || Object.assign({}, form, { prefilled: answers });
      await showSigned(signed, '已完成簽署，感謝您！', ctx);
      return;
    }
    // 斷線或別的分頁先送出時，後端可能已經簽完：以後端保存的為準。
    if (!res.field_errors) {
      const latest = await esignFormApi().then((api) => api.get(ctx)).catch(() => null);
      if (latest && latest.success && latest.form && latest.form.locked) {
        await showSigned(latest.form, '此表格已完成簽署並鎖定，以下是已保存的內容。', ctx);
        return;
      }
    }
    setStatus(Object.values(res.field_errors || {})[0] || res.message || '送出失敗', 'err');
    el('btnSubmit').disabled = false;
  };

  el('btnPrint').onclick = () => {
    const answers = collectAnswers(document.querySelector('.wrap'));
    if (pad && pad.isDirty()) {
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, pad.toDataUrl(), '');
      printArea();
    } else {
      setStatus('請先完成手寫簽名再列印', 'warn');
    }
  };
}

boot();