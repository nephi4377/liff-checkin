/**
 * GB-95 動態表單渲染／驗證（共用於 esign-form-main）
 */

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function todayIsoTaipei() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return y && m && d ? `${y}-${m}-${d}` : '';
}

export function rocDateParts(d) {
  const tz = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Taipei' }));
  return { y: tz.getFullYear() - 1911, m: tz.getMonth() + 1, d: tz.getDate() };
}

export function defaultRocValues() {
  const roc = rocDateParts(new Date());
  return {
    roc_year: String(roc.y),
    roc_month: String(roc.m),
    roc_day: String(roc.d),
  };
}

export function fillTemplate(str, values, escapeValues) {
  return String(str || '').replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const raw = values[k];
    const text =
      raw != null && String(raw).trim() !== '' ? String(raw).trim() : '＿＿＿';
    return escapeValues ? escapeHtml(text) : text;
  });
}

export function fieldValue(values, key) {
  const v = values[key];
  if (v === true || v === '1' || v === 1) return true;
  if (v === false || v === '0' || v === 0 || v == null) return '';
  if (Array.isArray(v)) return v;
  return String(v);
}

export function parseNum(v) {
  const n = parseFloat(String(v || '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function computeLineSubtotal(row) {
  return parseNum(row.qty) * parseNum(row.unit_price);
}

export function rowAmount(row) {
  if (row.subtotal != null && String(row.subtotal).trim() !== '') return parseNum(row.subtotal);
  if (row.amount != null && String(row.amount).trim() !== '') return parseNum(row.amount);
  return computeLineSubtotal(row);
}

/** 將後端 line_items 展開成前端 repeater 設定 */
export function expandFieldDef(f, tpl) {
  if (!f || f.type !== 'line_items') return f;
  const def =
    tpl.line_item_fields && tpl.line_item_fields.key === (f.line_item_ref || f.key)
      ? tpl.line_item_fields
      : null;
  const columns = (def && def.columns) || f.line_item_columns || [];
  const out = {
    key: f.key,
    label: f.label || (def && def.label) || f.key,
    type: 'repeater',
    required: !!f.required,
    readonly: !!f.prefill_locked,
    min_rows: (def && def.min_rows) || f.line_item_min_rows || 1,
    columns: columns.map((c) => ({
      key: c.key,
      label: c.label,
      type: f.prefill_locked ? 'readonly' : 'text',
      required: !!c.required,
      computed_from: c.key === 'subtotal' ? ['qty', 'unit_price'] : undefined,
    })),
  };
  if (f.key === 'change_lines') {
    out.summary = { key: 'change_total_amount', label: '追加減總計', sum_column: 'subtotal' };
  }
  return out;
}

export function isOrderedFieldsTemplate(tpl) {
  return !!(tpl && (tpl.line_item_fields || (tpl.fields || []).some((x) => x.type === 'line_items')));
}

export function normalizeRepeaterRows(raw, minRows, columns, readonly) {
  let rows = [];
  if (Array.isArray(raw)) rows = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) rows = p;
    } catch (_) {
      rows = [];
    }
  }
  while (rows.length < (minRows || 0)) {
    const blank = {};
    (columns || []).forEach((c) => {
      blank[c.key] = '';
    });
    rows.push(blank);
  }
  if (!rows.length && !readonly) {
    const blank = {};
    (columns || []).forEach((c) => {
      blank[c.key] = '';
    });
    rows.push(blank);
  }
  return rows.map((row) => {
    const out = Object.assign({}, row);
    if (columns && columns.some((c) => c.computed_from)) {
      out.line_subtotal = String(Math.round(computeLineSubtotal(out) * 100) / 100 || '');
    }
    return out;
  });
}

export function prefillsFromUrl(searchParams) {
  const map = {
    name: 'party_a_name',
    owner_name: 'party_a_name',
    party_a_name: 'party_a_name',
    tel: 'party_a_phone',
    phone: 'party_a_phone',
    party_a_phone: 'party_a_phone',
    email: 'party_a_email',
    address: 'party_a_address',
    party_a_address: 'party_a_address',
    work_address: 'project_address',
    project_address: 'project_address',
    project_no: 'project_no',
    project_name: 'project_name',
    display_name: 'line_display_name',
  };
  const out = {};
  for (const [qp, key] of Object.entries(map)) {
    const v = searchParams.get(qp);
    if (v) out[key] = v;
  }
  return out;
}

