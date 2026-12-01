
/*
* =============================================================================
* 檔案名稱: scheduleActions.js
* 專案名稱: 專案日誌管理主控台
* 版本: v1.1 (重構版)
* 說明: 專門處理「工程排程」功能的模組，包含 UI 渲染與事件處理。
* =============================================================================
*/

import { logToPage, showGlobalNotification } from '/shared/js/utils.js';
import { state } from './state.js';
import { request as apiRequest } from './projectApi.js'; // [v508.0 修正] 引入重構後的 projectApi 模組
import {
    buildScheduleRenderKey,
    canSaveScheduleCards,
    detectScheduleLoadFailure,
    fingerprintSchedule,
    humanizeSaveFailure,
    isBrowserOffline,
    normalizeTaskDateRange,
    planScheduleListChunks,
    shouldOfferScheduleTemplates,
    shouldSkipScheduleRerender,
} from './consoleLoadHelpers.js';

/** 上次排程重繪鍵；同內容略過，避免快取＋背景刷新叠畫 */
let lastScheduleRenderKey = '';
/** 分批渲染世代：新一輪重繪會作廢舊的 rAF 續畫 */
let scheduleListRenderGen = 0;
/** 卡片分批尚未畫完：禁存／禁新增，避免漏列回寫 */
let scheduleCardsRenderPending = false;
/** 本輪預期卡片數（含尚未進 DOM） */
let scheduleCardsExpectedCount = 0;
/** 閒置時預取甘特重模組（只預取一次） */
let ganttBridgePrefetchStarted = false;

function setScheduleCardsRenderPending(pending, expectedCount) {
    scheduleCardsRenderPending = !!pending;
    if (expectedCount != null) scheduleCardsExpectedCount = Number(expectedCount) || 0;
    const list = document.getElementById('schedule-list-container');
    if (list) {
        if (pending) list.setAttribute('data-render-pending', '1');
        else list.removeAttribute('data-render-pending');
    }
    const addBtn = document.getElementById('add-task-btn');
    if (addBtn) addBtn.disabled = !!pending;
    const saveBtn = document.getElementById('save-schedule-btn');
    if (saveBtn) {
        if (pending) {
            saveBtn.disabled = true;
            if (state.scheduleHasUnsavedEdits) {
                saveBtn.classList.remove('hidden');
                saveBtn.textContent = '清單載入中…';
            }
        } else if (state.scheduleHasUnsavedEdits) {
            enableSaveButton();
        }
    }
    // 分批期間先鎖已畫出的欄位，避免半套編輯後誤存
    if (list) {
        list.querySelectorAll('input, select, textarea, button.delete-task-btn').forEach((el) => {
            el.disabled = !!pending;
        });
    }
}

function countVisibleScheduleCards() {
    return Array.from(document.querySelectorAll('#schedule-list-container .task-card')).filter(
        (card) => card.style.display !== 'none'
    ).length;
}

/** 緊急關閉時零成本短路，不載入甘特模組 */
function isGanttConsoleEntryOnQuick() {
    try {
        const params = new URLSearchParams(window.location.search || '');
        if (
            params.get('ganttNew') === '0' ||
            params.get('ganttNew') === 'false' ||
            params.get('ganttTest') === '0' ||
            params.get('ganttTest') === 'false'
        ) {
            return false;
        }
        if (
            params.get('ganttNew') === '1' ||
            params.get('ganttNew') === 'true' ||
            params.get('ganttTest') === '1' ||
            params.get('ganttTest') === 'true'
        ) {
            return true;
        }
        const v = window.localStorage.getItem('gantt_new_enabled');
        if (v === '0') return false;
        if (v === '1') return true;
        if (window.localStorage.getItem('gantt_test_enabled') === '1') return true;
        return true; // 階段 1：正式主控台預設有「甘特圖（新版）」入口
    } catch (_) {
        return true;
    }
}

function readScheduleViewModeQuick() {
    try {
        if (typeof window === 'undefined') return 'cards';
        const path = window.location.pathname || '';
        if (/gantt-test\.html?$/i.test(path) || /\/gantt-test\/?$/i.test(path)) return 'gantt';
        const v = window.localStorage.getItem('gantt_schedule_view_mode');
        if (v === 'gantt' || v === 'cards') return v;
    } catch (_) {
        /* ignore */
    }
    return 'cards';
}

function prefetchGanttBridgeIdle() {
    if (ganttBridgePrefetchStarted || !isGanttConsoleEntryOnQuick()) return;
    ganttBridgePrefetchStarted = true;
    const run = () => {
        import('../gantt-ui/ganttBridge.js').catch(() => {
            ganttBridgePrefetchStarted = false;
        });
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 4000 });
    } else {
        setTimeout(run, 1200);
    }
}

/**
 * 掛輕量切換列（不拉 ganttBridge／controller）。
 */
