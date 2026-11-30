/*
* =============================================================================
* 檔案名稱: state.js
* 專案名稱: 專案日誌管理主控台
* 版本: v1.0
* 說明: 集中管理所有模組共享的全域狀態。
* =============================================================================
*/

// [v549.0 修正] 改為內置檢查以解決 utils.js 導出導致的 SyntaxError
const isMobile = () => /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

// 統一的狀態管理物件，所有模組共享此狀態
export const state = {
    currentEditingLogId: null,
    currentLogsData: [],
    currentScheduleData: [],
    /** 國定假日 YYYY-MM-DD[]（甘特新版用；卡片版不依賴） */
    holidays: [],
    /** 排程讀取是否失敗（與「尚無排程」區分；甘特新版用） */
    scheduleLoadFailed: false,
    /** 後端 scheduleLoadError／Hub 失敗的白話說明（給橫幅／空狀態） */
    scheduleLoadErrorMessage: '',
    /**
     * 卡片排程是否有未存編輯。
     * 讀失敗擋存時仍要記 dirty，否則重試會誤判乾淨而蓋掉編輯。
     */
    scheduleHasUnsavedEdits: false,
    /** 成功載入當下的排程指紋／筆數（甘特存檔防覆蓋） */
    scheduleBaselineFingerprint: '',
    scheduleBaselineCount: 0,
    templateTasks: [],
    currentUserName: '未知使用者',
    currentPage: 1,
    LOGS_PER_PAGE: isMobile() ? 3 : 8,
    isLoadingNextPage: false,
    scrollObserver: null,
    // [v292.0 新增] 精細化的資料就緒狀態旗標，用於實現更可靠的非同步依賴管理
    dataReady: {
        userProfile: false,
        allEmployees: false,
        projectOverview: false,
        projectSchedule: false,
        projectDailyLogs: false,
        projectCommunicationHistory: false,
    },
    // [v292.0 新增] 追蹤當前正在進行的檔案上傳數量
    activeUploads: 0,
};