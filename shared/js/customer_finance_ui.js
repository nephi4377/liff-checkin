/**
 * B5 追加減／收款 — 按鈕防連點與處理中狀態
 */
var CustomerFinanceUi = (function () {
  var busyMap = new WeakMap();

  function applyBtnBusy(btn, busyLabel, lockRoot) {
    if (!btn) return;
    if (!busyMap.has(btn)) {
      busyMap.set(btn, { text: btn.textContent, disabled: btn.disabled });
    }
    btn.disabled = true;
    btn.textContent = busyLabel;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('is-busy');
    if (lockRoot) {
      lockRoot.querySelectorAll('button').forEach(function (b) {
        if (b !== btn) b.disabled = true;
      });
    }
  }

  function clearBtnBusy(btn, lockRoot) {
    if (btn) {
      var prev = busyMap.get(btn);
      if (prev) {
        btn.textContent = prev.text;
        btn.disabled = prev.disabled;
        busyMap.delete(btn);
      } else {
        btn.disabled = false;
      }
      btn.removeAttribute('aria-busy');
      btn.classList.remove('is-busy');
    }
    if (lockRoot) {
      lockRoot.querySelectorAll('button').forEach(function (b) {
        if (b !== btn) b.disabled = false;
      });
    }
  }

  /** 處理中途改「結束後要還原的按鈕文字」（例：出題成功後改成「送出答案」） */
  function setBusyRestoreText(btn, text) {
    if (!btn) return;
    var prev = busyMap.get(btn);
    if (prev) {
      prev.text = String(text || prev.text || '');
      return;
    }
    btn.textContent = String(text || btn.textContent || '');
  }

  function deferAfterPaint(fn) {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        requestAnimationFrame(fn);
      });
    } else {
      setTimeout(fn, 0);
    }
  }

  function humanCustomerFail(errOrMsg, fallback) {
    var failMsg = '';
    if (typeof errOrMsg === 'string') failMsg = errOrMsg;
    else if (errOrMsg && errOrMsg.message) failMsg = String(errOrMsg.message);
    var fallbackText = fallback || '暫時連不上，請再試一次';
    failMsg = failMsg || fallbackText;
    if (/Failed to fetch|NetworkError|Load failed|Network request failed/i.test(failMsg)) {
      return fallbackText;
    }
    if (/abort|逾時|timeout/i.test(failMsg)) {
      return '連線逾時，請再試一次。若已答對，可關掉本頁重開綁定頁確認是否已綁上。';
    }
    return failMsg;
  }

  function runBtnAsync(btn, fn, opts) {
    opts = opts || {};
    if (btn && (btn.disabled || btn.getAttribute('aria-busy') === 'true')) {
      return Promise.resolve();
    }
    var busyLabel = opts.busyLabel || '處理中…';
    var lockRoot = opts.lockRoot || null;
    applyBtnBusy(btn, busyLabel, lockRoot);
    return new Promise(function (resolve, reject) {
      deferAfterPaint(function () {
        Promise.resolve()
          .then(fn)
          .then(resolve, reject)
          .finally(function () {
            clearBtnBusy(btn, lockRoot);
          });
      });
    });
  }

  return {
    runBtnAsync: runBtnAsync,
    applyBtnBusy: applyBtnBusy,
    setBusyRestoreText: setBusyRestoreText,
    humanCustomerFail: humanCustomerFail
  };
})();
