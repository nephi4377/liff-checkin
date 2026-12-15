#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const baseline = fs.readFileSync(path.join(root, "current/page-12886-content.html"), "utf8");
const css = fs.readFileSync(path.join(root, "src/modal-v3.css"), "utf8");
const snip1 = fs.readFileSync(path.join(root, "src/modal-v3-core-snippet.js"), "utf8");
const snip2 = fs.readFileSync(path.join(root, "src/modal-v3-core-part2.js"), "utf8");
const addCartPatch = fs.readFileSync(path.join(root, "src/add-to-cart-patch.js"), "utf8");

const MODAL_NEW = `  <div class="modal-backdrop" id="modal-backdrop" aria-hidden="true">
    <div class="modal" id="modal" role="dialog" aria-modal="true" aria-labelledby="detail-title" tabindex="-1">
      <button type="button" class="modal-close" id="detail-close" aria-label="關閉">×</button>
      <h3 id="detail-title"></h3>
      <div class="modal-grid modal-v3-grid">
        <div class="modal-col-gallery">
          <div class="gallery" id="gallery" hidden aria-hidden="true"></div>
          <div class="modal-v3-only">
            <div class="gallery-main" id="gallery-main"></div>
            <div class="gallery-thumbs" id="gallery-thumbs"></div>
            <div class="gallery-lightbox" id="gallery-lightbox" aria-hidden="true"><img alt="" /></div>
          </div>
        </div>
        <div class="modal-col-info">
          <div class="modal-info-sticky">
            <div class="spec" id="spec-wrap"><label for="spec">規格</label><select id="spec"></select></div>
            <p class="meta"><strong id="detail-price"></strong><span class="ship-inline"> · 運費另計</span></p>
            <div class="modal-buy-wrap">
              <button type="button" class="cta" id="add-cart">加入購物車</button>
              <p class="line-note modal-ship-note">${"運費另計。下單後將以 LINE 告知運費、付款與寄送方式。"}</p>
            </div>
            <p class="pickup-note modal-v3-desktop-cta modal-v3-only"></p>
            <a class="line-inquire modal-v3-desktop-cta modal-v3-only" href="https://line.me/R/ti/p/@uis9604v" target="_blank" rel="noopener">LINE 詢問這個商品</a>
          </div>
          <div class="detail-desc-wrap modal-v3-only" id="detail-desc-wrap" hidden></div>
        </div>
      </div>
      <div class="modal-mobile-bar modal-v3-only" id="modal-mobile-bar">
        <button type="button" class="cta" id="add-cart-mobile">加入購物車</button>
        <p class="line-note">${"運費另計。下單後將以 LINE 告知運費、付款與寄送方式。"}</p>
        <p class="pickup-note"></p>
        <a class="line-inquire" href="https://line.me/R/ti/p/@uis9604v" target="_blank" rel="noopener">LINE 詢問這個商品</a>
      </div>
    </div>
  </div>`;

function removeFunction(source, name, { asyncFn = false } = {}) {
  const re = new RegExp(`\\n  ${asyncFn ? "async " : ""}function ${name}\\([^)]*\\)\\s*\\{`);
  const m = source.match(re);
  if (!m) return source;
  const start = source.indexOf(m[0]);
  let i = source.indexOf("{", start);
  let depth = 0;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
  }
  return source.slice(0, start) + source.slice(i);
}

let out = baseline;
out = removeFunction(out, "updateUrl");
out = removeFunction(out, "hideDetail");
out = removeFunction(out, "showDetail");
out = removeFunction(out, "addToCart", { asyncFn: true });
out = out.replace(
  /  <div class="modal-backdrop" id="modal-backdrop"[\s\S]*?  <\/div>\n  <div class="cart-toast"/,
  MODAL_NEW + "\n  <div class=\"cart-toast\""
);
out = out.replace(
  "body.webcat-modal-open { overflow:hidden !important; }",
  css + "\nbody.webcat-modal-open { overflow:hidden !important; }"
);
out = out.replace("let loadSeq = 0;", "let loadSeq = 0;\n" + snip1 + "\n" + snip2 + "\n" + addCartPatch);

out = out.replace(
  /if \(e\.key === "Escape"\) \{\s*if \(document\.getElementById\("modal-backdrop"\)\.classList\.contains\("visible"\)\) \{\s*hideDetail\(\);\s*return;\s*\}/,
  `if (e.key === "Escape") {
      if (lightboxOpen) { setLightbox(false); e.preventDefault(); return; }
      if (document.getElementById("modal-backdrop").classList.contains("visible")) {
        hideDetail();
        return;
      }`
);

out = out.replace(
  `      await refreshCart();
      await loadProducts();
      const pm = String(location.hash || "").match(/product=(\\\\d+)/);
      if (pm) {
        if (catalog[pm[1]]) showDetail(Number(pm[1]), true);
      }`,
  `      await refreshCart();
      const pendingDeepProduct = parseProductFromLocation();
      await loadProducts();
      if (pendingDeepProduct) await openProductFromUrl(pendingDeepProduct);`
);

out = out.replace(
  'document.getElementById("add-cart").addEventListener("click", addToCart);',
  'document.getElementById("add-cart").addEventListener("click", addToCart);\n  bindModalV3Ui();'
);

const configPreamble = `<script>window.WEBCAT_MODAL_V3=(new URLSearchParams(location.search).get("legacy")==="1"?false:true);window.WEBCAT_OFFICIAL_MODE="formal";</script>\n`;
if (!out.includes("WEBCAT_MODAL_V3")) {
  out = out.replace("<script>\nfunction __webcatCartEl", configPreamble + "<script>\nfunction __webcatCartEl");
}

out = out.replace(
  'if (cartToken) headers["Cart-Token"] = cartToken;',
  `const cookieMode = window.WEBCAT_CART_COOKIE_MODE !== undefined ? !!window.WEBCAT_CART_COOKIE_MODE : (new URL(API).origin === location.origin);
    if (cartToken && !cookieMode) headers["Cart-Token"] = cartToken;`
);

const deliverablePath = path.join(root, "deliverables/page-12886-new.html");
fs.writeFileSync(deliverablePath, out);
console.log("Wrote", deliverablePath, "(" + out.length + " bytes)");