async function ensureScheduleViewSwitcher(overview, schedule) {
    if (!isGanttConsoleEntryOnQuick()) {
        document.getElementById('gantt-test-toolbar')?.remove();
        return null;
    }
    const container = document.getElementById('schedule-container');
    if (!container) return null;
    const switcher = await import('../gantt-ui/ganttViewSwitcher.js');
    if (!switcher.isGanttConsoleEntryEnabled()) {
        switcher.unmountViewSwitcher?.();
        return null;
    }
    switcher.mountViewSwitcher(container, {
        onModeChange: () => renderSchedulePage(overview, schedule, { force: true }),
    });
    return switcher;
}

/**
 * [甘特新版] 僅在視圖＝甘特時才動態載入重模組；卡片預設零成本。
 */
async function maybeRenderGanttNew(overview, schedule) {
    if (!isGanttConsoleEntryOnQuick()) return false;
    try {
        const switcher = await ensureScheduleViewSwitcher(overview, schedule);
        if (!switcher) return false;
        if (switcher.getScheduleViewMode() !== 'gantt') {
            prefetchGanttBridgeIdle();
            return false;
        }

        const container = document.getElementById('schedule-container');
        if (!container) return false;

        const bridge = await import('../gantt-ui/ganttBridge.js');
        container.innerHTML = '';
        container.style.display = '';
        bridge.renderGanttSchedule(container, {
            overview,
            schedule,
            holidays: state.holidays || [],
            projectId: state.projectId,
            loadFailed: !!state.scheduleLoadFailed,
            demoMode: false,
            baselineCount: state.scheduleBaselineCount || 0,
            templateRows: state.templateTasks || [],
            // 跨案撞期／依師傅檢視：只讀既有 project API；失敗靜默
            listOtherProjectIdsFn: async (currentId) => {
                const { listCachedOtherProjectIds } = await import('../gantt-ui/crossProjectLoader.js');
                return listCachedOtherProjectIds(currentId || state.projectId);
            },
            fetchProjectScheduleFn: async (projectId) => {
                try {
                    const fresh = await apiRequest({
                        action: 'project',
                        payload: { id: projectId, userId: state.currentUserId },
                    });
                    if (!fresh.success || !fresh.data) return null;
                    // 他案排程讀失敗：靜默略過，勿把空列當「沒排程」
                    if (detectScheduleLoadFailure(fresh.data).failed) return null;
                    return {
                        schedule: Array.isArray(fresh.data.schedule) ? fresh.data.schedule : [],
                        overview: fresh.data.overview || {},
                    };
                } catch (_) {
                    return null;
                }
            },
            saveFn: async (scheduleData) => {
                const { guardSaveAfterRefetch } = await import('../gantt-ui/scheduleGuard.js');
                // Codex P2：必須重抓伺服器排程再比指紋，不可用本機快取
                let refetch;
                try {
                    const fresh = await apiRequest({
                        action: 'project',
                        payload: { id: state.projectId, userId: state.currentUserId },
                    });
                    if (!fresh.success || !fresh.data) {
                        refetch = {
                            ok: false,
                            error: fresh.message || fresh.error || '後端未回傳案件資料',
                        };
                    } else {
                        const schFail = detectScheduleLoadFailure(fresh.data);
                        if (schFail.failed) {
                            refetch = {
                                ok: false,
                                error: schFail.message || '讀取排程失敗，請稍後再試',
                            };
                        } else {
                            refetch = {
                                ok: true,
                                schedule: Array.isArray(fresh.data.schedule) ? fresh.data.schedule : [],
                            };
                        }
                    }
                } catch (err) {
                    refetch = { ok: false, error: err.message || String(err) };
                }

                const guard = guardSaveAfterRefetch({
                    loadFailed: !!state.scheduleLoadFailed,
                    baselineCount: state.scheduleBaselineCount || 0,
                    baselineFingerprint: state.scheduleBaselineFingerprint || '',
                    outgoing: scheduleData,
                    refetch,
                });
                if (!guard.ok) {
                    return { success: false, message: guard.message };
                }
                const result = await apiRequest({
                    action: 'updateSchedule',
                    payload: {
                        projectId: state.projectId,
                        scheduleData,
                        // 後端可先忽略；日後版本鎖可接
                        clientScheduleFingerprint: state.scheduleBaselineFingerprint || '',
                    },
                });
                if (result.success) {
                    state.scheduleBaselineFingerprint = fingerprintSchedule(scheduleData);
                    state.scheduleBaselineCount = Array.isArray(scheduleData) ? scheduleData.length : 0;
                    state.currentScheduleData = Array.isArray(scheduleData)
                        ? scheduleData
                        : state.currentScheduleData;
                    if (window.refreshProjectData) {
                        window.refreshProjectData(false);
                    }
                }
                return { success: !!result.success, message: result.message || result.error };
            },
            reloadFn: async () => {
                if (window.refreshProjectData) await window.refreshProjectData(false);
            },
            templateFn: async (templateType) => {
                // 沿用既有範本流程（開工日選擇）
                showStartDatePicker(templateType, document.getElementById('gantt-test-toolbar'));
            },
        });
        return true;
    } catch (err) {
        logToPage(`甘特新版載入失敗，改回卡片：${err.message}`, 'error');
        return false;
    }
}

