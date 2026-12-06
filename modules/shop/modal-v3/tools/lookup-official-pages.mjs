#!/usr/bin/env node
/**
 * Programmatic official-page lookup for non-furniture-630 catalog.
 * Accepts only brand single-product pages with exact SKU match in page body/title.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const catalogPath = path.join(root, "data/non-furniture-630.json");
const cachePath = path.join(root, "data/sakura-model-index.json");
const outJson = path.join(root, "deliverables/official-pages.json");
const outCsv = path.join(root, "deliverables/official-pages-found.csv");

const UA = "Mozilla/5.0 (compatible; TanxinShopModalBot/1.0; +https://tanxin.space)";
const CONCURRENCY = 8;

function decodeName(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'");
}

function normSku(sku) {
  return String(sku || "").trim().toUpperCase();
}

function brandOf(item) {
  const sku = normSku(item.sku);
  const name = decodeName(item.name);
  if (/^KB-|^KB-G-|^KB-H/i.test(sku) || /K&B|K&amp;B/i.test(name)) return "kb";
  if (/^(P|G|R|DR|EG|Q|EH|DH|SH|GH|HF|CW|BW|HW|F|XP)/i.test(sku) || name.includes("櫻花")) return "sakura";
  if (/^ET-|^EXP/i.test(sku) || name.includes("一太")) return "itai";
  if (/^FV-|^PY-/i.test(sku) || name.includes("國際") || name.includes("Panasonic")) return "panasonic";
  if (/^Z-/i.test(sku)) return "z";
  return "other";
}

async function fetchText(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 25000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/json" },
      signal: ctrl.signal,
      redirect: "follow"
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function extractSakuraModel(html) {
  const m = html.match(/<p\s+class="model">\s*([^<]+?)\s*<\/p>/i);
  return m ? normSku(m[1]) : "";
}

function urlIsSakuraProductPage(url) {
  try {
    const u = new URL(url);
    return u.hostname === "www.sakura.com.tw" && /^\/Product\/Content\/\d+\/?$/i.test(u.pathname);
  } catch {
    return false;
  }
}

async function buildSakuraIndex() {
  if (fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, "utf8"));
    if (cached.builtAt && Date.now() - Date.parse(cached.builtAt) < 86400000) return cached.index;
  }
  const xml = await fetchText("https://www.sakura.com.tw/sitemap.xml");
  if (!xml) throw new Error("sakura sitemap fetch failed");
  const urls = [...xml.matchAll(/https:\/\/www\.sakura\.com\.tw\/Product\/Content\/\d+/g)].map(m => m[0]);
  const index = {};
  let i = 0;
  async function worker(url) {
    const html = await fetchText(url);
    if (!html) return;
    const model = extractSakuraModel(html);
    if (!model) return;
    const titleM = html.match(/<title[^>]*>([^<]+)/i);
    const evidence = titleM ? titleM[1].trim().slice(0, 120) : `model=${model}`;
    index[model] = { official_url: url, evidence };
  }
  const queue = [...urls];
  const runners = Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const url = queue.shift();
      i++;
      await worker(url);
    }
  });
  await Promise.all(runners);
  const payload = { builtAt: new Date().toISOString(), index, pages: urls.length };
  fs.writeFileSync(cachePath, JSON.stringify(payload, null, 2));
  return index;
}

function skuVariants(sku) {
  const s = normSku(sku);
  const out = new Set([s]);
  const noParen = s.replace(/\([^)]*\)/g, "");
  if (noParen !== s) out.add(noParen);
  return [...out];
}

function lookupSakura(index, sku) {
  for (const v of skuVariants(sku)) {
    const hit = index[v];
    if (hit && urlIsSakuraProductPage(hit.official_url)) {
      return {
        official_url: hit.official_url,
        evidence: `櫻花官網 Product/Content 頁 <p class="model">${v}</p>：${hit.evidence}`,
        match: "exact_model",
        status: "pending_review"
      };
    }
  }
  return null;
}

async function lookupItai(sku) {
  const q = encodeURIComponent(sku);
  const searchUrl = `https://www.itai.com.tw/search?q=${q}`;
  const html = await fetchText(searchUrl);
  if (!html) return null;
  const linkM = html.match(new RegExp(`href="(https://www\\.itai\\.com\\.tw/[^"]+)"[^>]*>[^<]*${sku}`, "i"));
  if (!linkM) return null;
  const pageUrl = linkM[1];
  const page = await fetchText(pageUrl);
  if (!page || !page.includes(sku)) return null;
  try {
    const u = new URL(pageUrl);
    if (u.hostname !== "www.itai.com.tw") return null;
    if (/search|category|list/i.test(u.pathname)) return null;
  } catch {
    return null;
  }
  return {
    official_url: pageUrl,
    evidence: `一太官網頁面含型號 ${sku}`,
    match: "exact_model",
    status: "pending_review"
  };
}

async function main() {
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const sakuraIndex = await buildSakuraIndex();
  const results = [];
  const stats = { queried: catalog.length, found: 0, byBrand: {} };

  for (const item of catalog) {
    const brand = brandOf(item);
    stats.byBrand[brand] = stats.byBrand[brand] || { total: 0, found: 0 };
    stats.byBrand[brand].total++;

    let hit = null;
    if (brand === "sakura") hit = lookupSakura(sakuraIndex, item.sku);
    else if (brand === "itai") hit = await lookupItai(item.sku);

    const row = {
      product_id: item.id,
      sku: item.sku,
      name: decodeName(item.name),
      official_url: "",
      match: hit ? hit.match : "no_official_page",
      evidence: hit ? hit.evidence : `未在${brand}官網找到型號完全一致的單品頁`,
      status: hit ? hit.status : "no_official_page"
    };
    if (hit) {
      row.official_url = hit.official_url;
      stats.found++;
      stats.byBrand[brand].found++;
    }
    results.push(row);
  }

  fs.writeFileSync(outJson, JSON.stringify(results, null, 2) + "\n");

  const csvLines = ["id,sku,name,official_url"];
  for (const r of results) {
    if (!r.official_url) continue;
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    csvLines.push([r.product_id, r.sku, r.name, r.official_url].map(esc).join(","));
  }
  fs.writeFileSync(outCsv, csvLines.join("\n") + "\n");

  const summaryPath = path.join(root, "data/official-lookup-summary.json");
  fs.writeFileSync(summaryPath, JSON.stringify(stats, null, 2));
  console.log(JSON.stringify(stats, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});