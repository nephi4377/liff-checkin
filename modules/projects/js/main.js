/*
 * =============================================================================
* 檔案名稱: main.js
* 專案名稱: 專案日誌管理主控台
* 版本: v13.0 (穩定版)
* 修改時間: 2025-09-27 10:54 (Asia/Taipei)
*
* 核心功能:
* 1.  **資料處理與API串接**:
* - 透過 projectApi 模組從 Google Apps Script 後端獲取專案總覽、排程、日誌與範本資料。
* - 處理後端回傳的資料，並將其存入前端狀態變數。
* - 負責將前端的修改（如文字編輯、照片管理、排程變更）傳送回後端儲存。
*
* 2.  **UI渲染與互動**:
* - **排程管理**: 顯示多色進度條、可編輯的任務卡片列表、並可從範本新增任務。
* - **日誌顯示**: 將日誌資料渲染成卡片列表，包含照片牆。
* - **互動功能**: 提供文字即時編輯、照片管理模組 (Modal)、圖片燈箱 (Lightbox) 等功能。
*
* 3.  **效能優化**:
* - **骨架屏 (Skeleton Screen)**: 在等待API資料時，顯示頁面輪廓以改善使用者體驗。
* - **圖片懶加載 (Lazy Loading)**: 日誌中的圖片會等到滾動至可視範圍才載入。
* - **日誌分頁 (Pagination)**: 日誌列表採用前端分頁，滾動到底部時自動載入下一批，避免一次性渲染大量DOM。
* =============================================================================
 */

// [v521.0 修正] 移除多餘的 api.js 和 handlers.js 引入，並修正所有模組的相對路徑。
import { request as apiRequest } from './projectApi.js?v=26.12.01.15';
import { logToPage, showGlobalNotification } from '/shared/js/utils.js'; // [v544.0 修正] 改為絕對路徑
import {
  displaySkeletonLoader,
  displayError,
  displaySoftLoadBanner,
  clearSoftLoadBanner,
  renderLogPage,
  displayProjectInfo,
  renderPostCreator,
  _buildLogCard,
  renderCommunicationHistory,
  lazyLoadImages,
} from './ui.js?v=26.12.01.15';
import * as LogActions from './logActions.js';
import * as ScheduleActions from './scheduleActions.js';
import { state } from './state.js';
import { CONFIG } from '/shared/js/config.js'; // [v602.0 重構] 引入統一設定檔
import { initializeTaskSender, addRecipient } from '/shared/js/taskSender.js'; // [v544.0 修正] 改為絕對路徑
import {
  chooseLoadErrorMode,
  createInFlightMap,
  detectScheduleLoadFailure,
  fingerprintSchedule,
  hasUnsavedScheduleEditsState,
  humanizeProjectLoadError,
  isBrowserOffline,
} from './consoleLoadHelpers.js?v=26.12.01.15';

/** 同案同人進行中的 project GET 共用，避免背景刷新與手動重試叠打 */
const projectGetInFlight = createInFlightMap();

function projectGetKey(projectId, userId) {
  return `${projectId || ''}::${userId || ''}`;
}

/**
 * @param {string} projectId
 * @param {string} userId
 * @param {{ bypass?: boolean }} [opts] bypass=true：不 join 進行中請求（寫入後刷新）
 */
async function fetchProjectOnce(projectId, userId, opts) {
  const key = projectGetKey(projectId, userId);
  if (opts && opts.bypass) {
    projectGetInFlight.invalidate(key);
  }
  return projectGetInFlight.run(
    key,
    () =>
      apiRequest({
        action: 'project',
        payload: { id: projectId, userId },
      }),
    opts && opts.bypass ? { bypass: true } : undefined
  );
}

/**
 * 軟提示「再試一次」：只打網路，不重播 cache／skeleton，保留當前畫面與未存編輯。
 */
function makeLoadRetryHandler(projectId, userId) {
  return async () => {
    clearSoftLoadBanner();
    await refreshProjectData(false, { bypassInFlight: true, preserveOnFail: true });
  };
}

function rememberScheduleBaseline(schedule) {
  const rows = Array.isArray(schedule) ? schedule : [];
  state.scheduleBaselineFingerprint = fingerprintSchedule(rows);
  state.scheduleBaselineCount = rows.length;
}

/** 排程範本：僅「工程排程」頁的空狀態按鈕，只註冊一次 */
function ensureScheduleTemplateImportDelegation() {
  if (ensureScheduleTemplateImportDelegation.done) return;
  ensureScheduleTemplateImportDelegation.done = true;
  document.addEventListener('click', (e) => {
    const id = e.target && e.target.id;
    if (id === 'btn-import-new') ScheduleActions.showStartDatePicker('新屋案', e.target);
    if (id === 'btn-import-old') ScheduleActions.showStartDatePicker('老屋案', e.target);
  });
}

/**
 * @description 處理從後端 API (Google Apps Script) 成功獲取資料後的核心回呼函式 (Callback)。
 * 此函式是整個應用程式的入口點，負責解析後端資料，並依序觸發所有 UI 的渲染與更新。
 *
 * @param {object} data - 從後端 JSONP 傳回的資料物件，其結構應包含：
 * @param {object} [data.overview] - 專案總覽資訊，如案場名稱、起訖日期。
 * @param {Array<object>} [data.schedule] - 專案排程的任務列表。
 * @param {Array<object>} [data.dailyLogs] - 專案的每日日誌列表。
 * @param {Array<object>} [data.templates] - 可用於新增任務的範本列表。
 *
 * @returns {void} 此函式無回傳值。其主要作用是產生副作用 (Side Effect)，即更新頁面上的 DOM 元素。
 *
 * @functionality
 * 1.  將後端資料存入前端的全域變數 (currentLogsData, currentScheduleData, templateTasks)。
 * 2.  專案排程為空時，「套用範本」按鈕由 `renderSchedulePage` 在工程排程分頁顯示。
 * 3.  對排程資料進行排序 (依狀態 > 依日期)。
 * 4.  呼叫 `displaySchedule()` 渲染排程區塊。
 * 5.  將任務範本資料填充至「新增任務」下拉選單。
 * 6.  初始化日誌分頁，並呼叫 `renderLogPage()` 僅渲染第一頁的日誌。
 * 7.  若日誌總數多於一頁，則呼叫 `setupScrollListener()` 啟動無限滾動功能。
 * 8.  更新頁面主標題。
 */
/**
 * 內嵌驗收表：與 `tools/BudgetAuditor_Standalone_V2.html` 的 `?projectNo=` 一致，避免同案重複 reload。
 * @param {string} projectId
 */
function updateAuditorIframeSrc(projectId) {
  const iframe = document.getElementById('auditor-iframe');
  if (!iframe || projectId == null || String(projectId).trim() === '') return;
  const no = String(projectId).trim();
  let url;
  try {
    url = new URL('../../tools/BudgetAuditor_Standalone_V2.html', window.location.href);
  } catch {
    return;
  }
  url.searchParams.set('projectNo', no);
  const next = url.toString();
  try {
    const cur = iframe.src && iframe.src !== 'about:blank' ? new URL(iframe.src) : null;
    if (cur && cur.searchParams.get('projectNo') === no) return;
  } catch { /* 忽略，直接設 src */ }
  iframe.src = next;
}

/**
 * 統一正規化專案總覽欄位，避免不同來源欄位名造成 UI 偶發顯示「未知/未提供」。
 * @param {object} overview
 * @returns {object}
 */
function normalizeOverview(overview) {
  if (!overview || typeof overview !== 'object') return {};

  const normalized = { ...overview };
  const addressCandidates = [
    normalized['案場地址'],
    normalized.address,
    normalized['地址'],
    normalized.siteAddress
  ];
  const finalAddress = addressCandidates.find(value => String(value || '').trim());

  if (finalAddress) {
    normalized['案場地址'] = String(finalAddress).trim();
  }

  return normalized;
}

