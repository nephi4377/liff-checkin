const fs = require('fs');
const path = require('path');

const defaultFixture = path.join(__dirname, 'fixtures/budget_context_auditor_minimal.json');
const jsonPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultFixture;

try {
  if (!fs.existsSync(jsonPath)) {
    throw new Error('找不到 JSON：' + jsonPath + '（可傳入路徑，例：node tools/test_auditor.js ./my.json）');
  }
  const jsonStr = fs.readFileSync(jsonPath, 'utf8');
  const data = JSON.parse(jsonStr);

  console.log('JSON 讀取成功, total items:', data.items.length);
  const appData = data;

  const items = appData.items || [];

  const zones = {};
  items.forEach((it) => {
    const z = it.zone || '未分類區域';
    if (!zones[z]) zones[z] = [];
    zones[z].push(it);
  });

  Object.keys(zones).forEach((zName) => {
    zones[zName].forEach((item) => {
      const isVerified = item.verification && item.verification.is_ok;
      const statusClass =
        item.completion_percent === 100
          ? 'badge-done'
          : item.completion_percent > 0
            ? 'badge-process'
            : 'badge-pending';
      const statusText =
        item.completion_percent === 100
          ? '已完工'
          : item.completion_percent > 0
            ? '施工中'
            : '等候中';

      const html = `
                <div class="item-main">
                    <div class="name">${item.name}</div>
                    <div class="spec">${item.spec || ''}</div>
                    <div class="tags">
                        <span class="tag">${item.category_tag || '未分類'}</span>
                        <span class="tag">${item.unit || ''}</span>
                    </div>
                </div>
                <div class="progress-box">
                    <div class="progress-label">${item.completion_percent || 0}%</div>
                    <input type="range" min="0" max="100" value="${item.completion_percent || 0}" 
                        oninput="updateProgress('${item.id}', this.value)">
                </div>
                <div>
                    <span class="badge ${statusClass}">${statusText}</span>
                </div>
                <div class="verify-toggle">
                    <button class="verify-btn ${isVerified ? 'active' : ''}" onclick="toggleVerify('${item.id}')">
                        <i data-lucide="${isVerified ? 'check-circle' : 'circle'}"></i> 
                        ${isVerified ? '已核對' : '標註核對'}
                    </button>
                    <div class="verify-info">${isVerified ? `${item.verification.verified_by || '系統'}<br>${item.verification.verified_at || ''}` : ''}</div>
                </div>
            `;
      if (!html.includes(item.name)) {
        throw new Error('HTML 組裝異常：' + item.id);
      }
    });
  });

  console.log('✅ 所有 HTML 組裝測試通過！沒有發生 Exception。');
} catch (e) {
  console.error('❌ Exception 發生:', e.message);
  process.exitCode = 1;
}