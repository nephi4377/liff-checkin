/* 貼到 WordPress 全站頁尾（WPCode）或購物車頁。讓「回到商店」回 /shop/，不要去商品目錄歸檔頁。 */
(function () {
  var fallback = "/shop/";
  var dest = fallback;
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
        dest = path + u.search + u.hash;
      }
    }
  } catch (e) {}
  var nodes = document.querySelectorAll("a.wc-backward, .return-to-shop a, a[href*='shop-archive-woo']");
  nodes.forEach(function (a) {
    a.setAttribute("href", dest);
  });
})();