function handleDataResponse(data) {
  const logsContainer = document.getElementById('logs-container');
  // [核心修正] 在重新渲染前，先移除所有樂觀更新的臨時卡片，避免重複顯示。
  const optimisticCards = logsContainer.querySelectorAll('.card[id^="log-temp-"]');
  optimisticCards.forEach(card => card.remove());
  logToPage(`[Render] 已移除 ${optimisticCards.length} 張樂觀更新卡片。`);

  // 檢查是否已存在發文區，避免重複加入
  if (logsContainer && !logsContainer.querySelector('.post-creator')) {
    // [整理] 呼叫 ui.js 中的函式來取得 HTML，讓此處程式碼更簡潔
    logsContainer.insertAdjacentHTML('afterbegin', renderPostCreator());

    // 【⭐️ 核心修正：為發文框綁定事件 ⭐️】
    const addPhotoBtn = document.getElementById('add-photo-to-post-btn');
    const submitPostBtn = document.getElementById('submit-post-btn');
    const photoInput = document.getElementById('new-log-photos-input');

    if (addPhotoBtn) {
      addPhotoBtn.addEventListener('click', () => photoInput?.click());
    }
    if (submitPostBtn) {
      submitPostBtn.addEventListener('click', LogActions.handleCreateNewPost); // [v545.0 修正] 移除對已不存在的 Handlers 模組的呼叫
    }
    if (photoInput) {
      photoInput.onchange = (e) => {
        const files = e.target.files;
        const previewContainer = document.getElementById('new-log-photo-preview');
        if (!previewContainer) return;

        for (const file of files) {
          if (!file.type.startsWith('image/')) continue;
          const reader = new FileReader();
          reader.onload = (event) => {
            const base64String = event.target.result;
            const previewItem = document.createElement('div');
            previewItem.className = 'photo-preview-item';
            previewItem.dataset.name = file.name; // [優化] 儲存檔名
            previewItem.dataset.type = file.type; // [優化] 儲存檔案類型
            previewItem.dataset.base64 = base64String;
            previewItem.style.backgroundImage = `url(${base64String})`;
            previewItem.innerHTML = `<button type="button" class="remove-preview-btn" title="移除此照片" aria-label="移除此照片">&times;</button>`;
            previewItem.querySelector('.remove-preview-btn').onclick = () => previewItem.remove();
            previewContainer.appendChild(previewItem);
          };
          reader.readAsDataURL(file);
        }
        e.target.value = ''; // 清空 input，以便可以再次選擇同一個檔案
      };
    }
  }

  logToPage('✅ 後端回應成功');
  // 清除任何可能存在的舊錯誤訊息
  document.getElementById('status-message')?.remove();
  if (data && data.error) {
    displayError({ message: data.error });
    return;
  }

  // [v301.0 核心修正] 將 overview 的預處理邏輯移至此處，確保在存入 state 前完成。
  // 這樣可以從根本上解決因 data.overview 為 null 或 undefined，導致預處理失效的問題。
  data.overview = normalizeOverview(data.overview);

  // [v303.0 核心修正] 調整資料處理順序，確保 overview 和 schedule 的 dataReady 旗標能被一同觸發。
  // 舊的寫法將 overview 的處理放在函式末尾，可能導致依賴 'projectOverview' 的元件無法即時渲染。
  state.overview = data.overview || {};
  state.currentLogsData = data.dailyLogs || [];
  state.communicationHistory = data.communicationHistory || {};
  // 甘特新版用（卡片版不讀）；讀成功時清掉失敗旗標並記指紋防覆蓋
  state.holidays = Array.isArray(data.holidays) ? data.holidays : [];

  const scheduleFail = detectScheduleLoadFailure(data);
  if (scheduleFail.failed) {
    // 排程讀失敗 ≠ 尚無排程：空列不可當可匯入範本；也不記「成功空白」基準
    state.scheduleLoadFailed = true;
    state.scheduleLoadErrorMessage =
      humanizeProjectLoadError(scheduleFail.message, { offline: isBrowserOffline() }) ||
      scheduleFail.message;
    state.currentScheduleData = Array.isArray(data.schedule) ? data.schedule : [];
    state.templateTasks = [];
    state.scheduleBaselineFingerprint = '';
    state.scheduleBaselineCount = 0;
    logToPage(`⚠️ 排程讀取失敗：${state.scheduleLoadErrorMessage}`, 'error');
  } else {
    state.scheduleLoadFailed = false;
    state.scheduleLoadErrorMessage = '';
    state.scheduleHasUnsavedEdits = false;
    state.currentScheduleData = data.schedule || [];
    rememberScheduleBaseline(state.currentScheduleData);
    state.templateTasks = data.templates || [];
  }

  // 將所有相關的 dataReady 旗標一起設定，確保依賴它們的任務能被正確觸發
  Object.assign(state.dataReady, {
    projectOverview: true,
    projectSchedule: true,
    projectDailyLogs: true,
    projectCommunicationHistory: true,
  });

  // [v307.0 核心修正] 修正 dependencyManager 的 notify 邏輯。
  // 舊的寫法傳遞的是後端原始 key (e.g., 'overview')，但依賴註冊的是 state.dataReady 的 key (e.g., 'projectOverview')，導致無法匹配。
  // 新的寫法明確地通知所有剛剛被設為 true 的 dataReady 旗標，確保依賴它們的元件能被正確觸發。
  dependencyManager.notify([
    'projectOverview',
    'projectSchedule',
    'projectDailyLogs',
    'projectCommunicationHistory'
  ]);

  // 處理標題下拉選單
  const titleSelect = document.getElementById('post-title-select');
  if (titleSelect) {
    // [核心修正] 將選項精簡為幾個核心工程項目
    titleSelect.innerHTML = '<option value="">-- 自動產生標題 --</option>';
    const coreTrades = ['保護工程', '拆除工程', '水電工程', '泥作工程', '木作工程', '油漆工程', '系統櫃', '清潔工程', '其他事項'];
    coreTrades.forEach(trade => {
      titleSelect.innerHTML += `<option value="${trade}">${trade}</option>`;
    });
  }

  ensureScheduleTemplateImportDelegation();

  // 業務邏輯：對排程資料進行排序，規則為：1. 依狀態 (已完成 > 施工中 > 未完成) 2. 依預計開始日期
  if (Array.isArray(state.currentScheduleData)) {
    state.currentScheduleData.sort((a, b) => {
      const statusOrder = { '已完成': 1, '施工中': 2, '未完成': 3 };
      const statusA = statusOrder[a['狀態']] || 99;
      const statusB = statusOrder[b['狀態']] || 99;
      if (statusA !== statusB) {
        return statusA - statusB;
      }
      const dateA = new Date(a['預計開始日']);
      const dateB = new Date(b['預計開始日']);
      if (isNaN(dateA.getTime())) return 1;
      if (isNaN(dateB.getTime())) return -1;
      return dateA - dateB;
    });
  }

  // [v292.0 核心重構] UI 渲染和事件綁定現在由 runWhenReady 觸發，不再直接在此處呼叫
  // 這樣確保了所有操作都在其依賴的資料就緒後才執行。
  // 例如，displayProjectInfo 會在 projectOverview 和 projectSchedule 就緒後執行。
  // initializeTaskSender 會在 allEmployees 和 projectCommunicationHistory 就緒後執行。

  // [v189.0 核心修正] 複製：右欄按鈕（寬螢幕）與頂列按鈕（窄螢幕）擇一顯示，皆綁相同邏輯
  ['copy-project-info-btn', 'btn-copy-site-header'].forEach((copyId) => {
    const copyBtn = document.getElementById(copyId);
    if (!copyBtn || copyBtn.dataset.listenerAttached) return;
    copyBtn.addEventListener('click', () => {
      if (!state.overview) {
        showGlobalNotification('尚未載入專案資訊，無法複製。', 3000, 'error');
        return;
      }
      const get = (key) => state.overview[key] || '';
      const notes = [
        get('備註-管理中心電話').trim(),
        get('備註-施工時間').trim(),
        get('備註-特別注意事項').trim()
      ].filter(Boolean).join('\n');

      const infoText = `進場資訊
1.案名：${get('案場名稱').trim() || '未填寫'}
2.地址：${get('案場地址').trim() || '未填寫'}
3.停車方式：${get('停車方式').trim() || '未填寫'}
4.入門方式：${get('入門方式').trim() || '未填寫'}
5.設計師：${get('設計師').trim() || '未填寫'}
6.保證金事宜：${get('保證金事宜').trim() || '未填寫'}
7.衛浴使用說明：${get('衛浴使用說明').trim() || '無'}
8.案場注意事項：
${notes || '無'}`;

      navigator.clipboard.writeText(infoText).then(() => {
        showGlobalNotification('✅ 案場資訊已成功複製！', 3000, 'success');
      }).catch(err => {
        showGlobalNotification(`複製失敗: ${err.message}`, 5000, 'error');
      });
    });
    copyBtn.dataset.listenerAttached = 'true';
  });

  // [v199.0 新增] 結案按鈕功能
  const closeBtn = document.getElementById('close-project-btn');
  if (closeBtn && !closeBtn.dataset.listenerAttached) { // 避免重複綁定
    closeBtn.addEventListener('click', () => {
      if (confirm(`您確定要將專案 #${state.projectId} 標示為「已結案」嗎？\n\n此操作將無法復原。`)) {
        showGlobalNotification('正在處理結案...', 3000, 'info');
        apiRequest({
          action: 'updateProjectStatus',
          payload: {
            projectId: state.projectId,
            status: '已結案',
            userId: state.currentUserId,
            userName: state.currentUserName
          }
        }).then(result => {
          if (result.success) {
            showGlobalNotification('專案已成功標示為「已結案」。', 5000, 'success');
            closeBtn.disabled = true; // 禁用按鈕，避免重複點擊
            closeBtn.textContent = '專案已結案';
            try {
              const iframe = document.getElementById('auditor-iframe');
              if (iframe && iframe.contentWindow) {
                iframe.contentWindow.postMessage({
                  type: 'TANXIN_APPLY_PROJECT_CLOSURE',
                  projectNo: state.projectId,
                  closedBy: state.currentUserName || '主控台'
                }, '*');
              }
            } catch (_) { /* 內嵌驗收表未載入時略過 */ }
          } else {
            showGlobalNotification(`結案失敗: ${result.message || '未知錯誤'}`, 5000, 'error');
          }
        }).catch(err => showGlobalNotification(`結案請求失敗: ${err.message}`, 5000, 'error'));
      }
    });
    closeBtn.dataset.listenerAttached = 'true';
  }

  logToPage(`✅ 已載入 ${Object.keys(state.communicationHistory).length} 組溝通串流。`);

  updateAuditorIframeSrc(state.projectId);
}

