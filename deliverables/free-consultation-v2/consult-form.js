(function () {
  'use strict';

  var QUIZ_KEYS = [
    'v', 'from', 'house', 'style', 'age', 'old', 'issues', 'storage', 'spaces', 'cases', 'rid',
  ];
  var UTM_PREFIX = 'utm_';
  var STORAGE_KEY = 'tanxin_quiz_prefill_v1';
  var STORAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  var cfg = window.TANXIN_CONSULT_CONFIG || {};
  var catalog = window.TANXIN_CONSULT_CATALOG || {};
  var apiUrl = (cfg.apiBaseUrl || '').replace(/\/$/, '') + '/consult';
  var turnstileSiteKey = cfg.turnstileSiteKey || '';
  var agentTestAuto = !!cfg.agentTestAuto;
  var lineUrl = cfg.lineUrl || 'https://lin.ee/2HMnY5u';

  var formStartedAt = Date.now();
  var submissionId = crypto.randomUUID();
  var contactType = 'phone';
  var quizData = {};
  var utmData = {};
  var submitting = false;

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function setText(el, text) {
    if (!el) return;
    el.textContent = text == null ? '' : String(text);
  }

  function readQueryParams() {
    var params = new URLSearchParams(window.location.search);
    var fromUrl = { quiz: {}, utm: {} };
    params.forEach(function (val, key) {
      if (QUIZ_KEYS.indexOf(key) !== -1) {
        fromUrl.quiz[key] = val.slice(0, 500);
      } else if (key.indexOf(UTM_PREFIX) === 0) {
        fromUrl.utm[key] = val.slice(0, 200);
      }
    });
    return fromUrl;
  }

  function loadStoredQuiz() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.saved_at) return null;
      if (Date.now() - parsed.saved_at > STORAGE_TTL_MS) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function saveQuizData(quiz, utm) {
    var payload = { quiz: quiz, utm: utm, saved_at: Date.now() };
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      /* ignore */
    }
  }

  function hasQuizContent(quiz) {
    return Object.keys(quiz || {}).length > 0;
  }

  function styleStorageListLabel(key, raw) {
    var map =
      key === 'style' ? catalog.QUIZ_STYLE_LABELS : key === 'storage' ? catalog.QUIZ_STORAGE_LABELS : null;
    if (!map || !raw) return raw || '';
    var parts = String(raw)
      .split(',')
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    if (!parts.length) return '';
    return parts
      .map(function (code) {
        return map[code] || code;
      })
      .join('、');
  }

  function quizLabel(key, raw) {
    if (!raw) return '';
    if (key === 'style' || key === 'storage') return styleStorageListLabel(key, raw);
    if (key === 'house' && catalog.QUIZ_HOUSE_LABELS) return catalog.QUIZ_HOUSE_LABELS[raw] || raw;
    if (key === 'spaces' && catalog.QUIZ_SPACE_LABELS) return catalog.QUIZ_SPACE_LABELS[raw] || raw;
    return raw;
  }

  function formatQuizSummary(quiz) {
    var lines = [];
    var labels = {
      v: '測驗版本',
      from: '來源',
      house: '屋型',
      style: '風格',
      age: '屋齡',
      old: '老屋',
      issues: '困擾',
      storage: '收納',
      spaces: '空間',
      cases: '案例',
      rid: '紀錄 ID',
    };
    Object.keys(quiz).forEach(function (k) {
      var label = labels[k] || k;
      lines.push(label + '：' + quizLabel(k, quiz[k]));
    });
    return lines.join('\n');
  }

  function setSelectValue(sel, value) {
    if (!sel || !value) return;
    sel.value = value;
    if (sel.value !== value) {
      for (var i = 0; i < sel.options.length; i++) {
        if (sel.options[i].value === value) {
          sel.selectedIndex = i;
          break;
        }
      }
    }
  }

  function applyQuizToOptionalFields(quiz, touched) {
    if (!quiz || touched) return;
    var houseKey = (quiz.house || '').toLowerCase();
    if (houseKey && catalog.QUIZ_HOUSE_TO_TYPE) {
      var typeVal = catalog.QUIZ_HOUSE_TO_TYPE[houseKey];
      if (typeVal) setSelectValue($('#field-house-type'), typeVal);
    }
    if (houseKey && catalog.QUIZ_HOUSE_TO_AGE) {
      var ageFromHouse = catalog.QUIZ_HOUSE_TO_AGE[houseKey];
      if (ageFromHouse) setSelectValue($('#field-house-age'), ageFromHouse);
    }
    if (quiz.age) setSelectValue($('#field-house-age'), quiz.age);
    if (quiz.style) {
      var styleEl = $('#field-style');
      if (styleEl && !styleEl.value) styleEl.value = quizLabel('style', quiz.style);
    }
    if (quiz.storage) {
      var storageEl = $('#field-storage');
      if (storageEl && !storageEl.value) storageEl.value = quizLabel('storage', quiz.storage);
    }
    if (quiz.issues) {
      var notes = $('#field-usage-notes');
      if (notes && !notes.value) notes.value = quiz.issues;
    }
    if (quiz.spaces) {
      var codes = String(quiz.spaces).split(/[,|/]+/);
      codes.forEach(function (code) {
        var c = code.trim();
        if (!c) return;
        var input = document.querySelector('input[name="spaces"][value="' + c + '"]');
        if (input) input.checked = true;
      });
    }
  }

  function trackEvent(name, params) {
    if (typeof window.gtag === 'function') {
      window.gtag('event', name, params || {});
    }
  }

  function showMessage(box, type, text) {
    if (!box) return;
    box.className = 'tx-msg ' + type;
    setText(box, text);
    box.hidden = !text;
  }

  function isSubmitSuccess(status, body) {
    return (
      body &&
      body.ok &&
      body.consultation_id &&
      (status === 201 || status === 200)
    );
  }

  function showSuccessReceipt(consultationId) {
    var receipt = $('#tx-success-receipt');
    var form = $('#tx-consult-form');
    var idEl = $('#tx-success-id');
    var msg = $('#tx-form-message');
    if (msg) msg.hidden = true;
    if (idEl) setText(idEl, '諮詢編號：' + consultationId);
    if (form) form.hidden = true;
    if (receipt) {
      receipt.hidden = false;
      try {
        receipt.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        receipt.scrollIntoView(true);
      }
    }
  }

  function getTurnstileToken() {
    var input = $('[name="cf-turnstile-response"]');
    return input && input.value ? input.value : '';
  }

  function collectPayload() {
    var name = ($('#field-name') && $('#field-name').value.trim()) || '';
    var contactValue = ($('#field-contact') && $('#field-contact').value.trim()) || '';
    var preferred = [];
    document.querySelectorAll('input[name="preferred_times"]:checked').forEach(function (el) {
      preferred.push(el.value);
    });
    var spaces = [];
    document.querySelectorAll('input[name="spaces"]:checked').forEach(function (el) {
      spaces.push(el.value);
    });

    return {
      submission_id: submissionId,
      turnstile_token: getTurnstileToken(),
      form_started_at: formStartedAt,
      website: ($('#field-website') && $('#field-website').value) || '',
      name: name,
      contact_type: contactType,
      contact_value: contactValue,
      privacy_agreed: $('#field-privacy') ? $('#field-privacy').checked : false,
      consult_mode: ($('#field-consult-mode') && $('#field-consult-mode').value) || undefined,
      preferred_times: preferred.length ? preferred : undefined,
      region: ($('#field-region') && $('#field-region').value) || undefined,
      region_note: ($('#field-region-note') && $('#field-region-note').value.trim()) || undefined,
      house_type: ($('#field-house-type') && $('#field-house-type').value) || undefined,
      house_type_other: ($('#field-house-type-other') && $('#field-house-type-other').value.trim()) || undefined,
      house_age: ($('#field-house-age') && $('#field-house-age').value) || undefined,
      ping_shu: ($('#field-ping') && $('#field-ping').value.trim()) || undefined,
      budget_tier: ($('#field-budget') && $('#field-budget').value) || undefined,
      budget_note: ($('#field-budget-note') && $('#field-budget-note').value.trim()) || undefined,
      start_when: ($('#field-start') && $('#field-start').value) || undefined,
      spaces: spaces.length ? spaces : undefined,
      style: ($('#field-style') && $('#field-style').value) || undefined,
      storage_needs: ($('#field-storage') && $('#field-storage').value.trim()) || undefined,
      usage_notes: ($('#field-usage-notes') && $('#field-usage-notes').value.trim()) || undefined,
      floor_plan_note: ($('#field-floor-plan') && $('#field-floor-plan').value.trim()) || undefined,
      quiz: hasQuizContent(quizData) ? quizData : undefined,
      utm: Object.keys(utmData).length ? utmData : undefined,
    };
  }

  function validateClient(payload) {
    if (!payload.name || payload.name.length > 20) return '請填寫稱呼（1–20 字）';
    if (!payload.contact_value) return '請填寫聯絡方式';
    if (!payload.privacy_agreed) return '請勾選個資同意';
    if (
      !agentTestAuto &&
      !payload.turnstile_token &&
      turnstileSiteKey &&
      turnstileSiteKey !== 'REPLACE_WITH_TURNSTILE_SITE_KEY'
    ) {
      return '請完成驗證後再送出';
    }
    return '';
  }

  function bindContactToggle() {
    var phoneBtn = $('#btn-contact-phone');
    var lineBtn = $('#btn-contact-line');
    var contactInput = $('#field-contact');
    var contactLabel = $('#label-contact');

    function setType(type) {
      contactType = type;
      if (phoneBtn) phoneBtn.setAttribute('aria-pressed', type === 'phone' ? 'true' : 'false');
      if (lineBtn) lineBtn.setAttribute('aria-pressed', type === 'line' ? 'true' : 'false');
      if (contactInput) {
        contactInput.type = type === 'phone' ? 'tel' : 'text';
        contactInput.placeholder = type === 'phone' ? '例：0912 345 678' : 'LINE 顯示名稱或 ID';
        contactInput.autocomplete = type === 'phone' ? 'tel' : 'off';
      }
      if (contactLabel) {
        setText(contactLabel, type === 'phone' ? '手機號碼' : 'LINE 名稱或 ID');
      }
    }

    if (phoneBtn) phoneBtn.addEventListener('click', function () { setType('phone'); });
    if (lineBtn) lineBtn.addEventListener('click', function () { setType('line'); });
    setType('phone');
  }

  function initQuizPrefill() {
    var urlData = readQueryParams();
    var stored = loadStoredQuiz();
    var fromUrl = hasQuizContent(urlData.quiz);

    if (fromUrl) {
      quizData = urlData.quiz;
      utmData = urlData.utm;
      saveQuizData(quizData, utmData);
    } else if (stored) {
      var useStored = true;
      if (hasQuizContent(stored.quiz)) {
        useStored = window.confirm('偵測到先前的測驗結果，是否要帶入表單？');
      }
      if (useStored) {
        quizData = stored.quiz || {};
        utmData = stored.utm || {};
      }
    }

    var summaryEl = $('#quiz-summary');
    if (summaryEl) {
      if (hasQuizContent(quizData)) {
        setText(summaryEl, formatQuizSummary(quizData));
        summaryEl.hidden = false;
      } else {
        summaryEl.hidden = true;
      }
    }

    var touched = { value: false };
    document.querySelectorAll('.tx-details-inner input, .tx-details-inner select, .tx-details-inner textarea').forEach(function (el) {
      el.addEventListener('input', function () { touched.value = true; });
    });
    applyQuizToOptionalFields(quizData, touched.value);
  }

  function renderTurnstile() {
    var box = $('#turnstile-container');
    if (agentTestAuto || !turnstileSiteKey || turnstileSiteKey === 'REPLACE_WITH_TURNSTILE_SITE_KEY') {
      if (box) box.hidden = true;
      return;
    }
    if (box) box.hidden = false;
    var tryRender = function () {
      if (window.turnstile && $('#turnstile-widget')) {
        window.turnstile.render('#turnstile-widget', { sitekey: turnstileSiteKey });
      }
    };
    if (window.turnstile) tryRender();
    else window.addEventListener('load', tryRender);
  }

  function bindSubmit() {
    var form = $('#tx-consult-form');
    var msg = $('#tx-form-message');
  var submitBtn = $('#btn-submit');
    if (!form) return;

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (submitting) return;
      showMessage(msg, '', '');
      var payload = collectPayload();
      var err = validateClient(payload);
      if (err) {
        showMessage(msg, 'err', err);
        return;
      }
      if (!apiUrl || apiUrl.indexOf('REPLACE') !== -1) {
        showMessage(msg, 'err', '送出未成功，請稍後再試或使用官方 LINE 聯繫我們');
        return;
      }

      submitting = true;
      submitBtn.disabled = true;
      var headers = { 'Content-Type': 'application/json' };
      if (agentTestAuto) headers['X-Agent-Test'] = '1';

      fetch(apiUrl, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(payload),
      })
        .then(function (res) {
          return res.json().then(function (body) { return { status: res.status, body: body }; });
        })
        .then(function (result) {
          if (isSubmitSuccess(result.status, result.body)) {
            trackEvent('design_consultation_submit', {
              consultation_id: result.body.consultation_id,
            });
            showSuccessReceipt(result.body.consultation_id);
            form.reset();
            submissionId = crypto.randomUUID();
            formStartedAt = Date.now();
          } else {
            var friendly =
              (result.body && result.body.message) ||
              '送出未成功，請稍後再試或使用官方 LINE 聯繫我們';
            showMessage(msg, 'err', friendly);
            submitting = false;
            submitBtn.disabled = false;
          }
        })
        .catch(function () {
          showMessage(msg, 'err', '網路連線異常，請稍後再試。');
          submitting = false;
          submitBtn.disabled = false;
        });
    });

    function wireLineLink(el) {
      if (!el) return;
      el.href = lineUrl;
      el.addEventListener('click', function () {
        trackEvent('design_consultation_line', {});
      });
    }
    wireLineLink($('#link-line-official'));
    wireLineLink($('#link-line-success'));
  }

  document.addEventListener('DOMContentLoaded', function () {
    bindContactToggle();
    initQuizPrefill();
    renderTurnstile();
    bindSubmit();
  });
})();