import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  loadPublicEngine,
  quoteResult,
  quoteResultLegacyDraft,
  windowResult,
} from './gb89-acceptance-harness.mjs';
import {
  assertCurvedInstallLine,
  assertInstallLineConsistency,
} from './gb89-install-detail-helpers.mjs';

const WIDTHS = [124, 140, 150, 151, 180];
const HEIGHT = 200;

function runQuote(engine, partial, mode) {
  if (mode === 'legacy') return quoteResultLegacyDraft(engine, [partial]);
  return quoteResult(engine, [partial], { installFeeMode: 'proposal' });
}

function labelOf(parts) {
  return parts.filter(Boolean).join('｜');
}

describe('GB-89 安裝費明細矩陣（全類型×模式×寬度）', () => {
  const engine = loadPublicEngine();
  const { CFG } = engine;

  it('單層直軌：各窗簾類型 legacy／proposal × 寬度門檻', () => {
    for (const t of CFG.CURTAIN_TYPES) {
      for (const mode of ['legacy', 'proposal']) {
        for (const w of WIDTHS) {
          const h = t.id === 'blind_venetian' && w === 124 ? 128 : HEIGHT;
          const partial = {
            curtainTypeId: t.id,
            openingWidthCm: w,
            openingHeightCm: h,
            trackType: 'straight',
            layerCount: 'single',
          };
          const quote = runQuote(engine, partial, mode);
          const install = quote.windows[0].lineItems.find((i) => i.key === 'install');
          assertInstallLineConsistency(
            install,
            mode,
            t,
            labelOf([t.id, mode, '直軌', w + 'cm']),
          );
        }
      }
    }
  });

  it('雙層（布簾／紗簾／穿透／蛇行）：安裝列明細與金額一致', () => {
    const doubleTypes = ['fabric_drape', 'fabric_sheer', 'fabric_sheer_light', 'fabric_wave'];
    for (const typeId of doubleTypes) {
      const t = CFG.getTypeById(typeId);
      for (const mode of ['legacy', 'proposal']) {
        for (const w of [140, 150, 151, 180]) {
          const partial = {
            curtainTypeId: typeId,
            openingWidthCm: w,
            openingHeightCm: HEIGHT,
            layerCount: 'double',
            trackType: 'straight',
          };
          const quote = runQuote(engine, partial, mode);
          const install = quote.windows[0].lineItems.find((i) => i.key === 'install');
          assertInstallLineConsistency(
            install,
            mode,
            t,
            labelOf([typeId, mode, '雙層', w + 'cm']),
          );
        }
      }
    }
  });

  it('彎軌（碼計價布紗）：彎軌加價獨立列且安裝主列明細仍一致', () => {
    const curvedTypes = ['fabric_drape', 'fabric_sheer', 'fabric_wave'];
    for (const typeId of curvedTypes) {
      const t = CFG.getTypeById(typeId);
      for (const mode of ['legacy', 'proposal']) {
        for (const w of [140, 151, 180]) {
          const partial = {
            curtainTypeId: typeId,
            openingWidthCm: w,
            openingHeightCm: HEIGHT,
            trackType: 'curved',
            layerCount: 'single',
          };
          const quote = runQuote(engine, partial, mode);
          const items = quote.windows[0].lineItems;
          const install = items.find((i) => i.key === 'install');
          assertInstallLineConsistency(
            install,
            mode,
            t,
            labelOf([typeId, mode, '彎軌', w + 'cm']),
          );
          assertCurvedInstallLine(items, labelOf([typeId, mode, '彎軌', w + 'cm']));
        }
      }
    }
  });

  it('剛好 150cm：proposal／legacy 布簾僅基本費敘述、無超寬 0', () => {
    const t = CFG.getTypeById('fabric_drape');
    for (const mode of ['legacy', 'proposal']) {
      const quote = runQuote(
        engine,
        { curtainTypeId: 'fabric_drape', openingWidthCm: 150, openingHeightCm: HEIGHT },
        mode,
      );
      const install = quote.windows[0].lineItems.find((i) => i.key === 'install');
      assert.equal(install.subtotal, 800);
      assertInstallLineConsistency(install, mode, t, 'fabric_drape 150cm ' + mode);
      assert.ok(!install.detail.includes('超寬'), '150cm 不得出現超寬字樣');
    }
    const propHard = windowResult(engine, {
      curtainTypeId: 'blind_venetian',
      openingWidthCm: 150,
      openingHeightCm: HEIGHT,
      installFeeMode: 'proposal',
    });
    const propInst = propHard.lineItems.find((i) => i.key === 'install');
    assert.ok(!propInst.detail.includes('超寬'), 'proposal 硬簾 150cm 無超寬段');
  });

  it('151cm 起：proposal 布簾明細含超寬段且拆解=850', () => {
    const t = CFG.getTypeById('fabric_drape');
    const quote = quoteResult(
      engine,
      [{ curtainTypeId: 'fabric_drape', openingWidthCm: 151, openingHeightCm: HEIGHT }],
      { installFeeMode: 'proposal' },
    );
    const install = quote.windows[0].lineItems.find((i) => i.key === 'install');
    assert.equal(install.subtotal, 850);
    assertInstallLineConsistency(install, 'proposal', t, 'fabric_drape 151 proposal');
    assert.match(install.detail, /超寬加收 1 段/);
  });
});