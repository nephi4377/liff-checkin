import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** @readonly */
export const HEIC_VERDICT = {
  DECODED_JPEG: 'decoded_to_jpeg',
  ERROR_PHOTOS_RETAINED: 'decode_error_photos_retained',
};

/**
 * @param {number[] | null | undefined} magic
 */
export function magicBytesToHex(magic) {
  if (!magic?.length) return '';
  return magic.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * 印進 CI log（固定前綴，可 grep）並回傳完整紀錄。
 * @param {'harness'|'reportV3_chromium'|'reportV3_webkit'} slot
 * @param {Record<string, unknown>} fields
 */
export function recordHeicCiEvidence(slot, fields) {
  const record = {
    slot,
    recordedAt: new Date().toISOString(),
    ...fields,
  };
  console.log(`GB90_HEIC_CI ${JSON.stringify(record)}`);
  return record;
}

/**
 * @param {() => string} getPrimaryPath
 * @param {() => string[]} extraTargets
 */
export function createGb90CiMetaStore(getPrimaryPath, extraTargets) {
  /** @param {Record<string, unknown>} partial */
  function mergeGb90CiRunMeta(partial) {
    const primary = getPrimaryPath();
    let base = {};
    try {
      base = JSON.parse(readFileSync(primary, 'utf8'));
    } catch {
      /* first write */
    }
    const next = {
      ...base,
      ...partial,
      updatedAt: new Date().toISOString(),
      githubRunId: process.env.GITHUB_RUN_ID || base.githubRunId || null,
      githubRunAttempt: process.env.GITHUB_RUN_ATTEMPT || base.githubRunAttempt || null,
    };
    const json = `${JSON.stringify(next, null, 2)}\n`;
    const targets = [primary, ...extraTargets()];
    for (const p of targets) {
      if (!p) continue;
      try {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, json);
      } catch {
        /* optional paths */
      }
    }
    return next;
  }

  function finalizeGb90CiRunMeta() {
    const primary = getPrimaryPath();
    let doc = {};
    try {
      doc = JSON.parse(readFileSync(primary, 'utf8'));
    } catch {
      doc = {};
    }
    doc.finalizedAt = new Date().toISOString();
    doc.githubRunId = process.env.GITHUB_RUN_ID || doc.githubRunId || null;
    doc.githubRunAttempt = process.env.GITHUB_RUN_ATTEMPT || doc.githubRunAttempt || null;
    const json = `${JSON.stringify(doc, null, 2)}\n`;
    const targets = [primary, ...extraTargets()];
    for (const p of targets) {
      if (!p) continue;
      try {
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, json);
      } catch {
        /* optional paths */
      }
    }
    console.log(`GB90_CI_RUN_META_JSON ${JSON.stringify(doc)}`);
    return doc;
  }

  /**
   * @param {'harness'|'reportV3_chromium'|'reportV3_webkit'} slot
   * @param {Record<string, unknown>} fields
   */
  function recordHeicAndMerge(slot, fields) {
    const record = recordHeicCiEvidence(slot, fields);
    const key =
      slot === 'harness'
        ? 'heicHarness'
        : slot === 'reportV3_chromium'
          ? 'heicReportV3Chromium'
          : 'heicReportV3Webkit';
    mergeGb90CiRunMeta({ [key]: record });
    return record;
  }

  return { mergeGb90CiRunMeta, finalizeGb90CiRunMeta, recordHeicAndMerge };
}