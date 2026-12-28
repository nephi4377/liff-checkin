/**
 * 通用線上簽署表格（GB-95）— 對齊後端 EsignForm
 */
import {
  buildPrintHtml,
  collectAnswers,
  defaultRocValues,
  lockedPrefillSnapshot,
  mergeQuoteLockedAnswers,
  newIdempotencyKey,
  prefillsFromUrl,
  renderFormTemplate,
  validateTemplate,
} from './esign-form-engine.js';

const TEMPLATE_FILES = {
  'startup-mandate': './data/esign-forms/startup-mandate-2026-1224.json',
  'change-order': './data/esign-forms/change-order-2026-1229.json',
  'acceptance-checklist': './data/esign-forms/acceptance-checklist-2026-1229.json',
  'quote-confirmation-v32': './data/esign-forms/quote-confirmation-v32-2026-1229.json',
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

/** 預覽／Playwright 不需在啟動時載入 config.js（避免靜態測試站 module 404 時整頁卡住）。 */
let esignFormApiPromise = null;
function loadEsignFormApi() {
  if (!esignFormApiPromise) {
    esignFormApiPromise = import('./esign-form-api.js').then((m) => m.EsignFormApi);
  }
  return esignFormApiPromise;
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
let submitLocked = false;
const idempotencyKey = newIdempotencyKey();
let quoteLockedSnapshot = null;
let draftSaveTimer = null;

const DRAFT_EXCLUDED_KEYS = new Set([
  'party_a_signature',
  'signature_data_url',
  'share_token',
  'token',
  'record_id',
]);

function draftStorageKey(tpl, ctx) {
  const tid = (tpl && tpl.template_id) || qs('template') || 'unknown';
  const rid = (ctx && ctx.record_id) || 'preview';
  return 'esign-form-draft:v1:' + tid + ':' + rid;
}

function stripDraftAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.keys(raw).forEach((k) => {
    if (DRAFT_EXCLUDED_KEYS.has(k)) return;
    out[k] = raw[k];
  });
  return out;
}

function loadDraftAnswers(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.answers ? parsed.answers : null;
  } catch (_) {
    return null;
  }
}

function scheduleDraftSave(key, tpl) {
  if (!key || !tpl) return;
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    try {
      const root = el('formRoot');
      if (!root) return;
      const answers = stripDraftAnswers(collectForSubmit(tpl));
      sessionStorage.setItem(
        key,
        JSON.stringify({ updated_at: Date.now(), answers })
      );
    } catch (_) {
      /* quota / private mode */
    }
  }, 280);
}

function clearDraft(key) {
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch (_) {
    /* ignore */
  }
}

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

function applySignSectionTitle(tpl) {
  const h2 = el('signSection') && el('signSection').querySelector('h2');
  if (h2 && tpl) {
    const sigField = (tpl.fields || []).find((f) => f.type === 'signature');
    h2.textContent =
      (sigField && sigField.label) || tpl.sign_section_title || tpl.closing_block_title || '甲方簽名';
  }
}

function renderHooks(tpl, draftKey) {
  return {
    root: el('formRoot'),
    show,
    onDraftChange: () => scheduleDraftSave(draftKey, tpl),
  };
}

async function loadLocalTemplate(templateId) {
  const path = TEMPLATE_FILES[templateId];
  if (!path) throw new Error('找不到範本：' + templateId);
  const res = await fetch(path);
  if (!res.ok) throw new Error('範本載入失敗');
  return res.json();
}

function sampleChangeOrderPrefill() {
  return {
    change_lines: [
      {
        item_name: '（預覽）木地板',
        unit: '式',
        qty: '1',
        unit_price: '1000',
        subtotal: '1000',
        note: '',
      },
    ],
    change_total_amount: '1000',
  };
}

function sampleQuotePrefill() {
  return {
    project_no: '（預覽）',
    project_name: '（預覽案名）',
    quote_lines: [
      {
        item_name: '（預覽項目）',
        spec: '',
        unit: '式',
        qty: '1',
        unit_price: '0',
        amount: '0',
      },
    ],
    quote_total_amount: '0',
  };
}

function mergePrefill(tpl, base) {
  const merged = Object.assign({}, defaultRocValues(), base || {});
  const fromUrl = prefillsFromUrl(new URLSearchParams(location.search));
  Object.assign(merged, fromUrl);
  const lineName = fromUrl.line_display_name || merged.line_display_name;
  if (lineName && !merged.party_a_name) merged.party_a_name = lineName;
  if (isPreview() && isLocalHost()) {
    if (tpl.template_id === 'quote-confirmation-v32' && !merged.quote_lines) {
      Object.assign(merged, sampleQuotePrefill());
    }
    if (tpl.template_id === 'change-order' && !merged.change_lines) {
      Object.assign(merged, sampleChangeOrderPrefill());
    }
  }
  return merged;
}

function setSubmitUi(locked, label) {
  submitLocked = locked;
  const btn = el('btnSubmit');
  if (btn) {
    btn.disabled = locked;
    btn.textContent = label || (locked ? '送出中…' : '送出簽署');
  }
}

/** 通過驗證後立刻同步上鎖，避免連點在 await 前觸發兩次送出。 */
function acquireSubmitLock() {
  if (submitLocked) return false;
  setSubmitUi(true);
  return true;
}

