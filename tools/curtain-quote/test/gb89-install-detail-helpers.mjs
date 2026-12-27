import assert from 'node:assert/strict';

const LEGACY_SHAKU = { baseShakuIncluded: 5, perExtraShaku: 50 };

/** 從 install.detail 解析出明細拆解應加總之金額（與 formatInstallFeeDetail 規則對齊） */
export function impliedTotalFromInstallDetail(detail, mode) {
  if (!detail || detail.includes('手動覆寫')) return null;
  if (detail.includes('試算表 400＋400')) {
    let total = 800;
    const extra = detail.match(/超寬\s+(\d+)\s*元/);
    if (extra) total += Number(extra[1]);
    return total;
  }
  const base = detail.match(/基本\s+(\d+)\s*元/);
  if (base) {
    let total = Number(base[1]);
    const seg = detail.match(/超寬加收\s+(\d+)\s*段\s*×\s*(\d+)\s*元/);
    if (seg) total += Number(seg[1]) * Number(seg[2]);
    const wave = detail.match(/蛇形\s*\+(\d+)/);
    if (wave) total += Number(wave[1]);
    if (mode === 'proposal') return total;
    const shaku = detail.match(/寬\s+(\d+)\s*尺/);
    if (shaku) {
      const extraShaku = Math.max(0, Number(shaku[1]) - LEGACY_SHAKU.baseShakuIncluded);
      total += extraShaku * LEGACY_SHAKU.perExtraShaku;
      return total;
    }
    return total;
  }
  return null;
}

export function assertLegacyInstallDetailForbidden(detail, type, subtotal) {
  if (type.pricingMode === 'fabric_panel_ma') {
    assert.ok(!/基本\s+(700|800)\s*元/.test(detail), 'legacy 布紗不得用 proposal 基本費句式');
    assert.ok(detail.includes('試算表'), 'legacy 布紗應為試算表敘述');
    return;
  }
  if (type.installCategory === 'hard_blind') {
    assert.ok(!/基本\s+700\s*元/.test(detail), 'legacy 硬簾不得寫基本 700');
    assert.ok(!/基本\s+800\s*元/.test(detail), 'legacy 硬簾不得寫基本 800');
    if (subtotal < 700) assert.ok(!detail.includes('700'), 'legacy 硬簾金額<' + subtotal + ' 不得含 700');
  }
}

export function assertInstallLineConsistency(install, mode, type, label) {
  assert.ok(install, label + '：缺少安裝費列');
  assert.equal(install.unitPrice, install.subtotal, label + '：unitPrice≠subtotal');
  assert.ok(!install.detail.includes('超寬加收 0 段'), label + '：不得寫超寬 0 段');
  assert.ok(!install.detail.includes('超寬 0 元'), label + '：不得寫超寬 0 元');
  const implied = impliedTotalFromInstallDetail(install.detail, mode);
  assert.equal(
    implied,
    install.subtotal,
    label + '：明細拆解 ' + implied + ' ≠ ' + install.subtotal + '｜' + install.detail,
  );
  if (mode === 'legacy') assertLegacyInstallDetailForbidden(install.detail, type, install.subtotal);
}

export function assertCurvedInstallLine(lineItems, label) {
  const curved = lineItems.find((i) => i.key === 'curved_install');
  assert.ok(curved, label + '：應有彎軌安裝列');
  assert.equal(curved.unitPrice, curved.subtotal, label + '：彎軌 unitPrice≠subtotal');
  assert.equal(curved.subtotal, 450, label + '：彎軌應 450');
  assert.match(curved.detail, /彎軌/);
}