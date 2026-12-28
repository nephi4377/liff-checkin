/**
 * liff-checkin 整合測試：自 Backend_GAS  canonical sandbox re-export（避免雙份漂移）
 * @see Backend_GAS tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function resolveBackendRoot() {
  if (process.env.BACKEND_GAS_ROOT) return process.env.BACKEND_GAS_ROOT;
  const candidates = [
    join(here, '../../../../Backend_GAS'),
    '/agent/repos/Backend_GAS',
    join(here, '../ci-vendor/Backend_GAS'),
  ];
  for (const c of candidates) {
    if (existsSync(join(c, 'tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs'))) return c;
  }
  return candidates[0];
}

const BACKEND_ROOT = resolveBackendRoot();
const sandboxPath = join(BACKEND_ROOT, 'tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs');
const fixturesPath = join(BACKEND_ROOT, 'tools/lv2-assistant-web/gb92-synth-fixtures.mjs');
const hasCanonical = existsSync(sandboxPath);

const backendMod = hasCanonical ? await import(pathToFileURL(sandboxPath).href) : null;
const fixturesMod = existsSync(fixturesPath) ? await import(pathToFileURL(fixturesPath).href) : null;

export const TEST_USER = fixturesMod?.TEST_USER ?? 'Utest00000000000000000000000001';
export const TEST_USER_B = fixturesMod?.TEST_USER_B ?? 'Utest00000000000000000000000002';
export const TEST_PROJECT = fixturesMod?.TEST_PROJECT ?? 'PRJ-SYNTH-GB92';
export const BRIDGE_KEY = fixturesMod?.BRIDGE_KEY ?? 'test-lv2-assistant-bridge-key';
export const GB92_SYNTH_USER_A = fixturesMod?.GB92_SYNTH_USER_A ?? TEST_USER;
export const GB92_SYNTH_USER_B = fixturesMod?.GB92_SYNTH_USER_B ?? TEST_USER_B;
export const GB92_SYNTH_PROJECT_A = fixturesMod?.GB92_SYNTH_PROJECT_A ?? TEST_PROJECT;
export const GB92_SYNTH_PROJECT_B = fixturesMod?.GB92_SYNTH_PROJECT_B ?? 'PRJ-OTHER-GB92';

export function backendGasRoot() {
  return backendMod ? backendMod.backendGasRoot() : BACKEND_ROOT;
}

export function backendGasAvailable() {
  return (
    !!backendMod &&
    backendMod.backendGasAvailable()
  );
}

function delegate(name) {
  return (...args) => {
    if (!backendMod) throw new Error(`Backend sandbox missing at ${sandboxPath}`);
    return backendMod[name](...args);
  };
}

export const parseGasJsonOutput = delegate('parseGasJsonOutput');
export const metaGet = delegate('metaGet');
export const metaSet = delegate('metaSet');
export const bindDropboxForJob = delegate('bindDropboxForJob');
export const attachForJob = delegate('attachForJob');
export const loadLv2Sandbox = delegate('loadLv2Sandbox');