export function defaultValuesForTemplate(tpl, values) {
  const base = Object.assign({}, defaultRocValues(), values || {});
  const today = todayIsoTaipei();
  (tpl.fields || []).forEach((f) => {
    if (f.default_today && f.type === 'date' && !base[f.key]) base[f.key] = today;
    if ((f.key === 'form_date' || f.key === 'checklist_date') && !base[f.key]) base[f.key] = today;
    const exp = f.type === 'line_items' ? expandFieldDef(f, tpl) : f;
    if (exp.type === 'repeater' && !base[exp.key]) {
      base[exp.key] = normalizeRepeaterRows([], exp.min_rows, exp.columns, exp.readonly);
    }
  });
  return base;
}

function inputAutocomplete(f) {
  if (f.autocomplete) return f.autocomplete;
  const k = f.key || '';
  if (k === 'party_a_name' || k === 'owner_name') return 'name';
  if (k === 'party_a_phone' || k === 'owner_phone') return 'tel';
  if (k === 'party_a_email' || k === 'owner_email' || k.includes('email')) return 'email';
  if (k === 'party_a_address' || k === 'project_address' || k === 'owner_address') {
    return 'street-address';
  }
  if (f.type === 'tel') return 'tel';
  if (f.type === 'email') return 'email';
  return 'off';
}

const ADDRESS_CITY_KEYS = new Set(['party_a_address', 'project_address', 'owner_address', 'site_address']);

let currentDraftChangeHook = null;

function renderAddressWithCityQuick(f, values, readOnly) {
  const key = f.key;
  const val = fieldValue(values, key);
  const req = f.required ? '<span class="req">*</span>' : '';
  const fieldReadOnly = readOnly || f.prefill_locked;
  let html = renderCityQuick(key + '__city', '', fieldReadOnly);
  html +=
    '<label class="field"><span>' +
    escapeHtml(f.label || key) +
    req +
    '</span><input type="text" autocomplete="street-address" data-field-key="' +
    escapeHtml(key) +
    '" data-required="' +
    (f.required ? '1' : '0') +
    '" value="' +
    escapeHtml(val) +
    '" ' +
    (fieldReadOnly ? 'disabled readonly data-readonly="1" ' : '') +
    '/></label>';
  return '<div class="address-with-city" data-address-wrap="' + escapeHtml(key) + '">' + html + '</div>';
}

function renderCityQuick(key, val, readOnly) {
  const cities = ['台南', '高雄', '嘉義', '屏東', '其他'];
  const cur = String(val || '');
  let html =
    '<div class="city-quick" data-city-key="' + escapeHtml(key) + '"><span class="city-label">縣市快速點選</span><div class="city-btns">';
  cities.forEach((c) => {
    const on = cur === c || (c === '其他' && cur && !cities.slice(0, 4).includes(cur));
    html +=
      '<button type="button" class="city-btn' +
      (on ? ' active' : '') +
      '" data-city-val="' +
      escapeHtml(c) +
      '" ' +
      (readOnly ? 'disabled ' : '') +
      '>' +
      escapeHtml(c) +
      '</button>';
  });
  html += '</div>';
  html +=
    '<input type="text" class="city-other' +
    (cur && !cities.slice(0, 4).includes(cur) ? '' : ' hidden') +
    '" data-field-key="' +
    escapeHtml(key) +
    '" value="' +
    escapeHtml(cur) +
    '" placeholder="請輸入縣市" ' +
    (readOnly ? 'disabled readonly' : '') +
    '/></div>';
  return html;
}

export function renderFieldControl(f, values, readOnly, tpl) {
  if (f.type === 'line_items' && tpl) {
    return renderFieldControl(expandFieldDef(f, tpl), values, readOnly, tpl);
  }
  const key = f.key;
  const fieldReadOnly = readOnly || f.type === 'readonly' || f.readonly || f.prefill_locked;
  if (f.type === 'city_quick') {
    return renderCityQuick(key, fieldValue(values, key), fieldReadOnly);
  }
  if (ADDRESS_CITY_KEYS.has(key) && !fieldReadOnly) {
    return renderAddressWithCityQuick(f, values, readOnly);
  }
  if (f.type === 'checkbox') {
    const checked = !!fieldValue(values, key);
    return (
      '<label class="check"><input type="checkbox" data-field-key="' +
      escapeHtml(key) +
      '" ' +
      (checked ? 'checked ' : '') +
      (fieldReadOnly ? 'disabled ' : '') +
      '/><span>' +
      escapeHtml(f.label || key) +
      '</span></label>'
    );
  }
  if (f.type === 'repeater') {
    return renderRepeater(f, values, fieldReadOnly);
  }
  if (f.type === 'date') {
    const val = fieldValue(values, key);
    const req = f.required ? '<span class="req">*</span>' : '';
    return (
      '<label class="field"><span>' +
      escapeHtml(f.label || key) +
      req +
      '</span><input type="date" data-field-key="' +
      escapeHtml(key) +
      '" value="' +
      escapeHtml(val) +
      '" ' +
      (fieldReadOnly ? 'disabled readonly ' : '') +
      '/></label>'
    );
  }
  const val = fieldValue(values, key);
  const req = f.required ? '<span class="req">*</span>' : '';
  const ac = inputAutocomplete(f);
  const inpType = f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : 'text';
  return (
    '<label class="field"><span>' +
    escapeHtml(f.label || key) +
    req +
    '</span><input type="' +
    inpType +
    '" autocomplete="' +
    escapeHtml(ac) +
    '" data-field-key="' +
    escapeHtml(key) +
    '" data-required="' +
    (f.required ? '1' : '0') +
    '" value="' +
    escapeHtml(val) +
    '" ' +
    (fieldReadOnly ? 'disabled readonly data-readonly="1" ' : '') +
    '/></label>'
  );
}