/**
 * [V2.0 升級] 初始化功能更完整的圖片燈箱 (Lightbox)
 * - 支援鍵盤左右鍵、滑鼠點擊按鈕切換圖片。
 * - 支援 Esc 鍵關閉。
 * - 將開啟函式掛載到 window 物件，供其他模組呼叫。
 */
function initializeLightbox() {
  const lightbox = document.getElementById('lightbox');
  if (!lightbox) return;

  const lightboxImg = lightbox.querySelector('.lb-img');
  const closeBtn = lightbox.querySelector('.lb-close');
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'lb-prev';
  prevBtn.setAttribute('aria-label', '上一張照片');
  prevBtn.innerHTML = '&#10094;';
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'lb-next';
  nextBtn.setAttribute('aria-label', '下一張照片');
  nextBtn.innerHTML = '&#10095;';
  lightbox.querySelector('.lb-wrap').append(prevBtn, nextBtn);

  let currentImages = [];
  let currentIndex = 0;

  function showImage(index) {
    // [優化] 增加保護，避免在沒有圖片時出錯
    if (!currentImages || currentImages.length === 0) return;
    currentIndex = index;
    lightboxImg.src = currentImages[currentIndex];

    // [核心修正] 如果圖片超過一張，則永遠顯示左右按鈕，以支援循環瀏覽
    const showNav = currentImages.length > 1;
    prevBtn.style.display = showNav ? 'block' : 'none';
    nextBtn.style.display = showNav ? 'block' : 'none';
  }

  function openLightbox(urls, index) {
    currentImages = urls;
    showImage(index);
    lightbox.classList.add('open');
    lightbox.ariaHidden = 'false';
    document.addEventListener('keydown', handleKeydown);
  }

  function closeLightbox() {
    lightbox.classList.remove('open');
    lightbox.ariaHidden = 'true';
    lightboxImg.src = ''; // 清空圖片，避免殘影
    currentImages = [];
    document.removeEventListener('keydown', handleKeydown);
  }

  function showPrev() {
    // [核心修正] 增加循環邏輯，當在第一張時，跳到最後一張
    const newIndex = (currentIndex - 1 + currentImages.length) % currentImages.length;
    showImage(newIndex);
  }

  function showNext() {
    // [核心修正] 增加循環邏輯，當在最後一張時，跳到第一張
    const newIndex = (currentIndex + 1) % currentImages.length;
    showImage(newIndex);
  }

  function handleKeydown(e) {
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') showPrev();
    if (e.key === 'ArrowRight') showNext();
  }

  // 綁定事件
  closeBtn.addEventListener('click', closeLightbox);
  prevBtn.addEventListener('click', showPrev);
  nextBtn.addEventListener('click', showNext);
  // 點擊燈箱背景也能關閉
  lightbox.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  // 將開啟函式掛載到全域，供 ui.js 呼叫
  window.__openLightbox__ = openLightbox;
}

function setupScrollListener() {
  state.scrollObserver = new IntersectionObserver((entries) => {
    const entry = entries[0];
    if (entry.isIntersecting && !state.isLoadingNextPage) {
      state.currentPage++;
      logToPage(`滾動到底部，載入第 ${state.currentPage} 頁...`);
      renderLogPage();
      lazyLoadImages(); // [核心修正] 在載入下一頁後，再次觸發懶加載
    }
  }, { threshold: 0.1 });

  const initialLoader = document.getElementById('log-loader');
  if (initialLoader) {
    state.scrollObserver.observe(initialLoader);
  }
}
/**
 * [v130.0 新增] 定期刷新資料的函式
 * 只打一次 project GET；有變動才套用畫面（不再二次請求）。
 */
async function refreshData(projectId, userId) {
  try {
    if (isBrowserOffline()) {
      logToPage('⏸️ 背景自動更新略過：目前離線。');
      return;
    }
    const result = await fetchProjectOnce(projectId, userId);
    if (!result.success || !result.data) {
      logToPage(`❌ 背景自動更新失敗: ${result.message || result.error || '未知錯誤'}`, 'error');
      return;
    }
    const freshData = result.data;
    const oldDataSignature = JSON.stringify({
      overview: state.overview,
      schedule: state.currentScheduleData,
      dailyLogs: state.currentLogsData,
      communicationHistory: state.communicationHistory,
    });
    const newDataSignature = JSON.stringify({
      overview: freshData.overview,
      schedule: freshData.schedule,
      dailyLogs: freshData.dailyLogs,
      communicationHistory: freshData.communicationHistory,
    });

    if (oldDataSignature !== newDataSignature) {
      applyFreshProjectData(freshData, { showNotification: true });
    } else {
      logToPage('✅ 背景自動更新：資料無變動。');
    }
  } catch (err) {
    logToPage(`❌ 背景自動更新例外: ${err.message}`, 'error');
  }
}

