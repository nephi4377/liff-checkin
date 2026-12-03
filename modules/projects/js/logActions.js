/*
* =============================================================================
* 檔案名稱: logActions.js
* 專案名稱: 專案日誌管理主控台
* 版本: v1.0
* 說明: 專門處理「施工日誌」卡片上的所有互動事件，如編輯、照片管理等。
* =============================================================================
*/

import { state } from './state.js'; // 同一層
// [v547.0 修正] 將相對路徑改為絕對路徑，並合併重複的 import
import { logToPage, extractDriveFileId, showGlobalNotification } from '/shared/js/utils.js';
import { buildPhotoGrid, _buildLogCard } from './ui.js'; // 同一層
import { buildAiAnalysisHtml } from './siteReportAiUi.js';
import { request as apiRequest } from './projectApi.js'; // [v317.0 API化] 引入新的統一請求函式
import {
  buildLogsEmptyStateHtml,
  planLogsEmptyStateOnCreate,
} from './consoleLoadHelpers.js';

/** 處理文字編輯 */
export function handleEditText(logId) {
    const contentDiv = document.getElementById('content-' + logId);
    const btnBox = contentDiv.closest('.card').querySelector('.button-group');
    const originalButtons = Array.from(btnBox.childNodes);

    contentDiv.dataset.originalContent = contentDiv.innerText;
    contentDiv.contentEditable = true; contentDiv.focus();
    contentDiv.style.cssText += 'border:1px solid #3b82f6;padding:.5rem;border-radius:.25rem;background:#f9fafb';

    const bCancel = document.createElement('button'); bCancel.textContent = '取消'; bCancel.style.background = '#6b7280';
    bCancel.onclick = () => handleCancelEdit(logId, originalButtons);
    const bSave = document.createElement('button'); bSave.textContent = '儲存文字'; bSave.style.background = '#16a34a';
    bSave.onclick = () => handleSaveText(logId, originalButtons);
    btnBox.innerHTML = ''; btnBox.appendChild(bCancel); btnBox.appendChild(bSave);
}

/** 取消文字編輯 */
function handleCancelEdit(logId, originalButtons) {
    const contentDiv = document.getElementById('content-' + logId);
    const btnBox = contentDiv.closest('.card').querySelector('.button-group');
    contentDiv.contentEditable = false; contentDiv.style.border = 'none'; contentDiv.style.padding = '0'; contentDiv.style.background = 'transparent';
    contentDiv.innerText = contentDiv.dataset.originalContent;
    btnBox.innerHTML = '';
    originalButtons.forEach(b => btnBox.appendChild(b));
}