function renderRepeater(f, values, readOnly) {
  const rows = normalizeRepeaterRows(fieldValue(values, f.key), f.min_rows, f.columns, readOnly);
  const ro = readOnly || f.readonly;
  let html =
    '<div class="repeater-wrap' +
    (ro ? ' readonly' : '') +
    '" data-repeater-key="' +
    escapeHtml(f.key) +
    '"><div class="repeater-head"><strong>' +
    escapeHtml(f.label || f.key) +
    '</strong>';
  if (!ro) {
    html +=
      '<button type="button" class="secondary add-row" data-add-repeater="' +
      escapeHtml(f.key) +
      '">新增一列</button>';
  }
  html += '</div><div class="repeater-table-wrap"><table class="repeater"><thead><tr>';
  (f.columns || []).forEach((c) => {
    html += '<th>' + escapeHtml(c.label || c.key) + '</th>';
  });
  if (!ro) html += '<th></th>';
  html += '</tr></thead><tbody>';
  rows.forEach((row, idx) => {
    html += '<tr data-row-index="' + idx + '">';
    (f.columns || []).forEach((c) => {
      html += '<td>';
      const cellVal =
        c.computed_from && (c.key === 'line_subtotal' || c.key === 'subtotal')
          ? String(Math.round(computeLineSubtotal(row) * 100) / 100 || '')
          : row[c.key] ?? '';
      if (c.type === 'readonly' || ro) {
        html +=
          '<span class="ro-cell" data-col="' +
          escapeHtml(c.key) +
          '">' +
          escapeHtml(cellVal) +
          '</span>';
      } else {
        html +=
          '<input type="text" class="cell-inp" data-col="' +
          escapeHtml(c.key) +
          '" value="' +
          escapeHtml(cellVal) +
          '" ' +
          (c.required ? 'data-col-required="1" ' : '') +
          '/>';
      }
      html += '</td>';
    });
    if (!ro) {
      html +=
        '<td><button type="button" class="link remove-row" data-remove-repeater="' +
        escapeHtml(f.key) +
        '">刪除</button></td>';
    }
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  if (f.summary) {
    const sum = rows.reduce((acc, row) => {
      const col = f.summary.sum_column || 'line_subtotal';
      return acc + parseNum(row[col] ?? computeLineSubtotal(row));
    }, 0);
    html +=
      '<div class="repeater-summary"><span>' +
      escapeHtml(f.summary.label || '合計') +
      '：</span><strong data-summary-key="' +
      escapeHtml(f.summary.key) +
      '">' +
      escapeHtml(String(Math.round(sum * 100) / 100)) +
      '</strong></div>';
  }
  html += '</div></div>';
  return html;
}

export function renderPartyBFixed(pb) {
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

function renderAcceptanceNotices(tpl) {
  const lines = tpl.acceptance_notices;
  if (!Array.isArray(lines) || !lines.length) return '';
  let html = '<div class="acceptance-notices avoid-break" data-testid="acceptance-notices">';
  lines.forEach((line) => {
    html += '<p class="notice-line">' + escapeHtml(line) + '</p>';
  });
  html += '</div>';
  return html;
}

function countFilledDefectRows(rows) {
  if (!Array.isArray(rows)) return 0;
  return rows.filter((row) => {
    if (!row || typeof row !== 'object') return false;
    return Object.values(row).some((v) => String(v || '').trim() !== '');
  }).length;
}

export function validateAcceptanceChecklistRules(tpl, answers, root) {
  if (!tpl || tpl.template_id !== 'acceptance-checklist') return true;
  let ok = true;
  const noDefect = !!fieldValue(answers, 'no_defect');
  const filled = countFilledDefectRows(answers.defect_lines);
  const wrap = root && root.querySelector('[data-repeater-key="defect_lines"]');
  const noDefectInp = root && root.querySelector('[data-field-key="no_defect"]');
  const noDefectLab = noDefectInp && noDefectInp.closest('label.check');
  if (noDefect && filled > 0) {
    ok = false;
    if (wrap) wrap.classList.add('invalid');
    if (noDefectLab) noDefectLab.classList.add('invalid');
  }
  if (!noDefect && filled < 1) {
    ok = false;
    if (wrap) wrap.classList.add('invalid');
    if (noDefectLab) noDefectLab.classList.add('invalid');
  }
  if (ok) {
    if (wrap) wrap.classList.remove('invalid');
    if (noDefectLab) noDefectLab.classList.remove('invalid');
  }
  return ok;
}

function captureFocusState(root) {
  const el = document.activeElement;
  if (!el || !root || !root.contains(el)) return null;
  const tr = el.closest && el.closest('tr[data-row-index]');
  return {
    key: el.getAttribute && el.getAttribute('data-field-key'),
    col: el.getAttribute && el.getAttribute('data-col'),
    rowIndex: tr ? tr.getAttribute('data-row-index') : null,
    start: typeof el.selectionStart === 'number' ? el.selectionStart : null,
    end: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
  };
}

function restoreFocusState(root, state) {
  if (!root || !state) return;
  let target = null;
  if (state.rowIndex != null && state.col) {
    target = root.querySelector(
      'tr[data-row-index="' + state.rowIndex + '"] .cell-inp[data-col="' + state.col + '"]'
    );
  }
  if (!target && state.key) {
    target = root.querySelector('[data-field-key="' + state.key + '"]');
  }
  if (!target || !target.focus) return;
  target.focus();
  if (state.start != null && state.end != null && typeof target.setSelectionRange === 'function') {
    try {
      target.setSelectionRange(state.start, state.end);
    } catch (_) {
      /* readonly */
    }
  }
}

function syncNoDefectRepeaterUi(root, checked) {
  if (!root) return;
  const wrap = root.querySelector('[data-repeater-key="defect_lines"]');
  if (wrap) wrap.classList.toggle('repeater-muted', !!checked);
}

export function renderFormTemplate(tpl, values, readOnly, hooks) {
  const root = hooks && hooks.root;
  if (!root || !tpl) return;
  currentDraftChangeHook = hooks && hooks.onDraftChange ? hooks.onDraftChange : null;
  values = defaultValuesForTemplate(tpl, values);
  const layout = tpl.form_layout || 'mandate';
  const parts = [];
  const pre = fillTemplate(tpl.preamble || '', values, true);
  parts.push('<pre class="preamble">' + pre + '</pre>');
  parts.push(renderAcceptanceNotices(tpl));

  if (isOrderedFieldsTemplate(tpl)) {
    let articleCursor = 0;
    (tpl.fields || []).forEach((raw) => {
      if (raw.type === 'signature') return;
      if (raw.type === 'line_items' && tpl.articles && tpl.articles[articleCursor]) {
        const art = tpl.articles[articleCursor++];
        parts.push('<section class="article avoid-break">');
        parts.push('<h3>' + escapeHtml(art.title || '第' + String(art.no)) + '</h3>');
        parts.push('<div class="body">' + fillTemplate(art.body || '', values, true) + '</div>');
        parts.push('</section>');
      }
      parts.push(renderFieldControl(raw, values, readOnly, tpl));
    });
  } else if (layout === 'simple') {
    const sections = ['header', 'lines', 'footer'];
    const sectionTitles = { header: '基本資料', lines: '明細', footer: '簽署資訊' };
    sections.forEach((sec) => {
      const fields = (tpl.fields || []).filter(
        (f) => f.section === sec && f.type !== 'signature'
      );
      if (!fields.length) return;
      parts.push('<section class="article section-' + sec + ' avoid-break">');
      parts.push('<h3>' + escapeHtml(sectionTitles[sec] || sec) + '</h3>');
      fields.forEach((f) => parts.push(renderFieldControl(f, values, readOnly, tpl)));
      parts.push('</section>');
    });
  } else {
    (tpl.articles || []).forEach((art) => {
      parts.push('<section class="article avoid-break">');
      parts.push(
        '<h3>第' +
          escapeHtml(String(art.no)) +
          '條　' +
          escapeHtml(art.title || '') +
          '</h3>'
      );
      parts.push('<div class="body">' + fillTemplate(art.body || '', values, true) + '</div>');
      const fields = (tpl.fields || []).filter(
        (f) => f.article === art.no && f.type !== 'signature'
      );
      fields.forEach((f) => parts.push(renderFieldControl(f, values, readOnly, tpl)));
      parts.push('</section>');
    });

    const partyFields = (tpl.fields || []).filter(
      (f) => f.party === 'a' && !f.article && !f.section && f.type !== 'signature'
    );
    parts.push('<div class="cols avoid-break"><div>');
    parts.push(
      '<h3 style="margin:0.5rem 0">' + escapeHtml(tpl.closing_block_title || '立委任書人') + '</h3>'
    );
    partyFields.forEach((f) => parts.push(renderFieldControl(f, values, readOnly, tpl)));
    parts.push('</div><div><h3 style="margin:0.5rem 0">乙方</h3>');
    parts.push(renderPartyBFixed(tpl.party_b_fixed));
    parts.push('</div></div>');
  }

  root.innerHTML = parts.join('\n');
  hooks.show('formRoot', true);

  if (!readOnly) {
    bindRepeaterInteractions(root, tpl);
    bindCityQuick(root);
  }
  syncNoDefectRepeaterUi(root, !!fieldValue(values, 'no_defect'));
  if (!readOnly) {
    const noDefectBox = root.querySelector('[data-field-key="no_defect"]');
    if (noDefectBox) {
      noDefectBox.addEventListener('change', () => {
        syncNoDefectRepeaterUi(root, noDefectBox.checked);
        const rep = root.querySelector('[data-repeater-key="defect_lines"]');
        if (rep) rep.classList.remove('invalid');
        const lab = noDefectBox.closest('label.check');
        if (lab) lab.classList.remove('invalid');
        if (hooks && typeof hooks.onDraftChange === 'function') hooks.onDraftChange();
      });
    }
    root.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const lab = inp.closest('label.field');
        if (lab) lab.classList.remove('invalid');
        const rep = inp.closest('.repeater-wrap');
        if (rep) rep.classList.remove('invalid');
        if (hooks && typeof hooks.onDraftChange === 'function') hooks.onDraftChange();
      });
    });
  }
}

