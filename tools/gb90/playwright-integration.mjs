/**
 * 在 Chromium 內實際跑 browser-image-compression（與 reportV3 相同 CDN 版本）
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'node:http';

const __dir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dir, '../..');
const harnessPath = join(__dir, 'browser-harness.html');

let sharpModule;

async function loadSharp() {
  if (!sharpModule) {
    const { spawnSync } = await import('node:child_process');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const d = mkdtempSync(join(tmpdir(), 'gb90-sharp-'));
    const r = spawnSync('npm', ['install', '--no-save', 'sharp@0.33.5'], { cwd: d, stdio: 'ignore' });
    if (r.status !== 0) throw new Error('sharp install failed');
    const { createRequire } = await import('node:module');
    sharpModule = createRequire(join(d, 'package.json'))('sharp');
  }
  return sharpModule;
}

function startStaticServer(fixtureRoot) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let p = req.url?.split('?')[0] || '/';
      if (p === '/') p = '/tools/gb90/browser-harness.html';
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
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${port}`,
      });
    });
  });
}

/** @returns {Promise<import('playwright').BrowserContext>} */
export async function openGb90HarnessPage(fixtureRoot) {
  const { getChromium } = await import('./setup-playwright.mjs');
  const chromium = await getChromium();
  const { server, baseUrl } = await startStaticServer(fixtureRoot);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${baseUrl}/tools/gb90/browser-harness.html`, {
    waitUntil: 'load',
    timeout: 60_000,
  });
  await page.waitForFunction(() => window.__gb90Harness, { timeout: 60_000 });
  return { browser, context, page, server, baseUrl };
}

export async function closeGb90Harness({ browser, server }) {
  await browser.close();
  await new Promise((r) => server.close(r));
}

/**
 * @param {import('playwright').Page} page
 * @param {{ baseUrl: string, relPath: string, name: string, type: string, lastModified?: number }} input
 */
export async function runHarnessOne(page, input) {
  const url = `${input.baseUrl}/fixtures/${input.relPath}`;
  return page.evaluate(
    async ({ url, name, type, lastModified }) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`fetch ${url} ${res.status}`);
      const buffer = await res.arrayBuffer();
      return window.__gb90Harness.runOne({ name, type, lastModified, buffer });
    },
    {
      url,
      name: input.name,
      type: input.type,
      lastModified: input.lastModified,
    },
  );
}

export async function runHarnessInfinityCase(page, input) {
  const url = `${input.baseUrl}/fixtures/${input.relPath}`;
  return page.evaluate(
    async ({ url, name, type }) => {
      const res = await fetch(url);
      const buffer = await res.arrayBuffer();
      return window.__gb90Harness.runInfinityEdgeCase({ buffer, name, type });
    },
    { url, name: input.name, type: input.type },
  );
}

export async function runHarnessPrepare(page, { buffer, name, type, fixtureUrl }, opts = {}) {
  if (fixtureUrl) {
    return page.evaluate(
      async ({ url, name, type, opts }) => {
        const res = await fetch(url);
        const file = new File([await res.arrayBuffer()], name, { type });
        try {
          const out = await window.__gb90Harness.prepareConstructionReportPhoto(file, {
            shouldCompress: opts.shouldCompress !== false,
          });
          const meta = await window.__gb90Harness.fileMeta(out);
          return { ok: true, meta, passthrough: out === file };
        } catch (e) {
          return {
            ok: false,
            code: e.code,
            message: e.message,
            transient: e.transient,
            name: e.name,
          };
        }
      },
      { url: fixtureUrl, name, type, opts },
    );
  }
  if (buffer.length > 64 * 1024) {
    throw new Error('runHarnessPrepare: use fixtureUrl for files >64KB');
  }
  return page.evaluate(
    async ({ buffer, name, type, opts }) => {
      const file = new File([new Uint8Array(buffer)], name, { type });
      try {
        const out = await window.__gb90Harness.prepareConstructionReportPhoto(file, {
          shouldCompress: opts.shouldCompress !== false,
        });
        const meta = await window.__gb90Harness.fileMeta(out);
        return { ok: true, meta, passthrough: out === file };
      } catch (e) {
        return {
          ok: false,
          code: e.code,
          message: e.message,
          transient: e.transient,
          name: e.name,
        };
      }
    },
    { buffer: [...buffer], name, type, opts },
  );
}

export async function runHarnessRetry(page) {
  return page.evaluate(async () => {
    let calls = 0;
    const buffer = new Uint8Array(200);
    buffer[0] = 0xff;
    buffer[1] = 0xd8;
    const file = new File([buffer], 'bad.jpg', { type: 'image/jpeg' });
    const fakeIc = async (_f, opts) => {
      calls += 1;
      if (opts.useWebWorker && calls === 1) throw new Error('Worker failed');
      if (calls < 3) throw new Error('still bad');
      const blob = await window.__gb90Harness.imageCompression(
        await (async () => {
          const c = document.createElement('canvas');
          c.width = 400;
          c.height = 300;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#336699';
          ctx.fillRect(0, 0, 400, 300);
          const b = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
          return new File([b], 'ok.jpg', { type: 'image/jpeg' });
        })(),
        opts,
      );
      return blob;
    };
    const out = await window.__gb90Harness.prepareConstructionReportPhoto(file, {
      imageCompression: fakeIc,
    });
    const meta = await window.__gb90Harness.fileMeta(out);
    return { calls, meta };
  });
}

/** @returns {Promise<{ browser, context, page, server, baseUrl }>} */
export async function openReportV3PipelineHarnessPage(fixtureRoot) {
  const { getChromium } = await import('./setup-playwright.mjs');
  const chromium = await getChromium();
  const { server, baseUrl } = await startStaticServer(fixtureRoot);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${baseUrl}/tools/gb90/report-v3-pipeline-harness.html`, {
    waitUntil: 'load',
    timeout: 60_000,
  });
  await page.waitForFunction(() => window.__gb90PipelineHarness, { timeout: 60_000 });
  return { browser, context, page, server, baseUrl };
}

export { loadSharp };