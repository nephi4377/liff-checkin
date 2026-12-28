/**
 * 通用線上簽署表格（GB-95）
 */
import { EsignFormApi } from './esign-form-api.js';

const LIFF_ID = typeof ESIGN_FORM_LIFF_ID !== 'undefined' ? ESIGN_FORM_LIFF_ID : '';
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

function rocDateParts(d) {
  const tz = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  const rocY = tz.getFullYear() - 1911;
  return { y: rocY, m: tz.getMonth() + 1, d: tz.getDate() };
}

function fillTemplate(str, values) {
  return String(str || '').replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const v = values[k];
    return v != null && String(v).trim() !== '' ? String(v).trim() : '＿＿＿';
  });
}

function makePad(canvas) {
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let dirty = false;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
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
  };
}

async function loadLocalTemplate(templateId) {
  const path = TEMPLATE_FILES[templateId];
  if (!path) throw new Error('找不到範本：' + templateId);
  const res = await fetch(path);
  if (!res.ok) throw new Error('範本載入失敗');
  return res.json();
}

async function ensureAuth() {
  const formId = qs('form_id');
  const preview = isPreview();

  if (preview && isLocalHost()) {
    return {
      mode: 'preview',
      preview: true,
      form_id: formId || '',
      template_id: qs('template') || 'startup-mandate',
      device_ua: navigator.userAgent || '',
    };
  }

  if (isLocalHost() && qs('dev') === '1') {
    return {
      mode: 'customer',
      form_id: formId,
      uid: qs('uid') || 'Uboundboundboundboundboundboundb',
      display_name: '本機測試客戶',
      device_ua: navigator.userAgent || '',
    };
  }

  if (!window.liff) throw new Error('請用 LINE 開啟此連結');
  await liff.init({ liffId: LIFF_ID });
  if (!liff.isLoggedIn()) {
    liff.login({ redirectUri: location.href });
    return null;
  }
  const profile = await liff.getProfile();
  const idToken = liff.getIDToken && liff.getIDToken();
  return {
    mode: 'customer',
    form_id: formId,
    uid: profile.userId,
    display_name: profile.displayName || '',
    liff_id_token: idToken || '',
    device_ua: navigator.userAgent || '',
  };
}

function collectFieldValues(root, template) {
  const values = {};
  const inputs = root.querySelectorAll('[data-field-id]');
  inputs.forEach((inp) => {
    const id = inp.getAttribute('data-field-id');
    if (!id) return;
    if (inp.type === 'checkbox') values[id] = inp.checked ? '1' : '';
    else values[id] = inp.value;
  });
  if (template && template.party_a_block) {
    template.party_a_block.fields.forEach((f) => {
      if (f.preamble && values[f.id]) {
        /* preamble uses party_a_name */
      }
    });
  }
  return values;
}

function validateRequired(root, template) {
  let ok = true;
  root.querySelectorAll('[data-required="1"]').forEach((inp) => {
    const wrap = inp.closest('label.field');
    let valid = true;
    if (inp.type === 'checkbox') {
      valid = true;
    } else {
      valid = String(inp.value || '').trim() !== '';
    }
    if (wrap) wrap.classList.toggle('invalid', !valid);
    if (!valid) ok = false;
  });
  const article6 = template.articles.find((a) => a.no === '六');
  if (article6 && article6.fields) {
    const anySource = article6.fields.some((f) => {
      const box = root.querySelector('[data-field-id="' + f.id + '"]');
      return box && box.checked;
    });
    if (!anySource) {
      ok = false;
      setStatus('請至少勾選一項「如何得知添心設計」', 'warn');
    }
  }
  return ok;
}