function applyCityToAddress(root, cityKey, cityLabel) {
  if (!cityLabel || cityKey.endsWith('__city')) {
    const wrap = root.querySelector('[data-address-wrap="' + cityKey.replace(/__city$/, '') + '"]');
    if (!wrap) return;
    const addrKey = wrap.getAttribute('data-address-wrap');
    const addrInp = wrap.querySelector('[data-field-key="' + addrKey + '"]');
    if (!addrInp || addrInp.hasAttribute('data-readonly')) return;
    const cur = String(addrInp.value || '').trim();
    const cities = ['台南', '高雄', '嘉義', '屏東'];
    let rest = cur;
    for (const c of cities) {
      if (rest.startsWith(c)) {
        rest = rest.slice(c.length).trim();
        break;
      }
    }
    addrInp.value = cityLabel + (rest ? rest : '市');
    addrInp.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function bindCityQuick(root) {
  root.querySelectorAll('.city-quick').forEach((wrap) => {
    const key = wrap.getAttribute('data-city-key');
    const otherInp = wrap.querySelector('.city-other');
    const addressWrap =
      key && key.endsWith('__city')
        ? root.querySelector('[data-address-wrap="' + key.replace(/__city$/, '') + '"]')
        : null;
    wrap.querySelectorAll('.city-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = btn.getAttribute('data-city-val');
        wrap.querySelectorAll('.city-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (v === '其他') {
          otherInp.classList.remove('hidden');
          otherInp.focus();
        } else {
          otherInp.classList.add('hidden');
          otherInp.value = v;
          if (addressWrap) applyCityToAddress(root, key, v + '市');
        }
        otherInp.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    if (otherInp) {
      otherInp.addEventListener('input', () => {
        if (!otherInp.classList.contains('hidden')) {
          otherInp.setAttribute('data-field-key', key);
          if (addressWrap && otherInp.value.trim()) {
            applyCityToAddress(root, key, otherInp.value.trim());
          }
        }
      });
    }
  });
}

function repeaterFieldDefs(tpl) {
  return (tpl.fields || [])
    .map((f) => (f.type === 'line_items' ? expandFieldDef(f, tpl) : f))
    .filter((f) => f.type === 'repeater' && !f.readonly);
}

function syncSummaryToField(root, summaryKey, amount) {
  if (!summaryKey) return;
  const inp = root.querySelector('[data-field-key="' + summaryKey + '"]');
  if (inp && !inp.hasAttribute('data-readonly')) inp.value = String(amount);
}

function bindRepeaterInteractions(root, tpl) {
  const repeaterFields = repeaterFieldDefs(tpl);
  repeaterFields.forEach((f) => {
    const wrap = root.querySelector('[data-repeater-key="' + f.key + '"]');
    if (!wrap) return;
    const tbody = wrap.querySelector('tbody');
    const rerender = () => {
      const vals = collectAnswers(root, tpl);
      const parent = root;
      const saved = vals;
      renderFormTemplate(tpl, saved, false, { root: parent, show: () => {} });
      bindRepeaterInteractions(parent, tpl);
    };
    wrap.querySelectorAll('[data-add-repeater]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const focusState = captureFocusState(root);
        const vals = collectAnswers(root, tpl);
        const rows = normalizeRepeaterRows(vals[f.key], 0, f.columns, false);
        const blank = {};
        (f.columns || []).forEach((c) => {
          blank[c.key] = '';
        });
        rows.push(blank);
        vals[f.key] = rows;
        renderFormTemplate(tpl, vals, false, {
          root,
          show: () => {},
          onDraftChange: currentDraftChangeHook,
        });
        restoreFocusState(root, focusState);
      });
    });
    if (tbody) {
      tbody.addEventListener('input', (ev) => {
        const tr = ev.target.closest('tr');
        if (!tr || !wrap.contains(ev.target)) return;
        if (f.summary) {
          const rows = collectRepeaterFromDom(wrap, f);
          const sum = rows.reduce((acc, row) => {
            return acc + parseNum(row[f.summary.sum_column] ?? rowAmount(row));
          }, 0);
          const rounded = Math.round(sum * 100) / 100;
          const sumEl = wrap.querySelector('[data-summary-key]');
          if (sumEl) sumEl.textContent = String(rounded);
          syncSummaryToField(root, f.summary.key, rounded);
          tr.querySelectorAll('[data-col="line_subtotal"]').forEach((cell) => {
            const row = {};
            tr.querySelectorAll('.cell-inp').forEach((inp) => {
              row[inp.getAttribute('data-col')] = inp.value;
            });
            const sub = computeLineSubtotal(row);
            const ro = cell.closest('td');
            if (ro) {
              const span = ro.querySelector('.ro-cell[data-col="line_subtotal"]');
              if (span) span.textContent = String(sub || '');
            }
          });
        }
        const idx = parseInt(tr.getAttribute('data-row-index'), 10);
        if (f.columns && f.columns.some((c) => c.computed_from)) {
          const row = {};
          tr.querySelectorAll('.cell-inp').forEach((inp) => {
            row[inp.getAttribute('data-col')] = inp.value;
          });
          const subTd = tr.querySelector('[data-col="line_subtotal"]');
          const cellInp = subTd && subTd.parentElement && tr.cells;
          const subCell = tr.querySelector('td:nth-child(5) .cell-inp, td .ro-cell[data-col="line_subtotal"]');
          const subVal = computeLineSubtotal(row);
          tr.querySelectorAll('.cell-inp[data-col="line_subtotal"]').forEach((inp) => {
            inp.value = String(subVal || '');
          });
          tr.querySelectorAll('.ro-cell[data-col="line_subtotal"]').forEach((span) => {
            span.textContent = String(Math.round(subVal * 100) / 100 || '');
          });
        }
        void idx;
        void cellInp;
        void subCell;
      });
      tbody.addEventListener('click', (ev) => {
        const rm = ev.target.closest('[data-remove-repeater]');
        if (!rm) return;
        const tr = rm.closest('tr');
        const all = tbody.querySelectorAll('tr');
        if (all.length <= (f.min_rows || 1)) return;
        const focusState = captureFocusState(root);
        tr.remove();
        const vals = collectAnswers(root, tpl);
        vals[f.key] = collectRepeaterFromDom(wrap, f);
        renderFormTemplate(tpl, vals, false, {
          root,
          show: () => {},
          onDraftChange: currentDraftChangeHook,
        });
        restoreFocusState(root, focusState);
      });
    }
    void rerender;
  });
}

