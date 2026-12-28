/**
 * GB-95：讀取已提交的 parity manifest，供 CI 在無 Backend_GAS sibling 時仍驗雜湊。
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const libDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(libDir, '../..');

const MANIFEST_REL = 'modules/projects/data/esign-parity-manifest.json';

export function loadEsignParityManifest() {
  const path = join(repoRoot, MANIFEST_REL);
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function sha256CanonicalJsonFile(absPath) {
  const json = JSON.parse(readFileSync(absPath, 'utf8'));
  return createHash('sha256').update(JSON.stringify(json), 'utf8').digest('hex');
}

export function manifestEntryForFrontRelPath(manifest, frontRelFromRepoRoot) {
  return (manifest.templates || []).find((t) => t.frontend_path === frontRelFromRepoRoot);
}

export function assertFrontMatchesManifest(entry, frontAbsPath, { role = 'frontend' } = {}) {
  const hash = sha256CanonicalJsonFile(frontAbsPath);
  if (entry.sha256) {
    if (hash !== entry.sha256) {
      throw new Error(
        `${entry.id}: ${role} hash ${hash} !== manifest ${entry.sha256}`
      );
    }
    return hash;
  }
  const expected =
    role === 'backend' && entry.backend_sha256
      ? entry.backend_sha256
      : entry.frontend_sha256;
  if (!expected || hash !== expected) {
    throw new Error(
      `${entry.id}: ${role} hash ${hash} !== manifest ${expected || '(missing)'}`
    );
  }
  return hash;
}

export function tryReadBackendSibling(entry, backendRepoDirs) {
  for (const dir of backendRepoDirs) {
    const p = join(repoRoot, dir, entry.backend_path);
    if (existsSync(p)) return p;
  }
  return null;
}

export const DEFAULT_BACKEND_REPO_DIRS = [
  process.env.ESIGN_BACKEND_REPO_DIR,
  '../Backend_GAS',
  '../backend_gas',
].filter(Boolean);