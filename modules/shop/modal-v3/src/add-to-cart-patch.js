  function showCartLink() {
    const t = document.getElementById("cart-toast");
    if (!t) return;
    t.textContent = "已加入購物車 ";
    const a = document.createElement("a");
    a.href = (location.hostname.endsWith("tanxin.space") ? location.origin : "https://tanxin.space") + "/cart/";
    a.target = "_top";
    a.textContent = "前往購物車";
    a.style.cssText = "color:#ffd98a;text-decoration:underline;margin-left:6px;";
    t.appendChild(a);
    t.classList.add("visible");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("visible"), 8000);
    try {
      const jq = window.jQuery;
      if (jq) jq(document.body).trigger("wc_fragment_refresh");
    } catch (e) {}
  }
  async function addToCart() {
    const p = catalog[openId];
    if (!p || addToCart._busy) return;
    addToCart._busy = true;
    const btn = document.getElementById("add-cart");
    const btnM = document.getElementById("add-cart-mobile");
    if (btn) btn.disabled = true;
    if (btnM) btnM.disabled = true;
    try {
      await refreshCart();
      let body = { id: p.id, quantity: 1 };
      if (p.type === "variable" && p.variations && p.variations.length) {
        const sel = document.getElementById("spec");
        const vid = Number(sel.value);
        body = { id: vid || p.variations[0].id, quantity: 1 };
      }
      const added = await api("/cart/add-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const after = (added && added.items && added.items.length) ? added : await refreshCart();
      const qty = ((after && after.items) || []).reduce((n, it) => n + (it.quantity || 0), 0);
      if (!qty) throw new Error("加入後購物車仍是空的");
      setCartCount(qty);
      toast("已加入購物車");
      showCartLink();
    } catch (err) {
      toast("無法加入購物車：" + String((err && err.message) || err).slice(0, 80));
    } finally {
      addToCart._busy = false;
      if (btn) btn.disabled = false;
      if (btnM) btnM.disabled = false;
    }
  }