function collectRepeaterFromDom(wrap, fieldDef) {
  const rows = [];
  wrap.querySelectorAll('tbody tr').forEach((tr) => {
    const row = {};
    tr.querySelectorAll('.cell-inp').forEach((inp) => {
      row[inp.getAttribute('data-col')] = inp.value;
    });
    tr.querySelectorAll('.ro-cell').forEach((span) => {
      row[span.getAttribute('data-col')] = span.textContent;
    });
    if (fieldDef.columns && fieldDef.columns.some((c) => c.computed_from)) {
      const sub = Math.round(computeLineSubtotal(row) * 100) / 100 || '';
      row.subtotal = String(sub);
      row.line_subtotal = String(sub);
    }
    const hasContent = Object.values(row).some((v) => String(v || '').trim() !== '');
    if (hasContent) rows.push(row);
  });
  return rows;
}

export function collectAnswers(root, tpl) {
  const answers = {};
  if (!root) return answers;
  root.querySelectorAll('[data-field-key]').forEach((inp) => {
    const key = inp.getAttribute('data-field-key');
    if (!key) return;
    if (inp.type === 'checkbox') answers[key] = inp.checked;
  });
  root.querySelectorAll('[data-field-key]').forEach((inp) => {
    const key = inp.getAttribute('data-field-key');
    if (!key || inp.type === 'checkbox') return;
    if (inp.hasAttribute('data-readonly')) return;
    answers[key] = inp.value;
  });
  root.querySelectorAll('.city-other:not(.hidden)').forEach((inp) => {
    const key = inp.getAttribute('data-field-key');
    if (key) answers[key] = inp.value;
  });
  root.querySelectorAll('.city-quick').forEach((wrap) => {
    const key = wrap.getAttribute('data-city-key');
    const active = wrap.querySelector('.city-btn.active');
    if (!key || !active) return;
    const v = active.getAttribute('data-city-val');
    if (v && v !== '其他') answers[key] = v;
  });
  (tpl.fields || []).forEach((f) => {
    if (f.type === 'readonly' || f.readonly || f.prefill_locked) {
      const inp = root.querySelector('[data-field-key="' + f.key + '"]');
      if (inp && inp.value != null) answers[f.key] = inp.value;
    }
    const repDef = f.type === 'line_items' ? expandFieldDef(f, tpl) : f;
    if (repDef.type !== 'repeater') return;
    const wrap = root.querySelector('[data-repeater-key="' + repDef.key + '"]');
    if (!wrap) return;
    let rows = collectRepeaterFromDom(wrap, repDef);
    if (repDef.summary && repDef.summary.key) {
      const sum = rows.reduce((acc, row) => {
        return acc + parseNum(row[repDef.summary.sum_column] ?? rowAmount(row));
      }, 0);
      answers[repDef.summary.key] = String(Math.round(sum * 100) / 100);
    }
    answers[repDef.key] = rows;
  });
  return answers;
}