function renderForm(template, values, readOnly) {
  const root = el('formRoot');
  if (!root) return;
  values = values || {};
  const parts = [];
  const pre = (template.preamble || []).map((line) => fillTemplate(line, values)).join('\n');
  parts.push('<pre class="preamble">' + pre + '</pre>');

  (template.articles || []).forEach((art) => {
    parts.push('<section class="article">');
    parts.push('<h3>第' + art.no + '條　' + (art.title || '') + '</h3>');
    if (art.source_intro) {
      parts.push('<p class="body muted" style="font-size:0.85rem;color:#5b6675">' + art.source_intro + '</p>');
    }
    parts.push('<div class="body">' + fillTemplate(art.body || '', values) + '</div>');
    if (art.fields && art.fields.length) {
      art.fields.forEach((f) => {
        if (f.type === 'checkbox') {
          const checked = values[f.id] === '1' || values[f.id] === true;
          parts.push(
            '<label class="check"><input type="checkbox" data-field-id="' + f.id + '" ' +
            (checked ? 'checked ' : '') + (readOnly ? 'disabled ' : '') + '/><span>' + f.label + '</span></label>'
          );
          if (f.detail_id) {
            const dv = values[f.detail_id] || '';
            parts.push(
              '<input class="detail-inp" type="text" data-field-id="' + f.detail_id + '" placeholder="' +
              (f.detail_placeholder || '') + '" value="' + String(dv).replace(/"/g, '&quot;') + '" ' +
              (readOnly ? 'disabled' : '') + '/>'
            );
          }
        } else {
          parts.push(
            '<label class="field"><span>' + f.label +
            (f.required ? '<span class="req">*</span>' : '') + '</span>' +
            '<input type="' + (f.type || 'text') + '" data-field-id="' + f.id + '" data-required="' +
            (f.required ? '1' : '0') + '" value="' + String(values[f.id] || '').replace(/"/g, '&quot;') + '" ' +
            (readOnly ? 'disabled' : '') + '/></label>'
          );
        }
      });
    }
    parts.push('</section>');
  });

  parts.push('<div class="cols">');
  parts.push('<div>');
  parts.push('<h3 style="margin:0.5rem 0">' + (template.party_a_block && template.party_a_block.heading) + '</h3>');
  (template.party_a_block && template.party_a_block.fields || []).forEach((f) => {
    parts.push(
      '<label class="field"><span>' + f.label + '<span class="req">*</span></span>' +
      '<input type="' + (f.type || 'text') + '" data-field-id="' + f.id + '" data-required="1" value="' +
      String(values[f.id] || '').replace(/"/g, '&quot;') + '" ' + (readOnly ? 'disabled' : '') + '/></label>'
    );
  });
  parts.push('</div><div>');
  parts.push('<h3 style="margin:0.5rem 0">' + (template.party_b_block && template.party_b_block.heading) + '</h3>');
  parts.push('<div class="party-b">');
  (template.party_b_block && template.party_b_block.lines || []).forEach((line) => {
    parts.push('<div>' + line + '</div>');
  });
  parts.push('</div></div></div>');

  const roc = rocDateParts(new Date());
  parts.push(
    '<p style="margin-top:1rem;font-size:0.95rem">民國' + roc.y + '年' + roc.m + '月' + roc.d + '日</p>'
  );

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

function buildPrintHtml(template, values, sigUrl, signedAt) {
  const roc = rocDateParts(signedAt ? new Date(signedAt) : new Date());
  let html = '<h1>' + (template.title || '') + '</h1>';
  html += '<pre style="white-space:pre-wrap;font-family:inherit">' +
    (template.preamble || []).map((l) => fillTemplate(l, values)).join('\n') + '</pre>';
  (template.articles || []).forEach((art) => {
    html += '<h3>第' + art.no + '條　' + (art.title || '') + '</h3>';
    html += '<p>' + fillTemplate(art.body || '', values) + '</p>';
    if (art.fields) {
      art.fields.forEach((f) => {
        if (f.type === 'checkbox' && (values[f.id] === '1' || values[f.id] === true)) {
          let line = '■ ' + f.label;
          if (f.detail_id && values[f.detail_id]) line += '：' + values[f.detail_id];
          html += '<p>' + line + '</p>';
        }
      });
    }
  });
  html += '<div style="display:flex;gap:24px;margin-top:16px">';
  html += '<div><strong>【立委任書人】</strong><br/>姓名：' + (values.party_a_name || '') +
    '<br/>地址：' + (values.party_a_address || '') + '<br/>電話：' + (values.party_a_phone || '') +
    (sigUrl ? '<br/><img class="sig-img" src="' + sigUrl + '" alt="簽名"/>' : '') + '</div>';
  html += '<div><strong>乙方</strong><br/>' +
    (template.party_b_block.lines || []).join('<br/>') + '</div></div>';
  html += '<p>民國' + roc.y + '年' + roc.m + '月' + roc.d + '日</p>';
  if (signedAt) html += '<p style="font-size:10pt;color:#555">簽署時間（台北）：' + signedAt + '</p>';
  return html;
}

async function boot() {
  const pad = makePad(el('signCanvas'));
  let auth;
  try {
    auth = await ensureAuth();
    if (!auth) return;
  } catch (e) {
    setStatus(e.message || '無法驗證身分', 'err');
    return;
  }

  const preview = auth.mode === 'preview' || isPreview();
  let template;
  let record = null;
  let formHash = '';

  if (preview) {
    const tid = qs('template') || auth.template_id || 'startup-mandate';
    try {
      template = await loadLocalTemplate(tid);
    } catch (e) {
      setStatus(e.message || '預覽載入失敗', 'err');
      return;
    }
    el('formTitle').textContent = template.title || '線上簽署表格';
    if (el('formSub')) {
      el('formSub').textContent = '預覽模式：可試填與試簽，不會送出到後端。';
    }
    renderForm(template, {}, false);
    show('signSection', true);
    setStatus('預覽模式（未開單）', 'ok');
    el('btnSubmit').onclick = () => {
      const root = el('formRoot');
      if (!validateRequired(root, template)) {
        setStatus('請完成紅框必填欄位', 'warn');
        return;
      }
      if (!pad.isDirty()) {
        setStatus('請先完成手寫簽名', 'warn');
        return;
      }
      setStatus('預覽：欄位與簽名完成（未送出）', 'ok');
    };
    el('btnClearSign').onclick = () => pad.clear();
    el('btnPrint').onclick = () => {
      const values = collectFieldValues(el('formRoot'), template);
      values.party_a_name = values.party_a_name || '（預覽）';
      el('printArea').innerHTML = buildPrintHtml(template, values, pad.toDataUrl(), '');
      window.print();
    };
    return;
  }

  if (!auth.form_id) {
    setStatus('連結缺少表單編號，請向添心同事索取正確連結', 'err');
    return;
  }

  let data;
  try {
    data = await EsignFormApi.get(auth);
  } catch (e) {
    setStatus(e.message || '載入失敗', 'err');
    return;
  }
  if (!data.success) {
    setStatus(data.message || '無法開啟表格', 'err');
    return;
  }

  template = data.template || data.form_template;
  record = data.record || null;
  formHash = data.form_content_hash || data.template_content_hash || '';

  el('formTitle').textContent = (template && template.title) || '線上簽署表格';
  const values = (record && record.field_values) || data.prefill || {};

  if (record && record.locked) {
    renderForm(template, values, true);
    show('signSection', false);
    show('doneSection', true);
    if (el('doneMsg')) {
      el('doneMsg').textContent = '此表格已完成簽署並鎖定，無法再修改。';
    }
    setStatus('已簽署', 'ok');
    el('btnPrint').onclick = async () => {
      try {
        const res = await EsignFormApi.print(auth);
        if (!res.success) {
          setStatus(res.message || '無法列印', 'err');
          return;
        }
        const p = res.print || res;
        el('printArea').innerHTML = buildPrintHtml(
          p.template || template,
          p.field_values || values,
          p.signature_data_url || '',
          p.signed_at || record.signed_at
        );
        window.print();
      } catch (eP) {
        setStatus(eP.message || '無法列印', 'err');
      }
    };
    return;
  }

  try {
    const opened = await EsignFormApi.open(auth);
    if (opened.success && opened.record) record = opened.record;
    else if (!opened.success) setStatus(opened.message || '無法開啟紀錄', 'warn');
  } catch (_) {
    /* open 失敗時仍允許閱讀 */
  }

  renderForm(template, values, false);
  show('signSection', true);
  setStatus('請填寫並簽名後送出', '');

  el('btnClearSign').onclick = () => pad.clear();

  el('btnSubmit').onclick = async () => {
    const root = el('formRoot');
    if (!validateRequired(root, template)) {
      setStatus('請完成紅框必填欄位', 'warn');
      return;
    }
    if (!pad.isDirty()) {
      setStatus('請先完成手寫簽名', 'warn');
      return;
    }
    el('btnSubmit').disabled = true;
    setStatus('送出中…', '');
    const fieldValues = collectFieldValues(root, template);
    const body = Object.assign({}, auth, {
      field_values: fieldValues,
      signature_data_url: pad.toDataUrl(),
      form_content_hash: formHash,
    });
    try {
      const res = await EsignFormApi.submit(body);
      if (!res.success) {
        setStatus(res.message || '送出失敗', 'err');
        el('btnSubmit').disabled = false;
        return;
      }
      renderForm(template, fieldValues, true);
      show('signSection', false);
      show('doneSection', true);
      if (el('doneMsg')) el('doneMsg').textContent = '已完成簽署，感謝您！可列印留存。';
      setStatus('已送出', 'ok');
    } catch (eSub) {
      setStatus(eSub.message || '送出失敗', 'err');
      el('btnSubmit').disabled = false;
    }
  };

  el('btnPrint').onclick = async () => {
    const valuesNow = collectFieldValues(el('formRoot'), template);
    el('printArea').innerHTML = buildPrintHtml(template, valuesNow, pad.isDirty() ? pad.toDataUrl() : '', '');
    window.print();
  };
}

boot();