  function chosenVariationId(p) {
    var sel = document.getElementById("spec");
    var chosen = 0;
    if (sel) chosen = Number(sel.value);
    if (chosen) return chosen;
    var vars = p.variations || [];
    if (!vars.length) return 0;
    var first = vars[0];
    if (typeof first === "number") return first;
    if (first && first.id) return Number(first.id) || 0;
    return 0;
  }
  async function resolveCartItemId(p) {
    if (p.type !== "variable") return p.id;
    var id = chosenVariationId(p);
    if (id) return id;
    var list = [];
    try {
      list = await api("/products?type=variation&parent=" + encodeURIComponent(String(p.id)) + "&per_page=20");
    } catch (e) {
      list = [];
    }
    if (!Array.isArray(list) || !list.length) return 0;
    p.variations = list;
    catalog[p.id] = p;
    var sel = document.getElementById("spec");
    if (sel && !Number(sel.value)) {
      sel.innerHTML = list.map(function (v) {
        var label = (v.attributes || []).map(function (a) {
          return decodeName(a.value || a.name || "");
        }).join(" / ");
        if (!label) label = "#" + v.id;
        return '<option value="' + v.id + '">' + label + "</option>";
      }).join("");
    }
    return chosenVariationId(p);
  }
  async function addViaStoreApi(itemId) {
    await refreshCart();
    await api("/cart/add-item", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: itemId, quantity: 1 })
    });
  }
  async function addViaWcAjax(itemId) {
    var params = new URLSearchParams();
    params.set("product_id", String(itemId));
    params.set("quantity", "1");
    var res = await fetch("/?wc-ajax=add_to_cart", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: params.toString()
    });
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.error) throw new Error("wc-ajax");
    return data;
  }
  async function addToCart() {
    var p = catalog[openId];
    if (!p || addToCart._busy) return;
    addToCart._busy = true;
    var btn = document.getElementById("add-cart");
    var btnM = document.getElementById("add-cart-mobile");
    if (btn) btn.disabled = true;
    if (btnM) btnM.disabled = true;
    try {
      var itemId = await resolveCartItemId(p);
      if (!itemId) throw new Error("no-id");
      var added = false;
      try {
        await addViaStoreApi(itemId);
        added = true;
      } catch (storeErr) {
        added = false;
      }
      if (!added) await addViaWcAjax(itemId);
      await refreshCart();
      rememberShopReturn();
      toast("已加入購物車");
    } catch (err) {
      toast("無法加入購物車，請再試一次");
    } finally {
      addToCart._busy = false;
      if (btn) btn.disabled = false;
      if (btnM) btnM.disabled = false;
    }
  }