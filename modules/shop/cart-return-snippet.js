/* 貼到 WordPress 全站頁尾（WPCode）或購物車頁。讓「回到商店」回 /shop/，不要去商品目錄歸檔頁。
   購物車刪到沒有商品時，那顆按鈕是事後才畫出來的，所以改完還要再盯著畫面。 */
(function () {
  var fallback = "/shop/";
  function dest() {
    var target = fallback;
    try {
      var saved = sessionStorage.getItem("txShopReturn") || "";
      var u = new URL(saved, location.origin);
      var path = u.pathname || "";
      var ok = false;
      if (u.origin === location.origin) {
        if (path === "/shop" || path === "/shop/") ok = true;
      }
      if (ok) {
        if (path.indexOf("shop-archive") === -1 && (u.hash || "").indexOf("product-category") === -1) {
          target = path + u.search + u.hash;
        }
      }
    } catch (e) {}
    return target;
  }
  function apply() {
    var target = dest();
    var nodes = document.querySelectorAll("a.wc-backward, .return-to-shop a, a[href*='shop-archive-woo']");
    nodes.forEach(function (a) {
      if (a.getAttribute("href") !== target) a.setAttribute("href", target);
    });
  }
  apply();
  if (window.MutationObserver) {
    var queued = false;
    var obs = new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () {
        queued = false;
        apply();
      }, 0);
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
