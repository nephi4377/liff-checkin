#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const fragment = fs.readFileSync(path.join(root, "deliverables/page-12886-new.html"), "utf8");
const products = fs.readFileSync(path.join(root, "test-harness/fixtures/products.json"), "utf8");
const cats = JSON.stringify([
  { id: 275, name: "五金", parent: 0, count: 10, image: null },
  { id: 205, name: "家具", parent: 0, count: 5, image: null },
  { id: 139, name: "廚具", parent: 0, count: 1, image: null },
  { id: 140, name: "淨水器", parent: 0, count: 3, image: null },
  { id: 138, name: "衛浴", parent: 0, count: 1, image: null }
]);

function safeJsonInHtml(jsonText) {
  return jsonText.replace(/<\/script/gi, "<\\/script");
}
const mock = `<script type="application/json" id="webcat-fixtures">${safeJsonInHtml(products.trim())}</script>
<script type="application/json" id="webcat-categories">${safeJsonInHtml(cats)}</script>
<script>
window.WEBCAT_MODAL_V3 = (new URLSearchParams(location.search).get("legacy") === "1" ? false : true);
window.WEBCAT_OFFICIAL_MODE = "preview";
window.WEBCAT_OFFICIAL_JSON = "./fixtures/official-pages.fixture.json";
(function () {
  const FIXTURES = JSON.parse(document.getElementById("webcat-fixtures").textContent);
  const CATEGORIES = JSON.parse(document.getElementById("webcat-categories").textContent);
  const API_MARKER = "/wc/store/v1";
  const native = window.fetch.bind(window);
  function jsonResponse(data, extraHeaders) {
    const headers = Object.assign({ "Content-Type": "application/json", "X-WP-Total": String(Array.isArray(data) ? data.length : 1), "X-WP-TotalPages": "1" }, extraHeaders || {});
    return new Response(JSON.stringify(data), { status: 200, headers });
  }
  window.fetch = function (url, opts) {
    const u = String(url);
    if (!u.includes(API_MARKER)) return native(url, opts);
    if (u.includes("/products/categories")) return Promise.resolve(jsonResponse(CATEGORIES));
    const one = u.match(/\\/products\\/(\\d+)(?:\\?|$)/);
    if (one) {
      const id = Number(one[1]);
      const found = FIXTURES.find(p => p.id === id);
      if (found) return Promise.resolve(jsonResponse(found));
      return Promise.resolve(new Response("{}", { status: 404 }));
    }
    if (u.includes("/products")) {
      const list = FIXTURES.filter(p => [14009, 14010, 14011, 88801].includes(p.id));
      return Promise.resolve(jsonResponse(list));
    }
    if (u.includes("/cart")) {
      (window.__cartCalls = window.__cartCalls || []).push({ url: u, method: (opts && opts.method) || "GET", headers: Object.assign({}, (opts && opts.headers) || {}) });
      const ids = { "Cart-Token": "tok-test", "Nonce": "nonce-test" };
      if (opts && opts.method === "POST") {
        return new Promise((resolve) => {
          setTimeout(() => resolve(window.__cartAddEmpty ? jsonResponse({ items: [] }, ids) : jsonResponse({ items: [{ quantity: 1 }] }, ids)), 700);
        });
      }
      return Promise.resolve(jsonResponse({ items: [] }, ids));
    }
    return jsonResponse([]);
  };
})();
</script>`;

const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>商城小視窗 v3 — 本機測試台</title>
  ${mock}
</head>
<body>
${fragment}
</body>
</html>`;

fs.writeFileSync(path.join(root, "test-harness/index.html"), html);
console.log("Wrote test-harness/index.html");