/**
 * [v291.0 新增] 輕量級的資料刷新函式，專門用於更新溝通紀錄。
 * 此函式只會獲取最新的溝通紀錄，並只重新渲染該區塊，避免整頁刷新。
 * @param {string} projectId - 專案 ID。
 * @param {string} userId - 使用者 ID。
 * @param {string} API_BASE_URL - 後端 API 網址。
 */
async function refreshCommunicationHistory(projectId, userId, API_BASE_URL) {
  try {
    logToPage('🔄 輕量更新：正在請求最新的溝通紀錄...');
    // [重構] 改為使用統一的 apiRequest 函式，以保持一致性
    const result = await apiRequest({
      action: 'project',
      payload: { id: projectId, userId: userId }
    });

    if (result.success) {
      const freshData = result.data;
      state.communicationHistory = freshData.communicationHistory;
      renderCommunicationHistory(state.communicationHistory, state.currentUserId);
      logToPage('✅ 溝通紀錄已無縫更新。');
    } else {
      throw new Error('後端未回傳有效的溝通紀錄。');
    }
  } catch (err) {
    logToPage(`❌ 輕量更新失敗: ${err.message}`, 'error');
  }
}

/** 未存排程編輯：dirty 旗標優先（失敗擋存時鈕可能藏起）；鈕可見當備援 */
function hasUnsavedScheduleEdits() {
  const btn = document.getElementById('save-schedule-btn');
  return hasUnsavedScheduleEditsState({
    dirtyFlag: !!state.scheduleHasUnsavedEdits,
    saveBtnVisible: !!(btn && !btn.classList.contains('hidden')),
  });
}

/**
 * 將已取得的專案 payload 套到 state／畫面（不再額外請求）。
 * @param {object} freshData
 * @param {{ showNotification?: boolean, skipScheduleIfDirty?: boolean }} [opts]
 * @returns {{ appliedSchedule: boolean }}
 */
function applyFreshProjectData(freshData, opts = {}) {
  const skipSchedule = !!(opts.skipScheduleIfDirty && hasUnsavedScheduleEdits());
  const scheduleFail = detectScheduleLoadFailure(freshData);
  const hadScheduleOnScreen =
    Array.isArray(state.currentScheduleData) && state.currentScheduleData.length > 0;

  state.overview = normalizeOverview(freshData.overview);
  state.currentLogsData = freshData.dailyLogs || [];
  state.communicationHistory = freshData.communicationHistory || {};
  state.holidays = Array.isArray(freshData.holidays) ? freshData.holidays : state.holidays || [];

  if (scheduleFail.failed) {
    state.scheduleLoadFailed = true;
    state.scheduleLoadErrorMessage =
      humanizeProjectLoadError(scheduleFail.message, { offline: isBrowserOffline() }) ||
      scheduleFail.message;
    state.templateTasks = [];
    // 已有畫面排程時不要用失敗空列覆蓋；避免誤以為可匯入範本
    if (!skipSchedule && !hadScheduleOnScreen) {
      state.currentScheduleData = Array.isArray(freshData.schedule) ? freshData.schedule : [];
      state.scheduleBaselineFingerprint = '';
      state.scheduleBaselineCount = 0;
    }
    displaySoftLoadBanner(
      { message: state.scheduleLoadErrorMessage || '讀取排程失敗，請稍後再試' },
      {
        offline: isBrowserOffline(),
        onRetry: makeLoadRetryHandler(state.projectId, state.currentUserId),
      }
    );
    displayProjectInfo(state.overview, state.currentScheduleData);
    if (!skipSchedule && !hadScheduleOnScreen) {
      ScheduleActions.renderSchedulePage(state.overview, state.currentScheduleData);
    }
    logToPage(`⚠️ 排程讀取失敗（保留既有畫面）：${state.scheduleLoadErrorMessage}`, 'error');
    return { appliedSchedule: false, scheduleLoadFailed: true };
  }

  if (!skipSchedule) {
    state.currentScheduleData = freshData.schedule || [];
    rememberScheduleBaseline(state.currentScheduleData);
    state.templateTasks = freshData.templates || [];
    state.scheduleHasUnsavedEdits = false;
  }
  state.scheduleLoadFailed = false;
  state.scheduleLoadErrorMessage = '';
  clearSoftLoadBanner();

  displayProjectInfo(state.overview, skipSchedule ? state.currentScheduleData : (freshData.schedule || []));
  if (!skipSchedule) {
    ScheduleActions.renderSchedulePage(state.overview, state.currentScheduleData);
  }

  if (skipSchedule) {
    showGlobalNotification('已連上伺服器；你有未存的排程修改，畫面先保留，請存檔或自行重整。', 6000, 'info');
    logToPage('⚠️ 網路資料已到，但保留未存排程編輯，未覆寫畫面。');
  } else if (opts.showNotification) {
    showGlobalNotification('偵測到專案資料更新，畫面已自動刷新。', 3000, 'info');
    logToPage('✅ 專案資料已無縫更新。');
  } else {
    logToPage('✅ 專案資料已無縫更新。');
  }
  return { appliedSchedule: !skipSchedule, scheduleLoadFailed: false };
}

/**
 * [v292.0 新增] 輕量級的資料刷新與局部渲染函式。
 * 預設 bypass in-flight：存檔後刷新不會吃到存檔前那次 GET。
 * @param {boolean} [showNotification=false] - 是否在刷新後顯示通知。
 * @param {{ bypassInFlight?: boolean, preserveOnFail?: boolean, protectUnsaved?: boolean }} [opts]
 */
async function refreshProjectData(showNotification = false, opts = {}) {
  const bypassInFlight = opts.bypassInFlight !== false; // 預設 true
  const preserveOnFail = opts.preserveOnFail !== false; // 預設 true：失敗不重繪、不毀編輯
  const protectUnsaved = opts.protectUnsaved !== false;
  try {
    logToPage('🔄 輕量更新：正在請求最新的專案資料...');
    const result = await fetchProjectOnce(state.projectId, state.currentUserId, {
      bypass: bypassInFlight,
    });

    if (!result.success) throw new Error(result.error || result.message || '讀取失敗');
    const freshData = result.data;
    if (!freshData) throw new Error('後端未回傳專案資料');

    applyFreshProjectData(freshData, {
      showNotification,
      skipScheduleIfDirty: protectUnsaved,
    });
  } catch (err) {
    // 甘特測試：讀取失敗 ≠ 尚無排程；鎖存檔／套範本（保留畫面上既有內容）
    state.scheduleLoadFailed = true;
    logToPage(`❌ 輕量更新失敗: ${err.message}`, 'error');
    const offline = isBrowserOffline();
    displaySoftLoadBanner(err, {
      offline,
      onRetry: makeLoadRetryHandler(state.projectId, state.currentUserId),
    });
    // preserveOnFail：不重跑 renderSchedulePage，避免清掉 DOM 上未存編輯
    if (!preserveOnFail) {
      try {
        ScheduleActions.renderSchedulePage(state.overview, state.currentScheduleData);
      } catch (_) {
        /* ignore */
      }
    }
  }
}

/**
 * [v292.0 新增] 獲取並快取所有員工資料。
 * 成功獲取資料後，會將 state.dataReady.allEmployees 設為 true。
 * @returns {Promise<void>}
 */
