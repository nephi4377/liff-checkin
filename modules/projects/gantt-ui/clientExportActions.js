/**
 * 客人版匯出動作：列印／存圖／分享（純前端，不上傳、不自動發送）。
 */

import {
  buildClientProgressExport,
  formatClientProgressText,
  clientPayloadForbiddenToken,
} from '../gantt-engine/src/index.js';

/**
 * @param {object[]} rows
 * @param {{ projectId?: string, projectName?: string }} meta
 */
export function prepareClientExport(rows, meta = {}) {
  const payload = buildClientProgressExport(rows, meta);
  const leaked = clientPayloadForbiddenToken(payload);
  if (leaked) {
    throw new Error(`客人版仍含禁止欄位 ${leaked}`);
  }
  return {
    payload,
    text: formatClientProgressText(payload),
  };
}

/**
 * 打開列印視窗（人自己按列印；不自動發訊）。
 * @param {ReturnType<typeof buildClientProgressExport>} payload
 * @param {{ openFn?: typeof window.open }} [opts]
 */
export function printClientProgress(payload, opts = {}) {
  const openFn = opts.openFn || (typeof window !== 'undefined' ? window.open : null);
  if (!openFn) return { ok: false, reason: 'no-window' };

  const html = buildPrintHtml(payload);
  // 不可把 noopener 放進 window.open features：多數瀏覽器會因此回傳 null，
  // 即使分頁已開，也無法寫入內容／呼叫 print（Codex P2）。
  const w = openFn('', '_blank');
  if (!w) return { ok: false, reason: 'popup-blocked' };
  try {
    w.opener = null;
  } catch (_) {
    /* 少數環境只讀 opener，略過 */
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  try {
    w.focus();
    w.print();
  } catch (_) {
    /* 人可手動列印 */
  }
  return { ok: true };
}

/**
 * @param {ReturnType<typeof buildClientProgressExport>} payload
 */
export function buildPrintHtml(payload) {
  const p = payload || buildClientProgressExport([]);
  const rows = (p.rows || [])
    .map((r) => {
      const range =
        r.plannedStart && r.plannedEnd
          ? `${escapeHtml(r.plannedStart)}～${escapeHtml(r.plannedEnd)}`
          : '（未排）';
      const days = r.calendarDays != null ? String(r.calendarDays) : '—';
      return `<tr>
        <td>${escapeHtml(r.phase || '未分類')}</td>
        <td>${escapeHtml(r.trade || '—')}</td>
        <td>${escapeHtml(r.name || '—')}</td>
        <td>${range}</td>
        <td>${escapeHtml(r.status || '未完成')}</td>
        <td>${escapeHtml(days)}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8" />
<title>${escapeHtml(p.title || '施工進度表（客人版）')}</title>
<style>
  body{font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;color:#1c1917;padding:24px;}
  h1{font-size:1.25rem;margin:0 0 .35rem;}
  .meta{color:#57534e;font-size:.9rem;margin-bottom:1rem;}
  table{width:100%;border-collapse:collapse;font-size:.9rem;}
  th,td{border:1px solid #d6d3d1;padding:.45rem .55rem;text-align:left;}
  th{background:#f5f5f4;}
  .notice{margin-top:1rem;font-size:.8rem;color:#78716c;}
  @media print{body{padding:0}}
</style></head><body>
  <h1>${escapeHtml(p.title || '施工進度表（客人版）')}</h1>
  <div class="meta">
    ${p.projectName || p.projectId ? `案件：${escapeHtml(p.projectName || '')}${p.projectId ? `（${escapeHtml(p.projectId)}）` : ''}<br/>` : ''}
    ${p.exportedAt ? `匯出日：${escapeHtml(p.exportedAt)}` : ''}
  </div>
  <table>
    <thead><tr><th>階段</th><th>工種</th><th>項目</th><th>預排</th><th>狀態</th><th>天數</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6">尚無排程</td></tr>'}</tbody>
  </table>
  <p class="notice">${escapeHtml(p.notice || '')}</p>
</body></html>`;
}

/**
 * 畫成 PNG Blob（純 canvas，無第三方、不上傳）。
 * @param {ReturnType<typeof buildClientProgressExport>} payload
 * @returns {Promise<Blob>}
 */
export async function renderClientProgressPngBlob(payload) {
  const p = payload || buildClientProgressExport([]);
  const rows = p.rows || [];
  const lineH = 30;
  const headerH = 56;
  const topMeta = 70;
  const padX = 24;
  const width = 920;
  const height = Math.max(180, topMeta + headerH + rows.length * lineH + 64);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('無法建立圖面');

  ctx.fillStyle = '#fffefb';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#1c1917';
  ctx.font = 'bold 22px "Noto Sans TC","PingFang TC",sans-serif';
  ctx.fillText(p.title || '施工進度表（客人版）', padX, 32);

  ctx.font = '14px "Noto Sans TC","PingFang TC",sans-serif';
  ctx.fillStyle = '#57534e';
  const metaLine = [
    p.projectName || p.projectId
      ? `案件：${p.projectName || ''}${p.projectId ? `（${p.projectId}）` : ''}`
      : '',
    p.exportedAt ? `匯出日：${p.exportedAt}` : '',
  ]
    .filter(Boolean)
    .join(' ｜ ');
  if (metaLine) ctx.fillText(metaLine, padX, 54);

  const cols = [
    { key: 'phase', label: '階段', x: padX, w: 90 },
    { key: 'trade', label: '工種', x: padX + 90, w: 130 },
    { key: 'name', label: '項目', x: padX + 220, w: 200 },
    { key: 'range', label: '預排', x: padX + 420, w: 220 },
    { key: 'status', label: '狀態', x: padX + 640, w: 100 },
    { key: 'days', label: '天數', x: padX + 740, w: 80 },
  ];

  const tableTop = topMeta;
  ctx.fillStyle = '#f5f5f4';
  ctx.fillRect(padX - 8, tableTop, width - padX * 2 + 16, lineH);
  ctx.fillStyle = '#1c1917';
  ctx.font = 'bold 13px "Noto Sans TC","PingFang TC",sans-serif';
  for (const c of cols) ctx.fillText(c.label, c.x, tableTop + 20);

  ctx.font = '13px "Noto Sans TC","PingFang TC",sans-serif';
  rows.forEach((r, i) => {
    const y = tableTop + lineH + i * lineH + 20;
    const range =
      r.plannedStart && r.plannedEnd
        ? `${r.plannedStart}～${r.plannedEnd}`
        : '（未排）';
    const vals = {
      phase: r.phase || '未分類',
      trade: r.trade || '—',
      name: r.name || '—',
      range,
      status: r.status || '未完成',
      days: r.calendarDays != null ? String(r.calendarDays) : '—',
    };
    ctx.fillStyle = i % 2 ? '#fafaf9' : '#fffefb';
    ctx.fillRect(padX - 8, tableTop + lineH + i * lineH, width - padX * 2 + 16, lineH);
    ctx.fillStyle = '#1c1917';
    for (const c of cols) {
      ctx.fillText(clipText(ctx, vals[c.key], c.w - 8), c.x, y);
    }
  });

  ctx.fillStyle = '#78716c';
  ctx.font = '12px "Noto Sans TC","PingFang TC",sans-serif';
  const noticeY = tableTop + lineH * (rows.length + 1) + 28;
  wrapText(ctx, p.notice || '', padX, noticeY, width - padX * 2, 16);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('存圖失敗'))), 'image/png');
  });
  return blob;
}

/**
 * 觸發本機下載 PNG。
 * @param {Blob} blob
 * @param {string} filename
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'client-progress.png';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * 分享文字或圖檔；不支援則回傳需走剪貼簿。
 * @param {{ title?: string, text: string, file?: File }} input
 */
export async function shareClientProgress(input) {
  const title = input.title || '施工進度表（客人版）';
  const text = input.text || '';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      if (input.file && typeof navigator.canShare === 'function') {
        const data = { files: [input.file], title, text };
        if (navigator.canShare(data)) {
          await navigator.share(data);
          return { ok: true, mode: 'file' };
        }
      }
      await navigator.share({ title, text });
      return { ok: true, mode: 'text' };
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: false, mode: 'cancelled' };
      /* fall through to clipboard */
    }
  }
  return { ok: false, mode: 'clipboard-fallback', text };
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clipText(ctx, text, maxW) {
  const t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  let out = t;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapText(ctx, text, x, y, maxW, lineH) {
  const chars = String(text || '').split('');
  let line = '';
  let yy = y;
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = ch;
      yy += lineH;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, yy);
}