/**
 * [重構] 渲染整個排程頁面 (取代 ui.js 中的 displaySchedule)
 * @param {object} overview - 專案總覽資訊
 * @param {Array<object>} schedule - 專案排程資料
 * @param {{ force?: boolean }} [opts]
 */
export async function renderSchedulePage(overview, schedule, opts = {}) {
    const container = document.getElementById('schedule-container');
    if (!container) return;

    const viewMode = readScheduleViewModeQuick();
    const nextKey = buildScheduleRenderKey({
        schedule,
        viewMode,
        loadFailed: !!state.scheduleLoadFailed,
        overview,
    });
    const hasDom =
        !!document.getElementById('schedule-list-container') ||
        !!container.querySelector('[data-testid="gantt-root"]') ||
        !!container.querySelector('[data-testid="schedule-load-error"]') ||
        !!container.querySelector('.schedule-empty-state');
    if (
        shouldSkipScheduleRerender({
            force: !!opts.force,
            prevKey: lastScheduleRenderKey,
            nextKey,
            hasDom,
        })
    ) {
        // 仍確保切換列在；不重畫卡片／甘特
        if (isGanttConsoleEntryOnQuick()) {
            await ensureScheduleViewSwitcher(overview, schedule);
        }
        return;
    }

    // 切到甘特（新版）→ 不跑卡片；否則維持原卡片（預設）
    if (await maybeRenderGanttNew(overview, schedule)) {
        lastScheduleRenderKey = nextKey;
        return;
    }

    // 緊急關閉：拿掉切換列
    if (!isGanttConsoleEntryOnQuick()) {
        document.getElementById('gantt-test-toolbar')?.remove();
    }

    scheduleListRenderGen += 1;
    // 作廢上一輪分批；先解除 pending，避免舊 rAF 被取消後永遠禁存
    setScheduleCardsRenderPending(false, 0);
    container.innerHTML = '';

    if (!overview || !Array.isArray(schedule)) {
        container.style.display = 'none';
        lastScheduleRenderKey = nextKey;
        return;
    }

    // 排程讀失敗：絕不可出現匯入範本；白話說明＋再試一次
    if (
        state.scheduleLoadFailed &&
        schedule.length === 0 &&
        state.projectId &&
        state.projectId !== '0'
    ) {
        const msg =
            state.scheduleLoadErrorMessage ||
            '讀取排程失敗，請稍後再試。此時不能套用範本、也不能存空排程。';
        container.innerHTML = `
          <div class="card schedule-load-error mb-4" data-testid="schedule-load-error" style="padding:1rem 1.1rem;border:1px solid #c62828;background:#ffebee;color:#b71c1c">
            <p style="margin:0 0 0.5rem;font-weight:600;font-size:1rem">讀取排程失敗，不是沒有排程</p>
            <p class="muted" style="margin:0 0 0.85rem;font-size:0.9rem;line-height:1.45;color:#5d4037;white-space:pre-wrap">${escapeHtml_(msg)}</p>
            <button type="button" id="schedule-load-retry" class="btn btn-primary" style="width:100%;min-height:44px" aria-label="再試一次讀取排程">再試一次</button>
          </div>`;
        const retryBtn = container.querySelector('#schedule-load-retry');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => {
                retryBtn.disabled = true;
                retryBtn.textContent = '重試中…';
                Promise.resolve()
                    .then(() => (window.refreshProjectData ? window.refreshProjectData(false) : null))
                    .finally(() => {
                        if (document.body.contains(retryBtn)) {
                            retryBtn.disabled = false;
                            retryBtn.textContent = '再試一次';
                        }
                    });
            });
        }
        lastScheduleRenderKey = nextKey;
        return;
    }

    // 尚無任務：於「工程排程」提供範本入口（不再放在頂列／案場卡）
    if (
        schedule.length === 0 &&
        state.projectId &&
        state.projectId !== '0' &&
        shouldOfferScheduleTemplates({ loadFailed: !!state.scheduleLoadFailed })
    ) {
        container.innerHTML = `
          <div class="card schedule-empty-state mb-4" style="padding:1rem 1.1rem">
            <p class="muted" style="margin:0 0 0.85rem;font-size:0.9rem;line-height:1.45">
              目前尚無排程任務。可先套用範本建立預設工項，再回此頁調整日期與內容。
            </p>
            <div style="display:flex;flex-direction:column;gap:0.5rem">
              <button type="button" id="btn-import-new" class="btn btn-green" style="width:100%">套用新屋案範本</button>
              <button type="button" id="btn-import-old" class="btn btn-primary" style="width:100%">套用舊屋案範本</button>
            </div>
          </div>`;
        lastScheduleRenderKey = nextKey;
        return;
    }

    if (!overview['專案起始日']) {
        container.style.display = 'none';
        lastScheduleRenderKey = nextKey;
        return;
    }

    // [核心修正] 恢復進度條與控制按鈕的渲染邏輯
    const progressWrapper = document.createElement('div');
    progressWrapper.className = 'card p-6 mb-4';
    progressWrapper.style.cssText = 'position: sticky; top: 0; z-index: 20;';

    const firstUnfinishedTask = schedule.find(t => t['狀態'] !== '已完成');
    const currentPhase = firstUnfinishedTask ? firstUnfinishedTask['階段'] : '專案已完工';
    progressWrapper.innerHTML = `<div class="progress-label"><strong>目前階段: ${currentPhase}</strong></div>`;

    const timeline = document.createElement('div');
    timeline.className = 'progress-timeline';
    const PHASE_COLORS = {
        '前置作業': '#3b82f6', '泥作工程': '#6b7280', '木作工程': '#964B00',
        '後期裝修階段': '#f59e0b', '室內精裝階段': '#16a34a', '驗收': '#8b5cf6', '預設': '#d1d5db'
    };
    const startDate = new Date(overview['專案起始日']);
    const endDate = new Date(overview['預計完工日']);
    const totalDuration = Math.max(1, endDate - startDate);
    const phases = [...new Set(schedule.map(t => t['階段']))];
    phases.forEach(phase => {
        const tasksInPhase = schedule.filter(t => t['階段'] === phase && t['預計開始日'] && t['預計完成日']);
        if (tasksInPhase.length === 0) return;
        const phaseStartDate = new Date(Math.min(...tasksInPhase.map(t => new Date(t['預計開始日']))));
        const phaseEndDate = new Date(Math.max(...tasksInPhase.map(t => new Date(t['預計完成日']))));
        if (isNaN(phaseStartDate) || isNaN(phaseEndDate)) return;
        const phaseDuration = Math.max(0, phaseEndDate - phaseStartDate);

        const segment = document.createElement('div');
        segment.className = 'progress-segment';
        segment.style.width = `${(phaseDuration / totalDuration) * 100}%`;
        segment.style.left = `${((phaseStartDate - startDate) / totalDuration) * 100}%`;
        segment.style.backgroundColor = PHASE_COLORS[phase] || PHASE_COLORS['預設'];
        segment.title = `${phase}: ${Math.round(phaseDuration / (1000 * 60 * 60 * 24)) + 1}天`;
        timeline.appendChild(segment);
    });
    const todayMarkerPosition = Math.max(0, Math.min(100, ((new Date() - startDate) / totalDuration) * 100));
    timeline.innerHTML += `<div class="today-marker" style="left:${todayMarkerPosition}%;"></div>`;
    progressWrapper.appendChild(timeline);

    const listContainer = document.createElement('div');
    listContainer.id = 'schedule-list-container';
    listContainer.className = 'schedule-list';

    const listWrapper = document.createElement('div');
    listWrapper.className = 'schedule-list-wrapper card p-6';
    listWrapper.appendChild(listContainer);

    // 大清單節流：先畫首批，其餘 rAF 分批（flatpickr 初始化成本高）
    const gen = scheduleListRenderGen;
    const plan = planScheduleListChunks(schedule.length, { initial: 12, chunk: 10 });
    const firstFrag = document.createDocumentFragment();
    for (let i = 0; i < plan.initialCount; i += 1) {
        firstFrag.appendChild(renderTaskCard(schedule[i], i));
    }
    listContainer.appendChild(firstFrag);

    const addTaskDiv = document.createElement('div');
    addTaskDiv.className = 'add-task-controls mt-4 pt-4 border-t flex justify-end items-center gap-4';
    addTaskDiv.innerHTML = `
      <button type="button" id="save-schedule-btn" class="btn btn-danger hidden" data-action="handleSaveSchedule" aria-label="儲存排程變更">儲存排程變更</button>
      <button type="button" id="add-task-btn" class="btn btn-primary w-full md:w-auto" data-action="handleAddTask" aria-label="新增任務">＋ 新增任務</button>
    `;
    listWrapper.appendChild(addTaskDiv);

    container.appendChild(progressWrapper);
    container.appendChild(listWrapper);

    if (plan.remainingStarts.length > 0) {
        setScheduleCardsRenderPending(true, schedule.length);
        let cursor = plan.initialCount;
        const appendChunk = () => {
            if (gen !== scheduleListRenderGen) return;
            if (!document.body.contains(listContainer)) return;
            const end = Math.min(cursor + plan.chunkSize, schedule.length);
            const frag = document.createDocumentFragment();
            for (; cursor < end; cursor += 1) {
                frag.appendChild(renderTaskCard(schedule[cursor], cursor));
            }
            listContainer.appendChild(frag);
            // 新批卡片先鎖住，等全部完成再開
            if (scheduleCardsRenderPending) {
                listContainer
                    .querySelectorAll('input, select, textarea, button.delete-task-btn')
                    .forEach((el) => {
                        el.disabled = true;
                    });
            }
            if (cursor < schedule.length) {
                requestAnimationFrame(appendChunk);
            } else {
                setScheduleCardsRenderPending(false, schedule.length);
            }
        };
        requestAnimationFrame(appendChunk);
    } else {
        setScheduleCardsRenderPending(false, schedule.length);
    }

    lastScheduleRenderKey = nextKey;
    prefetchGanttBridgeIdle();
}

