/**
 * 會計功能開關（與 Backend config_.js 對齊；預設關，核准後才開）
 * 勿改成 Script Properties。
 */
var AccountingFeatures = (function () {
  var PAYMENT_SCHEDULED_NOTIFY_ENABLED = false;
  var PAYMENT_REMIT_FEE_UX_ENABLED = false;
  var PAYMENT_NOTIFY_QUICK_HOURS = [
    { label: '09:00', hour: 9, minute: 0 },
    { label: '13:00', hour: 13, minute: 0 },
    { label: '15:30', hour: 15, minute: 30 }
  ];

  function isPaymentScheduledNotifyEnabled() {
    return PAYMENT_SCHEDULED_NOTIFY_ENABLED === true;
  }

  function isPaymentRemitFeeUxEnabled() {
    return PAYMENT_REMIT_FEE_UX_ENABLED === true;
  }

  function getPaymentNotifyQuickHours() {
    return PAYMENT_NOTIFY_QUICK_HOURS.slice();
  }

  /** 組 yyyy-MM-ddTHH:mm:ss（本地顯示用字串，後端當台北時間） */
  function buildNotifyAt(dateIso, hour, minute) {
    var d = String(dateIso || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    var h = parseInt(hour, 10);
    var m = parseInt(minute, 10);
    if (isNaN(h) || isNaN(m)) return '';
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return d + 'T' + pad(h) + ':' + pad(m) + ':00';
  }

  function todayIsoTaipeiApprox() {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    } catch (e) {
      var x = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
    }
  }

  /**
   * 在確認框前收集付款日／通知時間（開關關 → 回空物件）
   * @returns {{ remit_date?: string, notify_at?: string }|null} null＝使用者取消
   */
  function promptRemitSchedule(opts) {
    opts = opts || {};
    if (!isPaymentScheduledNotifyEnabled()) return {};
    var today = todayIsoTaipeiApprox();
    var remit = window.prompt(
      (opts.titlePrefix || '') + '付款日（入帳日，可改）\n格式 yyyy-MM-dd',
      today
    );
    if (remit === null) return null;
    remit = String(remit || '').trim() || today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(remit)) {
      window.alert('付款日格式不對');
      return null;
    }
    var quick = getPaymentNotifyQuickHours()
      .map(function (q, i) { return (i + 1) + ') ' + q.label; })
      .join('\n');
    var choice = window.prompt(
      '通知時間快捷（可與付款日不同天）\n' +
        quick +
        '\n4) 自訂\n0) 不排程（不自動通知）\n\n請輸入 0～4',
      '1'
    );
    if (choice === null) return null;
    choice = String(choice || '').trim();
    if (choice === '0' || choice === '') {
      return { remit_date: remit };
    }
    var notifyDate = remit;
    var hour = 9;
    var minute = 0;
    if (choice === '1' || choice === '2' || choice === '3') {
      var qh = getPaymentNotifyQuickHours()[parseInt(choice, 10) - 1];
      hour = qh.hour;
      minute = qh.minute;
      var nd = window.prompt('通知日期（可與付款日不同）yyyy-MM-dd', remit);
      if (nd === null) return null;
      notifyDate = String(nd || '').trim() || remit;
    } else {
      var custom = window.prompt(
        '自訂通知時間\n格式 yyyy-MM-dd HH:mm（例 ' + remit + ' 15:30）',
        remit + ' 15:30'
      );
      if (custom === null) return null;
      var m = String(custom || '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
      if (!m) {
        window.alert('通知時間格式不對');
        return null;
      }
      notifyDate = m[1];
      hour = parseInt(m[2], 10);
      minute = parseInt(m[3], 10);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(notifyDate)) {
      window.alert('通知日期格式不對');
      return null;
    }
    return {
      remit_date: remit,
      notify_at: buildNotifyAt(notifyDate, hour, minute)
    };
  }

  return {
    isPaymentScheduledNotifyEnabled: isPaymentScheduledNotifyEnabled,
    isPaymentRemitFeeUxEnabled: isPaymentRemitFeeUxEnabled,
    getPaymentNotifyQuickHours: getPaymentNotifyQuickHours,
    buildNotifyAt: buildNotifyAt,
    todayIsoTaipeiApprox: todayIsoTaipeiApprox,
    promptRemitSchedule: promptRemitSchedule,
    /** 測試用：勿在正式頁呼叫 */
    _setScheduledNotifyEnabledForTest: function (v) {
      PAYMENT_SCHEDULED_NOTIFY_ENABLED = !!v;
    },
    _setRemitFeeUxEnabledForTest: function (v) {
      PAYMENT_REMIT_FEE_UX_ENABLED = !!v;
    }
  };
})();