async function fetchEmployees() {
  if (state.dataReady.allEmployees) return;

  const employeeCacheKey = 'console_employees';
  const cachedItem = localStorage.getItem(employeeCacheKey);
  // [v602.0 重構] ATTENDANCE_API_URL 改為從 config.js 讀取

  if (cachedItem) {
    try {
      const { timestamp, data } = JSON.parse(cachedItem);
      if (Date.now() - timestamp < 24 * 60 * 60 * 1000) { // 快取 1 天
        state.allEmployees = data;
        state.dataReady.allEmployees = true;
        logToPage('⚡️ 從快取載入員工資料。');
        dependencyManager.notify('allEmployees'); // [v295.0] 發布 'allEmployees' 就緒通知
        return;
      }
    } catch (e) {
      localStorage.removeItem(employeeCacheKey);
    }
  }

  logToPage('🔄 正在從 CheckinSystem 請求所有員工資料...');
  try {
    // [v408.0 核心修正] 修正日誌中 requestor 為 N/A 的問題。
    // 在請求員工列表時，附上當前操作者的 userId 和 userName，以便後端能正確記錄請求來源。
    const url = new URL(CONFIG.ATTENDANCE_GAS_WEB_APP_URL);
    url.searchParams.set('page', 'attendance_api');
    url.searchParams.set('action', 'get_employees');
    url.searchParams.set('userId', state.currentUserId);
    url.searchParams.set('userName', state.currentUserName);
    const response = await fetch(url.toString());
    const result = await response.json();
    if (result.success && Array.isArray(result.data)) {
      state.allEmployees = result.data;
      state.dataReady.allEmployees = true;
      localStorage.setItem(employeeCacheKey, JSON.stringify({ timestamp: Date.now(), data: result.data }));
      logToPage('✅ 成功獲取並快取員工資料。');
    } else {
      throw new Error(result.message || '後端未回傳有效資料');
    }
  } catch (err) {
    // [v293.0 核心改造] 根據您的指示，實作自動重試機制，而不是直接放棄
    logToPage(`❌ 獲取員工資料失敗: ${err.message}。將在 5 秒後重試...`, 'error');
    setTimeout(fetchEmployees, 15000); // [v294.0] 根據您的指示，將重試時間延長至 15 秒
    return; // 提前返回，不執行後續的 runAllPendingActions
  }

  // [v295.0] 發布 'allEmployees' 就緒通知
  dependencyManager.notify('allEmployees');
}

// [v295.0 核心重構] 引入事件驅動的依賴管理器，取代原有的 runWhenReady/runAllPendingActions
const dependencyManager = {
  subscribers: [],

  /**
   * 訂閱一個或多個資料依賴。當所有依賴都就緒時，執行回呼函式。
   * @param {string[]} dependencies - 依賴的資料鍵名陣列 (來自 state.dataReady)。
   * @param {Function} callback - 當依賴滿足時要執行的回呼函式。
   * @param {string} name - (可選) 動作的名稱，用於日誌記錄。
   */
  subscribe(dependencies, callback, name = '未命名動作') {
    const subscription = {
      name,
      dependencies,
      callback,
      isReady: () => dependencies.every(dep => state.dataReady[dep]),
      executed: false
    };

    // 註冊時立即檢查一次，如果條件已滿足，直接執行
    if (subscription.isReady()) {
      logToPage(`[DepManager] ${name} 的依賴項已滿足，立即執行。`);
      callback();
      subscription.executed = true;
    }

    this.subscribers.push(subscription);
  },

  /**
   * 發布一個或多個資料已就緒的通知。
   * @param {string|string[]} event - 已就緒的資料鍵名。
   */
  notify(event) {
    const events = Array.isArray(event) ? event : [event];
    logToPage(`[DepManager] 收到就緒通知: ${events.join(', ')}`);

    // [v362.0 核心修正] 修正背景刷新時 UI 不更新的問題。
    // 每次收到通知時，都應該重新檢查所有訂閱，而不是只處理未執行過的。
    this.subscribers.forEach(sub => {
      // 如果此訂閱尚未執行，且其依賴項包含剛剛觸發的事件之一
      if (sub.dependencies.some(dep => events.includes(dep))) {
        // 重新檢查此訂閱的所有依賴是否都已滿足
        if (sub.isReady()) {
          logToPage(`[DepManager] ${sub.name} 的依賴項現已全部滿足，開始執行...`);
          sub.callback();
          // 移除 sub.executed = true，允許任務被重複觸發
        }
      }
    });
  }
};

/**
 * [v292.0 新增] 封裝初始化任務交辦中心的邏輯。
 */
function initializeTaskSenderForConsole() {
  // 暫時關閉：任務交辦中心（專案工作區協作分頁；與假勤審核無關）
  return;
  const taskSenderContainer = document.getElementById('task-sender-container');
  if (!taskSenderContainer || document.getElementById('task-sender-wrapper')) return;
  // [v602.0 重構] 移除對 window.API_BASE_URL 的依賴
  const config = { state: { ...state }, callbacks: { onSuccess: () => refreshCommunicationHistory(state.projectId, state.currentUserId), onOptimisticUpdate: window.addOptimisticCommunicationCard } };
  initializeTaskSender(taskSenderContainer, config, { style: 'console', defaultAction: 'ReplyText' });
}
// [v292.0] 將 refreshProjectData 掛載到 window，以便其他模組呼叫

/**
 * [v296.0 新增] 全域函式，用於以真實卡片替換樂觀更新的臨時卡片。
 * @param {string} tempId - 臨時卡片的 ID (e.g., 'temp-12345')。
 * @param {object} finalLogData - 後端回傳的、包含真實 LogID 的完整日誌資料。
 */
window.replaceOptimisticCard = function (tempId, finalLogData) {
  // [v323.0 核心修正] 修正樂觀更新卡片無法被替換的問題。
  // _buildLogCard 在建立卡片時，會為 ID 加上 'log-' 前綴，因此在尋找時也必須加上。
  const tempCard = document.getElementById('log-' + tempId);
  if (!tempCard) return;

  // 1. 根據最終資料，建立一張全新的、完整的卡片
  const finalCard = _buildLogCard(finalLogData, false);

  // 2. 在臨時卡片的位置，用新卡片替換掉它
  tempCard.parentNode.replaceChild(finalCard, tempCard);

  // 3. 觸發新卡片中可能存在的圖片懶加載
  lazyLoadImages();
};

/**
 * [v305.0 新增] 註冊所有元件的渲染依賴。
 * 將此邏輯從 initializeApp 中抽離，使其成為一個獨立的設定步驟。
 */
function registerComponentDependencies() {
  dependencyManager.subscribe(['projectOverview'], () => {
    const titleEl = document.getElementById('project-title');
    if (titleEl && (state.overview.siteName || state.overview['案場名稱'])) {
      titleEl.textContent = '主控台: ' + (state.overview.siteName || state.overview['案場名稱']);
    }
  }, '更新頁面標題');

  dependencyManager.subscribe(['projectOverview', 'projectSchedule'], () => {
    displayProjectInfo(state.overview, state.currentScheduleData);
    ScheduleActions.renderSchedulePage(state.overview, state.currentScheduleData);
  }, '渲染專案資訊與排程');

  dependencyManager.subscribe(['projectDailyLogs'], () => {
    state.currentPage = 1;
    renderLogPage();
    if (state.currentLogsData.length > state.LOGS_PER_PAGE) {
      setupScrollListener();
    }
    lazyLoadImages();
  }, '渲染日誌');

  dependencyManager.subscribe(['projectCommunicationHistory'], () => {
    if (document.querySelector('.main-nav .nav-button.active')?.dataset.view === 'collaboration') {
      renderCommunicationHistory(state.communicationHistory, state.currentUserId);
    }
  }, '渲染溝通紀錄');

  dependencyManager.subscribe(['allEmployees', 'projectCommunicationHistory'], initializeTaskSenderForConsole, '初始化任務交辦中心');
}

window.refreshProjectData = refreshProjectData;



/* ===== 入口 ===== */
/**
 * [V14.0 認證優先版] 應用程式主入口函式
 * - 流程重構為「先認證，後載入」，確保只有通過 LINE LIFF 登入的使用者才能看到頁面內容。
 * - 移除了在認證前顯示快取資料的邏輯，改為在認證成功後才顯示載入動畫並請求資料。
 */