/** 根據任務日期，智慧更新其所屬的階段 */
export function updateTaskPhaseByDate(taskCardElement, targetDate) {
    if (!taskCardElement || !targetDate) return;

    let determinedPhase = '未分類'; // 預設階段

    const allTasks = Array.from(document.querySelectorAll('.task-card'));
    for (const card of allTasks) {
        if (card === taskCardElement) continue;

        const startDateStr = card.querySelector('input[data-field="預計開始日"]')?.value;
        const endDateStr = card.querySelector('input[data-field="預計完成日"]')?.value;

        if (startDateStr && endDateStr) {
            const taskStart = new Date(startDateStr);
            taskStart.setHours(0, 0, 0, 0);
            const taskEnd = new Date(endDateStr);
            taskEnd.setHours(0, 0, 0, 0);
            const checkDate = new Date(targetDate);
            checkDate.setHours(0, 0, 0, 0);

            if (checkDate >= taskStart && checkDate <= taskEnd) {
                const phaseTag = card.querySelector('.phase-tag');
                if (phaseTag) {
                    determinedPhase = phaseTag.textContent;
                    break;
                }
            }
        }
    }
    const currentPhaseTag = taskCardElement.querySelector('.phase-tag');
    if (currentPhaseTag) {
        currentPhaseTag.textContent = determinedPhase;
    }
}

