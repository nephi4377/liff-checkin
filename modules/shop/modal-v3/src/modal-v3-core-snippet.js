/* Insert inside webcat IIFE after `let loadSeq = 0;` — built into deliverable by build-deliverable.mjs */
  const WEBCAT_MODAL_V3 = typeof window.WEBCAT_MODAL_V3 === "boolean" ? window.WEBCAT_MODAL_V3 : true;
  const WEBCAT_OFFICIAL_MODE = window.WEBCAT_OFFICIAL_MODE || "formal";
  const LINE_INQUIRE_URL = "https://line.me/R/ti/p/@uis9604v";
  const OFFICIAL_JSON_URL = window.WEBCAT_OFFICIAL_JSON || "";
  const SHIPPING_NOTE = "運費另計。下單後將以 LINE 告知運費、付款與寄送方式。";
  const PICKUP_NOTE = "台南店、高雄店可自取";
  let officialPages = [];
  let detailCache = {};
  let modalHistoryPushed = false;
  let galleryUrls = [];
  let galleryIndex = 0;
  let lightboxOpen = false;
  let currentVariation = null;
  let ytFrameHost = null;

  if (WEBCAT_MODAL_V3) root.classList.remove("webcat-v3-off");
  else root.classList.add("webcat-v3-off");

  async function loadOfficialPages() {
    if (!OFFICIAL_JSON_URL) return;
    try {
      const res = await fetch(OFFICIAL_JSON_URL, { credentials: "same-origin" });
      if (res.ok) officialPages = await res.json();
    } catch (e) { officialPages = []; }
  }
  loadOfficialPages();

  const YT_IFRAME_HOSTS = new Set([
    "www.youtube.com", "youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com", "youtu.be"
  ]);

  function isAllowedYoutubeIframeSrc(src) {
    if (!src || !/^https:/i.test(src)) return false;
    try {
      const host = new URL(src).hostname.toLowerCase();
      return YT_IFRAME_HOSTS.has(host);
    } catch (e) {
      return false;
    }
  }

  function stripScripts(html) {
    const d = document.createElement("div");
    d.innerHTML = String(html || "");
    d.querySelectorAll("script").forEach(n => n.remove());
    d.querySelectorAll("*").forEach(el => {
      [...el.attributes].forEach(attr => {
        if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
        if (attr.name === "href" && /^javascript:/i.test(attr.value)) el.removeAttribute("href");
        if (attr.name === "src" && /^javascript:/i.test(attr.value)) el.removeAttribute("src");
      });
    });
    d.querySelectorAll("iframe").forEach(iframe => {
      iframe.removeAttribute("srcdoc");
      const src = iframe.getAttribute("src") || "";
      if (!isAllowedYoutubeIframeSrc(src)) iframe.remove();
    });
    return d.innerHTML;
  }

  function visibleHtml(html) {
    const t = stripScripts(html).replace(/<[^>]+>/g, "").replace(/\s+/g, "").trim();
    return t.length > 0 || /<(img|table|iframe)\b/i.test(html);
  }

  function youtubeIdsFromHtml(html) {
    const ids = [];
    const re = /(?:youtube-nocookie\.com\/embed\/|youtube\.com\/embed\/|youtu\.be\/|youtube\.com\/watch\?v=)([a-zA-Z0-9_-]{6,})/g;
    let m;
    const s = String(html || "");
    while ((m = re.exec(s))) {
      if (!ids.includes(m[1])) ids.push(m[1]);
    }
    return ids;
  }

  function classifySections(shortH, longH) {
    const parts = { desc: "", size: "", install: "" };
    const blocks = [];
    if (shortH && visibleHtml(shortH)) blocks.push({ key: "short", html: stripScripts(shortH) });
    if (longH && visibleHtml(longH)) {
      const clean = stripScripts(longH);
      if (!shortH || clean !== stripScripts(shortH)) blocks.push({ key: "long", html: clean });
    }
    blocks.forEach(b => {
      const lower = b.html.replace(/<[^>]+>/g, " ").toLowerCase();
      const isSize = /尺寸|規格|mm|公分|w×d×h|寬.*深.*高/.test(lower) || /<table/i.test(b.html);
      const isInst = /安裝|保固|注意|維修/.test(lower);
      if (isSize && !parts.size) parts.size = b.html;
      else if (isInst && !parts.install) parts.install = b.html;
      else parts.desc += b.html;
    });
    if (!parts.desc && blocks.length === 1) parts.desc = blocks[0].html;
    return parts;
  }

  function imagesFromHtml(html) {
    const urls = [];
    const d = document.createElement("div");
    d.innerHTML = String(html || "");
    d.querySelectorAll("img[src]").forEach(img => {
      const src = img.getAttribute("src");
      if (src && /^https:/i.test(src) && !urls.includes(src)) urls.push(src);
    });
    return urls;
  }

  function unloadYoutube() {
    const slot = document.getElementById("detail-yt-slot");
    if (slot) slot.innerHTML = "";
    ytFrameHost = null;
  }

  function mountYoutube(ids) {
    unloadYoutube();
    if (!ids || !ids.length) return;
    const slot = document.getElementById("detail-yt-slot");
    if (!slot) return;
    const id = ids[0];
    const src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) +
      "?autoplay=1&mute=1&playsinline=1&rel=0";
    slot.innerHTML = '<iframe title="商品影片" src="' + escAttr(src) + '" allow="autoplay; encrypted-media" allowfullscreen></iframe>';
    ytFrameHost = slot.querySelector("iframe");
  }

  function setLightbox(open) {
    const lb = document.getElementById("gallery-lightbox");
    if (!lb) return;
    lightboxOpen = !!open;
    lb.classList.toggle("open", lightboxOpen);
    const img = lb.querySelector("img");
    if (lightboxOpen && galleryUrls[galleryIndex]) {
      img.src = galleryUrls[galleryIndex];
      img.alt = "";
    }
  }

  function renderGallery(urls) {
    galleryUrls = (urls || []).filter(Boolean);
    if (!galleryUrls.length) galleryUrls = [""];
    galleryIndex = 0;
    const main = document.getElementById("gallery-main");
    const thumbs = document.getElementById("gallery-thumbs");
    const legacy = document.getElementById("gallery");
    if (legacy) legacy.innerHTML = "";
    if (!main) return;
    const src = galleryUrls[galleryIndex] || "";
    main.innerHTML = src
      ? '<img src="' + escAttr(src) + '" alt="" loading="lazy" decoding="async" />'
      : "";
    main.style.cursor = src ? "zoom-in" : "default";
    if (thumbs) {
      if (galleryUrls.filter(Boolean).length <= 1) {
        thumbs.innerHTML = "";
        thumbs.style.display = "none";
      } else {
        thumbs.style.display = "flex";
        thumbs.innerHTML = galleryUrls.filter(Boolean).map((u, i) =>
          '<button type="button" class="' + (i === galleryIndex ? "active" : "") + '" data-idx="' + i + '">' +
          '<img src="' + escAttr(u) + '" alt="" /></button>'
        ).join("");
      }
    }
  }

  function setGalleryIndex(i) {
    if (!galleryUrls.length) return;
    galleryIndex = Math.max(0, Math.min(i, galleryUrls.length - 1));
    const main = document.getElementById("gallery-main");
    const src = galleryUrls[galleryIndex] || "";
    if (main) {
      main.innerHTML = src ? '<img src="' + escAttr(src) + '" alt="" />' : "";
    }
    const thumbs = document.getElementById("gallery-thumbs");
    if (thumbs) {
      thumbs.querySelectorAll("button").forEach((btn, idx) => {
        btn.classList.toggle("active", idx === galleryIndex);
      });
    }
  }

  function renderDescription(p) {
    const wrap = document.getElementById("detail-desc-wrap");
    if (!wrap) return;
    const shortH = p.short_description || "";
    const longH = p.description || "";
    if (!visibleHtml(shortH) && !visibleHtml(longH)) {
      wrap.setAttribute("hidden", "");
      wrap.innerHTML = "";
      return;
    }
    wrap.removeAttribute("hidden");
    const sections = classifySections(shortH, longH);
    const tabs = [];
    if (sections.desc) tabs.push({ id: "desc", label: "商品說明", html: sections.desc });
    if (sections.size) tabs.push({ id: "size", label: "尺寸規格", html: sections.size });
    if (sections.install) tabs.push({ id: "install", label: "安裝與保固", html: sections.install });
    if (!tabs.length) {
      wrap.setAttribute("hidden", "");
      return;
    }
  const multi = tabs.length > 1;
    let tabHtml = multi ? '<div class="detail-tabs" role="tablist">' +
      tabs.map((t, i) => '<button type="button" role="tab" class="' + (i === 0 ? "active" : "") + '" data-tab="' + t.id + '">' + t.label + '</button>').join("") +
      "</div>" : "";
    const first = tabs[0].html;
    wrap.innerHTML = tabHtml +
      '<div class="detail-yt-slot" id="detail-yt-slot"></div>' +
      '<div class="detail-desc-scroll" id="detail-desc-scroll" role="tabpanel">' + first + "</div>" +
      '<div class="related-products" id="related-products"></div>' +
      '<div class="official-link-wrap" id="official-link-wrap"></div>';
    if (multi) {
      wrap.querySelector(".detail-tabs").addEventListener("click", e => {
        const b = e.target.closest("button[data-tab]");
        if (!b) return;
        const tab = tabs.find(t => t.id === b.dataset.tab);
        if (!tab) return;
        wrap.querySelectorAll(".detail-tabs button").forEach(x => x.classList.toggle("active", x === b));
        document.getElementById("detail-desc-scroll").innerHTML = tab.html;
      });
    }
    const ytIds = youtubeIdsFromHtml(shortH + longH);
    mountYoutube(ytIds);
  }

  function renderOfficialLink(p) {
    const el = document.getElementById("official-link-wrap");
    if (!el) return;
    el.innerHTML = "";
    const row = officialPages.find(x => Number(x.product_id) === Number(p.id));
    if (!row || !row.official_url) return;
    if (WEBCAT_OFFICIAL_MODE === "formal" && row.status !== "approved") return;
    const badge = row.status === "pending_review"
      ? '<span class="official-pending-badge">預覽：待老闆核准</span>' : "";
    el.innerHTML = '<a href="' + escAttr(row.official_url) + '" target="_blank" rel="noopener noreferrer">查看原廠商品頁</a>' + badge;
  }

  function renderRelated(p) {
    const box = document.getElementById("related-products");
    if (!box) return;
    const sameCat = Object.values(catalog).filter(x =>
      x.id !== p.id && (x.categories || []).some(c => (p.categories || []).some(pc => pc.id === c.id))
    ).slice(0, 4);
    if (!sameCat.length) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML = '<h4>同分類商品</h4><div class="related-grid">' + sameCat.map(r => {
      const img = (r.images && r.images[0] && (r.images[0].thumbnail || r.images[0].src)) || "";
      return '<div class="related-card" data-id="' + r.id + '" role="button" tabindex="0">' +
        (img ? '<img src="' + escAttr(img) + '" alt="" loading="lazy" />' : "") +
        '<div><div class="r-title">' + decodeName(r.name) + '</div><div class="r-price">' + fmtPrice(r) + "</div></div></div>";
    }).join("") + "</div>";
    box.querySelectorAll(".related-card").forEach(card => {
      card.addEventListener("click", () => showDetail(Number(card.dataset.id)));
    });
  }

  async function ensureProductDetail(id) {
    let p = catalog[id] || detailCache[id];
    if (!p) {
      try {
        p = await api("/products/" + id);
        detailCache[id] = p;
        catalog[id] = p;
      } catch (e) {
        return null;
      }
    }
    const needsMore = !visibleHtml(p.short_description) && !visibleHtml(p.description);
    if (needsMore && !detailCache[id]) {
      try {
        const full = await api("/products/" + id);
        detailCache[id] = full;
        Object.assign(p, full);
        catalog[id] = p;
      } catch (e) { /* keep list row */ }
    }
    return p;
  }

  function applyVariation(p, varId) {
    currentVariation = null;
    if (p.variations && p.variations.length) {
      currentVariation = p.variations.find(v => Number(v.id) === Number(varId)) || p.variations[0];
    }
    const priceEl = document.getElementById("detail-price");
    if (priceEl) {
      priceEl.textContent = currentVariation && currentVariation.prices
        ? fmtPrice(currentVariation)
        : fmtPrice(p);
    }
    let imgs = (p.images && p.images.length) ? p.images.map(i => i.src || i.thumbnail) : [];
    if (currentVariation && currentVariation.image && currentVariation.image.src) {
      imgs = [currentVariation.image.src].concat(imgs.filter(u => u !== currentVariation.image.src));
    }
    const fromDesc = imagesFromHtml((p.short_description || "") + (p.description || ""));
    fromDesc.forEach(u => { if (!imgs.includes(u)) imgs.push(u); });
    renderGallery(imgs.filter(Boolean));
  }

  function showDetailLegacy(id, keepIfSame) {
    const p = catalog[id];
    if (!p) return;
    if (!keepIfSame && openId === id && document.getElementById("modal-backdrop").classList.contains("visible")) {
      hideDetail();
      return;
    }
    openId = id;
    root.querySelectorAll(".product").forEach(el => el.classList.toggle("selected", String(el.dataset.id) === String(id)));
    document.getElementById("detail-title").textContent = decodeName(p.name);
    document.getElementById("detail-price").textContent = fmtPrice(p);
    const gal = document.getElementById("gallery");
    gal.removeAttribute("hidden");
    gal.setAttribute("aria-hidden", "false");
    const imgs = (p.images && p.images.length) ? p.images : [];
    gal.innerHTML = (imgs.length ? imgs : [{ src: "" }]).map(im => {
      const src = im.src || im.thumbnail || "";
      const imgHtml = src ? '<img src="' + escAttr(src) + '" alt="" loading="lazy" decoding="async" />' : "";
      return '<div class="ph">' + imgHtml + "</div>";
    }).join("");
    const sel = document.getElementById("spec");
    const wrap = document.getElementById("spec-wrap");
    if (p.variations && p.variations.length) {
      wrap.style.display = "";
      sel.innerHTML = p.variations.map(v => {
        const label = (v.attributes || []).map(a => decodeName(a.value || a.name || "")).join(" / ") || ("#" + v.id);
        return '<option value="' + v.id + '">' + label + "</option>";
      }).join("");
    } else {
      wrap.style.display = "";
      sel.innerHTML = "<option>標準</option>";
    }
    const bd = document.getElementById("modal-backdrop");
    bd.classList.add("visible");
    bd.setAttribute("aria-hidden", "false");
    document.body.classList.add("webcat-modal-open");
    updateUrl();
    try { document.getElementById("modal").focus(); } catch (e) {}
  }