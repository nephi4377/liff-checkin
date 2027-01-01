/**
 * liff-checkin 整合測試：本機 BACKEND_GAS_ROOT → Backend canonical vm；
 * CI（GB92_CI_PUBLIC_FIXTURE=1）→ 公開 fixture，不 checkout 私倉。
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, '../fixtures');

function usePublicFixture() {
  const v = process.env.GB92_CI_PUBLIC_FIXTURE;
  return v === '1' || v === 'true';
}

function resolveBackendRoot() {
  if (process.env.BACKEND_GAS_ROOT) return process.env.BACKEND_GAS_ROOT;
  const candidates = [join(here, '../../../../Backend_GAS'), '/agent/repos/Backend_GAS'];
  for (const c of candidates) {
    if (existsSync(join(c, 'tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs'))) return c;
  }
  return candidates[0];
}

const BACKEND_ROOT = resolveBackendRoot();
const sandboxPath = join(BACKEND_ROOT, 'tools/lv2-assistant-web/gb92-gas-vm-sandbox.mjs');
const backendFixturesPath = join(BACKEND_ROOT, 'tools/lv2-assistant-web/gb92-synth-fixtures.mjs');
const publicFixturesPath = join(fixturesDir, 'gb92-synth-fixtures.mjs');
const hasCanonical = !usePublicFixture() && existsSync(sandboxPath);

const publicMod = usePublicFixture()
  ? await import(pathToFileURL(join(fixturesDir, 'gb92-public-integration-sandbox.mjs')).href)
  : null;

const backendMod = hasCanonical ? await import(pathToFileURL(sandboxPath).href) : null;

const fixturesPath = existsSync(backendFixturesPath) ? backendFixturesPath : publicFixturesPath;
const fixturesMod = existsSync(fixturesPath) ? await import(pathToFileURL(fixturesPath).href) : null;

const activeMod = publicMod || backendMod;

export const TEST_USER = fixturesMod?.TEST_USER ?? 'Utest00000000000000000000000001';
export const TEST_USER_B = fixturesMod?.TEST_USER_B ?? 'Utest00000000000000000000000002';
export const TEST_PROJECT = fixturesMod?.TEST_PROJECT ?? 'PRJ-SYNTH-GB92';
export const BRIDGE_KEY = fixturesMod?.BRIDGE_KEY ?? 'test-lv2-assistant-bridge-key';
export const GB92_SYNTH_USER_A = fixturesMod?.GB92_SYNTH_USER_A ?? TEST_USER;
export const GB92_SYNTH_USER_B = fixturesMod?.GB92_SYNTH_USER_B ?? TEST_USER_B;
export const GB92_SYNTH_PROJECT_A = fixturesMod?.GB92_SYNTH_PROJECT_A ?? TEST_PROJECT;
export const GB92_SYNTH_PROJECT_B = fixturesMod?.GB92_SYNTH_PROJECT_B ?? 'PRJ-OTHER-GB92';

const BACKEND_GAS_REF_LABEL = '1070cbac';

export function backendGasRoot() {
  if (publicMod) return `(public-fixture:${BACKEND_GAS_REF_LABEL})`;
  return backendMod ? backendMod.backendGasRoot() : BACKEND_ROOT;
}

export function backendGasAvailable() {
  if (usePublicFixture()) return !!publicMod;
  return !!backendMod && backendMod.backendGasAvailable();
}

export function integrationUsesPublicFixture() {
  return !!publicMod;
}

function delegate(name) {
  return (...args) => {
    if (!activeMod) {
      throw new Error(
        usePublicFixture()
          ? 'GB92 public integration fixture failed to load'
          : `Backend sandbox missing at ${sandboxPath}`,
      );
    }
    return activeMod[name](...args);
  };
}

export const parseGasJsonOutput = delegate('parseGasJsonOutput');
export const metaGet = delegate('metaGet');
export const metaSet = delegate('metaSet');
export const bindDropboxForJob = delegate('bindDropboxForJob');
export const attachForJob = delegate('attachForJob');
export const loadLv2Sandbox = delegate('loadLv2Sandbox');
export const dropboxContentHashFromBytes = (...args) => {
  if (publicMod?.dropboxContentHashFromBytes) return publicMod.dropboxContentHashFromBytes(...args);
  if (backendMod?.dropboxContentHashFromBytes) return backendMod.dropboxContentHashFromBytes(...args);
  throw new Error('dropboxContentHashFromBytes unavailable');
};