/**
 * [核心實作] 處理新增任務
 * - 在排程列表底部新增一個空白的任務卡片。
 * - 自動啟用儲存按鈕。
 * - 將新卡片滾動到可視範圍。
 */
export function handleAddTask() {
    const listContainer = document.getElementById('schedule-list-container');
    if (!listContainer) return;
    if (scheduleCardsRenderPending) {
        showGlobalNotification('排程清單還在載入，請稍候再新增。', 4000, 'info');
        return;
    }

    const newTaskIndex = listContainer.children.length;
    const newTaskData = {
        '案號': state.projectId, // [優化] 從全域 state 讀取 projectId
        '階段': '未分類',
        '預計開始日': new Date().toLocaleDateString('sv'),
        '預計完成日': new Date().toLocaleDateString('sv'),
        '狀態': '未完成',
    };

    const newCard = renderTaskCard(newTaskData, newTaskIndex);
    listContainer.appendChild(newCard);

    // 啟用儲存按鈕
    enableSaveButton();

    // 將新卡片滾動到畫面中
    newCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    logToPage('＋ 已新增一筆空白任務，請填寫後儲存。');
}

/**
 * [重構] 渲染單張任務卡片 (從 ui.js 移入)
 * @param {object} task - 任務物件
 * @param {number} index - 索引
 * @returns {HTMLDivElement}
 */
