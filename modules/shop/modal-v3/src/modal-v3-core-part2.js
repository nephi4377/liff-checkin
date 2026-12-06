  async function showDetail(id, keepIfSame) {
    if (!WEBCAT_MODAL_V3) {
      showDetailLegacy(id, keepIfSame);
      return;
    }
    const bd = document.getElementById("modal-backdrop");
    if (!keepIfSame && openId === id && bd.classList.contains("visible")) {
      hideDetail();
      return;
    }
    const p = await ensureProductDetail(id);
    if (!p) {
      openId = id;
      bd.classList.add("visible");
      bd.setAttribute("aria-hidden", "false");
      document.body.classList.add("webcat-modal-open");
      document.getElementById("detail-title").textContent = "找不到這個商品";
      document.getElementById("detail-price").textContent = "";
      const dw = document.getElementById("detail-desc-wrap");
      if (dw) { dw.removeAttribute("hidden"); dw.innerHTML = '<p class="modal-error">找不到這個商品，請關閉後再試。</p>'; }
      return;
    }
    openId = id;
    root.querySelectorAll(".product").forEach(el => el.classList.toggle("selected", String(el.dataset.id) === String(id)));
    document.getElementById("detail-title").textContent = decodeName(p.name);
    const noteEl = document.querySelector("#modal .line-note");
    if (noteEl) noteEl.textContent = SHIPPING_NOTE;
    const pickupEls = document.querySelectorAll("#modal .pickup-note");
    pickupEls.forEach(el => { el.textContent = PICKUP_NOTE; });
    const lineBtns = document.querySelectorAll("#modal .line-inquire");
    lineBtns.forEach(a => {
      a.href = LINE_INQUIRE_URL;
      a.target = "_blank";
      a.rel = "noopener";
    });
    const sel = document.getElementById("spec");
    const wrap = document.getElementById("spec-wrap");
    if (p.variations && p.variations.length) {
      wrap.style.display = "";
      sel.innerHTML = p.variations.map(v => {
        const label = (v.attributes || []).map(a => decodeName(a.value || a.name || "")).join(" / ") || ("#" + v.id);
        return '<option value="' + v.id + '">' + label + "</option>";
      }).join("");
      applyVariation(p, sel.value);
    } else {
      wrap.style.display = p.type === "simple" ? "none" : "";
      sel.innerHTML = "<option>標準</option>";
      applyVariation(p, null);
    }
    renderDescription(p);
    renderRelated(p);
    renderOfficialLink(p);
    bd.classList.add("visible");
    bd.setAttribute("aria-hidden", "false");
    document.body.classList.add("webcat-modal-open");
    pushModalHistory();
    try { document.getElementById("modal").focus(); } catch (e) {}
  }

  function pushModalHistory() {
    const hash = openId ? "#cat=" + currentKey + "&product=" + openId : "#cat=" + currentKey;
    const url = location.pathname + location.search + hash;
    try {
      if (!modalHistoryPushed) {
        history.pushState({ webcatModal: true, openId: openId }, "", url);
        modalHistoryPushed = true;
      } else {
        history.replaceState({ webcatModal: true, openId: openId }, "", url);
      }
    } catch (e) {}
  }

  function updateUrl() {
    if (WEBCAT_MODAL_V3 && modalHistoryPushed) return;
    const hash = openId ? "#cat=" + currentKey + "&product=" + openId : "#cat=" + currentKey;
    try { history.replaceState(null, "", location.pathname + location.search + hash); } catch (e) {}
  }

  function hideDetail(clearUrl) {
    openId = null;
    modalHistoryPushed = false;
    root.querySelectorAll(".product").forEach(el => el.classList.remove("selected"));
    const bd = document.getElementById("modal-backdrop");
    bd.classList.remove("visible");
    bd.setAttribute("aria-hidden", "true");
    document.body.classList.remove("webcat-modal-open");
    unloadYoutube();
    const descScroll = document.getElementById("detail-desc-scroll");
    if (descScroll) descScroll.querySelectorAll("iframe").forEach((n) => n.remove());
    setLightbox(false);
    if (WEBCAT_MODAL_V3) {
      if (clearUrl !== false) {
        const hash = "#cat=" + currentKey;
        try { history.replaceState(null, "", location.pathname + location.search + hash); } catch (e) {}
      }
    } else if (clearUrl !== false) {
      updateUrl();
    }
  }

  async function openProductFromUrl(productId) {
    if (!productId) return;
    if (!catalog[productId]) {
      await ensureProductDetail(productId);
    }
    if (catalog[productId] || detailCache[productId]) {
      await showDetail(Number(productId), true);
    } else {
      await showDetail(Number(productId), true);
    }
  }

  function parseProductFromLocation() {
    const h = String(location.hash || "");
    let m = h.match(/product=(\d+)/);
    if (m) return Number(m[1]);
    const q = new URLSearchParams(location.search);
    if (q.get("product")) return Number(q.get("product"));
    return null;
  }

  function bindModalV3Ui() {
    if (!WEBCAT_MODAL_V3) return;
    const main = document.getElementById("gallery-main");
    if (main) {
      main.addEventListener("click", () => {
        if (galleryUrls[galleryIndex]) setLightbox(true);
      });
    }
    const thumbs = document.getElementById("gallery-thumbs");
    if (thumbs) {
      thumbs.addEventListener("click", e => {
        const btn = e.target.closest("button[data-idx]");
        if (btn) setGalleryIndex(Number(btn.dataset.idx));
      });
    }
    const lb = document.getElementById("gallery-lightbox");
    if (lb) {
      lb.addEventListener("click", () => setLightbox(false));
    }
    const spec = document.getElementById("spec");
    if (spec) {
      spec.addEventListener("change", () => {
        const p = catalog[openId];
        if (p) applyVariation(p, spec.value);
      });
    }
    let touchX = 0;
    if (main) {
      main.addEventListener("touchstart", e => { touchX = e.changedTouches[0].clientX; }, { passive: true });
      main.addEventListener("touchend", e => {
        const dx = e.changedTouches[0].clientX - touchX;
        if (Math.abs(dx) > 40) setGalleryIndex(galleryIndex + (dx < 0 ? 1 : -1));
      }, { passive: true });
    }
    window.addEventListener("popstate", () => {
      if (lightboxOpen) { setLightbox(false); return; }
      if (document.getElementById("modal-backdrop").classList.contains("visible")) {
        modalHistoryPushed = false;
        hideDetail(false);
      }
    });
    const mcart = document.getElementById("add-cart-mobile");
    if (mcart) mcart.addEventListener("click", addToCart);
    window.addEventListener("hashchange", function () {
      const pid = parseProductFromLocation();
      if (pid) openProductFromUrl(pid);
      else if (document.getElementById("modal-backdrop").classList.contains("visible")) hideDetail();
    });
  }