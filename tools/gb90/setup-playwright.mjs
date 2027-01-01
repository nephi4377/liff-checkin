import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
let pwDir;

/**
 * CI 注入 NODE_PATH 時沿用 workflow 已 `install --with-deps chromium webkit` 的目錄。
 */
export function getPlaywrightModuleDir() {
  if (process.env.NODE_PATH) {
    return process.env.NODE_PATH;
  }
  if (!pwDir) {
    pwDir = mkdtempSync(join(tmpdir(), 'gb90-playwright-'));
    spawnSync('npm', ['init', '-y'], { cwd: pwDir, stdio: 'ignore' });
    const install = spawnSync(
      'npm',
      ['install', '--no-audit', '--no-fund', 'playwright@1.60.0'],
      { cwd: pwDir, encoding: 'utf8' },
    );
    if (install.status !== 0) throw new Error(`playwright npm failed: ${install.stderr}`);
    const requireWebkit = process.env.GB90_REQUIRE_WEBKIT === '1';
    const browsers = requireWebkit ? ['chromium', 'webkit'] : ['chromium'];
    const browsersInstall = spawnSync(
      'npx',
      ['playwright', 'install', '--with-deps', ...browsers],
      { cwd: pwDir, encoding: 'utf8', stdio: 'pipe' },
    );
    if (browsersInstall.status !== 0) {
      throw new Error(`playwright browsers failed: ${browsersInstall.stderr || browsersInstall.stdout}`);
    }
  }
  return join(pwDir, 'node_modules');
}

let chromium;
let webkit;

async function loadPlaywright() {
  const modDir = getPlaywrightModuleDir();
  return import(pathToFileURL(join(modDir, 'playwright/index.mjs')).href);
}

export async function getChromium() {
  if (!chromium) {
    const pw = await loadPlaywright();
    chromium = pw.chromium;
  }
  return chromium;
}

/** @returns {Promise<import('playwright').BrowserType>} */
export async function getWebkit() {
  if (!webkit) {
    const pw = await loadPlaywright();
    webkit = pw.webkit;
  }
  return webkit;
}