function renderTaskCard(task, index) {
    const card = document.createElement('div');
    card.className = 'task-card bg-white p-4 rounded-lg shadow grid grid-cols-1 md:grid-cols-5 gap-4 relative';
    card.id = `task-card-${index}`;
    card.dataset.taskIndex = index;

    const taskName = task['任務項目'] || '新任務';
    const tradeId = `task-trade-${index}`;
    const titleId = `task-title-${index}`;
    const noteId = `task-note-${index}`;
    const crewId = `task-crew-${index}`;
    const statusId = `task-status-${index}`;
    const dateId = `task-date-${index}`;
    const remarkId = `task-remark-${index}`;

    card.innerHTML = `
      <div class="flex flex-col gap-1">
        <label class="form-label" for="${tradeId}">階段 / 工種</label>
        <div class="phase-tag">${task['階段'] || '未分類'}</div>
        <input id="${tradeId}" type="text" data-field="工種" value="${task['工種'] || ''}" class="form-input clickable-work-type" list="trade-datalist" autocomplete="off" aria-label="工種">
      </div>
      <div class="md:col-span-2 flex flex-col gap-1">
        <label class="form-label" for="${titleId}">任務項目 / 說明</label>
        <input id="${titleId}" type="text" class="form-input font-semibold" data-field="任務項目" value="${task['任務項目'] || ''}" placeholder="請輸入任務項目" aria-label="任務項目">
        <textarea id="${noteId}" data-field="任務說明" class="form-textarea" placeholder="任務的詳細說明..." aria-label="任務說明">${task['任務說明'] || ''}</textarea>
      </div>
      <div class="flex flex-col gap-1">
          <label class="form-label" for="${crewId}">工班 / 狀態</label>
          <input id="${crewId}" type="text" data-field="負責人/工班" value="${task['負責人/工班'] || ''}" class="form-input" placeholder="請輸入工班" aria-label="工班">
          <div class="status-cell mt-1">
              <select id="${statusId}" data-field="狀態" class="form-select" aria-label="任務狀態">
                  <option value="未完成">未完成</option>
                  <option value="施工中">施工中</option>
                  <option value="已完成">已完成</option>
              </select>
          </div>
      </div>
      <div class="flex flex-col gap-1">
        <label class="form-label" for="${dateId}">預計時程 / 備註</label>
        <input id="${dateId}" type="text" class="date-range-picker form-input" placeholder="點擊選擇日期範圍" aria-label="預計時程">
        <input type="hidden" data-field="預計開始日" value="${(task['預計開始日'] || '').split('T')[0]}">
        <input type="hidden" data-field="預計完成日" value="${(task['預計完成日'] || '').split('T')[0]}">
        <textarea id="${remarkId}" data-field="備註" class="form-textarea" placeholder="備註..." aria-label="備註">${task['備註'] || ''}</textarea>
      </div>
      <button type="button" class="delete-task-btn" title="刪除此任務" aria-label="刪除任務：${escapeHtml_(taskName)}">&times;</button>
    `;

    flatpickr(card.querySelector('.date-range-picker'), {
        mode: "range", dateFormat: "Y-m-d", altInput: true, altFormat: "m-d",
        utc: true, // [核心修正] 告知 flatpickr 所有日期都是 UTC 時間，避免時區轉換問題
        defaultDate: [task['預計開始日'], task['預計完成日']].filter(Boolean),
        locale: "zh_tw",
        onClose: function (selectedDates) {
            const startDateInput = card.querySelector('input[data-field="預計開始日"]');
            const endDateInput = card.querySelector('input[data-field="預計完成日"]');
            if (selectedDates.length >= 1) {
                // [核心修正] 使用 flatpickr 內建的格式化工具，確保輸出與設定一致
                const startStr = flatpickr.formatDate(selectedDates[0], "Y-m-d");
                const endStr = flatpickr.formatDate(selectedDates[selectedDates.length - 1], "Y-m-d");
                const normalized = normalizeTaskDateRange(startStr, endStr);
                startDateInput.value = normalized.start;
                endDateInput.value = normalized.end;
                if (normalized.adjusted) {
                    showGlobalNotification(normalized.message, 4000, 'info');
                }
                updateTaskPhaseByDate(card, selectedDates[0]);
            }
            enableSaveButton();
        }
    });

    const statusSelect = card.querySelector('select[data-field="狀態"]');
    statusSelect.value = task['狀態'] || '未完成';
    const setStatusColor = () => {
        const statusCell = card.querySelector('.status-cell');
        statusCell.className = `status-cell mt-1 status-${statusSelect.value}`;
    };
    setStatusColor();
    statusSelect.onchange = setStatusColor;

    card.querySelectorAll('input, select, textarea').forEach(el => el.dataset.action = 'enableSaveButton');
    card.querySelector('input[data-field="工種"]').dataset.action = 'filterLogsByWorkType';
    const deleteBtn = card.querySelector('.delete-task-btn');
    deleteBtn.dataset.action = 'deleteTask';
    deleteBtn.dataset.taskIndex = index;
    deleteBtn.dataset.taskName = task['任務項目'] || '新任務';

    return card;
}

/** 標記未存編輯並顯示儲存鈕；讀失敗仍記 dirty（只擋真正存檔，避免重試誤蓋） */
export function enableSaveButton() {
    state.scheduleHasUnsavedEdits = true;
    const btn = document.getElementById('save-schedule-btn');
    if (btn) {
        btn.classList.remove('hidden');
        if (scheduleCardsRenderPending) {
            btn.disabled = true;
            btn.textContent = '清單載入中…';
        } else {
            btn.disabled = false;
            btn.textContent = state.scheduleLoadFailed ? '請先再試一次再存' : '儲存排程變更';
        }
    }
    if (state.scheduleLoadFailed) {
        showGlobalNotification('讀取排程失敗時不能存檔，以免蓋掉舊資料。請先按「再試一次」。', 6000, 'error');
    }
}

