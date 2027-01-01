/**
 * 實際開啟 modules/projects/reportV3.html（gb90E2E=1）＋ mock GAS，禁正式回報。
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const __dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dir, '../..');

/** @typedef {{ url: string, method: string, reason: string }} Gb90ForbiddenHit */

/** 正式寫入／GAS 主機（所有 scenario 含 happy 一律攔截） */
export const GB90_FORBIDDEN_WRITE_REASONS = {
  GAS: 'google-apps-script',
  FIREBASE_STORAGE: 'firebase-storage',
  FIREBASE_RTDB: 'firebase-rtdb',
  GOOGLEAPIS_WRITE: 'googleapis-write',
};

/**
 * @param {string} url
 * @param {string} method
 * @returns {string | null} reason key
 */
export function classifyForbiddenProductionRequest(url, method) {
  const u = url.toLowerCase();
  const m = method.toUpperCase();
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(m);
  if (/script\.google\.com|script\.googleusercontent\.com/.test(u)) {
    return GB90_FORBIDDEN_WRITE_REASONS.GAS;
  }
  if (/firebasestorage\.googleapis\.com/.test(u)) {
    return GB90_FORBIDDEN_WRITE_REASONS.FIREBASE_STORAGE;
  }
  if (/\.firebaseio\.com/.test(u) && isWrite) {
    return GB90_FORBIDDEN_WRITE_REASONS.FIREBASE_RTDB;
  }
  if (/googleapis\.com/.test(u) && isWrite) {
    return GB90_FORBIDDEN_WRITE_REASONS.GOOGLEAPIS_WRITE;
  }
  return null;
}

function startStaticServer(fixtureRoot) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let p = req.url?.split('?')[0] || '/';
      if (p === '/gb90-mock/gas' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'gb90 mock gas ok' }));
        return;
      }
      let filePath;
      if (p.startsWith('/fixtures/')) {
        filePath = join(fixtureRoot, p.replace(/^\/fixtures\//, ''));
      } else {
        filePath = join(repoRoot, p.replace(/^\//, ''));
      }
      try {
        const data = readFileSync(filePath);
        const ext = filePath.split('.').pop()?.toLowerCase();
        const types = {
          html: 'text/html',
          js: 'text/javascript',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          png: 'image/png',
          heic: 'image/heic',
        };
        res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end('not found');
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

/**
 * @param {import('playwright').Page} page
 * @returns {Gb90ForbiddenHit[]}
 */
export function attachGb90ProductionWriteGuard(page) {
  /** @type {Gb90ForbiddenHit[]} */
  const hits = [];
  page.route('**/*', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    const reason = classifyForbiddenProductionRequest(url, method);
    if (reason) {
      hits.push({ url, method, reason });
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  page._gb90ForbiddenProductionHits = hits;
  return hits;
}

/** @param {import('playwright').Page} page */
export function assertNoForbiddenProductionWrites(page) {
  const hits = /** @type {Gb90ForbiddenHit[] | undefined} */ (page._gb90ForbiddenProductionHits);
  const list = hits ?? [];
  if (list.length > 0) {
    const detail = list.map((h) => `${h.reason} ${h.method} ${h.url}`).join('; ');
    throw new Error(`正式 Firebase／GAS 寫入路由被觸發（應為零）: ${detail}`);
  }
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {{ baseUrl: string, scenario?: string }} opts
 */
export async function openReportV3Gb90E2EPage(context, { baseUrl, scenario = 'happy' }) {
  const page = await context.newPage();
  attachGb90ProductionWriteGuard(page);
  const q = new URLSearchParams({ gb90E2E: '1', gb90Scenario: scenario });
  await page.goto(`${baseUrl}/modules/projects/reportV3.html?${q}`, {
    waitUntil: 'load',
    timeout: 90_000,
  });
  await page.waitForFunction(
    () => {
      const btn = document.getElementById('submit-button');
      return btn && !btn.disabled;
    },
    { timeout: 60_000 },
  );
  return page;
}

/**
 * @param {import('playwright').Page} page
 * @param {{ sitePaths?: string[], problemPaths?: string[], projectId?: string, compress?: boolean }} opts
 */
export async function fillAndSubmitReportV3(page, opts = {}) {
  const projectId = opts.projectId ?? '774';
  await page.fill('#projectId', projectId);
  await page.fill('#workDescription', 'GB90 E2E 測試施工內容');
  if (opts.compress === false) {
    await page.uncheck('#compressImages');
  } else {
    await page.check('#compressImages');
  }
  if (opts.sitePaths?.length) {
    await page.setInputFiles('#sitePhotos', opts.sitePaths);
  }
  if (opts.problemPaths?.length) {
    await page.setInputFiles('#problemPhotos', opts.problemPaths);
  }
  await page.click('#submit-button');
}

export async function clearReportV3Idb(page) {
  await page.evaluate(async () => {
    const cfg = window.__REPORT_V3_CONFIG__;
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(cfg.IDB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  });
}

export async function readGb90LastGasPhotos(page) {
  return page.evaluate(() => window.__gb90LastGasPhotos || null);
}

export async function readGb90FirebaseUploads(page) {
  return page.evaluate(() => window.__gb90LastFirebaseUploads || []);
}

export async function readGb90GasPhotoByteChecks(page) {
  return page.evaluate(() => window.__gb90LastGasPhotoByteChecks || []);
}

export async function readIdbPendingPhotos(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const cfg = window.__REPORT_V3_CONFIG__;
        const req = indexedDB.open(cfg.IDB_NAME, cfg.IDB_VER);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(cfg.IDB_STORE)) {
            db.createObjectStore(cfg.IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const tx = req.result.transaction(cfg.IDB_STORE, 'readonly');
          const g = tx.objectStore(cfg.IDB_STORE).get(cfg.IDB_KEY);
          g.onsuccess = () => {
            const rec = g.result;
            resolve(rec?.photos || null);
          };
          g.onerror = () => reject(g.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
}

/**
 * @param {string} fixtureRoot
 * @param {{ engine?: 'chromium' | 'webkit' }} [opts]
 */
export async function startReportV3E2EHost(fixtureRoot, opts = {}) {
  const engine = opts.engine ?? 'chromium';
  const { getChromium, getWebkit } = await import('./setup-playwright.mjs');
  const launcher = engine === 'webkit' ? await getWebkit() : await getChromium();
  if (!launcher) {
    throw new Error(`Playwright ${engine} is not available`);
  }
  const browser = await launcher.launch({ headless: true });
  const { server, baseUrl } = await startStaticServer(fixtureRoot);
  const context = await browser.newContext();
  return { browser, context, server, baseUrl, engine };
}

export async function closeReportV3E2EHost({ browser, server }) {
  await browser.close();
  await new Promise((r) => server.close(r));
}