/** 儲存文字變更 */
function handleSaveText(logId, originalButtons) {
    const contentDiv = document.getElementById(`content-${logId}`);
    if (!contentDiv) return;

    const newText = contentDiv.innerText.trim();
    const btnBox = contentDiv.closest('.card')?.querySelector('.button-group');

    // 【⭐️ 核心修正 1/3：執行樂觀更新，立即還原 UI ⭐️】
    // 1. 立即將新內容更新到畫面上
    contentDiv.innerText = newText;
    // 2. 立刻將 UI 切換回正常瀏覽模式
    contentDiv.contentEditable = false;
    contentDiv.style.cssText = 'white-space: pre-wrap; margin-top: 0.75rem;';
    if (btnBox) {
        btnBox.innerHTML = '';
        originalButtons.forEach(b => btnBox.appendChild(b));
    }

    // 【⭐️ 核心修正 2/3：立即更新本地快取 ⭐️】
    const CACHE_KEY = `project_data_${state.projectId}_${state.currentUserId}`;
    const cachedItem = localStorage.getItem(CACHE_KEY);
    if (cachedItem) {
        const cacheData = JSON.parse(cachedItem);
        const logToUpdate = cacheData.data.dailyLogs.find(log => log.LogID === logId);
        if (logToUpdate) {
            logToUpdate.Content = newText;
            localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
            logToPage(`[Cache] 已樂觀更新日誌 ${logId} 的文字內容。`);
        }
    }

    // 【⭐️ 核心修正 3/3：在背景執行後端同步 ⭐️】
    // [架構重構 v5.0] 統一呼叫 postTask
    apiRequest({ // [v317.0 API化] 改為使用統一請求函式
        action: 'updateLogText',
        payload: { id: logId, content: newText, userId: state.currentUserId, userName: state.currentUserName }
    })
        .then(result => {
            if (result.success) {
                showGlobalNotification(result.message || '文字已成功更新！', 5000, 'success');
            } else {
                showGlobalNotification(`文字更新失敗: ${result.error || '未知錯誤'}`, 8000, 'error');
            }
        })
        .catch(error => showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error'));
}

/** 開啟照片管理視窗 */
export function openPhotoModal(logId, photoLinksCsv) {
    state.currentEditingLogId = logId;
    const modal = document.getElementById('photo-modal');
    const grid = document.getElementById('modal-photo-grid-container');
    grid.innerHTML = '';
    const links = photoLinksCsv ? photoLinksCsv.split(',').map(v => v.trim()).filter(Boolean) : [];
    if (links.length) {
        links.forEach(link => {
            const item = document.createElement('div'); item.className = 'modal-photo-item'; item.dataset.link = link;
            const img = document.createElement('img');
            const id = extractDriveFileId(link); // [v407.0 修正] 改為呼叫新的函式
            img.src = id ? (`https://drive.google.com/thumbnail?id=${id}&sz=w300`) : link;
            img.loading = 'lazy';
            const select = document.createElement('input');
            select.type = 'checkbox';
            select.className = 'modal-photo-select';
            select.title = '勾選後可搬到別案';
            select.setAttribute('aria-label', '勾選此照片以便搬到別案');
            select.addEventListener('change', () => {
                item.classList.toggle('selected', select.checked);
            });
            const del = document.createElement('button');
            del.type = 'button'; // [問題1 修正] 避免觸發 form submit 導致頁面重整
            del.className = 'delete-photo-btn';
            del.innerHTML = '&times;';
            del.title = '標記刪除（進回收）';
            del.setAttribute('aria-label', '標記刪除此照片（進回收）');
            del.onclick = () => {
                if (item.classList.contains('deleted')) {
                    item.style.opacity = '1';
                    item.classList.remove('deleted');
                    return;
                }
                if (!confirm('確定將此照片移入回收？\n（Drive 垃圾桶／Dropbox 回收夾，不是永久刪除）')) return;
                item.style.opacity = '.3';
                item.classList.add('deleted');
                select.checked = false;
                item.classList.remove('selected');
            };
            item.appendChild(select); item.appendChild(img); item.appendChild(del); grid.appendChild(item);
        });
    } else {
        grid.innerHTML = '<p class="muted">目前沒有照片可供管理。</p>';
    }
    modal.style.display = 'flex';

    // 【⭐️ 核心修正：將檔案輸入框的建立與事件綁定邏輯，全部移至此處 ⭐️】
    // 確保每次 Modal 開啟時，都能為一個存在的 input 元素正確綁定事件。
    const fileInputId = 'modal-photo-file-input';
    let fileInput = document.getElementById(fileInputId);
    if (!fileInput) {
        fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.id = fileInputId;
        fileInput.style.display = 'none';
        fileInput.multiple = true;
        fileInput.accept = 'image/*';
        modal.appendChild(fileInput);

        // 為這個新建立的 input 綁定 change 事件
        fileInput.addEventListener('change', (e) => {
            const files = e.target.files;
            if (!files) return;

            // 呼叫一個新的輔助函式來處理預覽圖的產生
            handlePhotoPreviews(files);

            e.target.value = ''; // 清空 input，以便可以再次選擇同一個檔案
        });
    }
}

/** 關閉照片管理視窗 */
export function closePhotoModal() {
    document.getElementById('photo-modal').style.display = 'none';
    state.currentEditingLogId = null;

    // 【⭐️ 核心修正：關閉時移除動態建立的檔案輸入框，保持頁面乾淨 ⭐️】
    const fileInput = document.getElementById('modal-photo-file-input');
    if (fileInput) {
        fileInput.remove();
    }
}

/**
 * [新增] 處理儲存照片的變更
 */
export function handleSavePhotos() {
    const btn = document.getElementById('save-photos-button');
    if (!btn) return;

    btn.disabled = true;
    btn.textContent = '儲存中...';

    const grid = document.getElementById('modal-photo-grid-container');
    if (!grid) {
        showGlobalNotification('錯誤：找不到照片容器。', 5000, 'error');
        return;
    }

    // 1. 收集要保留的舊照片連結
    const keepLinks = Array.from(grid.querySelectorAll('.modal-photo-item:not(.new-upload):not(.deleted)'))
        .map(item => item.dataset.link);

    // 2. 收集新上傳的 Base64 照片資料
    // [v603.0 核心修正] 將 Base64 字串轉換為後端 _manageProjectFiles_ 函式預期的物件格式。
    // 後端預期格式為 { data: string, type: string, name: string }
    const newUploads = Array.from(grid.querySelectorAll('.modal-photo-item.new-upload:not(.deleted)')).map(item => {
        const fullDataUrl = item.dataset.fullUrl;
        if (!fullDataUrl) return null;
        const match = fullDataUrl.match(/^data:(image\/.+);base64,(.+)$/);
        if (!match) return null;
        return {
            data: match[2], // 純 Base64 資料
            type: match[1], // MIME 類型, e.g., 'image/jpeg'
            name: `upload_${Date.now()}.jpg` // 提供一個預設檔名
        };
    }).filter(Boolean); // 過濾掉解析失敗的 null

    // GB-29：標記刪除的舊照片改走回收 API（二次確認已在標記時做）
    const recycleLinks = Array.from(grid.querySelectorAll('.modal-photo-item.deleted:not(.new-upload)'))
        .map(item => item.dataset.link)
        .filter(Boolean);

    // 3. 取得當前正在編輯的日誌 ID
    const logIdToUpdate = state.currentEditingLogId; // [v359.0 核心修正] 修正屬性名稱，應為 state.currentEditingLogId
    if (!logIdToUpdate) {
        showGlobalNotification('錯誤：找不到當前編輯的日誌 ID，無法儲存。', 5000, 'error');
        btn.disabled = false;
        btn.textContent = '儲存變更';
        return;
    }

    // 4. 關閉 Modal 並在背景執行後端同步
    closePhotoModal();

    // [v362.0 核心修正] 執行樂觀更新，立即在畫面上反映變更。
    const cardToUpdate = document.getElementById(`log-${logIdToUpdate}`);
    if (cardToUpdate) {
        const photoContainer = cardToUpdate.querySelector('.photo-grid')?.parentNode;
        if (photoContainer) {
            // [v603.0] 樂觀更新時，一樣使用完整的 Data URL 來顯示預覽
            const optimisticLinks = [...keepLinks, ...newUploads];
            // 建立一個新的照片牆並替換掉舊的
            const newPhotoGrid = buildPhotoGrid(optimisticLinks);
            photoContainer.innerHTML = ''; // 清空舊照片
            photoContainer.appendChild(newPhotoGrid);
            // 為新照片綁定燈箱事件
            const images = Array.from(newPhotoGrid.querySelectorAll('img.photo-thumb'));
            images.forEach((img, index) => img.addEventListener('click', () => window.__openLightbox__(images.map(i => i.dataset.full), index)));
        }
        cardToUpdate.style.opacity = '0.7'; // 讓卡片半透明，表示正在處理中
    }

    const refreshCard = (result) => {
        const data = result && result.data;
        if (data && cardToUpdate && cardToUpdate.parentNode) {
            const finalCard = _buildLogCard(data, false);
            cardToUpdate.parentNode.replaceChild(finalCard, cardToUpdate);
        } else if (cardToUpdate) {
            cardToUpdate.style.opacity = '1';
        }
    };

    const runUploadOrKeep = () => apiRequest({
        // [核心修正] 回歸正確的 "更新" 模型，不再改變 LogID。
        action: 'updateLogPhotosWithUploads',
        payload: {
            logId: logIdToUpdate, // 明確指定要更新的 LogID
            existingLinksCsv: keepLinks.join(','), // 要保留的舊連結
            photos: newUploads, // [v603.0] 使用新的 key 'photos' 並傳遞物件陣列
            fileIdsToDelete: [], // 刪除改走 recycleLogPhotos
            projectId: state.projectId,
            projectName: state.overview.siteName || state.overview['案場名稱'] || '',
            userId: state.currentUserId,
            userName: state.currentUserName
        }
    });

    const chain = recycleLinks.length
        ? apiRequest({
            action: 'recycleLogPhotos',
            payload: {
                logId: logIdToUpdate,
                photoLinksCsv: recycleLinks.join(','),
                confirmDelete: true,
                userId: state.currentUserId,
                userName: state.currentUserName
            }
        }).then((recycleResult) => {
            if (!recycleResult.success) {
                throw new Error(recycleResult.error || recycleResult.message || '回收失敗');
            }
            if (!newUploads.length) {
                return recycleResult;
            }
            return runUploadOrKeep();
        })
        : runUploadOrKeep();

    chain
    .then(result => {
        if (result.success) {
            showGlobalNotification(result.message || '照片已成功更新！', 3000, 'success');
            refreshCard(result);
        } else {
            showGlobalNotification(`照片更新失敗: ${result.error || result.message || '未知錯誤'}`, 8000, 'error');
            if (cardToUpdate) cardToUpdate.style.opacity = '1';
        }
    })
    .catch(error => {
        showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error');
        if (cardToUpdate) cardToUpdate.style.opacity = '1';
    });
}

/** 發布日誌 */
export function handlePublish(logId) {
    const btn = document.getElementById('btn-' + logId);
    if (btn) { btn.disabled = true; btn.textContent = '發布中...'; }
    
    // [V2.1 升級] 改為呼叫 postAsyncTask，確保能取得最終結果並顯示通知
    // [架構重構 v5.0] 統一呼叫 postTask
    apiRequest({ // [v317.0 API化] 改為使用統一請求函式
        action: 'publish',
        payload: { logId: logId, newStatus: '已發布', userId: state.currentUserId, userName: state.currentUserName }
    })
        .then(result => {
            if (result.success) {
                showGlobalNotification('草稿已成功發布！', 5000, 'success');
                const card = document.getElementById('log-' + logId);
                if (card) { card.style.transition = 'opacity .5s'; card.style.opacity = '0'; setTimeout(() => card.remove(), 500); }
            } else {
                showGlobalNotification(`發布失敗: ${result.error || '未知錯誤'}`, 8000, 'error');
                if (btn) { btn.disabled = false; btn.textContent = '審核與發布'; }
            }
        })
        .catch(error => showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error'));
}

/**
 * [新增] 處理刪除日誌
 * @param {string} logId - 要刪除的日誌 ID
 */
export function handleDeleteLog(logId) {
    const card = document.getElementById('log-' + logId);
    if (card) {
        card.style.transition = 'opacity 0.5s, transform 0.5s';
        card.style.opacity = '0';
        card.style.transform = 'scale(0.95)';
        setTimeout(() => card.remove(), 500); // 動畫結束後從 DOM 移除
    }
    
    // 【⭐️ 核心修改：實作樂觀更新 (Optimistic Update) ⭐️】
    // 1. 立即更新前端快取，不等待後端回應。
    const CACHE_KEY = `project_data_${state.projectId}_${state.currentUserId}`;
    const cachedItem = localStorage.getItem(CACHE_KEY);
    if (cachedItem) {
        const cacheData = JSON.parse(cachedItem);
        const initialCount = cacheData.data.dailyLogs.length;
        cacheData.data.dailyLogs = cacheData.data.dailyLogs.filter(log => log.LogID !== logId);
        const finalCount = cacheData.data.dailyLogs.length;
        
        if (initialCount > finalCount) {
            localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
            logToPage(`[Cache] 已從快取中樂觀移除 LogID ${logId}。`);
        }
    }

    // 2. 在背景執行真正的刪除／回收操作（GB-29：confirmDelete → Dropbox 回收後再刪列）
    apiRequest({
        action: 'deleteLog',
        payload: {
            id: logId,
            logId: logId,
            confirmDelete: true,
            userId: state.currentUserId,
            userName: state.currentUserName
        }
    })
        .then(result => {
            if (result.success) {
                showGlobalNotification(result.message || `日誌 ${logId} 已移入回收。`, 5000, 'success');
                logToPage(`✅ 後端已回收／刪除日誌 ${logId}。`);
            } else {
                console.error(`❌ 後端刪除日誌 ${logId} 失敗:`, result.error || '未知錯誤');
                showGlobalNotification(`刪除失敗: ${result.error || '未知錯誤'}，請刷新頁面。`, 8000, 'error');
                logToPage(`❌ 後端刪除日誌 ${logId} 失敗。`, 'error');
            }
        })
        .catch(error => logToPage(`❌ 刪除 LogID ${logId} 時發生錯誤: ${error.message}`, 'error'));
}

/** GB-29：整則日誌改案號 */
export function handleReassignLogProject(logId) {
    const targetLogId = logId || state.currentEditingLogId;
    if (!targetLogId) {
        showGlobalNotification('找不到要改案號的日誌。', 5000, 'error');
        return;
    }
    const toProjectId = prompt('請輸入要改歸的目標案號（例如 790）：', '');
    if (toProjectId == null) return;
    const trimmed = String(toProjectId).trim();
    if (!/^\d{1,4}$/.test(trimmed)) {
        showGlobalNotification('案號格式不正確（請輸入 1～4 位數字）。', 5000, 'error');
        return;
    }
    if (String(state.projectId || '').trim() === trimmed) {
        showGlobalNotification('目標案與目前案相同。', 5000, 'error');
        return;
    }
    if (!confirm(`確定將此則日誌從 #${state.projectId} 整則改到 #${trimmed}？\n（試算表＋Dropbox 施工照＋Drive 暫存會一併改歸）`)) {
        return;
    }
    closePhotoModal();
    const card = document.getElementById('log-' + targetLogId);
    if (card) card.style.opacity = '0.7';
    apiRequest({
        action: 'reassignLogProject',
        payload: {
            logId: targetLogId,
            toProjectId: trimmed,
            toProjectName: trimmed,
            userId: state.currentUserId,
            userName: state.currentUserName
        }
    }).then((result) => {
        if (result.success) {
            showGlobalNotification(result.message || `已改歸 #${trimmed}`, 5000, 'success');
            if (card) {
                card.style.transition = 'opacity 0.4s';
                card.style.opacity = '0';
                setTimeout(() => card.remove(), 400);
            }
            const CACHE_KEY = `project_data_${state.projectId}_${state.currentUserId}`;
            const cachedItem = localStorage.getItem(CACHE_KEY);
            if (cachedItem) {
                const cacheData = JSON.parse(cachedItem);
                cacheData.data.dailyLogs = (cacheData.data.dailyLogs || []).filter((log) => log.LogID !== targetLogId);
                localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
            }
        } else {
            showGlobalNotification(`改案號失敗: ${result.error || result.message || '未知錯誤'}`, 8000, 'error');
            if (card) card.style.opacity = '1';
        }
    }).catch((error) => {
        showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error');
        if (card) card.style.opacity = '1';
    });
}

/** GB-29：勾選單張搬到別案 */
export function handleMoveSelectedPhotos() {
    const logId = state.currentEditingLogId;
    if (!logId) {
        showGlobalNotification('請先開啟要管理的日誌。', 5000, 'error');
        return;
    }
    const grid = document.getElementById('modal-photo-grid-container');
    if (!grid) return;
    const selected = Array.from(grid.querySelectorAll('.modal-photo-item:not(.new-upload):not(.deleted)'))
        .filter((item) => item.querySelector('.modal-photo-select')?.checked)
        .map((item) => item.dataset.link)
        .filter(Boolean);
    if (!selected.length) {
        showGlobalNotification('請先勾選要搬走的照片。', 4000, 'error');
        return;
    }
    const toProjectId = prompt(`已勾選 ${selected.length} 張。請輸入目標案號：`, '');
    if (toProjectId == null) return;
    const trimmed = String(toProjectId).trim();
    if (!/^\d{1,4}$/.test(trimmed)) {
        showGlobalNotification('案號格式不正確（請輸入 1～4 位數字）。', 5000, 'error');
        return;
    }
    if (!confirm(`確定將 ${selected.length} 張照片從 #${state.projectId} 搬到 #${trimmed}？`)) return;

    closePhotoModal();
    const card = document.getElementById('log-' + logId);
    if (card) card.style.opacity = '0.7';
    apiRequest({
        action: 'moveLogPhotosToProject',
        payload: {
            logId,
            toProjectId: trimmed,
            toProjectName: trimmed,
            photoLinksCsv: selected.join(','),
            userId: state.currentUserId,
            userName: state.currentUserName
        }
    }).then((result) => {
        if (result.success) {
            showGlobalNotification(result.message || '照片已搬到別案', 5000, 'success');
            if (result.data && card && card.parentNode) {
                const updated = _buildLogCard(result.data, false);
                card.parentNode.replaceChild(updated, card);
            } else if (card) {
                card.style.opacity = '1';
            }
        } else {
            showGlobalNotification(`搬移失敗: ${result.error || result.message || '未知錯誤'}`, 8000, 'error');
            if (card) card.style.opacity = '1';
        }
    }).catch((error) => {
        showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error');
        if (card) card.style.opacity = '1';
    });
}

/** 標記施工回報 AI 已人工覆核 */
export function handleMarkAiReviewed(logId, verdict) {
    if (!logId) return;
    const card = document.getElementById('log-' + logId);
    let btn = null;
    const v = String(verdict || '').trim();
    if (v) {
        btn = card && card.querySelector(`[data-action="markAiFeedback"][data-feedback="${v}"]`);
    }
    if (!btn) {
        btn = card && card.querySelector('[data-action="markAiReviewed"]');
    }
    if (btn) {
        btn.disabled = true;
        btn.textContent = '處理中…';
    }

    apiRequest({
        action: 'markSiteReportAiReviewed',
        payload: {
            logId: logId,
            userId: state.currentUserId,
            userName: state.currentUserName,
            verdict: v
        }
    })
        .then(result => {
            if (!result || !result.success) {
                throw new Error((result && result.message) || '標記失敗');
            }
            const reviewed = result.data?.AI_HumanReviewed ?? '';

            const CACHE_KEY = `project_data_${state.projectId}_${state.currentUserId}`;
            const cachedItem = localStorage.getItem(CACHE_KEY);
            if (cachedItem) {
                const cacheData = JSON.parse(cachedItem);
                const logRow = (cacheData.data.dailyLogs || []).find(l => l.LogID === logId);
                if (logRow) {
                    logRow.AI_HumanReviewed = reviewed;
                    localStorage.setItem(CACHE_KEY, JSON.stringify(cacheData));
                }
            }
            const logInState = (state.currentLogsData || []).find(l => l.LogID === logId);
            if (logInState) logInState.AI_HumanReviewed = reviewed;

            const aiWrap = card && card.querySelector('.site-ai-wrap');
            if (aiWrap && logInState) {
                aiWrap.innerHTML = buildAiAnalysisHtml(logInState, {
                    console: true,
                    logId: logId,
                    currentUserId: state.currentUserId
                });
            }
            const msg = v === 'good' ? '已標記：好' : (v === 'bad' ? '已標記：需改' : '已標記已讀');
            showGlobalNotification(msg, 3000, 'success');
        })
        .catch(err => {
            if (btn) {
                btn.disabled = false;
                btn.textContent = '標記已讀';
            }
            showGlobalNotification('標記失敗：' + err.message, 5000, 'error');
        });
}

/**
 * [新增] 觸發隱藏的檔案上傳輸入框
 */
export function triggerPhotoUpload() {
    const fileInput = document.getElementById('modal-photo-file-input'); // [核心修正] 使用 modal 專用的 ID
    if (fileInput) {
        fileInput.click();
    }
}

/**
 * [新增] 輔助函式，專門處理在 Modal 中產生照片預覽縮圖。
 * @param {FileList} files - 從 input[type=file] 選擇的檔案列表。
 */
function handlePhotoPreviews(files) {
    const grid = document.getElementById('modal-photo-grid-container');
    if (!grid) return;

    // 如果有「目前沒有照片」的提示，就移除它
    const placeholder = grid.querySelector('p.muted');
    if (placeholder) placeholder.remove();

    for (const file of files) {
        if (!file.type.startsWith('image/')) continue;

        const reader = new FileReader();
        reader.onload = (event) => {
            const fullDataUrl = event.target.result;
            const item = document.createElement('div');
            item.className = 'modal-photo-item new-upload';
            // 將完整的 Data URL (包含 data:image/... 前綴) 存入 data-full-url，用於即時預覽和後續儲存。
            item.dataset.fullUrl = fullDataUrl;
            item.innerHTML = `
                <img src="${fullDataUrl}" loading="lazy">
                <button class="delete-photo-btn" title="移除此照片">&times;</button>
            `;
            item.querySelector('.delete-photo-btn').onclick = () => item.remove();
            grid.appendChild(item);
        };
        reader.readAsDataURL(file);
    }
}

/**
 * [重構] 依工種篩選日誌 (從 scheduleActions.js 移入)
 * @param {string} workType - 要篩選的工種名稱
 */
export function filterLogsByWorkType(workType) {
    logToPage(`🔍 正在依工種「${workType || '全部'}」篩選日誌...`);

    const logsContainer = document.getElementById('logs-container');
    if (!logsContainer) return;

    const logCards = logsContainer.querySelectorAll('.card:not(.post-creator)');
    let visibleCount = 0;

    logCards.forEach(card => {
        const logId = card.id.replace('log-', '');
        const logData = state.currentLogsData.find(log => log.LogID === logId);
        const shouldShow = !workType || (logData && logData.Title && logData.Title.includes(workType));

        card.style.display = shouldShow ? 'block' : 'none';
        if (shouldShow) visibleCount++;
    });

    logToPage(`篩選完畢，共顯示 ${visibleCount} 筆相關日誌。`);

    let noResultMsg = logsContainer.querySelector('.no-logs-message');
    if (visibleCount === 0 && workType) {
        if (!noResultMsg) {
            noResultMsg = document.createElement('p');
            noResultMsg.className = 'no-logs-message muted text-center p-4';
            logsContainer.appendChild(noResultMsg);
        }
        noResultMsg.textContent = `找不到與「${workType}」相關的日誌。`;
        noResultMsg.style.display = 'block';
    } else if (noResultMsg) {
        noResultMsg.style.display = 'none';
    }
}

/**
 * [v346.0 合併] 處理建立新日誌 (從 handlers.js 移入)
 */
export function handleCreateNewPost() {
  const textarea = document.getElementById('post-creator-textarea');
  const submitBtn = document.getElementById('submit-post-btn');
  const titleSelect = document.getElementById('post-title-select');
  const photoPreviewContainer = document.getElementById('new-log-photo-preview');
  const content = textarea.value.trim();
  
  // [v605.0 核心修正] 將 Base64 字串轉換為後端 _manageProjectFiles_ 函式預期的物件格式。
  const photos = photoPreviewContainer ? Array.from(photoPreviewContainer.querySelectorAll('.photo-preview-item')).map(item => {
    const fullDataUrl = item.dataset.base64; // 預覽項目的 dataset.base64 儲存的是完整的 Data URL
    if (!fullDataUrl) return null;
    const match = fullDataUrl.match(/^data:(image\/.+);base64,(.+)$/);
    if (!match) return null;
    return {
        data: match[2], // 純 Base64 資料
        type: match[1], // MIME 類型
        name: item.dataset.name || `upload_${Date.now()}.jpg` // 從 dataset 讀取原始檔名
    };
  }).filter(Boolean) : [];

  if (!content && photos.length === 0) {
    alert('請輸入一些內容或附加照片！');
    textarea.focus();
    return;
  }

  if (!submitBtn) { console.error('無法找到發佈按鈕 (submit-post-btn)'); return; }

  submitBtn.disabled = true;
  submitBtn.textContent = '發佈中...';

  const projectId = state.projectId;
  const title = titleSelect ? titleSelect.value : '';

  const requestPayload = {
    userId: state.currentUserId || 'ConsoleUser',
    userName: state.currentUserName,
    projectId: projectId,
    projectName: state.overview.siteName || state.overview['案場名稱'] || '',
    title: title,
    content: content,
    photos: photos
  };

  const displayTitle = title
    ? `${new Date().toLocaleDateString('sv')} ${title} 進度回報 (處理中...)`
    : `${new Date().toLocaleDateString('sv')} 主控台更新 (處理中...)`;
  const optimisticLog = {
    LogID: `temp-${Date.now()}`,
    Title: displayTitle,
    Content: content,
    UserName: state.currentUserName || '管理員',
    Timestamp: new Date().toISOString(),
    // [v350.0 核心修正] 直接傳遞 Base64 陣列，而不是用逗號連接的字串。
    // 這可以避免 buildPhotoGrid 函式因 Base64 內容中的逗號而錯誤地分割單張圖片。
    PhotoLinks: photos.map(p => `data:${p.type};base64,${p.data}`) // 樂觀更新時，需要完整的 Data URL
  };

  const newCard = _buildLogCard(optimisticLog, false);
  newCard.style.opacity = '0.7';

  const logsContainer = document.getElementById('logs-container');
  const postCreator = logsContainer?.querySelector('.post-creator');
  const emptyWasVisible = !!(logsContainer && logsContainer.querySelector('.logs-empty-state'));
  if (planLogsEmptyStateOnCreate({ emptyWasVisible, outcome: 'start' }) === 'remove') {
    logsContainer.querySelectorAll('.logs-empty-state').forEach((el) => el.remove());
  }
  if (logsContainer && postCreator) {
    logsContainer.insertBefore(newCard, postCreator.nextSibling);
  }

  const restoreEmptyIfNeeded = () => {
    if (planLogsEmptyStateOnCreate({ emptyWasVisible, outcome: 'fail' }) !== 'restore') return;
    if (!logsContainer || logsContainer.querySelector('.logs-empty-state')) return;
    if (postCreator) postCreator.insertAdjacentHTML('afterend', buildLogsEmptyStateHtml());
    else logsContainer.insertAdjacentHTML('beforeend', buildLogsEmptyStateHtml());
  };

  apiRequest({ action: 'createLog', payload: requestPayload })
    .then(result => {
      if (result.success) {
        window.replaceOptimisticCard(optimisticLog.LogID, result.data);
        // 成功：空狀態維持拿掉（與 planLogsEmptyStateOnCreate success→noop 一致）
        logsContainer?.querySelectorAll('.logs-empty-state').forEach((el) => el.remove());
        showGlobalNotification(result.message || '日誌已成功建立！', 3000, 'success');
      } else {
        showGlobalNotification(`建立日誌失敗: ${result.error || '未知錯誤'}`, 8000, 'error');
        newCard.remove();
        restoreEmptyIfNeeded();
      }
    })
    .catch(error => {
      showGlobalNotification(`請求失敗: ${error.message}`, 8000, 'error');
      newCard.remove();
      restoreEmptyIfNeeded();
    });

  submitBtn.disabled = false;
  submitBtn.textContent = '發佈';
  textarea.value = '';
  if (photoPreviewContainer) photoPreviewContainer.innerHTML = '';
  if (titleSelect) titleSelect.selectedIndex = 0;
}
