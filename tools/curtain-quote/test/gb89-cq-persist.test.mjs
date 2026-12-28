import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, it } from 'node:test';
import { CQ_DIR, loadPublicEngine } from './gb89-acceptance-harness.mjs';

function createMockLocalStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem(k, v) {
      data[k] = String(v);
    },
    removeItem(k) {
      delete data[k];
    },
  };
}

function loadPersistWithStorage(store) {
  const engine = loadPublicEngine();
  const localStorage = createMockLocalStorage(store);
  const sandbox = {
    globalThis: {
      CQ_PRICING_PARAMS: engine.P,
      localStorage,
    },
    localStorage,
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(CQ_DIR, 'cq-persist.js'), 'utf8'), sandbox);
  return { PERSIST: sandbox.globalThis.CQ_PERSIST, store: localStorage.data };
}

function sampleState(engine) {
  const s = engine.CFG.createDefaultState();
  s.quoteTitle = '單元測試草稿';
  s.windows = [engine.CFG.createWindow({ curtainTypeId: 'fabric_drape', openingWidthCm: 210, openingHeightCm: 229 })];
  return s;
}

describe('GB-89 cq-persist 獨立備份（嚴格讀取）', () => {
  const engine = loadPublicEngine();

  it('既有備份為無效 JSON 時中止且不修改 raw', () => {
    const key = 'cq_curtain_draft_archives_v1';
    const corrupt = '{not-json!!!';
    const { PERSIST, store } = loadPersistWithStorage({ [key]: corrupt });
    const res = PERSIST.appendIndependentArchive(sampleState(engine));
    assert.equal(res.ok, false);
    assert.match(res.message, /損壞|解析/);
    assert.equal(store[key], corrupt);
  });

  it('既有備份為非陣列時中止且不修改 raw', () => {
    const key = 'cq_curtain_draft_archives_v1';
    const bad = JSON.stringify({ bad: 1 });
    const { PERSIST, store } = loadPersistWithStorage({ [key]: bad });
    const res = PERSIST.appendIndependentArchive(sampleState(engine));
    assert.equal(res.ok, false);
    assert.match(res.message, /非陣列/);
    assert.equal(store[key], bad);
  });

  it('正常追加備份後 strict 讀回含新 id', () => {
    const { PERSIST } = loadPersistWithStorage({});
    const res = PERSIST.appendIndependentArchive(sampleState(engine));
    assert.equal(res.ok, true);
    const strict = PERSIST.readArchivesListStrict();
    assert.equal(strict.ok, true);
    assert.equal(strict.archives.length, 1);
    assert.equal(strict.archives[0].id, res.id);
  });
});