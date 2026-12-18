/**
 * 施工照壓字試用頁：畫面操作綁定
 */
import {
  todayTaipeiDateString,
  validateImageFile,
  formatBytes,
  loadStoredSettings,
  saveStoredSettings,
  DEFAULT_API_BASE,
  testHealth,
  requestWatermark,
  mapErrorToPlainMessage,
  PRESETS,
} from './watermark-client.js';

const $ = (id) => document.getElementById(id);

const state = {
  file: null,
  objectUrl: null,
  resultUrl: null,
  resultBlob: null,
  busy: false,
};

function setStatus(text, kind = '') {
  const el = $('statusLine');
  if (!el) return;
  el.textContent = text || '';
  el.dataset.kind = kind;
}

function setError(text) {
  const el = $('errorBox');
  if (!el) return;
  if (!text) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

function setBusy(busy, label) {
  state.busy = busy;
  const btn = $('btnWatermark');
  const healthBtn = $('btnHealth');
  if (btn) {
    btn.disabled = busy || !state.file;
    btn.textContent = busy ? label || '處理中…請稍候' : '開始壓字';
  }
  if (healthBtn) healthBtn.disabled = busy;
  const overlay = $('busyOverlay');
  if (overlay) overlay.hidden = !busy;
}

function revoke(url) {
  if (url) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
}

function showPreview(file) {
  revoke(state.objectUrl);
  state.objectUrl = URL.createObjectURL(file);
  const img = $('previewOrig');
  const empty = $('origEmpty');
  if (img) {
    img.src = state.objectUrl;
    img.hidden = false;
  }
  if (empty) empty.hidden = true;
  const meta = $('fileMeta');
  if (meta) {
    meta.textContent = `${file.name || '照片'} · ${formatBytes(file.size)}`;
  }
}

function clearResult() {
  revoke(state.resultUrl);
  state.resultUrl = null;
  state.resultBlob = null;
  const img = $('previewResult');
  const empty = $('resultEmpty');
  const dl = $('btnDownload');
  if (img) {
    img.removeAttribute('src');
    img.hidden = true;
  }
  if (empty) empty.hidden = false;
  if (dl) {
    dl.hidden = true;
    dl.removeAttribute('href');
  }
}

function showResult(blob) {
  clearResult();
  state.resultBlob = blob;
  state.resultUrl = URL.createObjectURL(blob);
  const img = $('previewResult');
  const empty = $('resultEmpty');
  const dl = $('btnDownload');
  if (img) {
    img.src = state.resultUrl;
    img.hidden = false;
  }
  if (empty) empty.hidden = true;
  if (dl) {
    const ext = (blob.type || '').includes('png') ? 'png' : 'jpg';
    const date = ($('fieldDate')?.value || todayTaipeiDateString()).replace(/[^\d-]/g, '');
    const pid = ($('fieldProjectId')?.value || 'photo').trim() || 'photo';
    dl.href = state.resultUrl;
    dl.download = `watermark_${pid}_${date}.${ext}`;
    dl.hidden = false;
  }
}

function onFileChosen(file) {
  setError('');
  clearResult();
  const check = validateImageFile(file);
  if (!check.ok) {
    state.file = null;
    setBusy(false);
    setError(check.message);
    setStatus('選圖失敗', 'bad');
    $('btnWatermark').disabled = true;
    return;
  }
  state.file = file;
  showPreview(file);
  setStatus('已選好照片，填完欄位後按「開始壓字」', 'ok');
  $('btnWatermark').disabled = false;
}

function readFormFields() {
  const presetEl = document.querySelector('input[name="preset"]:checked');
  return {
    preset: presetEl?.value || PRESETS[0],
    date: $('fieldDate')?.value || '',
    project_id: $('fieldProjectId')?.value || '',
    project_name: $('fieldProjectName')?.value || '',
    work_type: $('fieldWorkType')?.value || '',
    caption: $('fieldCaption')?.value || '',
  };
}

function readApiSettings() {
  return {
    apiBase: $('fieldApiBase')?.value || '',
    apiToken: $('fieldApiToken')?.value || '',
  };
}

function persistApiSettings() {
  const { apiBase, apiToken } = readApiSettings();
  saveStoredSettings({ apiBase, apiToken });
}

async function onHealth() {
  setError('');
  persistApiSettings();
  setBusy(true, '測試連線中…');
  setStatus('正在測試連線…', '');
  const { apiBase } = readApiSettings();
  const result = await testHealth({ apiBase });
  setBusy(false);
  if (result.ok) {
    setStatus(result.message, 'ok');
  } else {
    setStatus('連線測試失敗', 'bad');
    setError(result.message || mapErrorToPlainMessage(result));
  }
}

async function onWatermark() {
  setError('');
  clearResult();
  persistApiSettings();
  if (!state.file) {
    setError('請先選一張照片。');
    return;
  }
  setBusy(true, '壓字處理中…約數秒到十幾秒');
  setStatus('正在壓字，請稍候（畫面會一直顯示處理中）…', '');
  try {
    const { apiBase, apiToken } = readApiSettings();
    const out = await requestWatermark({
      apiBase,
      apiToken,
      file: state.file,
      fields: readFormFields(),
    });
    showResult(out.blob);
    setStatus(`壓字完成（約 ${formatBytes(out.size)}）。可預覽或下載。`, 'ok');
  } catch (e) {
    setStatus('壓字失敗', 'bad');
    setError(e.message || mapErrorToPlainMessage(e));
  } finally {
    setBusy(false);
  }
}

function init() {
  const date = $('fieldDate');
  if (date && !date.value) date.value = todayTaipeiDateString();

  const stored = loadStoredSettings();
  const defaultBase = DEFAULT_API_BASE || '';
  if ($('fieldApiBase')) $('fieldApiBase').value = stored.apiBase || defaultBase;
  if ($('fieldApiToken')) $('fieldApiToken').value = stored.apiToken || '';
  // 首次尚未儲存過網址時，自動展開進階區（欄位仍會帶正式預設網址）
  const advanced = $('advancedSettings');
  try {
    const rawBase = globalThis.localStorage?.getItem?.('tx-site-wm-api-base');
    if (advanced && rawBase == null) advanced.open = true;
  } catch {
    if (advanced) advanced.open = true;
  }

  const fileInput = $('fileInput');
  const dropZone = $('dropZone');

  fileInput?.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (f) onFileChosen(f);
  });

  dropZone?.addEventListener('click', () => fileInput?.click());
  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag');
  });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
  dropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag');
    const f = e.dataTransfer?.files?.[0];
    if (f) onFileChosen(f);
  });

  $('btnHealth')?.addEventListener('click', () => {
    if (!state.busy) onHealth();
  });
  $('btnWatermark')?.addEventListener('click', () => {
    if (!state.busy) onWatermark();
  });
  $('btnSaveSettings')?.addEventListener('click', () => {
    persistApiSettings();
    setStatus('已把網址與通關暗號存在這台裝置（不會寫進程式碼）', 'ok');
  });
  $('btnClearToken')?.addEventListener('click', () => {
    if ($('fieldApiToken')) $('fieldApiToken').value = '';
    saveStoredSettings({ apiToken: '' });
    setStatus('已清除本機通關暗號', 'ok');
  });

  $('btnWatermark').disabled = true;
  setStatus('請先選照片，再填案號等資料', '');
}

init();