function escapeHtml_(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** 處理儲存排程 */
export function handleSaveSchedule() {
    if (state.scheduleLoadFailed) {
        showGlobalNotification('讀取排程失敗時不能存檔，以免蓋掉舊資料。請先按「再試一次」。', 8000, 'error');
        return;
    }
    const saveGate = canSaveScheduleCards({
        renderPending: scheduleCardsRenderPending,
        expectedCount: scheduleCardsExpectedCount || null,
        renderedCount: countVisibleScheduleCards(),
    });
    if (!saveGate.ok) {
        showGlobalNotification('排程清單還在載入，請等全部任務出現後再存。', 5000, 'info');
        const waitBtn = document.getElementById('save-schedule-btn');
        if (waitBtn) {
            waitBtn.classList.remove('hidden');
            waitBtn.disabled = true;
            waitBtn.textContent = '清單載入中…';
        }
        return;
    }
    if (isBrowserOffline()) {
        showGlobalNotification(humanizeSaveFailure('', { offline: true }), 8000, 'error');
        const offlineBtn = document.getElementById('save-schedule-btn');
        if (offlineBtn) {
            offlineBtn.classList.remove('hidden');
            offlineBtn.disabled = false;
            offlineBtn.textContent = '重試儲存';
        }
        return;
    }

    const projectId = state.projectId; // [核心修正] 統一從全域 state 讀取 projectId
    const cards = Array.from(document.querySelectorAll('.task-card')); // [核心修正] 先取得所有卡片元素
    let dateAdjustedCount = 0;
    const scheduleData = cards.map(card => {
        if (card.style.display === 'none') return null; // 忽略已刪除的卡片
        const task = {};
        card.querySelectorAll('[data-field]').forEach(input => {
            // [核心修正] 只讀取 type="hidden" 或非 date-range-picker 的欄位
            if (input.type === 'hidden' || !input.classList.contains('date-range-picker')) {
                task[input.dataset.field] = input.value;
            }
        });
        // 日期防呆：結束日不得早於開始日（同步 hidden 欄位）
        const dateNorm = normalizeTaskDateRange(task['預計開始日'], task['預計完成日']);
        if (dateNorm.adjusted) {
            task['預計開始日'] = dateNorm.start;
            task['預計完成日'] = dateNorm.end;
            const startInput = card.querySelector('input[data-field="預計開始日"]');
            const endInput = card.querySelector('input[data-field="預計完成日"]');
            if (startInput) startInput.value = dateNorm.start;
            if (endInput) endInput.value = dateNorm.end;
            dateAdjustedCount += 1;
        }
        // [核心修正] 為每一筆任務資料填上案號
        task['案號'] = projectId;
        const phaseTag = card.querySelector('.phase-tag');
        if (phaseTag) task['階段'] = phaseTag.textContent;
        return task;
    }).filter(Boolean);

    if (dateAdjustedCount > 0) {
        showGlobalNotification(
            `有 ${dateAdjustedCount} 筆任務結束日早於開始日，已自動改成與開始日同一天。`,
            5000,
            'info'
        );
    }

    // [核心修正] 在儲存前，重新判斷所有「未分類」任務的階段
    // 1. 先建立一份所有任務的參考副本
    const allTasksForReference = [...scheduleData];

    // 2. 遍歷所有任務，專門處理「未分類」的
    scheduleData.forEach((currentTask, index) => { // [核心修正] 取得索引值
        if (currentTask && currentTask['階段'] === '未分類' && currentTask['預計開始日']) {
            const targetDate = new Date(currentTask['預計開始日']);
            targetDate.setHours(0, 0, 0, 0);

            let determinedPhase = '未分類'; // 預設值

            // 3. 用它的日期去跟「所有其他任務」的日期區間比對
            for (const referenceTask of allTasksForReference) {
                if (referenceTask === currentTask || referenceTask['階段'] === '未分類') continue;

                const refStartDateStr = referenceTask['預計開始日'];
                const refEndDateStr = referenceTask['預計完成日'];

                if (refStartDateStr && refEndDateStr) {
                    const refStart = new Date(refStartDateStr); refStart.setHours(0, 0, 0, 0);
                    const refEnd = new Date(refEndDateStr); refEnd.setHours(0, 0, 0, 0);

                    if (targetDate >= refStart && targetDate <= refEnd) {
                        determinedPhase = referenceTask['階段'];
                        break; // 找到就跳出迴圈
                    }
                }
            }
            currentTask['階段'] = determinedPhase; // 更新該任務的階段

            // [核心新增] 將判斷出的新階段，同步更新回畫面上的卡片
            const cardToUpdate = cards[index];
            const phaseTagToUpdate = cardToUpdate.querySelector('.phase-tag');
            if (phaseTagToUpdate) {
                phaseTagToUpdate.textContent = determinedPhase;
            }
        }
    });

    // 在送出前，對所有任務進行最後的排序
    scheduleData.sort((a, b) => {
        const dateA = new Date(a['預計開始日']);
        const dateB = new Date(b['預計開始日']);
        if (isNaN(dateA.getTime())) return 1;
        if (isNaN(dateB.getTime())) return -1;
        return dateA - dateB;
    }); // [v550.0 修正] 移除此處多餘的分號，解決 SyntaxError

    // [升級] 使用 api.postAsyncTask 並處理回傳的 Promise
    const btn = document.getElementById('save-schedule-btn'); // [v508.0 修正] 移除重複宣告
    if (btn) {
        btn.disabled = true;
        btn.textContent = '儲存中...';
    }
    logToPage('💾 正在儲存排程變更...');

    // [v549.0 修正] 簡化 payload，只傳遞後端需要的核心資料
    apiRequest({ 
        action: 'updateSchedule', 
        payload: { projectId: state.projectId, scheduleData: scheduleData } 
    })
        .then(result => {
            if (result.success) {
                showGlobalNotification(result.message || '排程已成功儲存！正在刷新畫面...', 3000, 'success');
                state.scheduleHasUnsavedEdits = false;
                if (btn) btn.classList.add('hidden'); // 儲存成功後隱藏按鈕
                if (window.refreshProjectData) window.refreshProjectData(false); // [v292.0][v540.0 修正] 呼叫全域刷新函式，不顯示通知
            } else {
                const offline = isBrowserOffline();
                showGlobalNotification(
                    humanizeSaveFailure(result.message || result.error || '未知錯誤', { offline }),
                    8000,
                    'error'
                );
                if (btn) btn.textContent = '重試儲存';
            }
        })
        .catch(error => {
            const offline = isBrowserOffline();
            showGlobalNotification(humanizeSaveFailure(error.message, { offline }), 8000, 'error');
            if (btn) btn.textContent = '重試儲存';
        })
        .finally(() => {
            if (btn) {
                btn.disabled = false;
                if (btn.textContent !== '重試儲存') btn.textContent = '儲存排程變更';
            }
        });
}

export function showStartDatePicker(templateType, anchorElement) {
    if (
        state.scheduleLoadFailed ||
        !shouldOfferScheduleTemplates({ loadFailed: !!state.scheduleLoadFailed })
    ) {
        showGlobalNotification('讀取排程失敗時不能套用範本，以免蓋掉舊排程。請先按「再試一次」。', 6000, 'error');
        return;
    }
    // [核心修正] 不再建立隱藏的 div，而是直接使用傳入的按鈕元素作為定位錨點。
    // 如果沒有提供錨點，則預設使用 header 作為備用。
    const anchor = anchorElement || document.querySelector('header');

    const fp = flatpickr(anchor, {
        defaultDate: 'today',
        dateFormat: 'Y-m-d',
        // [核心修正] onClose 事件現在只負責觸發確認對話框
        onClose: function(selectedDates) {
            if (selectedDates.length > 0) {
                const startDate = selectedDates[0].toISOString().split('T')[0];
                // 彈出確認對話框，讓使用者二次確認
                if (confirm(`您確定要為此專案套用「${templateType}」範本，並將開工日設為 ${startDate} 嗎？\n\n此操作將會新增多筆排程項目。`)) {
                    handleImportTemplate(templateType, startDate);
                } else {
                    logToPage('使用者取消了範本匯入操作。');
                }
            }
            fp.destroy();
        }
    });
    fp.open();
}

/** 處理匯入範本 */
export function handleImportTemplate(templateType, startDate) {
    if (
        state.scheduleLoadFailed ||
        !shouldOfferScheduleTemplates({ loadFailed: !!state.scheduleLoadFailed })
    ) {
        showGlobalNotification('讀取排程失敗時不能套用範本，以免蓋掉舊排程。請先按「再試一次」。', 6000, 'error');
        logToPage('❌ 排程讀取失敗，已阻擋範本匯入。');
        return;
    }
    // [架構重構 v10.0] 雙重防護：在發送請求前的最後一刻，再次檢查排程是否存在。
    // 這是防止因快取延遲而導致重複操作的最終防線。
    if (state.currentScheduleData && state.currentScheduleData.length > 0) {
        showGlobalNotification('操作已取消：此專案似乎已有排程資料。', 5000, 'error');
        logToPage('❌ 偵測到重複的範本匯入操作，已自動中止。');
        return;
    }
    logToPage(`正在為專案匯入「${templateType}」範本，開工日設為 ${startDate}...`);
    const projectId = state.projectId; // [優化] 從全域 state 讀取 projectId
    const payload = { 
        action: 'createFromTemplate', 
        projectId, 
        templateType, 
        startDate,
        userId: state.currentUserId,
        userName: state.currentUserName
    };
    
    showGlobalNotification('正在從範本建立排程...', 5000, 'info');
    
    // [v345.0 核心重構][v540.0 修正] 統一呼叫 projectApi.js 中的 request 函式
    apiRequest({ action: 'createFromTemplate', payload: { templateType, startDate } }) // payload 只需傳遞核心資料
        .then(result => {
            if (result.success) {
                showGlobalNotification(result.message || '排程已成功建立！正在刷新畫面...', 3000, 'success');
                // [v292.0][v540.0 修正] 改為呼叫全域刷新函式，避免整頁重載
                if (window.refreshProjectData) window.refreshProjectData();
            } else {
                showGlobalNotification(`建立失敗：${result.message || '未知錯誤'}`, 8000, 'error');
            }
        })
        .catch(error => showGlobalNotification(`請求失敗：${error.message}`, 8000, 'error'));
}