export function focusFirstInvalid(root) {
  if (!root) return;
  const target =
    root.querySelector('label.field.invalid input') ||
    root.querySelector('label.check.invalid input') ||
    root.querySelector('.repeater-wrap.invalid input') ||
    root.querySelector('.repeater-wrap.invalid') ||
    root.querySelector('label.field.invalid');
  if (target && target.scrollIntoView) {
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (target.focus) target.focus();
  }
}

export function validateTemplate(tpl, answers, root) {
  const fields = tpl.fields || [];
  let ok = true;
  fields.forEach((f) => {
    if (f.type === 'signature') return;
    const repDef = f.type === 'line_items' ? expandFieldDef(f, tpl) : f;
    if (repDef.type === 'repeater') {
      if (tpl.template_id === 'acceptance-checklist' && repDef.key === 'defect_lines') {
        if (fieldValue(answers, 'no_defect')) {
          const wrapSkip = root && root.querySelector('[data-repeater-key="' + repDef.key + '"]');
          if (wrapSkip) wrapSkip.classList.remove('invalid');
          return;
        }
      }
      const rows = Array.isArray(answers[repDef.key]) ? answers[repDef.key] : [];
      let repOk = true;
      if (f.required && !rows.length) repOk = false;
      rows.forEach((row) => {
        (repDef.columns || []).forEach((c) => {
          if (c.required && !String(row[c.key] || '').trim()) repOk = false;
        });
      });
      const wrap = root && root.querySelector('[data-repeater-key="' + repDef.key + '"]');
      if (wrap) wrap.classList.toggle('invalid', !repOk);
      if (!repOk) ok = false;
      return;
    }
    const inp = root && root.querySelector('[data-field-key="' + f.key + '"]');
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
    if (!any) ok = false;
  }
  if (!validateAcceptanceChecklistRules(tpl, answers, root)) ok = false;
  if (!ok) focusFirstInvalid(root);
  return ok;
}

export function mergeQuoteLockedAnswers(tpl, answers, lockedSnapshot) {
  if (!lockedSnapshot) return answers;
  const out = Object.assign({}, answers);
  Object.keys(lockedSnapshot).forEach((k) => {
    out[k] = lockedSnapshot[k];
  });
  return out;
}

export function lockedPrefillSnapshot(tpl, prefilled) {
  const snap = {};
  (tpl.fields || []).forEach((f) => {
    if (!f.prefill_locked) return;
    if (prefilled[f.key] !== undefined) snap[f.key] = prefilled[f.key];
  });
  if (tpl.line_item_fields && tpl.line_item_fields.key) {
    const lk = tpl.line_item_fields.key;
    const lineField = (tpl.fields || []).find((x) => x.key === lk && x.prefill_locked);
    if (lineField && prefilled[lk] !== undefined) snap[lk] = prefilled[lk];
  }
  return snap;
}

export function buildPrintHtml(tpl, answers, sigUrl, signedAt) {
  const values = Object.assign({}, answers || {});
  let html = '<h1>' + escapeHtml(tpl.title || '') + '</h1>';
  const layout = tpl.form_layout || 'mandate';
  html += '<pre style="white-space:pre-wrap;font-family:inherit">';
  html += fillTemplate(tpl.preamble || '', values, true);
  html += '</pre>';
  if (Array.isArray(tpl.acceptance_notices)) {
    html += '<div class="avoid-break acceptance-notices">';
    tpl.acceptance_notices.forEach((line) => {
      html += '<p style="margin:0.35rem 0">' + escapeHtml(line) + '</p>';
    });
    html += '</div>';
  }
  if (fieldValue(values, 'no_defect')) {
    html += '<p class="avoid-break"><strong>本次會驗無缺失</strong>：■</p>';
  }
  if (layout === 'simple') {
    const closingTitle = tpl.closing_block_title || '簽署確認';
  const sigField = (tpl.fields || []).find((x) => x.type === 'signature');
  const sigLabel = tpl.sign_section_title || (sigField && sigField.label) || '簽名';

    (tpl.fields || [])
      .filter((f) => f.type !== 'signature')
      .forEach((raw) => {
        const f = raw.type === 'line_items' ? expandFieldDef(raw, tpl) : raw;
        if (f.type === 'repeater') {
          html +=
            '<h3 class="avoid-break">' +
            escapeHtml(f.label || '') +
            '</h3><table border="1" cellpadding="4" style="border-collapse:collapse;width:100%">';
          html += '<tr>';
          (f.columns || []).forEach((c) => {
            html += '<th>' + escapeHtml(c.label) + '</th>';
          });
          html += '</tr>';
          (values[f.key] || []).forEach((row) => {
            html += '<tr class="avoid-break">';
            (f.columns || []).forEach((c) => {
              html += '<td>' + escapeHtml(row[c.key] || '') + '</td>';
            });
            html += '</tr>';
          });
          html += '</table>';
          if (f.summary && values[f.summary.key] != null && String(values[f.summary.key]) !== '') {
            html +=
              '<p><strong>' +
              escapeHtml(f.summary.label) +
              '：</strong>' +
              escapeHtml(values[f.summary.key]) +
              '</p>';
          }
        } else {
          html +=
            '<p><strong>' +
            escapeHtml(f.label) +
            '：</strong>' +
            escapeHtml(values[f.key] || '') +
            '</p>';
        }
      });
    html +=
      '<p>民國' +
      escapeHtml(values.roc_year || '') +
      '年' +
      escapeHtml(values.roc_month || '') +
      '月' +
      escapeHtml(values.roc_day || '') +
      '日</p>';
    html += '<div class="avoid-break sig-print"><strong>' + escapeHtml(closingTitle) + '</strong>';
    if (sigUrl && String(sigUrl).indexOf('data:image/') === 0) {
      html +=
        '<br/><span style="font-size:10pt;color:#555">' +
        escapeHtml(sigLabel) +
        '</span><br/><img class="sig-img" src="' +
        sigUrl +
        '" alt="簽名"/>';
    }
    if (signedAt) {
      html +=
        '<p style="font-size:10pt;color:#555;margin:8px 0 0">簽署時間（台北）：' +
        escapeHtml(signedAt) +
        '</p>';
    }
    html += '</div>';
  } else {
    (tpl.articles || []).forEach((art) => {
      html +=
        '<h3 class="avoid-break">第' +
        escapeHtml(String(art.no)) +
        '條　' +
        escapeHtml(art.title || '') +
        '</h3>';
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
    html += '<div style="display:flex;gap:24px;margin-top:16px" class="avoid-break">';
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
  }
  if (signedAt && layout !== 'simple') {
    html +=
      '<p style="font-size:10pt;color:#555">簽署時間（台北）：' + escapeHtml(signedAt) + '</p>';
  }
  return html;
}

export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'idem-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}