import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
let pwDir;

export function getPlaywrightModuleDir() {
  if (!pwDir) {
    pwDir = mkdtempSync(join(tmpdir(), 'gb90-playwright-'));
    spawnSync('npm', ['init', '-y'], { cwd: pwDir, stdio: 'ignore' });
    const install = spawnSync(
      'npm',
      ['install', '--no-audit', '--no-fund', 'playwright@1.60.0'],
      { cwd: pwDir, encoding: 'utf8' },
    );
    if (install.status !== 0) throw new Error(`playwright npm failed: ${install.stderr}`);
    const browsers = spawnSync('npx', ['playwright', 'install', 'chromium'], {
      cwd: pwDir,
      encoding: 'utf8',
    });
    if (browsers.status !== 0) throw new Error(`playwright chromium failed: ${browsers.stderr}`);
  }
  return join(pwDir, 'node_modules');
}

let chromium;
let webkit;
let webkitInstallFailed = false;

export async function getChromium() {
  if (!chromium) {
    const modDir = getPlaywrightModuleDir();
    const pw = await import(pathToFileURL(join(modDir, 'playwright/index.mjs')).href);
    chromium = pw.chromium;
  }
  return chromium;
}

/** @returns {Promise<import('playwright').BrowserType | null>} */
export async function getWebkit() {
  if (webkitInstallFailed) return null;
  if (webkit) return webkit;
  const modDir = getPlaywrightModuleDir();
  const install = spawnSync('npx', ['playwright', 'install', 'webkit'], {
    cwd: modDir,
    encoding: 'utf8',
  });
  if (install.status !== 0) {
    webkitInstallFailed = true;
    return null;
  }
  const pw = await import(pathToFileURL(join(modDir, 'playwright/index.mjs')).href);
  webkit = pw.webkit;
  return webkit;
}