async function initializeApp() {
  // [v425.0 架構優化] 支援混合模式 (從主控台內嵌 或 直接LIFF開啟)
  const urlParams = new URLSearchParams(window.location.search);
  let projectId = urlParams.get('id');
  let userId = urlParams.get('uid');
  let userName = urlParams.get('name');

  // 3. 判斷環境並賦值
  const isLocalTest = ['127.0.0.1', 'localhost'].includes(window.location.hostname);

  if (isLocalTest) {
    logToPage('⚡️ 本地測試模式啟用...');
    projectId = urlParams.get('id') || '752';
    userId = urlParams.get('uid') || 'Ud58333430513b7527106fa71d2e30151';
    state.currentUserName = '本地測試員';
  } else {

    if (userId && userName) {
      // 模式一：從主控台內嵌，已取得 uid 和 name
      logToPage('⚡️ 偵測到 uid，以內嵌模式啟動...');
      state.currentUserName = userName;
    } else {
      // 模式二：直接開啟，需執行 LIFF 驗證
      logToPage('🔄 未偵測到 uid，以獨立 LIFF 模式啟動...');
      await liff.init({ liffId: CONFIG.PROJECT_CONSOLE_LIFF_ID });
      if (!liff.isLoggedIn()) {
        liff.login();
        return;
      }
      const profile = await liff.getProfile();
      userId = profile.userId;
      state.currentUserName = profile.displayName;
      // [v425.1 修正] 補回對 liff.state 的處理，確保從 LINE 直接開啟時能正確讀取案號
      if (urlParams.has('liff.state')) {
        const liffState = decodeURIComponent(urlParams.get('liff.state')).replace(/^\?/, '');
        const liffParams = new URLSearchParams(liffState);
        if (liffParams.has('id')) projectId = liffParams.get('id');
        // uid 已從 getProfile() 取得，此處無需再讀取
      }
    }
  }

  const pageLoadId = `load_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  // [v602.0 重構] 不再從 window 讀取，projectApi 會自行引入

  // 2. 初始設定 (不依賴環境)
  window.currentPageLoadId = pageLoadId;
  if (!CONFIG.GAS_WEB_APP_URL) {
    displayError({ message: '無法讀取 API_BASE_URL 設定，請檢查 HTML 檔案。' });
    return;
  }
  setupNavigation();
  fetchEmployees().catch(err => console.warn('初始化時預先獲取員工資料失敗，將在需要時重試。'));

  // 5. 將 ID 存入全域狀態
  state.projectId = projectId;
  state.currentUserId = userId;

  // 6. 執行共用的後續邏輯
  state.dataReady.userProfile = true;
  dependencyManager.notify('userProfile');

  registerComponentDependencies();

  await loadDataAndRender(projectId, userId, pageLoadId);

  setInterval(() => refreshData(state.projectId, state.currentUserId), 10 * 60 * 1000);
  logToPage('已設定每 10 分鐘自動更新專案資料。');
}

/**
 * [v306.0 新增] 封裝導覽列的事件綁定邏輯。
 */
function setupNavigation() {
  const navButtons = document.querySelectorAll('.main-nav .nav-button');
  const mainContent = document.getElementById('main-content');
  const appMainRow = document.querySelector('.app-main-row');
  const projectAside = document.querySelector('.app-main-row .right-sidebar');
  const scrollPositions = { logs: 0, auditor: 0, schedule: 0, collaboration: 0, 'project-basic': 0 };

  navButtons.forEach(button => {
    button.addEventListener('click', () => {
      const currentView = document.querySelector('.main-nav .nav-button.active')?.dataset.view;
      const newView = button.dataset.view;

      if (currentView && currentView !== newView) {
        if (currentView === 'project-basic' && projectAside) {
          scrollPositions['project-basic'] = projectAside.scrollTop;
        } else if (currentView !== 'project-basic') {
          scrollPositions[currentView] = mainContent.scrollTop;
        }
      }

      navButtons.forEach((btn) => {
        btn.classList.remove('active');
        btn.removeAttribute('aria-current');
      });
      button.classList.add('active');
      button.setAttribute('aria-current', 'page');

      if (newView === 'project-basic') {
        appMainRow?.classList.add('app-main-row--mobile-project-basic');
        Array.from(mainContent.children).forEach((child) => {
          // 排程切換列掛在 main 底下，勿當一般分頁容器一起藏死
          if (child.id === 'gantt-test-toolbar') {
            child.style.display = 'none';
            return;
          }
          child.style.display = 'none';
        });
        if (projectAside) {
          projectAside.scrollTop = scrollPositions['project-basic'] || 0;
        }
        return;
      }

      appMainRow?.classList.remove('app-main-row--mobile-project-basic');

      Array.from(mainContent.children).forEach((child) => {
        if (child.id === 'gantt-test-toolbar') {
          child.style.display = newView === 'schedule' ? '' : 'none';
          return;
        }
        child.style.display = 'none';
      });

      const targetView = document.getElementById(`${newView}-container`);
      if (targetView) {
        targetView.style.display = 'block';
        mainContent.scrollTop = scrollPositions[newView] ?? 0;

        if (newView === 'schedule') {
          const taskCards = Array.from(document.querySelectorAll('#schedule-container .task-card'));
          const firstUnfinishedIndex = taskCards.findIndex(card => card.querySelector('select[data-field="狀態"]')?.value !== '已完成');
          if (firstUnfinishedIndex !== -1) {
            taskCards[firstUnfinishedIndex].scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } else if (newView === 'collaboration' && state.dataReady.projectCommunicationHistory) {
          renderCommunicationHistory(state.communicationHistory, state.currentUserId);
          initializeTaskSenderForConsole();
        }
      }
    });
  });
}

/**
 * [v284.0 新增] 處理溝通紀錄卡片上的動作 (回覆, 完成, 封存)
 */
async function handleCommunicationAction(action, notificationId, content = '') {
  // [v308.0 核心修正] 修正 'urlParams is not defined' 錯誤。改為從全域 state 物件讀取 ID。
  const { projectId, currentUserId: userId } = state;

  const payload = {
    action: 'process_notification_action',
    subAction: action,
    notificationId: notificationId,
    content: content,
    userName: state.currentUserName,
    userId: state.currentUserId
  };

  // [v309.0 核心修正] 針對「標示已讀」操作，採用樂觀更新，立即移除卡片以提升體驗。
  if (action === 'mark_read') {
    const card = document.getElementById(`thread-${notificationId}`);
    if (card) {
      card.style.transition = 'opacity 0.3s ease-out, transform 0.3s ease-out';
      card.style.opacity = '0';
      card.style.transform = 'translateX(20px)';
      setTimeout(() => card.remove(), 300);
    }
  }

  try {
    // [v601.0 重構] 改為使用統一的 apiRequest 函式，與專案其他部分保持一致。
    // apiRequest 內部已包含輪詢機制，此處只需等待最終結果。
    const backendResult = await apiRequest({
      action: payload.action,
      payload: payload
    });

    if (!backendResult || !backendResult.success) throw new Error(backendResult.message || '後端處理失敗');
    showGlobalNotification(backendResult.message || '操作成功！', 3000, 'success');

    // [v309.0 核心修正] 只有在「回覆」或「完成」等需要更新畫面的操作後，才執行刷新。
    // 「標示已讀」已透過樂觀更新處理，無需刷新。
    if (action === 'reply' || action === 'complete') {
      // [v602.0 重構] 移除對 window.API_BASE_URL 的依賴
      await refreshCommunicationHistory(state.projectId, state.currentUserId);
    }
  } catch (error) {
    showGlobalNotification(`操作失敗: ${error.message}`, 5000, 'error');
  }
}
/**
 * [v54.0 新增] 封裝資料載入與渲染的核心邏輯
 */
async function loadDataAndRender(projectId, userId, pageLoadId) {

  // 【⭐️ 核心修改：快取邏輯 ⭐️】
  // 【⭐️ 核心修正：恢復 UID 至快取 KEY 中 ⭐️】
  const CACHE_KEY = `project_data_${projectId}_${userId}`;
  const CACHE_DURATION_MS = 15 * 24 * 60 * 60 * 1000; // 15 天
  let hasRenderedFromCache = false;

  // 步驟 2：嘗試從快取中讀取並立即渲染
  try {
    const cachedItem = localStorage.getItem(CACHE_KEY);
    if (cachedItem) { // 如果快取存在
      // [核心修正] 將 JSON.parse 包在 try-catch 中，增加程式碼健壯性
      try {
        const { timestamp, data } = JSON.parse(cachedItem);
        // [核心修正] 修正快取擁有者的判斷邏輯，應從 data 物件本身讀取 ownerId
        if ((Date.now() - timestamp < CACHE_DURATION_MS) && (data && data.ownerId === userId)) {
          // --- 情況一：快取有效 ---
          // [v202.0 核心修正] 增加對快取內容的健康檢查。
          // 如果快取中儲存的是一筆錯誤的回應，則將其視為無效快取，並繼續向後端請求。
          if (data.error || detectScheduleLoadFailure(data).failed) {
            logToPage('🗑️ 快取中包含錯誤／排程讀取失敗紀錄，將其視為無效並清除。');
            localStorage.removeItem(CACHE_KEY);
          } else {
            logToPage('⚡️ 偵測到有效快取，立即渲染畫面...');
            state.projectId = projectId;
            state.currentUserName = data.userName || `使用者 (${userId.slice(-6)})`;

            // 直接使用從快取解析出的 data 物件進行渲染
            handleDataResponse(data);
            hasRenderedFromCache = true;
          }
        } else {
          // --- 情況二：快取無效 (過期或使用者不符) ---
          const reason = (data && data.ownerId !== userId) ? 'UID 不符' : '已過期';
          logToPage(`🗑️ 快取無效 (${reason})，將繼續向後端請求新資料。`);
          localStorage.removeItem(CACHE_KEY);
        }
      } catch (parseError) {
        logToPage(`❌ 解析快取失敗: ${parseError.message}`, 'error');
        localStorage.removeItem(CACHE_KEY); // 解析失敗，直接刪除損壞的快取
      }
    }
  } catch (e) {
    logToPage(`❌ 讀取快取失敗: ${e.message}`, 'error');
    localStorage.removeItem(CACHE_KEY);
  }

  // [核心修正] 如果沒有從快取渲染，才顯示骨架屏
  if (!hasRenderedFromCache) {
    displaySkeletonLoader(); // 顯示載入動畫
  }

  const reportLoadFailure = (failMsg) => {
    state.scheduleLoadFailed = true;
    const offline = isBrowserOffline();
    const mode = chooseLoadErrorMode({ hasRenderedFromCache, offline });
    if (mode === 'soft') {
      // 快取畫面還在：重試只重拉資料，不整頁重載
      displaySoftLoadBanner(
        { message: failMsg },
        { offline, onRetry: makeLoadRetryHandler(projectId, userId) }
      );
    } else {
      // 主內容已被錯誤畫面取代，容器已不在 → 只能整頁重載
      displayError({ message: failMsg }, { offline });
    }
  };

  // [v249.0 重構] 移除 includeEmployees 參數，因為員工資料已由前端獨立獲取
  try {
    if (isBrowserOffline() && !hasRenderedFromCache) {
      reportLoadFailure('目前離線');
      return;
    }
    if (isBrowserOffline() && hasRenderedFromCache) {
      reportLoadFailure('目前離線');
      logToPage('⏸️ 已顯示快取畫面；離線中略過網路更新。');
      return;
    }

    logToPage('🔄 正在從後端請求專案資料...');
    let result = await fetchProjectOnce(projectId, userId);

    // [v201.0 核心修正] 在處理任何資料前，先檢查後端是否回傳錯誤。
    if (!result.success) {
      const failMsg = result.message || result.error || (result.data && result.data.error) || '後端回傳失敗';
      logToPage(`❌ 後端回傳錯誤: ${failMsg}`, 'error');
      // 配額類：自動再試一次（間隔約 2 秒），減少「有的手機打不開」
      if (/quota/i.test(String(failMsg)) && !window.__projectQuotaRetried) {
        window.__projectQuotaRetried = true;
        logToPage('⏳ 配額忙碌，2 秒後自動再試…');
        await new Promise(function (r) { setTimeout(r, 2000); });
        const retry = await fetchProjectOnce(projectId, userId);
        if (retry.success && retry.data) {
          result = retry;
        } else {
          reportLoadFailure((retry && (retry.message || retry.error)) || failMsg);
          return;
        }
      } else {
        reportLoadFailure(failMsg);
        return;
      }
    }

    // 【⭐️ 核心修正：使用後端傳來的使用者名稱 ⭐️】
    const freshData = result.data;
    // [v318.0 核心修正] 增加防禦性檢查，防止後端在某些情況下 (如找不到專案) 回傳 null 的 data，導致前端崩潰。
    if (!freshData) {
      const errorMsg = `後端未回傳有效的專案資料 (ID: ${projectId})，可能該專案不存在或已被刪除。`;
      logToPage(`❌ ${errorMsg}`, 'error');
      reportLoadFailure(errorMsg);
      return;
    }
    state.currentUserName = freshData.userName || `使用者 (${userId.slice(-6)})`;
    logToPage(`✅ 操作者已設定: ${state.currentUserName}`);

    freshData.ownerId = userId;
    const scheduleFail = detectScheduleLoadFailure(freshData);

    if (!hasRenderedFromCache) {
      // 情況一：沒有快取，這是第一次載入。直接渲染畫面並設定快取。
      logToPage('✅ 首次載入資料，正在渲染畫面並建立快取...');
      handleDataResponse(freshData);
      if (scheduleFail.failed) {
        // 排程失敗不寫「成功空白」進快取；並顯示可重試提示
        displaySoftLoadBanner(
          { message: state.scheduleLoadErrorMessage || scheduleFail.message },
          { offline: isBrowserOffline(), onRetry: makeLoadRetryHandler(projectId, userId) }
        );
      } else {
        clearSoftLoadBanner();
        localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data: freshData }));
      }
    } else if (scheduleFail.failed) {
      // 快取畫面還在：排程讀失敗只軟提示，不覆寫成空排程、不寫壞快取
      state.scheduleLoadFailed = true;
      state.scheduleLoadErrorMessage =
        humanizeProjectLoadError(scheduleFail.message, { offline: isBrowserOffline() }) ||
        scheduleFail.message;
      state.templateTasks = [];
      displaySoftLoadBanner(
        { message: state.scheduleLoadErrorMessage },
        { offline: isBrowserOffline(), onRetry: makeLoadRetryHandler(projectId, userId) }
      );
      logToPage(`⚠️ 背景更新：排程讀取失敗，保留快取畫面。${state.scheduleLoadErrorMessage}`, 'error');
    } else {
      clearSoftLoadBanner();
      // 情況二：畫面已由快取渲染，在背景比對新舊資料。
      const cachedItem = localStorage.getItem(CACHE_KEY);
      if (cachedItem) {
        const { data: oldData } = JSON.parse(cachedItem);
        // 為了避免因時間戳或 ownerId 不同而誤判，只比較核心資料
        const oldDataSignature = JSON.stringify({
          overview: oldData.overview,
          schedule: oldData.schedule,
          dailyLogs: oldData.dailyLogs,
          communicationHistory: oldData.communicationHistory
        });
        // [核心修正] 從 freshData 物件本身提取對應的屬性來產生簽名，而不是從它的下一層。
        const newDataSignature = JSON.stringify({ overview: freshData.overview, schedule: freshData.schedule, dailyLogs: freshData.dailyLogs, communicationHistory: freshData.communicationHistory });

        // [核心修正] 只有在資料確定有變動時，才執行畫面更新與快取寫入
        if (oldDataSignature !== newDataSignature) {
          logToPage('🔄 偵測到後端資料已更新，正在執行畫面刷新...');

          // [v358.0 核心修正] 偵測到資料更新時，不再手動更新部分畫面，
          // 而是直接呼叫 handleDataResponse 函式，用最新的資料完整地、
          // 從頭重新渲染整個頁面（包含排程、日誌、專案資訊等所有元件），
          // 確保畫面的一致性。
          handleDataResponse(freshData);

          // 將新資料寫入快取
          localStorage.setItem(CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data: freshData }));

          showGlobalNotification('偵測到專案資料更新，畫面已自動刷新。', 3000, 'info');
        } else {
          // 內容沒變也清失敗旗標（先前背景失敗後這次成功）
          state.scheduleLoadFailed = false;
          state.scheduleLoadErrorMessage = '';
        }
      }
    }

  } catch (err) {
    logToPage(`❌ 應用程式初始化失敗: ${err.message}`, 'error');
    reportLoadFailure(err.message || String(err));
  }
}

/* ===== 程式進入點 ===== */

/**
 * [新增] 統一的事件代理監聽器
 * 透過事件冒泡，在 document 層級處理所有帶有 data-action 的點擊事件。
 */
document.addEventListener('click', (e) => {
  // [v26.0 修正] 處理手機版漢堡選單的點擊事件
  // 這個按鈕沒有 data-action，需要獨立處理
  const mobileNavToggle = e.target.closest('#mobile-nav-toggle');
  if (mobileNavToggle) {
    // [v27.0 修正] 點擊漢堡選單時，應為 .left-sidebar 切換 .open class，而不是 .container
    const leftSidebar = document.querySelector('.left-sidebar');
    if (leftSidebar) {
      const isOpen = leftSidebar.classList.toggle('open');
      mobileNavToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      mobileNavToggle.setAttribute('aria-label', isOpen ? '關閉導覽選單' : '開啟導覽選單');
    }
    return; // 處理完畢，結束函式
  }

  // [v30.0 修正] 處理手機版側邊欄內所有按鈕的點擊事件
  // 如果點擊的目標是在 .left-sidebar 裡面，就自動關閉選單
  const clickedInsideSidebar = e.target.closest('.left-sidebar');
  if (clickedInsideSidebar) {
    const leftSidebar = document.querySelector('.left-sidebar');
    // 確保只有在選單是開啟狀態時才關閉
    if (leftSidebar && leftSidebar.classList.contains('open')) {
      leftSidebar.classList.remove('open');
      const toggleBtn = document.getElementById('mobile-nav-toggle');
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.setAttribute('aria-label', '開啟導覽選單');
      }
    }
  }

  const target = e.target.closest('[data-action]');
  if (!target) return;

  const action = target.dataset.action;
  const logId = target.dataset.logId;

  if (action === 'handleCreateNewPost') {
    LogActions.handleCreateNewPost();
    return;
  }
  switch (action) {
    case 'deleteTask':
      if (confirm(`確定要刪除任務「${target.dataset.taskName}」嗎？`)) {
        const card = target.closest('.task-card');
        card.style.display = 'none';
        state.currentScheduleData[target.dataset.taskIndex] = null;
        ScheduleActions.enableSaveButton();
      }
      break;
    case 'openPhotoModal':
      // [v26.0 修正] 確保點擊「管理相片」按鈕時，是開啟照片管理視窗，而不是燈箱
      // 從按鈕的 dataset 中取得 logId 和 photoLinks  
      LogActions.openPhotoModal(logId, target.dataset.photoLinks);
      break;
    case 'handleEditText':
      LogActions.handleEditText(logId);
      break;
    case 'handlePublish':
      LogActions.handlePublish(logId);
      break;
    // [核心修正] 新增刪除日誌的處理邏輯
    case 'deleteLog':
      // [UX Improvement] Fetch the timestamp from the card to show a more user-friendly confirmation.
      const card = document.getElementById(`log-${logId}`);
      const timestampText = card ? card.querySelector('.log-card-header small')?.textContent : `Log ID: ${logId}`;

      if (confirm(`確定將這篇於「${timestampText}」的日誌移入回收？\n（照片進回收夾／垃圾桶，不是直接永久刪除）`)) {
        LogActions.handleDeleteLog(logId); // Call the handler only after confirmation.
      }
      break;
    case 'reassignLogProject':
      LogActions.handleReassignLogProject(logId);
      break;
    case 'moveSelectedPhotos':
      LogActions.handleMoveSelectedPhotos();
      break;
    case 'markAiReviewed':
      LogActions.handleMarkAiReviewed(logId, target.dataset?.verdict);
      break;
    case 'markAiFeedback':
      LogActions.handleMarkAiReviewed(logId, target.dataset?.feedback);
      break;
    // 【⭐️ 核心新增：處理照片管理視窗的按鈕事件 ⭐️】
    case 'triggerPhotoUpload':
      LogActions.triggerPhotoUpload();
      break;
    case 'savePhotos':
      LogActions.handleSavePhotos();
      break;
    case 'closePhotoModal':
      LogActions.closePhotoModal();
      break;
    case 'handleSaveSchedule':
      ScheduleActions.handleSaveSchedule();
      break;
    case 'handleAddTask':
      ScheduleActions.handleAddTask();
      break;
    case 'enableSaveButton':
      ScheduleActions.enableSaveButton();
      break;
    case 'filterLogsByWorkType':
      LogActions.filterLogsByWorkType(target.value);
      break;
    // [v262.0 新增] 處理點擊成員姓名按鈕的事件，將其加入任務交辦中心的收件人
    case 'add-recipient':
      addRecipient(target.dataset.name);
      break;
    // [v286.0 核心修正] 處理溝通紀錄卡片上的動作 (回覆, 完成, 標示已讀)
    // [v286.0 核心修正] 將 archive 改為 mark_read，並增加按鈕禁用與樂觀更新邏輯
    case 'reply':
    case 'complete':
    case 'mark_read':
      {
        const actionWrapper = target.closest('.thread-actions');
        if (!actionWrapper) return;

        // 禁用所有按鈕防止重複點擊
        actionWrapper.querySelectorAll('button').forEach(btn => btn.disabled = true);
        target.textContent = '處理中...';

        const notificationId = actionWrapper.dataset.notificationId;
        let content = '';

        if (action === 'reply') {
          const input = actionWrapper.querySelector('input[type="text"]');
          content = input.value.trim();
          if (!content) {
            showGlobalNotification('請輸入回覆內容。', 3000, 'error');
            actionWrapper.querySelectorAll('button').forEach(btn => btn.disabled = false); // 恢復按鈕
            target.textContent = '回覆';
            return;
          }
        }
        handleCommunicationAction(action, notificationId, content);
      }
      break;
  }
});

/** Esc：關閉手機導覽選單 */
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const leftSidebar = document.querySelector('.left-sidebar');
  if (!leftSidebar || !leftSidebar.classList.contains('open')) return;
  leftSidebar.classList.remove('open');
  const toggleBtn = document.getElementById('mobile-nav-toggle');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-label', '開啟導覽選單');
  }
});

// [核心修正] 應用程式進入點
// 在所有函式與事件監聽器都定義完成後，
// 呼叫 initializeApp() 來啟動整個應用程式的載入與渲染流程。
document.addEventListener('DOMContentLoaded', () => {
  // [v29.0 修正] 初始化圖片燈箱功能，���保點擊照片可以放大
  initializeLightbox();
  initializeApp();
});
