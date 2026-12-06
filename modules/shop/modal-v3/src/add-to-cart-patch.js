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
      await api("/cart/add-item", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      await refreshCart();
      toast("已加入購物車");
    } catch (err) {
      toast("無法加入，改開啟商品頁");
      if (p.permalink) window.open(p.permalink, "_blank", "noopener");
    } finally {
      addToCart._busy = false;
      if (btn) btn.disabled = false;
      if (btnM) btnM.disabled = false;
    }
  }