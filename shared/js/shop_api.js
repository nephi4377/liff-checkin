/**
 * 官網商店訂單 API 契約（Slice 1 骨架）
 * 規則：訂單編號必有；LINE 下單／需付款／LINE 付款；
 * 付完不自動改狀態；員工 Hub「標記已付款」；未付超過 7 天只提醒，仍可處理。
 */
(function (global) {
  'use strict';

  var UNPAID_EXPIRE_DAYS = 7;

  var MOCK_ORDERS = [
    {
      order_number: 'TXS-10001',
      woo_id: 10001,
      status: 'awaiting_quote',
      status_label: '待報價（未成立）',
      woo_status: 'pending',
      stage: 'awaiting_quote',
      established: false,
      quoted: false,
      product_total: 3500,
      shipping_fee: null,
      payable_total: null,
      total: 3500,
      currency: 'TWD',
      created_at: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
      line_user_id: 'U_MOCK_CUSTOMER',
      items_summary: 'K&B 旋轉鏡架組（摩卡色）×1',
      items: [{
        name: 'K&B 旋轉鏡架組（摩卡色）',
        quantity: 1,
        price: 3500,
        total: 3500,
        sku: 'KB-MIRROR-MOCHA',
        image_url: 'https://tanxin.space/wp-content/uploads/2026/10/kb-d3030-300x300.jpg'
      }],
      customer_name: '王小明',
      customer_phone: '0912-345-678',
      customer_email: 'ming@example.com',
      billing_address: '王小明、台南市東區長榮路一段 100 號',
      shipping_name: '王小明',
      shipping_phone: '0912-345-678',
      shipping_company: '',
      shipping_address: '王小明、台南市東區長榮路一段 100 號 3 樓、701',
      shipping_address_1: '長榮路一段 100 號 3 樓',
      shipping_address_2: '',
      shipping_city: '東區',
      shipping_state: '台南市',
      shipping_postcode: '701',
      shipping_country: 'TW',
      customer_note: '假日可收件',
      paid_at: null,
      marked_paid_by: null
    },
    {
      order_number: 'TXS-10003',
      woo_id: 10003,
      status: 'awaiting_transfer',
      status_label: '待匯款（未成立）',
      woo_status: 'on-hold',
      stage: 'awaiting_transfer',
      established: false,
      quoted: true,
      product_total: 5200,
      shipping_fee: 300,
      payable_total: 5500,
      total: 5500,
      currency: 'TWD',
      created_at: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
      line_user_id: 'U_MOCK_CUSTOMER',
      items_summary: '展示櫃層板組 ×1',
      items: [{
        name: '展示櫃層板組',
        quantity: 1,
        price: 5200,
        total: 5200,
        sku: 'SHELF-01',
        image_url: 'https://tanxin.space/wp-content/uploads/2026/10/hy-set-467-300x300.jpg'
      }],
      customer_name: '林雅婷',
      customer_phone: '0988-111-222',
      customer_email: 'ya@example.com',
      billing_address: '林雅婷、高雄市左營區博愛二路 50 號',
      shipping_name: '林雅婷',
      shipping_phone: '0988-111-222',
      shipping_company: '添心工作室',
      shipping_address: '林雅婷、添心工作室、高雄市左營區博愛二路 50 號、813',
      shipping_address_1: '博愛二路 50 號',
      shipping_address_2: '',
      shipping_city: '左營區',
      shipping_state: '高雄市',
      shipping_postcode: '813',
      shipping_country: 'TW',
      customer_note: '',
      paid_at: null,
      marked_paid_by: null
    },
    {
      order_number: 'TXS-10002',
      woo_id: 10002,
      status: 'paid',
      status_label: '已成立（已付款）',
      woo_status: 'processing',
      stage: 'established',
      established: true,
      quoted: true,
      product_total: 12000,
      shipping_fee: 800,
      payable_total: 12800,
      total: 12800,
      currency: 'TWD',
      created_at: new Date(Date.now() - 2 * 86400 * 1000).toISOString(),
      line_user_id: 'U_MOCK_CUSTOMER',
      items_summary: '示範家具 ×1',
      items: [{
        name: '示範家具',
        quantity: 1,
        price: 12000,
        total: 12000,
        sku: 'DEMO-FURN',
        image_url: 'https://tanxin.space/wp-content/uploads/2026/10/kb-d3030-300x300.jpg'
      }],
      customer_name: '陳大文',
      customer_phone: '0922-000-111',
      customer_email: 'chen@example.com',
      billing_address: '陳大文、台北市大安區復興南路一段 1 號',
      shipping_name: '陳大文',
      shipping_phone: '0922-000-111',
      shipping_company: '',
      shipping_address: '陳大文、台北市大安區復興南路一段 1 號、106',
      shipping_address_1: '復興南路一段 1 號',
      shipping_address_2: '',
      shipping_city: '大安區',
      shipping_state: '台北市',
      shipping_postcode: '106',
      shipping_country: 'TW',
      customer_note: '請先電話聯絡',
      paid_at: new Date(Date.now() - 1 * 86400 * 1000).toISOString(),
      marked_paid_by: 'staff_mock'
    },
    {
      order_number: '37475',
      woo_id: 37475,
      status: 'awaiting_transfer',
      status_label: '待匯款（未成立）',
      woo_status: 'processing',
      stage: 'awaiting_transfer',
      established: false,
      expired: true,
      quoted: true,
      product_total: 1800,
      shipping_fee: 300,
      payable_total: 2100,
      total: 2100,
      currency: 'TWD',
      created_at: new Date(Date.now() - 10 * 86400 * 1000).toISOString(),
      line_user_id: '',
      items_summary: '官網處理中未收款示範 ×1',
      items: [{
        name: '官網處理中未收款示範',
        quantity: 1,
        price: 1800,
        total: 1800,
        sku: 'WAIT-01',
        image_url: ''
      }],
      customer_name: '未成立客人',
      customer_phone: '',
      customer_email: '',
      billing_address: '',
      shipping_name: '未成立客人',
      shipping_phone: '',
      shipping_company: '',
      shipping_address: '',
      shipping_address_1: '',
      shipping_address_2: '',
      shipping_city: '',
      shipping_state: '',
      shipping_postcode: '',
      shipping_country: 'TW',
      customer_note: '',
      paid_at: null,
      marked_paid_by: null
    },
    {
      order_number: 'TXS-10009',
      woo_id: 10009,
      status: 'awaiting_transfer',
      status_label: '待匯款（未成立）',
      woo_status: 'on-hold',
      stage: 'awaiting_transfer',
      established: false,
      expired: true,
      quoted: true,
      product_total: 900,
      shipping_fee: 300,
      payable_total: 1200,
      total: 1200,
      currency: 'TWD',
      created_at: new Date(Date.now() - 9 * 86400 * 1000).toISOString(),
      line_user_id: '',
      items_summary: '過期未付示範 ×1',
      items: [{
        name: '過期未付示範',
        quantity: 1,
        price: 900,
        total: 900,
        sku: 'OLD-01',
        image_url: ''
      }],
      customer_name: '過期客人',
      customer_phone: '',
      customer_email: '',
      billing_address: '',
      shipping_name: '',
      shipping_phone: '',
      shipping_company: '',
      shipping_address: '',
      shipping_address_1: '',
      shipping_address_2: '',
      shipping_city: '',
      shipping_state: '',
      shipping_postcode: '',
      shipping_country: 'TW',
      customer_note: '',
      paid_at: null,
      marked_paid_by: null
    }
  ];

  function wooStatusOf(order) {
    var st = String((order && (order.woo_status || order.status)) || '')
      .toLowerCase()
      .trim();
    if (st.indexOf('wc-') === 0) st = st.slice(3);
    return st.replace(/_/g, '-');
  }

  function isFinishedWoo(order) {
    var st = wooStatusOf(order);
    // 本店結帳後常直接是 processing，但還沒收款。只有已完成才算官網已完結。
    return st === 'completed';
  }

  function isClosedWoo(order) {
    var st = wooStatusOf(order);
    return st === 'cancelled' || st === 'refunded' || st === 'trash' ||
      (order && (order.stage === 'cancelled' || order.status === 'cancelled'));
  }

  function cfg() {
    return (global.CONFIG && global.CONFIG) || {};
  }

  function webAppUrl() {
    return cfg().SHOP_GAS_WEB_APP_URL || '';
  }

  function useMock() {
    var q = (typeof location !== 'undefined' && location.search) || '';
    // 預覽兩段狀態：?shop_mock=1 強制示意；?shop_mock=done 示意「沒有待報價」
    if (/(?:\?|&)shop_mock=(?:1|done)(?:&|$)/.test(q)) return true;
    if (!webAppUrl()) return true;
    return false;
  }

  function expireInfo(order) {
    if (
      !order ||
      order.status === 'paid' ||
      order.status === 'cancelled' ||
      order.established ||
      order.stage === 'established' ||
      order.stage === 'cancelled' ||
      isFinishedWoo(order) ||
      isClosedWoo(order)
    ) {
      return { expires: false, expired: false, message: '', ms_left: null };
    }
    var created = Date.parse(order.created_at || '') || Date.now();
    var deadline = created + UNPAID_EXPIRE_DAYS * 86400 * 1000;
    var left = deadline - Date.now();
    var overdue = left <= 0 || !!(order.expired || order.stage === 'expired' || order.status === 'expired');
    return {
      expires: true,
      deadline_iso: new Date(deadline).toISOString(),
      ms_left: left,
      message: overdue
        ? '已超過 ' + UNPAID_EXPIRE_DAYS + ' 天未付款，仍可報價或確認收款。'
        : '超過 ' + UNPAID_EXPIRE_DAYS + ' 天仍未付款時，會先提醒，單還能繼續處理。',
      expired: overdue
    };
  }

  function isExpiredUnpaid(order) {
    if (!order) return false;
    var ex = expireInfo(order);
    return !!(ex && ex.expired);
  }

  function canMarkPaid(order) {
    if (!order || order.established || order.status === 'paid' || order.stage === 'established') return false;
    if (isFinishedWoo(order) || isClosedWoo(order)) return false;
    return order.stage === 'awaiting_transfer' || order.status === 'awaiting_transfer' || order.quoted;
  }

  function canQuote(order) {
    if (!order || order.established || order.status === 'paid' || order.stage === 'established') return false;
    if (isFinishedWoo(order) || isClosedWoo(order)) return false;
    if (order.quoted || order.stage === 'awaiting_transfer' || order.status === 'awaiting_transfer') return false;
    return true;
  }

  /** 還沒成立、也還沒取消的單，員工可以取消。已成立、已取消不能取消。 */
  function canCancel(order) {
    if (!order || order.established || order.status === 'paid' || order.stage === 'established') return false;
    if (isFinishedWoo(order) || isClosedWoo(order)) return false;
    var stage = order.stage || '';
    if (stage === 'awaiting_quote' || stage === 'awaiting_transfer') return true;
    if (order.status === 'awaiting_quote' || order.status === 'awaiting_transfer') return true;
    return false;
  }

  /** 新單還沒報價：員工還沒處理。待匯款不算，因為已經報過。 */
  function isNewUnprocessed(order) {
    return canQuote(order);
  }

  function countNewUnprocessed(orders) {
    var list = Array.isArray(orders) ? orders : [];
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      if (isNewUnprocessed(list[i])) n += 1;
    }
    return n;
  }

  function mockOrdersForList() {
    var q = (typeof location !== 'undefined' && location.search) || '';
    var rows = MOCK_ORDERS.slice();
    if (/(?:\?|&)shop_mock=done(?:&|$)/.test(q)) {
      return rows.filter(function (o) { return !isNewUnprocessed(o); });
    }
    return rows;
  }

  function guestLineOpenUrl(lineId) {
    var s = String(lineId || '').trim();
    if (!s) return '';
    if (s.charAt(0) === '@' || s.charAt(0) === '~') {
      return 'https://line.me/R/ti/p/' + encodeURIComponent(s);
    }
    if (/^U[0-9a-fA-F]{32}$/.test(s) || s.indexOf('U_') === 0) return '';
    if (/^[A-Za-z0-9._-]{4,20}$/.test(s)) {
      return 'https://line.me/R/ti/p/~' + encodeURIComponent(s);
    }
    return '';
  }

  /** 標記已付款＝確認收款後訂單成立 */
  function staffPrimaryAction(order) {
    if (canMarkPaid(order)) {
      return { action: 'mark_paid', label: '確認收款／訂單成立', enabled: true };
    }
    if (order && (order.established || order.status === 'paid' || order.stage === 'established' || isFinishedWoo(order))) {
      return { action: null, label: '已成立', enabled: false };
    }
    if (order && (isClosedWoo(order) || order.stage === 'cancelled')) {
      return { action: null, label: '已取消', enabled: false };
    }
    return { action: 'quote', label: '待報價', enabled: canQuote(order) };
  }

  function mockOk(data) {
    return Promise.resolve({ success: true, mock: true, data: data });
  }

  function postAction(body) {
    var url = webAppUrl();
    if (!url) {
      return Promise.reject(new Error('尚未設定 SHOP_GAS_WEB_APP_URL'));
    }
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json();
    });
  }

  function staffIdentity_(auth) {
    var body = {
      liff_id_token: (auth && auth.liff_id_token) || '',
      user_id: (auth && auth.user_id) || ''
    };
    if (auth && auth.line_access_token) {
      body.line_access_token = auth.line_access_token;
    }
    return body;
  }

  var ShopApi = {
    UNPAID_EXPIRE_DAYS: UNPAID_EXPIRE_DAYS,
    expireInfo: expireInfo,
    canMarkPaid: canMarkPaid,
    canQuote: canQuote,
    canCancel: canCancel,
    isNewUnprocessed: isNewUnprocessed,
    countNewUnprocessed: countNewUnprocessed,
    guestLineOpenUrl: guestLineOpenUrl,
    staffPrimaryAction: staffPrimaryAction,

    listOrdersStaff: function (auth) {
      if (useMock()) return mockOk({ orders: mockOrdersForList() });
      return postAction(Object.assign({ action: 'shop_orders_list' }, staffIdentity_(auth)));
    },

    listMyOrders: function (auth) {
      if (useMock()) {
        return mockOk({
          orders: MOCK_ORDERS.filter(function (o) {
            return o.line_user_id === 'U_MOCK_CUSTOMER';
          })
        });
      }
      return postAction(Object.assign({
        action: 'shop_orders_mine'
      }, staffIdentity_(auth)));
    },

    getOrder: function (auth, orderNumber) {
      if (useMock()) {
        var hit = MOCK_ORDERS.filter(function (o) {
          return o.order_number === orderNumber;
        })[0];
        if (!hit) return Promise.resolve({ success: false, message: '找不到訂單' });
        return mockOk({ order: hit, expire: expireInfo(hit) });
      }
      return postAction(Object.assign({
        action: 'shop_orders_get',
        order_number: orderNumber
      }, staffIdentity_(auth)));
    },

    createOrder: function (auth, payload) {
      if (useMock()) {
        var n = 'TXS-' + String(10000 + Math.floor(Math.random() * 90000));
        var order = {
          order_number: n,
          woo_id: null,
          status: 'pending_payment',
          status_label: '待付款',
          total: (payload && payload.total) || 0,
          currency: 'TWD',
          created_at: new Date().toISOString(),
          line_user_id: (auth && auth.line_user_id) || 'U_MOCK_CUSTOMER',
          items_summary: (payload && payload.items_summary) || '（示意品項）',
          paid_at: null,
          marked_paid_by: null,
          notify_pay_queued: true
        };
        MOCK_ORDERS.unshift(order);
        return mockOk({
          order: order,
          expire: expireInfo(order),
          line_notify: '需付款通知（示意：下單後應推播 LINE）'
        });
      }
      return postAction({
        action: 'shop_orders_create',
        liff_id_token: (auth && auth.liff_id_token) || '',
        items: (payload && payload.items) || [],
        total: (payload && payload.total) || 0
      });
    },

    /** 員工報價並寄匯款說明（報價前不寄帳戶） */
    quoteAndNotifyTransfer: function (auth, orderNumber, quote) {
      quote = quote || {};
      if (useMock()) {
        var hit = MOCK_ORDERS.filter(function (o) {
          return o.order_number === orderNumber;
        })[0];
        if (!hit) return Promise.resolve({ success: false, message: '找不到訂單' });
        if (!canQuote(hit)) {
          return Promise.resolve({ success: false, message: '這筆不能再報價' });
        }
        var ship = Number(quote.shipping_fee);
        if (isNaN(ship) || ship < 0) {
          return Promise.resolve({ success: false, message: '運費無效' });
        }
        var product = hit.product_total != null ? hit.product_total : hit.total;
        hit.shipping_fee = ship;
        hit.payable_total = product + ship;
        hit.total = hit.payable_total;
        hit.quoted = true;
        hit.stage = 'awaiting_transfer';
        hit.status = 'awaiting_transfer';
        hit.status_label = '待匯款（未成立）';
        hit.established = false;
        return mockOk({
          order: hit,
          message: '已報價並寄匯款說明（示意；訂單尚未成立）',
          line_notify: 'Notify #2 匯款說明（示意）'
        });
      }
      return postAction(Object.assign({
        action: 'shop_orders_quote_and_notify_transfer',
        order_number: orderNumber,
        shipping_fee: quote.shipping_fee,
        payable_total: quote.payable_total
      }, staffIdentity_(auth)));
    },

    /** 確認收款 → 訂單成立（標記已付款） */
    markPaid: function (auth, orderNumber) {
      if (useMock()) {
        var hit = MOCK_ORDERS.filter(function (o) {
          return o.order_number === orderNumber;
        })[0];
        if (!hit) return Promise.resolve({ success: false, message: '找不到訂單' });
        if (!canMarkPaid(hit)) {
          return Promise.resolve({ success: false, message: '這筆不能確認收款' });
        }
        hit.status = 'paid';
        hit.status_label = '已成立（已付款）';
        hit.stage = 'established';
        hit.established = true;
        hit.paid_at = new Date().toISOString();
        hit.marked_paid_by = (auth && auth.staff_name) || 'staff';
        return mockOk({ order: hit, message: '訂單已成立' });
      }
      return postAction(Object.assign({
        action: 'shop_orders_mark_paid',
        order_number: orderNumber
      }, staffIdentity_(auth)));
    },

    cancelOrder: function (auth, orderNumber, role) {
      if (useMock()) {
        var hit = MOCK_ORDERS.filter(function (o) {
          return o.order_number === orderNumber;
        })[0];
        if (!hit) return Promise.resolve({ success: false, message: '找不到訂單' });
        if (role === 'customer') {
          if (!canCancel(hit)) {
            return Promise.resolve({
              success: false,
              message: hit.established || hit.status === 'paid' || hit.stage === 'established'
                ? '已成立的訂單不能自行取消'
                : '這筆現在不能取消'
            });
          }
        } else if (!canCancel(hit)) {
          return Promise.resolve({
            success: false,
            message: hit.stage === 'cancelled' || hit.status === 'cancelled'
              ? '這筆已取消，不用再取消'
              : '這筆已成立，不能取消'
          });
        }
        hit.status = 'cancelled';
        hit.status_label = '已取消';
        hit.stage = 'cancelled';
        hit.woo_status = 'cancelled';
        hit.established = false;
        hit.quoted = !!hit.quoted;
        return mockOk({ order: hit, message: '訂單 ' + orderNumber + ' 已取消' });
      }
      return postAction(Object.assign({
        action: 'shop_orders_cancel',
        order_number: orderNumber,
        role: role || 'staff'
      }, staffIdentity_(auth)));
    },

    bindGuestLine: function (auth, orderNumber, lineUserId) {
      var lineId = String(lineUserId || '').trim();
      if (!lineId) return Promise.resolve({ success: false, message: '請填客人的 LINE' });
      if (useMock()) {
        var hit = MOCK_ORDERS.filter(function (o) {
          return o.order_number === orderNumber;
        })[0];
        if (!hit) return Promise.resolve({ success: false, message: '找不到訂單' });
        var openUrl = guestLineOpenUrl(lineId);
        if (openUrl) {
          hit.line_contact = lineId;
          hit.line_open_url = openUrl;
        } else {
          hit.line_user_id = lineId;
        }
        return mockOk({
          order: hit,
          line_user_id: hit.line_user_id || '',
          line_contact: hit.line_contact || '',
          line_open_url: hit.line_open_url || '',
          message: '已記下這位客人的 LINE'
        });
      }
      return postAction(Object.assign({
        action: 'shop_orders_bind_line',
        order_number: orderNumber,
        line_user_id: lineId
      }, staffIdentity_(auth)));
    },

    resendPayNotify: function (auth, orderNumber) {
      if (useMock()) {
        return mockOk({
          order_number: orderNumber,
          line_notify: '已重送需付款通知（示意）'
        });
      }
      return postAction(Object.assign({
        action: 'shop_orders_notify_pay',
        order_number: orderNumber
      }, staffIdentity_(auth)));
    },

    /**
     * 縮圖 → data URL（GAS UrlFetch；LINE WebView 不直接載跨網域 img）
     * mock：前端自抓 photon（CORS *）轉 blob／data URL
     */
    resolveThumbs: function (auth, urls) {
      var list = (urls || []).filter(function (u) {
        return !!u && /^https?:\/\//i.test(String(u));
      });
      var uniq = [];
      var seen = {};
      list.forEach(function (u) {
        var key = String(u);
        if (seen[key]) return;
        seen[key] = true;
        uniq.push(key);
      });
      if (!uniq.length) return Promise.resolve({ success: true, data: { thumbs: {} } });

      function photonUrl(url) {
        url = String(url || '').trim();
        var m = url.match(/^https?:\/\/i\d+\.wp\.com\/([^/?#]+)(\/wp-content\/uploads\/[^?#]+)/i);
        if (m) {
          return 'https://i0.wp.com/' + m[1] + m[2] + '?w=112&h=112&crop=1&ssl=1';
        }
        var m2 = url.match(/^https?:\/\/([^/]+)(\/wp-content\/uploads\/[^?#]+)/i);
        if (m2) {
          return 'https://i0.wp.com/' + m2[1] + m2[2] + '?w=112&h=112&crop=1&ssl=1';
        }
        return url;
      }

      function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
          var fr = new FileReader();
          fr.onload = function () {
            resolve(String(fr.result || ''));
          };
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        });
      }

      function clientFetchOne(url) {
        var target = photonUrl(url);
        return fetch(target, { mode: 'cors', credentials: 'omit' })
          .then(function (r) {
            if (!r.ok) throw new Error('thumb http ' + r.status);
            return r.blob();
          })
          .then(blobToDataUrl)
          .then(function (dataUrl) {
            return dataUrl && dataUrl.indexOf('data:image/') === 0 ? dataUrl : '';
          })
          .catch(function () {
            return '';
          });
      }

      if (useMock()) {
        return Promise.all(
          uniq.map(function (u) {
            return clientFetchOne(u).then(function (d) {
              return [u, d];
            });
          })
        ).then(function (pairs) {
          var thumbs = {};
          pairs.forEach(function (p) {
            if (p[1]) thumbs[p[0]] = p[1];
          });
          return { success: true, mock: true, data: { thumbs: thumbs } };
        });
      }

      return postAction(Object.assign({
        action: 'shop_orders_thumbs',
        urls: uniq.slice(0, 24)
      }, staffIdentity_(auth))).then(function (res) {
        if (res && res.success && res.data && res.data.thumbs) return res;
        // GAS 失敗時仍試 photon（桌機／非 LINE）
        return Promise.all(
          uniq.map(function (u) {
            return clientFetchOne(u).then(function (d) {
              return [u, d];
            });
          })
        ).then(function (pairs) {
          var thumbs = {};
          pairs.forEach(function (p) {
            if (p[1]) thumbs[p[0]] = p[1];
          });
          return {
            success: true,
            data: { thumbs: thumbs },
            message: (res && res.message) || 'thumb fallback client'
          };
        });
      });
    }
  };

  global.ShopApi = ShopApi;
})(typeof window !== 'undefined' ? window : globalThis);