function collectForSubmit(tpl) {
  const root = el('formRoot');
  let answers = collectAnswers(root, tpl);
  answers = mergeQuoteLockedAnswers(tpl, answers, quoteLockedSnapshot);
  return answers;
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

async function handleSubmit(tpl, pad, ctx, form) {
  if (submitLocked) return;
  const root = el('formRoot');
  const answers = collectForSubmit(tpl);
  if (!validateTemplate(tpl, answers, root)) {
    setStatus('請完成紅框必填欄位', 'warn');
    return;
  }
  if (!pad || !pad.isDirty()) {
    setStatus('請先完成手寫簽名', 'warn');
    return;
  }
  if (!acquireSubmitLock()) return;
  setStatus('送出中…', '');
  const body = Object.assign({}, ctx, {
    contract_content_hash: form.contract_content_hash,
    signature_data_url: pad.toDataUrl(),
    answers,
    idempotency_key: idempotencyKey,
  });
  try {
    const EsignFormApi = await loadEsignFormApi();
    const res = await EsignFormApi.submit(body);
    if (!res.success) {
      setStatus(res.message || '送出失敗', 'err');
      setSubmitUi(false);
      return;
    }
    const signed = res.form || form;
    renderFormTemplate(tpl, answers, true, renderHooks(tpl, draftStorageKey(tpl, ctx)));
    show('signSection', false);
    show('doneSection', true);
    if (el('doneMsg')) el('doneMsg').textContent = '已完成簽署，感謝您！可列印留存。';
    setStatus('已送出', 'ok');
    clearDraft(draftStorageKey(tpl, ctx));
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
    setSubmitUi(false);
  }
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
    const draftKey = draftStorageKey(tpl, { record_id: 'preview' });
    let prefill = mergePrefill(tpl, {});
    const draft = loadDraftAnswers(draftKey);
    if (draft) Object.assign(prefill, draft);
    quoteLockedSnapshot = lockedPrefillSnapshot(tpl, prefill);
    renderFormTemplate(tpl, prefill, false, renderHooks(tpl, draftKey));
    applySignSectionTitle(tpl);
    const pad = ensureSignPad();
    setStatus('預覽模式（未開單）', 'ok');
    el('btnClearSign').onclick = () => pad && pad.clear();
    el('btnSubmit').onclick = () => {
      if (submitLocked) return;
      const answers = collectForSubmit(tpl);
      if (!validateTemplate(tpl, answers, el('formRoot'))) {
        setStatus('請完成紅框必填欄位', 'warn');
        return;
      }
      if (!pad || !pad.isDirty()) {
        setStatus('請先完成手寫簽名', 'warn');
        return;
      }
      if (!acquireSubmitLock()) return;
      setStatus('預覽：送出中…', '');
      window.setTimeout(() => {
        setSubmitUi(false);
        setStatus('預覽：欄位與簽名完成（未送出）', 'ok');
      }, 400);
    };
    el('btnPrint').onclick = () => {
      const answers = collectForSubmit(tpl);
      answers.party_a_name = answers.party_a_name || answers.owner_name || '（預覽）';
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
    const EsignFormApi = await loadEsignFormApi();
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
  let tpl = form.template;
  const tid = form.template_id || (tpl && tpl.template_id) || '';
  if (tid && TEMPLATE_FILES[tid]) {
    try {
      const localTpl = await loadLocalTemplate(tid);
      tpl = Object.assign({}, localTpl, tpl || {}, {
        fields: localTpl.fields,
        articles: localTpl.articles,
        form_layout: localTpl.form_layout,
        sign_section_title: localTpl.sign_section_title,
        line_item_fields: localTpl.line_item_fields,
        preamble: localTpl.preamble || (tpl && tpl.preamble),
        title: localTpl.title || (tpl && tpl.title),
      });
    } catch (_) {
      /* 僅用後端回傳 */
    }
  }
  if (el('formTitle')) el('formTitle').textContent = tpl.title || '線上簽署表格';

  if (form.locked) {
    const snap = form.snapshot || {};
    const answers = snap.answers || form.prefilled || {};
    renderFormTemplate(tpl, answers, true, renderHooks(tpl, draftStorageKey(tpl, ctx)));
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

  const draftKey = draftStorageKey(tpl, ctx);
  let prefill = mergePrefill(tpl, form.prefilled || {});
  const draft = loadDraftAnswers(draftKey);
  if (draft) Object.assign(prefill, draft);
  quoteLockedSnapshot = lockedPrefillSnapshot(tpl, prefill);
  renderFormTemplate(tpl, prefill, false, renderHooks(tpl, draftKey));
  applySignSectionTitle(tpl);
  const pad = ensureSignPad();
  setStatus('請填寫並簽名後送出', '');
  el('btnClearSign').onclick = () => pad && pad.clear();

  el('btnSubmit').onclick = () => handleSubmit(tpl, pad, ctx, form);

  el('btnPrint').onclick = () => {
    const answers = collectForSubmit(tpl);
    if (pad && pad.isDirty()) {
      el('printArea').innerHTML = buildPrintHtml(tpl, answers, pad.toDataUrl(), '');
      window.print();
    } else {
      setStatus('請先完成手寫簽名再列印', 'warn');
    }
  };
}

boot().catch((e) => {
  setStatus((e && e.message) || '啟動失敗', 'err');
});