/**
 * 通用線上簽署表格（GB-95）— 對齊後端 EsignForm
 */
import { EsignFormApi } from './esign-form-api.js';

const TEMPLATE_FILES = {
  'startup-mandate': './data/esign-forms/startup-mandate-2026-1224.json',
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
}

function show(id, on) {
  const node = el(id);
  if (node) node.classList.toggle('hidden', !on);
}

function isLocalHost() {
  const h = location.hostname;
  return h === '127.0.0.1' || h === 'localhost';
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

function makePad(canvas) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let dirty = false;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width > 2 ? rect.width : canvas.parentElement
      ? canvas.parentElement.clientWidth
      : 320;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(180 * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c2430';
    dirty = false;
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
  window.addEventListener('resize', resize);

  return {
    resize,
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

function fieldValue(values, key) {
  const v = values[key];
  if (v === true || v === '1' || v === 1) return true;
  if (v === false || v === '0' || v === 0 || v == null) return '';
  return String(v);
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

function validateTemplate(tpl, answers) {
  const fields = tpl.fields || [];
  let ok = true;
  fields.forEach((f) => {
    if (f.type === 'signature') return;
    const inp = el('formRoot') && el('formRoot').querySelector('[data-field-key="' + f.key + '"]');
    const wrap = inp && inp.closest('label.field');
    let valid = true;
    if (f.required && f.type !== 'checkbox') {
      valid = String(answers[f.key] || '').trim() !== '';
    }
    if (f.required_if && answers[f.required_if]) {
      valid = String(answers[f.key] || '').trim() !== '';
    }
    if (wrap) wrap.classList.toggle('invalid', !valid);
    if (!valid) ok = false;
  });
  const referral = fields.filter((f) => f.required_group === 'referral' && f.type === 'checkbox');
  if (referral.length) {
    const any = referral.some((f) => answers[f.key]);
    if (!any) {
      ok = false;
      setStatus('請至少勾選一項「如何得知添心設計」', 'warn');
    }
  }
  return ok;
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

function renderFormTemplate(tpl, values, readOnly) {
  const root = el('formRoot');
  if (!root || !tpl) return;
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
    const checked = !!fieldValue(values, key);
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
  const val = fieldValue(values, key);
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

function buildPrintHtml(tpl, answers, sigUrl, signedAt) {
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
    html += '<br/><img class="sig-img" src="' + sigUrl + '" alt="簽名"/>';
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

async function boot() {
  const preview = isPreview() && isLocalHost();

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
    if (el('formSub')) el('formSub').textContent = '預覽模式：可試填與試簽，不會送出到後端。';
    renderFormTemplate(tpl, {}, false);
    const pad = ensureSignPad();
    setStatus('預覽模式（未開單）', 'ok');
    el('btnClearSign').onclick = () => pad && pad.clear();
    el('btnSubmit').onclick = () => {
      const answers = collectAnswers(el('formRoot'));
      if (!validateTemplate(tpl, answers)) {
        setStatus('請完成紅框必填欄位', 'warn');
        return;
      }
      if (!pad || !pad.isDirty()) {
        setStatus('請先完成手寫簽名', 'warn');
        return;
      }
      setStatus('預覽：欄位與簽名完成（未送出）', 'ok');
    };
    el('btnPrint').onclick = () => {
      const answers = collectAnswers(el('formRoot'));
      answers.party_a_name = answers.party_a_name || '（預覽）';
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, pad.toDataUrl(), '');
      window.print();
    };
    show('doneSection', true);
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
    data = await EsignFormApi.get(ctx);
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

  if (form.locked) {
    const snap = form.snapshot || {};
    const answers = snap.answers || form.prefilled || {};
    renderFormTemplate(tpl, answers, true);
    show('signSection', false);
    show('doneSection', true);
    if (el('doneMsg')) el('doneMsg').textContent = '此表格已完成簽署並鎖定，無法再修改。';
    setStatus('已簽署', 'ok');
    el('btnPrint').onclick = () => {
      const sig = snap.party_a_signature_data_url || '';
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, sig, form.party_a_signed_at || '');
      window.print();
    };
    return;
  }

  renderFormTemplate(tpl, form.prefilled || {}, false);
  const pad = ensureSignPad();
  setStatus('請填寫並簽名後送出', '');
  el('btnClearSign').onclick = () => pad && pad.clear();

  el('btnSubmit').onclick = async () => {
    const answers = collectAnswers(el('formRoot'));
    if (!validateTemplate(tpl, answers)) {
      setStatus('請完成紅框必填欄位', 'warn');
      return;
    }
    if (!pad || !pad.isDirty()) {
      setStatus('請先完成手寫簽名', 'warn');
      return;
    }
    el('btnSubmit').disabled = true;
    setStatus('送出中…', '');
    const body = Object.assign({}, ctx, {
      contract_content_hash: form.contract_content_hash,
      signature_data_url: pad.toDataUrl(),
      answers,
    });
    try {
      const res = await EsignFormApi.submit(body);
      if (!res.success) {
        setStatus(res.message || '送出失敗', 'err');
        el('btnSubmit').disabled = false;
        return;
      }
      const signed = res.form || form;
      renderFormTemplate(tpl, answers, true);
      show('signSection', false);
      show('doneSection', true);
      if (el('doneMsg')) el('doneMsg').textContent = '已完成簽署，感謝您！可列印留存。';
      setStatus('已送出', 'ok');
      el('btnPrint').onclick = () => {
        el('printArea').innerHTML = buildPrintHtml(
          tpl,
          answers,
          pad.isDirty() ? pad.toDataUrl() : '',
          signed.party_a_signed_at || ''
        );
        window.print();
      };
    } catch (eSub) {
      setStatus(eSub.message || '送出失敗', 'err');
      el('btnSubmit').disabled = false;
    }
  };

  el('btnPrint').onclick = () => {
    const answers = collectAnswers(el('formRoot'));
    if (pad && pad.isDirty()) {
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, pad.toDataUrl(), '');
      window.print();
    } else {
      setStatus('請先完成手寫簽名再列印', 'warn');
    }
  };
}

boot();