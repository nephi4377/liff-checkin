import Dashboard from './Dashboard.js?v=26.12.27.1';
import ProjectBoard from './ProjectBoard.js?v=26.08.30.1';
import StaffTodaySidebar from './StaffTodaySidebar.js?v=26.07.24.1';
import HubLeftSidebar from './HubLeftSidebar.js?v=26.08.31.2';
import { mergeHubPaymentTodosFetch } from './hubPaymentTodos.js?v=26.08.29.1';
import { isValidSchedulePayload, mergeHubScheduleFetch } from './hubSchedule.js?v=26.10.26.5';
import IframeView from './IframeView.js'; // [v411.0 SPA化] 引入 Iframe 元件
import { CONFIG } from '../shared/js/config.js'; // [v602.0 重構] 引入統一設定檔
import { saveCache, loadCache, loadHubPresenceCache, saveHubPresenceCache, loadDailyCache, saveDailyCache, purgeStaleDailyCaches, hubSidebarDailyCacheKey, hubPresenceTodayStr } from '../shared/js/utils.js?v=26.07.24.1';

if (typeof window !== 'undefined') window.CONFIG = CONFIG;
// 暫時關閉：任務交辦中心 — 恢復時一併取消下行註解
// import { request as apiRequest } from '../modules/projects/js/projectApi.js';
// import { initializeTaskSender } from '../shared/js/taskSender.js';

const { createApp, ref, onMounted, onUnmounted, computed, watch, nextTick } = Vue;

const HUB_PRESENCE_POLL_MS = 30 * 60 * 1000;
/** 同一分頁短時間內連開／LIFF 重整時，略過立刻再打一輪核心＋專案（有快取才略過） */
const HUB_BOOT_COALESCE_MS = 20 * 1000;
const HUB_BOOT_FETCHED_AT_KEY = 'hub_boot_fetched_at';
const HUB_BOOT_INFLIGHT_AT_KEY = 'hub_boot_inflight_at';
/**
 * 核心 get_hub_core_data 已內嵌今日燈號時，短時間內略過立刻再打 get_hub_today_presence
 *（開頁後 sync／權限 watch 常會連打；儀表板 30 分輪詢不受影響）
 */
const HUB_PRESENCE_COALESCE_MS = HUB_BOOT_COALESCE_MS;

/** 同頁面內進行中的請求合併（避免 watch／重入再打一輪） */
let hubAttendanceInflight = null;
let hubProjectsInflight = null;
/** F2：燈號／今日回報／款項待辦進行中合併（同頁連打共用同一個請求） */
let hubPresenceInflight = null;
let hubTodayReportsInflight = null;
let hubPaymentTodosInflight = null;
/** 核心剛寫入 todayPresence 的時間戳；供開頁燈號 coalesce */
let hubPresenceFromCoreAt = 0;

const App = {
    components: { Dashboard, ProjectBoard, StaffTodaySidebar, HubLeftSidebar, IframeView }, // [v411.0 SPA化] 註冊 Iframe 元件
    setup() {
        // --- 環境設定 ---
        // [v602.0 重構] 所有 URL 和 LIFF ID 改為從 config.js 讀取

        // --- 狀態管理 (State) ---
        const isLoading = ref(true);
        const userProfile = ref(null);
        const allEmployees = ref([]);
        const allProjects = ref([]);
        const notifications = ref([]);
        const pendingApprovals = ref(0);
        // 當月班表（供「今日出勤」卡片使用）。結構同 09_排班系統資料格式規格書 的 get_latest_schedule 回傳。
        const monthSchedule = ref({ schedule: {}, holidays: [] });
        // 班表是否正在向後端更新中（用於「快取優先 + 更新中 + 最新資訊」的狀態顯示）
        const scheduleLoading = ref(false);
        // 班表讀失敗（不可把空班表當成大家都上班／沒人休假）。畫面已有人話＋再試，必須接上。
        const scheduleError = ref('');
        // 待審核假勤原始清單（包含 startTime/endTime），用於今日出勤的「待審核」標記
        const pendingRequestsRaw = ref([]);
        const todayPresence = ref({});
        const presenceLoading = ref(false);
        const todayReports = ref([]);
        const todayReportsLoading = ref(false);
        const todayReportsError = ref('');
        const paymentTodos = ref({ pendingReview: [], pendingPayment: [] });
        const paymentTodosLoading = ref(false);
        const paymentTodosError = ref('');
        const shopNewOrderCount = ref(0);
        const projectsLoading = ref(false);
        const projectsError = ref('');
        const currentView = ref({ name: 'dashboard' });
        const lightbox = ref({
            visible: false,
            images: [],
            currentIndex: 0
        });

        /** 主控台底部公開落地頁（LandingPage.html）；禮券 InviteSheet 另覓入口 */
        const landingPagePublicUrl = 'https://info.tanxin.space/modules/info/LandingPage.html';
        const landingPageUrlCopied = ref(false);
        let landingCopyTimer = null;
        const copyLandingPageUrl = () => {
            const url = landingPagePublicUrl;
            if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
                window.prompt('請長按或全選複製以下網址：', url);
                return;
            }
            navigator.clipboard.writeText(url).then(() => {
                landingPageUrlCopied.value = true;
                if (landingCopyTimer) clearTimeout(landingCopyTimer);
                landingCopyTimer = setTimeout(() => { landingPageUrlCopied.value = false; }, 2500);
            }).catch(() => {
                window.prompt('複製失敗，請手動複製：', url);
            });
        };

        // --- [v429.0 效能優化] 快取優先策略（HubRefCache 統一 key）---
        const scheduleCacheKey = () => {
            const d = new Date();
            return `spa_hub_schedule_${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}`;
        };

        const hubRef = () => (typeof window !== 'undefined' ? window.HubRefCache : null);

        // 1. 應用程式啟動時，立即嘗試從快取載入資料
        const cachedEmployees = hubRef() ? hubRef().get('employees') : loadCache('spa_hub_employees');
        const cachedProjects = hubRef() ? hubRef().get('projects') : loadCache('spa_hub_projects');
        const cachedSchedule = loadCache(scheduleCacheKey());
        const cachedPresence = loadHubPresenceCache();

        if (cachedEmployees) {
            allEmployees.value = cachedEmployees;
            if (hubRef()) hubRef().set('employees', cachedEmployees);
            else window.spaAllEmployees = cachedEmployees;
        }
        if (cachedProjects) {
            allProjects.value = cachedProjects;
            if (hubRef()) hubRef().set('projects', cachedProjects);
            else window.spaAllProjects = cachedProjects;
        }
        if (cachedSchedule && cachedSchedule.schedule) {
            monthSchedule.value = cachedSchedule;
        }
        if (cachedPresence && typeof cachedPresence === 'object') {
            todayPresence.value = cachedPresence;
        }
        purgeStaleDailyCaches('spa_hub_today_reports_');
        purgeStaleDailyCaches('spa_hub_payment_todos_');
        const cachedTodayReports = loadDailyCache(hubSidebarDailyCacheKey('spa_hub_today_reports'));
        if (Array.isArray(cachedTodayReports)) {
            todayReports.value = cachedTodayReports;
        }
        const cachedPaymentTodos = loadDailyCache(hubSidebarDailyCacheKey('spa_hub_payment_todos'));
        if (cachedPaymentTodos && typeof cachedPaymentTodos === 'object') {
            paymentTodos.value = {
                pendingReview: cachedPaymentTodos.pendingReview || [],
                pendingPayment: cachedPaymentTodos.pendingPayment || []
            };
        } else {
            // 無日快取時先標「更新中」，避免員工／案場快取讓整頁先亮、側欄卻顯示「目前沒有待辦」
            paymentTodosLoading.value = true;
        }
        // --- 快取策略結束 ---

        // --- 計算屬性 (Computed) ---
        const welcomeMessage = computed(() => userProfile.value ? `歡迎，${userProfile.value.displayName}！` : '歡迎！');
        // 權限 5 不在 attendance_active 名單時，改由 API 回傳的 operator 辨識身分
        const operatorProfile = ref(null);
        const currentUser = computed(() => {
            const uid = userProfile.value?.userId;
            if (!uid) return null;
            const fromList = allEmployees.value.find(emp => emp.userId === uid);
            if (fromList) return fromList;
            const op = operatorProfile.value;
            if (op && String(op.userId) === String(uid)) return op;
            return null;
        });
        /**
         * F6：主控台把操作者身分寫入本分頁 sessionStorage（tanxin_operator_v1），
         * 給只讀 session、沒帶齊 URL query 的子頁沿用。缺 userId 不寫；失敗略過。
         */
        const syncHubOperatorSession = () => {
            try {
                if (typeof OperatorContext === 'undefined' || typeof OperatorContext.write !== 'function') return;
                const uid = String(userProfile.value?.userId || '').trim();
                if (!uid) return;
                const cu = currentUser.value;
                const name = String(
                    cu?.userName || cu?.displayName || userProfile.value?.displayName || ''
                ).trim();
                const permission = Number(cu?.permission ?? operatorProfile.value?.permission ?? 0) || 0;
                OperatorContext.write({
                    userId: uid,
                    userName: name,
                    displayName: name,
                    permission,
                    hubLiffId: CONFIG.HUB_LIFF_ID || '',
                    source: 'hub'
                });
            } catch (e) { /* sessionStorage 不可用時略過 */ }
        };
        const hasAdminRights = computed(() => Number(currentUser.value?.permission || 0) >= 4);
        /** 全員出勤燈號看板／右側今日燈號：權限 ≥ 3 可見（其餘管理功能仍 ≥ 4） */
        const canViewStaffStatusBoard = computed(() => Number(currentUser.value?.permission || 0) >= 3);
        /** 公司知識庫（#/kb）：權限 ≥ 2 顯示入口；實際授權由知識庫 API 以 LIFF token＋員工資料驗證（廠商報價另需 ≥ 3，由 API 過濾） */
        const canUseKnowledgeBase = computed(() => Number(currentUser.value?.permission || 0) >= 2);
        /** 派工單／派工清單（#/employee-todo → 獨立頁）：顯示門檻對齊 employee-todo 寫入（權限 ≥ 2）；獨立網址與專用 LIFF 不變 */
        const canUseDispatchEntry = computed(() => Number(currentUser.value?.permission || 0) >= 2);
        /** GB-92 內部公務助理（#/lv2-assistant）：權限 ≥ 2；授權由 API＋逐案清單驗證 */
        const canUseLv2Assistant = computed(() => Number(currentUser.value?.permission || 0) >= 2);
        const isHelpActive = computed(() => {
            const hash = window.location.hash || '#';
            const path = hash.split('?')[0];
            return path === '#/help' || path.startsWith('#/help/');
        });

        /** 父頁 ?debug=1 轉給 iframe（會計除錯追蹤） */
        const iframeDebugParam = (() => {
            try {
                return new URLSearchParams(window.location.search).get('debug') === '1' ? '&debug=1' : '';
            } catch (e) {
                return '';
            }
        })();

        /** HUB LIFF token 快取：供 iframe postMessage 索取（須與 handleIframeMessage 同層） */
        const hubIdTokenRef = { value: '' };
        const isHubIdTokenFresh = (token) => {
            try {
                if (!token) return false;
                const parts = String(token).split('.');
                if (parts.length < 2) return false;
                let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
                while (b64.length % 4) b64 += '=';
                const json = decodeURIComponent(Array.prototype.map.call(atob(b64), (c) =>
                    '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)
                ).join(''));
                const payload = JSON.parse(json);
                const exp = parseInt(payload && payload.exp, 10) || 0;
                return exp > (Math.floor(Date.now() / 1000) + 60);
            } catch (e) {
                return false;
            }
        };
        const refreshHubIdToken = () => {
            try {
                if (typeof liff !== 'undefined' && liff.getIDToken) {
                    const t = liff.getIDToken() || '';
                    if (t && isHubIdTokenFresh(t)) {
                        hubIdTokenRef.value = t;
                        return t;
                    }
                    // SDK 可能仍回傳已過期 JWT；勿把過期快取再傳給 iframe
                    if (t && !isHubIdTokenFresh(t)) {
                        hubIdTokenRef.value = '';
                        return '';
                    }
                }
            } catch (e) {
                console.warn('[Hub] refreshHubIdToken:', e);
            }
            if (hubIdTokenRef.value && isHubIdTokenFresh(hubIdTokenRef.value)) {
                return hubIdTokenRef.value;
            }
            hubIdTokenRef.value = '';
            return '';
        };

        /**
         * 重新取得 HUB LIFF ID token（LINE ID token 只有約 1 小時效期，且 LIFF SDK 會把舊 token 留在
         * localStorage、不會自動更新；getIDToken() 可能一直回傳過期的那張）。
         * 做法同客戶入口 accounting_api.js：liff.logout() 清掉舊 token，再重新登入：
         *   - LINE 內（LIFF browser）：不能呼叫 liff.login()，改 reload → liff.init() 自動登入取新 token
         *   - 桌機／外部瀏覽器：liff.login({ redirectUri }) 走 LINE Login 再回來
         * 自動重登 2 分鐘內只做一次（避免無限重整）；使用者按「重新登入」時 force=true 不受限。
         */
        const HUB_RELOGIN_AT_KEY = 'hub_liff_relogin_at';
        const HUB_RETURN_HASH_KEY = 'hub_liff_return_hash';
        const reloginHubLiff = (opts = {}) => {
            try {
                const last = parseInt(sessionStorage.getItem(HUB_RELOGIN_AT_KEY) || '0', 10) || 0;
                if (!opts.force && last && (Date.now() - last) < 2 * 60 * 1000) return false;
                sessionStorage.setItem(HUB_RELOGIN_AT_KEY, String(Date.now()));
                if (window.location.hash && window.location.hash !== '#') {
                    sessionStorage.setItem(HUB_RETURN_HASH_KEY, window.location.hash);
                }
            } catch (e) { /* sessionStorage 不可用時仍嘗試重登 */ }
            hubIdTokenRef.value = '';
            try {
                if (typeof liff === 'undefined') {
                    window.location.reload();
                    return true;
                }
                try { if (liff.isLoggedIn && liff.isLoggedIn()) liff.logout(); } catch (eOut) { /* ignore */ }
                let inClient = false;
                try { inClient = !!(liff.isInClient && liff.isInClient()); } catch (eIn) { /* ignore */ }
                if (inClient) {
                    window.location.reload();
                } else {
                    liff.login({ redirectUri: window.location.href });
                }
            } catch (e) {
                console.warn('[Hub] reloginHubLiff:', e);
                window.location.reload();
            }
            return true;
        };
        /** 重新登入回來後，若網址的 #/路由 遺失（LINE Login 轉址），還原到重登前的頁面 */
        const restoreHashAfterRelogin = () => {
            try {
                const back = sessionStorage.getItem(HUB_RETURN_HASH_KEY);
                if (!back) return;
                sessionStorage.removeItem(HUB_RETURN_HASH_KEY);
                if (/^#\/[\w\-\/?=&%.]*$/.test(back) && (!window.location.hash || window.location.hash === '#')) {
                    window.location.hash = back;
                }
            } catch (e) { /* ignore */ }
        };

        /**
         * 會計 iframe：等 currentUser（真 permission）再掛。
         * 舊邏輯「有員工名單即可」會先以 permission=1 掛上，真值到達後改 query →
         * IframeView about:blank 重掛，LINE 內常變成「點開空白、重開才有」。
         */
        const iframeMountReady = computed(() => {
            if (!userProfile.value?.userId) return false;
            const view = currentView.value;
            if (view?.name !== 'iframe') return false;
            const src = String(view.src || '');
            if (src.indexOf('modules/accounting/') < 0) return true;
            return !!currentUser.value;
        });

        // [v411.0 SPA化] 簡易路由系統
        const routes = {
            '#': { name: 'dashboard' },
            '#/dashboard': { name: 'dashboard' },
            '#/project-board': { name: 'project-board' },
            // [v413.0 SPA化] 擴充路由表，將更多獨立頁面以 iframe 方式整合進來
            '#/new-site': { name: 'iframe', src: 'modules/projects/NewSiteForm.html?v=26.10.26.6', title: '新增／修改案場資料' }, // Hub F4：先吃 HubRefCache
            '#/faq': { name: 'iframe', src: 'modules/info/SQAQ2.html', title: '客戶常見問答' },
            '#/fb-human-desk': { name: 'iframe', src: 'modules/info/fb-human-desk.html?v=26.12.30.1', title: 'Messenger 真人客服' },
            '#/daily-report': { name: 'iframe', src: 'modules/projects/daily_report.html?v=26.10.30.5', title: '團隊工作總覽' }, // Hub F8：快取排除離職＋權限字串正規化
            '#/onboarding-flow': { name: 'iframe', src: 'modules/info/onboardingflow.html', title: '客戶接洽流程' }, // [v518.0 修正]
            '#/attendance-report': { name: 'iframe', src: 'modules/attendance/attendance_report.html?v=26.10.30.3', title: '出勤儀表板' }, // 員工名單一律 get_employees 確認
            '#/my-personal': { name: 'iframe', src: 'modules/attendance/attendance_report.html?v=26.10.30.3', title: '我的出勤與假勤', params: '&mode=personal' },
            '#/staff-status-board': { name: 'iframe', src: 'modules/attendance/staff_status_board.html', title: '全員出勤燈號看板' },
            '#/approval-dashboard': { name: 'iframe', src: 'modules/attendance/approval_dashboard.html', title: '假勤審核儀表板' }, // [v515.0 修正] 改為絕對路徑
            '#/leave-request': { name: 'iframe', src: 'modules/attendance/leave_request.html', title: '線上假勤申請' }, // [v515.0 修正] 改為絕對路徑
            '#/shift-schedule': { name: 'iframe', src: 'modules/attendance/shift_schedule.html?v=26.10.26.7', title: '員工排班系統' }, // Hub F5：先吃 HubRefCache 員工
            // [v424.0 架構優化] 將專案工作區與施工回報改為內嵌 iframe
            '#/project-console': { name: 'iframe', src: 'modules/projects/managementconsole.html', title: '專案工作區' }, // [v543.0 修正] 改為正確的模組路徑
            '#/report': { name: 'iframe', src: 'modules/projects/reportV3.html', title: '施工回報' }, // [v605.3] 修正相容性後重新啟用 V3 版本
            '#/material-selection': { name: 'iframe', src: 'modules/projects/designer-material-selection.html', title: '選材管理' },
            // 派工單／派工清單：導向既有獨立頁（專用 LIFF），勿 iframe 以免破壞 Endpoint／登入
            '#/employee-todo': {
                name: 'standalone-redirect',
                src: 'modules/projects/employee-todo/?role=paigong',
                title: '派工單／派工清單'
            },
            // 【您的要求】新增互動式室內設計規劃工具與平面圖校正工具的路由
            '#/layout-planner': { name: 'iframe', src: 'modules/InteriorDesigned/LP_LayoutPlanner.html', title: '互動式室內設計規劃工具' },
            '#/floorplan-straightener': { name: 'iframe', src: 'modules/InteriorDesigned/floorplan-straightener.html', title: '平面圖校正工具' },
            // 【您的要求】新增報價單工具整合路由
            '#/budget-web': { name: 'iframe', src: 'tools/BudgetWeb_Standalone.html', title: '報價單解析器' },
            // Batch 2A（#367）：報價編輯全案號 cache-bust
            '#/quote-editor': { name: 'iframe', src: 'modules/projects/quote-editor.html?v=quote-gb60', title: '線上報價編輯' },
            /** GB-40：Hub 選案清單（線上報價／線上合約共用；hash 可帶 purpose=esign） */
            '#/quote-list': { name: 'iframe', src: 'modules/projects/quote-list.html?v=yy305-gb48', title: '線上報價單' },
            /** Batch2B（#368）：Hub 簽約單入口 → 既有會計「線上合約」分頁（帶案號＋tab） */
            '#/esign-contract': {
                name: 'iframe',
                src: 'modules/accounting/index.html',
                title: '線上合約',
                params: '&route=designer-customer-finance.html'
            },
            '#/esign-form-staff': {
                name: 'iframe',
                src: 'modules/projects/esign-form-staff.html?v=gb95-1',
                title: '線上簽署表格'
            },
            '#/budget-audit': { name: 'iframe', src: 'tools/BudgetAuditor_Standalone_V2.html', title: '案場驗收表' },
            '#/accounting-ingest': { name: 'iframe', src: 'modules/accounting/index.html', title: '收支登錄', params: '&route=accounting_ingest.html' },
            '#/accounting': { name: 'iframe', src: 'modules/accounting/index.html', title: '會計系統' },
            '#/accounting/vendor-payment-approve': { name: 'iframe', src: 'modules/accounting/index.html', title: '請款審核', params: '&route=ledger_review.html' },
            '#/accounting/vendor-payment-finance': { name: 'iframe', src: 'modules/accounting/index.html', title: '廠商待匯款', params: '&route=vendor_payment_finance.html' },
            '#/accounting/payroll-review': { name: 'iframe', src: 'modules/accounting/index.html', title: '薪資審核', params: '&route=payroll_review.html' },
            '#/accounting/payroll-finance': { name: 'iframe', src: 'modules/accounting/index.html', title: '薪資待匯款', params: '&route=payroll_finance.html' },
            '#/accounting/payment-request': { name: 'iframe', src: 'modules/accounting/index.html', title: '待付款請款', params: '&route=payment_request.html' },
            '#/accounting/submit-records': { name: 'iframe', src: 'modules/accounting/index.html', title: '送出紀錄', params: '&route=submit_records.html' },
            '#/accounting/vendor-docs': { name: 'iframe', src: 'modules/accounting/index.html?v=26.11.04.3', title: '單據與存檔', params: '&route=quick_review.html&tab=archive' },
            '#/accounting/quick-review': { name: 'iframe', src: 'modules/accounting/index.html?v=26.11.04.3', title: '單據與存檔', params: '&route=quick_review.html' },
            '#/accounting/customer-finance': { name: 'iframe', src: 'modules/accounting/index.html', title: '追加減與收款', params: '&route=designer-customer-finance.html' },
            '#/accounting/assist-bind-review': { name: 'iframe', src: 'modules/accounting/index.html', title: '協助綁定待審', params: '&route=assist-bind-review.html' },
            // 新檔名 orders-line.html：縮圖改 data URL proxy（LINE 擋跨網域 img）
            '#/shop/orders': { name: 'iframe', src: 'modules/shop/orders-line.html?v=26.12.23.3', title: '官網商店訂單' },
            '#/help': { name: 'iframe', src: 'modules/help/index.html', title: '使用教學' },
            '#/help/accounting-ingest': { name: 'iframe', src: 'modules/help/accounting-ingest.html', title: '收支登錄說明' },
            '#/help/payroll': { name: 'iframe', src: 'modules/help/payroll.html', title: '薪資說明' },
            '#/help/payroll/employee': { name: 'iframe', src: 'modules/help/payroll-employee.html', title: '薪資 — 員工送審' },
            '#/help/payroll/review': { name: 'iframe', src: 'modules/help/payroll-review.html', title: '薪資 — 審核' },
            '#/help/payroll/finance': { name: 'iframe', src: 'modules/help/payroll-finance.html', title: '薪資 — 待匯款' },
            '#/help/payment-request': { name: 'iframe', src: 'modules/help/payment-request.html', title: '待付款申請說明' },
            '#/help/payment-request/apply': { name: 'iframe', src: 'modules/help/payment-request-apply.html', title: '待付款申請 — 申請' },
            '#/help/payment-request/review': { name: 'iframe', src: 'modules/help/payment-request-review.html', title: '待付款申請 — 審核' },
            '#/help/payment-request/finance': { name: 'iframe', src: 'modules/help/payment-request-finance.html', title: '待付款申請 — 匯款' },
            '#/help/attendance': { name: 'iframe', src: 'modules/help/attendance.html', title: '出勤與假勤說明' },
            '#/help/projects': { name: 'iframe', src: 'modules/help/projects.html', title: '案場與施工回報說明' },
            '#/help/design-tools': { name: 'iframe', src: 'modules/help/design-tools.html', title: '設計工具說明' },
            '#/help/budget': { name: 'iframe', src: 'modules/help/budget.html', title: '報價與驗收說明' },
            '#/help/assistant-workflow': { name: 'iframe', src: 'modules/help/assistant-workflow.html', title: '助理工作流程說明' },
        };
        // [v513.0 新增] 補上員工資料編輯頁面的路由
        routes['#/employee-editor'] = { name: 'iframe', src: 'modules/attendance/employee_editor.html', title: '員工資料編輯' }; // [v515.0 修正] 改為絕對路徑
        // 公司知識庫（注意：#/knowledge 已被 index.html 轉去公開 FAQ 頁，故用 #/kb）
        routes['#/kb'] = { name: 'iframe', src: 'modules/kb/index.html', title: '公司知識庫' };
        routes['#/lv2-assistant'] = { name: 'iframe', src: 'modules/lv2-assistant/index.html', title: '內部公務助理' };
        const handleRouteChange = () => {
            const hash = window.location.hash || '#';
            // [v425.0 架構優化] 處理帶有查詢參數的 hash 路由
            const [path, queryString] = hash.split('?');
            const route = routes[path] || routes['#'];
            const hashParams = queryString ? `&${queryString}` : '';
            const routeParams = route.params || '';
            // 商店訂單：每次進入都換新檔路徑＋時間戳，逼 LINE WebView 重抓 HTML
            let src = route.src;
            if (path === '#/shop/orders') {
                src = 'modules/shop/orders-line.html?v=26.12.23.3&_cb=' + Date.now();
                try {
                    const mock = new URLSearchParams(window.location.search).get('shop_mock');
                    if (mock) src += '&shop_mock=' + encodeURIComponent(mock);
                } catch (eMock) { /* 沒有示意參數就走正式列表 */ }
            }

            currentView.value = {
                ...route,
                src: src || route.src,
                params: hashParams + routeParams
            };
            if (path === '#/attendance-report' && Number(currentUser.value?.permission || 0) > 0
                && Number(currentUser.value?.permission || 0) < 4) {
                window.location.replace('#/my-personal');
                return;
            }
            if (path === '#/kb' && Number(currentUser.value?.permission || 0) > 0
                && Number(currentUser.value?.permission || 0) < 2) {
                window.location.replace('#/dashboard');
                return;
            }
            if (path === '#/lv2-assistant' && Number(currentUser.value?.permission || 0) > 0
                && Number(currentUser.value?.permission || 0) < 2) {
                window.location.replace('#/dashboard');
                return;
            }
            if (path === '#/fb-human-desk' && Number(currentUser.value?.permission || 0) > 0
                && Number(currentUser.value?.permission || 0) < 2) {
                window.location.replace('#/dashboard');
                return;
            }
            if (path === '#/employee-todo') {
                const perm = Number(currentUser.value?.permission || 0);
                if (perm > 0 && perm < 2) {
                    window.location.replace('#/dashboard');
                    return;
                }
                // 獨立頁＋專用 LIFF：整頁導向，不經 IframeView（不改 employee-todo 網址／LIFF）
                window.location.assign(route.src || 'modules/projects/employee-todo/?role=paigong');
                return;
            }
            console.log(`[Router] Navigated to: ${hash}`, route);
        };

        // --- 方法 (Methods) ---
        const openLightbox = (images, startIndex = 0) => {
            console.log('[Lightbox] openLightbox called with:', { images, startIndex });
            if (!images || images.length === 0) return;

            // [v559.6 終極修正] 使用 nextTick 強制 Vue 在下一個 DOM 更新循環中更新畫面。
            // 這是為了解決在複雜的跨 iframe 通訊中，響應式更新偶爾會失效的邊界情況。
            // 1. 先更新資料
            lightbox.value.images = images;
            lightbox.value.currentIndex = startIndex;

            // 2. 在下一個 "tick" 中更新可見性，強制觸發渲染
            nextTick(() => {
                lightbox.value.visible = true;
                document.body.style.overflow = 'hidden'; // 在燈箱可見時才鎖定滾動
            });
        };

        const closeLightbox = () => {
            if (!lightbox.value.visible) return; // 防止重複觸發

            // 恢復背景滾動
            document.body.style.overflow = '';

            // [v559.6] 為了與 openLightbox 的邏輯對稱，此處也直接修改屬性
            lightbox.value.visible = false;

            // 延遲清空資料，讓淡出動畫能順利完成
            setTimeout(() => {
                lightbox.value.images = [];
            }, 300);
        };

        const showNextImage = () => {
            if (lightbox.value.images.length === 0) return;
            lightbox.value.currentIndex = (lightbox.value.currentIndex + 1) % lightbox.value.images.length;
        };

        const showPrevImage = () => {
            if (lightbox.value.images.length === 0) return;
            lightbox.value.currentIndex = (lightbox.value.currentIndex - 1 + lightbox.value.images.length) % lightbox.value.images.length;
        };

        const handleKeydown = (e) => {
            if (!lightbox.value.visible) return;
            if (e.key === 'ArrowRight') showNextImage();
            if (e.key === 'ArrowLeft') showPrevImage();
        };
        const fetchAttendanceData = async () => {
            if (!userProfile.value) return { success: false };
            if (hubAttendanceInflight) return hubAttendanceInflight;
            hubAttendanceInflight = (async () => {
                const url = new URL(CONFIG.ATTENDANCE_GAS_WEB_APP_URL);
                url.searchParams.append('page', 'attendance_api');
                url.searchParams.append('action', 'get_hub_core_data');
                url.searchParams.append('userId', userProfile.value.userId);
                url.searchParams.append('userName', userProfile.value.displayName);
                const response = await fetch(url);
                return response.json();
            })().finally(() => {
                hubAttendanceInflight = null;
            });
            return hubAttendanceInflight;
        };

        /** 今日打卡燈號（輕量 API，供快取＋背景更新） */
        const fetchTodayPresence = async () => {
            if (!userProfile.value) return { success: false };
            const url = new URL(CONFIG.ATTENDANCE_GAS_WEB_APP_URL);
            url.searchParams.append('page', 'attendance_api');
            url.searchParams.append('action', 'get_hub_today_presence');
            url.searchParams.append('userId', userProfile.value.userId);
            const response = await fetch(url);
            return response.json();
        };

        const refreshTodayPresenceInBackground = () => {
            if (hubPresenceInflight) return hubPresenceInflight;
            presenceLoading.value = true;
            hubPresenceInflight = fetchTodayPresence().then((result) => {
                if (result && result.success && result.todayPresence) {
                    if (JSON.stringify(todayPresence.value) !== JSON.stringify(result.todayPresence)) {
                        todayPresence.value = result.todayPresence;
                    }
                    saveHubPresenceCache(result.todayPresence);
                }
            }).catch((e) => {
                console.warn('[Hub] 背景更新燈號失敗（維持快取）:', e);
            }).finally(() => {
                presenceLoading.value = false;
                hubPresenceInflight = null;
            });
            return hubPresenceInflight;
        };

        let presencePollTimer = null;

        const stopPresencePolling = () => {
            if (presencePollTimer) {
                clearInterval(presencePollTimer);
                presencePollTimer = null;
            }
        };

        const startPresencePolling = () => {
            stopPresencePolling();
            presencePollTimer = setInterval(() => {
                refreshTodayPresenceInBackground();
            }, HUB_PRESENCE_POLL_MS);
        };

        // 權限 2+ 可見「人員出席」燈號；不可只限權限 4+，否則一般員工會因無資料而誤顯示紅燈
        const canViewPresenceLights = computed(() => Number(currentUser.value?.permission || 0) >= 2);

        /** 核心剛帶回今日燈號 → 略過立刻再打燈號 API（F1） */
        const shouldSkipImmediatePresenceFetch = () => {
            return hubPresenceFromCoreAt > 0
                && (Date.now() - hubPresenceFromCoreAt) < HUB_PRESENCE_COALESCE_MS;
        };

        const syncPresenceRefreshForView = (viewName) => {
            const skipFetch = shouldSkipImmediatePresenceFetch();
            if (viewName === 'dashboard' && canViewPresenceLights.value) {
                if (!skipFetch) refreshTodayPresenceInBackground();
                startPresencePolling();
            } else {
                stopPresencePolling();
                if (canViewPresenceLights.value && !skipFetch) {
                    refreshTodayPresenceInBackground();
                }
            }
        };

        const hubRecentReportsStartStr = () => {
            const d = new Date();
            d.setDate(d.getDate() - 2);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        };

        const fetchTodayReports = async () => {
            if (!userProfile.value) return { success: false };
            const startStr = hubRecentReportsStartStr();
            const endStr = hubPresenceTodayStr();
            const url = new URL(CONFIG.GAS_WEB_APP_URL);
            url.searchParams.append('page', 'get_daily_reports');
            url.searchParams.append('startDate', startStr);
            url.searchParams.append('endDate', endStr);
            url.searchParams.append('userName', userProfile.value.displayName);
            const response = await fetch(url);
            return response.json();
        };

        const applyTodayReportsPayload = (result) => {
            if (result && result.success && Array.isArray(result.data)) {
                if (JSON.stringify(todayReports.value) !== JSON.stringify(result.data)) {
                    todayReports.value = result.data;
                }
                saveDailyCache(hubSidebarDailyCacheKey('spa_hub_today_reports'), result.data);
                todayReportsError.value = '';
                return true;
            }
            return false;
        };

        const refreshTodayReportsInBackground = () => {
            if (hubTodayReportsInflight) return hubTodayReportsInflight;
            todayReportsLoading.value = true;
            const tryOnce = () => fetchTodayReports().then(applyTodayReportsPayload).catch((e) => {
                console.warn('[Hub] 背景更新今日回報失敗（維持快取）:', e);
                return false;
            });
            hubTodayReportsInflight = tryOnce().then((ok) => {
                if (ok) return true;
                return new Promise((resolve) => setTimeout(resolve, 800)).then(tryOnce);
            }).then((ok) => {
                if (!ok) {
                    todayReportsError.value = '施工回報暫時讀不到。這不代表今天沒人回報。';
                }
            }).finally(() => {
                todayReportsLoading.value = false;
                hubTodayReportsInflight = null;
            });
            return hubTodayReportsInflight;
        };

        const accountingPost = async (body) => {
            const res = await fetch(CONFIG.ACCOUNTING_GAS_WEB_APP_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain' },
                body: JSON.stringify(body)
            });
            const text = await res.text();
            const trimmed = (text || '').trim();
            if (!trimmed || trimmed.charAt(0) === '<') return { success: false, message: '會計 API 異常（HTTP ' + res.status + '）' };
            try { return JSON.parse(trimmed); } catch (e) { return { success: false, message: '會計 API JSON 解析失敗' }; }
        };

        const fetchPaymentTodos = async () => {
            const perm = Number(currentUser.value?.permission || 0);
            // ≥3 可看待審；≥4 才看待匯（與請款審核檢視／財務待匯對齊）
            if (perm < 3) {
                return { ok: true, skipped: true, pendingReview: [], pendingPayment: [] };
            }
            const uid = String(currentUser.value?.userId || userProfile.value?.userId || '').trim();
            const idToken = refreshHubIdToken() || '';
            if (!idToken && !uid) {
                return {
                    ok: false,
                    message: '還沒登入完成，款項待辦暫時無法更新',
                    pendingReview: [],
                    pendingPayment: []
                };
            }
            const auth = {};
            if (idToken) auth.liff_id_token = idToken;
            if (uid) auth.user_id = uid;
            // LIFF token 過期時只剩 user_id：附 hub_gate_ticket（accounting-gas HubUserIdGate）；取不到照常送出
            const hubGate = window.HubGateTicket;
            if (uid && hubGate && typeof hubGate.attach === 'function') {
                await hubGate.attach(auth, { liffToken: idToken, action: 'vendor_payment_list' });
            }
            const tasks = [];
            if (perm >= 3) {
                tasks.push(
                    accountingPost({ action: 'vendor_payment_list', auth, status: 'pending_review' })
                        .then((rv) => ({ key: 'review', rv }))
                        .catch((e) => ({ key: 'review', rv: { success: false, message: (e && e.message) || '待審列表讀取失敗' } }))
                );
            }
            if (perm >= 4) {
                tasks.push(
                    accountingPost({ action: 'vendor_payment_list', auth, status: 'pending_payment' })
                        .then((pay) => ({ key: 'pay', rv: pay }))
                        .catch((e) => ({ key: 'pay', rv: { success: false, message: (e && e.message) || '待匯列表讀取失敗' } }))
                );
            }
            const parts = await Promise.all(tasks);
            const todos = { pendingReview: [], pendingPayment: [] };
            const failures = [];
            const friendlyHubPaymentFail = (raw) => {
                const s = String(raw || '').trim();
                if (/LIFF 驗證失敗/.test(s)) {
                    return '款項待辦暫時無法核對身分，請重新整理主控台再試';
                }
                return s;
            };
            parts.forEach((part) => {
                if (part.key === 'review') {
                    if (part.rv && part.rv.success) todos.pendingReview = part.rv.items || [];
                    else failures.push(friendlyHubPaymentFail((part.rv && part.rv.message) || '待審列表讀取失敗'));
                } else if (part.rv && part.rv.success) {
                    todos.pendingPayment = part.rv.items || [];
                } else {
                    failures.push(friendlyHubPaymentFail((part.rv && part.rv.message) || '待匯列表讀取失敗'));
                }
            });
            if (failures.length) {
                return {
                    ok: false,
                    message: failures.join('；'),
                    pendingReview: todos.pendingReview,
                    pendingPayment: todos.pendingPayment
                };
            }
            return { ok: true, pendingReview: todos.pendingReview, pendingPayment: todos.pendingPayment };
        };

        const refreshPaymentTodosInBackground = () => {
            const perm = Number(currentUser.value?.permission || 0);
            if (perm < 3) {
                paymentTodosLoading.value = false;
                paymentTodosError.value = '';
                return Promise.resolve();
            }
            if (hubPaymentTodosInflight) return hubPaymentTodosInflight;
            paymentTodosLoading.value = true;
            const applyResult = (result) => {
                const merged = mergeHubPaymentTodosFetch(paymentTodos.value, result);
                if (JSON.stringify(paymentTodos.value) !== JSON.stringify(merged.todos)) {
                    paymentTodos.value = merged.todos;
                }
                paymentTodosError.value = merged.error;
                if (merged.saveCache) {
                    saveDailyCache(hubSidebarDailyCacheKey('spa_hub_payment_todos'), merged.todos);
                }
                return !merged.error;
            };
            const tryOnce = () => fetchPaymentTodos().then(applyResult).catch((e) => {
                console.warn('[Hub] 背景更新款項待辦失敗（維持快取）:', e);
                applyResult({
                    ok: false,
                    message: (e && e.message) || '款項待辦載入失敗，請再試'
                });
                return false;
            });
            hubPaymentTodosInflight = tryOnce().then((ok) => {
                if (ok) return true;
                return new Promise((resolve) => setTimeout(resolve, 800)).then(tryOnce);
            }).finally(() => {
                paymentTodosLoading.value = false;
                hubPaymentTodosInflight = null;
            });
            return hubPaymentTodosInflight;
        };

        let shopApiLoad = null;
        const ensureShopApi = () => {
            if (window.ShopApi) return Promise.resolve(window.ShopApi);
            if (shopApiLoad) return shopApiLoad;
            shopApiLoad = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = './shared/js/shop_api.js?v=26.12.23.2';
                s.onload = () => resolve(window.ShopApi);
                s.onerror = () => reject(new Error('商店訂單讀取程式載入失敗'));
                document.head.appendChild(s);
            }).catch((e) => {
                shopApiLoad = null;
                throw e;
            });
            return shopApiLoad;
        };

        const shopStaffAuthFromHub = () => {
            let access = '';
            try {
                if (typeof liff !== 'undefined' && liff.getAccessToken && liff.isLoggedIn && liff.isLoggedIn()) {
                    access = liff.getAccessToken() || '';
                }
            } catch (eAccess) { /* 本地測試沒有 LINE */ }
            return {
                liff_id_token: refreshHubIdToken() || '',
                line_access_token: access,
                user_id: (currentUser.value && currentUser.value.userId) || (userProfile.value && userProfile.value.userId) || ''
            };
        };

        const refreshShopNewOrders = () => {
            const perm = Number(currentUser.value?.permission || 0);
            if (perm < 3) {
                shopNewOrderCount.value = 0;
                return Promise.resolve();
            }
            return ensureShopApi().then((api) => {
                if (!api || typeof api.listOrdersStaff !== 'function') return null;
                return api.listOrdersStaff(shopStaffAuthFromHub());
            }).then((res) => {
                if (!res || !res.success) return;
                const orders = (res.data && res.data.orders) || [];
                const api = window.ShopApi;
                const n = api && typeof api.countNewUnprocessed === 'function'
                    ? api.countNewUnprocessed(orders)
                    : 0;
                shopNewOrderCount.value = n;
            }).catch((e) => {
                console.warn('[Hub] 官網新訂單提醒讀不到（卡片先不顯示泡泡）:', e);
            });
        };

        const onTodayReportsUpdated = (list) => {
            todayReports.value = list;
            saveDailyCache(hubSidebarDailyCacheKey('spa_hub_today_reports'), list);
        };

        /** 合併兩次 get_latest_schedule 回傳（供主控台「今天／明天」橫跨兩個曆月時） */
        const mergeSchedulePayloads = (a, b) => {
            const holidays = [...new Set([...(a.holidays || []), ...(b.holidays || [])])];
            const schedule = { ...(a.schedule || {}) };
            const bSch = b.schedule || {};
            for (const uid of Object.keys(bSch)) {
                if (!schedule[uid]) {
                    schedule[uid] = { ...bSch[uid] };
                } else {
                    schedule[uid] = { ...schedule[uid], ...bSch[uid] };
                }
            }
            return { schedule, holidays };
        };

        const hubLocalMock = () => {
            const host = window.location.hostname;
            if (host !== '127.0.0.1' && host !== 'localhost') return '';
            try {
                return String(new URLSearchParams(window.location.search).get('mock') || '');
            } catch (eMock) {
                return '';
            }
        };

        // 抓當月排班資料（供主控台人員出席使用）；若「明天／後天」跨月，多抓並合併。
        const fetchLatestScheduleForThisMonth = async () => {
            if (!userProfile.value) return { ok: false, message: '尚未取得使用者資料' };
            if (hubLocalMock() === 'schedulefail') {
                return { ok: false, message: '班表載入失敗，請再試' };
            }
            const now = new Date();
            const y = now.getFullYear();
            const m = now.getMonth() + 1;
            const dayAfter = new Date(now);
            dayAfter.setDate(dayAfter.getDate() + 2);
            const ty = dayAfter.getFullYear();
            const tm = dayAfter.getMonth() + 1;

            const fetchOne = async (year, month) => {
                const url = new URL(CONFIG.ATTENDANCE_GAS_WEB_APP_URL);
                url.searchParams.append('page', 'attendance_api');
                url.searchParams.append('action', 'get_latest_schedule');
                url.searchParams.append('year', String(year));
                url.searchParams.append('month', String(month));
                url.searchParams.append('userId', userProfile.value.userId);
                url.searchParams.append('userName', userProfile.value.displayName);
                const response = await fetch(url);
                if (!response.ok) {
                    throw new Error('班表載入失敗，請再試');
                }
                return response.json();
            };

            try {
                const first = await fetchOne(y, m);
                if (first && first.success === false) {
                    return { ok: false, message: first.message || '班表載入失敗，請再試' };
                }
                if (!isValidSchedulePayload(first)) {
                    return { ok: false, message: '班表載入失敗，請再試' };
                }
                let merged = {
                    ok: true,
                    schedule: first.schedule || {},
                    holidays: first.holidays || []
                };
                if (ty !== y || tm !== m) {
                    const second = await fetchOne(ty, tm);
                    if (second && second.success === false) {
                        return { ok: false, message: second.message || '班表載入失敗，請再試' };
                    }
                    if (isValidSchedulePayload(second)) {
                        merged = {
                            ok: true,
                            ...mergeSchedulePayloads(
                                { schedule: merged.schedule, holidays: merged.holidays },
                                { schedule: second.schedule, holidays: second.holidays || [] }
                            )
                        };
                    }
                }
                return merged;
            } catch (e) {
                console.warn('[Hub] 取得班表失敗:', e);
                return { ok: false, message: (e && e.message) || '班表載入失敗，請再試' };
            }
        };

        const applyScheduleResult = (result) => {
            const merged = mergeHubScheduleFetch(monthSchedule.value, result);
            monthSchedule.value = merged.schedule;
            scheduleError.value = merged.error;
            if (merged.saveCache) {
                saveCache(scheduleCacheKey(), merged.schedule, 7);
            }
            return !merged.error;
        };

        const refreshScheduleInBackground = () => {
            if (!userProfile.value) return Promise.resolve(false);
            scheduleLoading.value = true;
            const tryOnce = () => fetchLatestScheduleForThisMonth().then(applyScheduleResult);
            return tryOnce().then((ok) => {
                if (ok) return true;
                return new Promise((resolve) => setTimeout(resolve, 800)).then(tryOnce);
            }).finally(() => {
                scheduleLoading.value = false;
            });
        };

        const fetchHubProjectsData = async () => {
            if (!userProfile.value) return { success: false, message: '尚未取得使用者資料' };
            if (hubProjectsInflight) return hubProjectsInflight;
            hubProjectsInflight = (async () => {
                try {
                    const user = currentUser.value || { userId: userProfile.value.userId, userName: userProfile.value.displayName, permission: 1, group: '未分類' };
                    // GB-39：token 改放 POST body（禁止放 GET query）；取不到仍可送（後端 audit 只記 log）
                    const body = {
                        action: 'get_hub_projects_data',
                        userId: userProfile.value.userId,
                        userProfile: user
                    };
                    const hubTok = refreshHubIdToken() || '';
                    if (hubTok) body.liff_id_token = hubTok;
                    const formData = new FormData();
                    formData.append('payload', JSON.stringify(body));
                    const response = await fetch(CONFIG.GAS_WEB_APP_URL, {
                        method: 'POST',
                        body: formData
                    });
                    const text = await response.text();
                    const trimmed = (text || '').trim();
                    if (!trimmed || trimmed.charAt(0) === '<') {
                        return { success: false, message: '專案清單暫時讀不到' };
                    }
                    try {
                        return JSON.parse(trimmed);
                    } catch (e) {
                        return { success: false, message: '專案清單回傳格式異常' };
                    }
                } catch (e) {
                    console.warn('[Hub] 取得專案清單失敗（維持快取）:', e);
                    return { success: false, message: (e && e.message) || '讀取專案清單失敗' };
                }
            })().finally(() => {
                hubProjectsInflight = null;
            });
            return hubProjectsInflight;
        };

        const hasWarmHubBootstrapCache = () => {
            const hasEmp = !!(cachedEmployees && cachedEmployees.length);
            const hasProj = Array.isArray(cachedProjects); // 空陣列也算有效（真的沒案子）
            return hasEmp && hasProj;
        };

        /** 同 session 20 秒內剛成功抓過、或另一輪還在飛 → 連背景也不再打（擋 LIFF／連點造成的重複 GET） */
        const wasHubBootstrapFetchedRecently = () => {
            try {
                const now = Date.now();
                const fetchedAt = parseInt(sessionStorage.getItem(HUB_BOOT_FETCHED_AT_KEY) || '0', 10) || 0;
                if (fetchedAt && (now - fetchedAt) < HUB_BOOT_COALESCE_MS) return true;
                const inflightAt = parseInt(sessionStorage.getItem(HUB_BOOT_INFLIGHT_AT_KEY) || '0', 10) || 0;
                if (inflightAt && (now - inflightAt) < HUB_BOOT_COALESCE_MS) return true;
                return false;
            } catch (e) {
                return false;
            }
        };

        const markHubBootstrapInflight = () => {
            try {
                sessionStorage.setItem(HUB_BOOT_INFLIGHT_AT_KEY, String(Date.now()));
            } catch (e) { /* ignore */ }
        };

        const clearHubBootstrapInflight = () => {
            try {
                sessionStorage.removeItem(HUB_BOOT_INFLIGHT_AT_KEY);
            } catch (e) { /* ignore */ }
        };

        const markHubBootstrapFetched = () => {
            try {
                sessionStorage.setItem(HUB_BOOT_FETCHED_AT_KEY, String(Date.now()));
                sessionStorage.removeItem(HUB_BOOT_INFLIGHT_AT_KEY);
            } catch (e) { /* ignore */ }
        };

        const applyAttendancePayload = (attendanceResult) => {
            if (!(attendanceResult && attendanceResult.success && attendanceResult.employees)) return false;
            const emps = attendanceResult.employees;
            if (hubRef()) hubRef().set('employees', emps);
            else saveCache('spa_hub_employees', emps, 3);
            window.spaAllEmployees = emps;
            if (JSON.stringify(allEmployees.value) !== JSON.stringify(emps)) {
                allEmployees.value = emps;
            }
            if (attendanceResult.operator) {
                operatorProfile.value = attendanceResult.operator;
            }
            pendingApprovals.value =
                (attendanceResult.pendingRequests?.length || 0) +
                (attendanceResult.pendingAppeals?.length || 0);
            pendingRequestsRaw.value = attendanceResult.pendingRequests || [];
            if (attendanceResult.todayPresence && typeof attendanceResult.todayPresence === 'object') {
                todayPresence.value = attendanceResult.todayPresence;
                saveHubPresenceCache(attendanceResult.todayPresence);
                hubPresenceFromCoreAt = Date.now();
            }
            syncHubOperatorSession();
            return true;
        };

        const applyHubProjectsPayload = (projectsResult) => {
            if (projectsResult && projectsResult.success && projectsResult.data) {
                const newProjects = projectsResult.data.projects || [];
                if (hubRef()) hubRef().set('projects', newProjects);
                else saveCache('spa_hub_projects', newProjects, 3);
                window.spaAllProjects = newProjects;
                if (JSON.stringify(allProjects.value) !== JSON.stringify(newProjects)) {
                    allProjects.value = newProjects;
                }
                if (projectsResult.data.notifications) {
                    notifications.value = projectsResult.data.notifications;
                }
                projectsError.value = '';
                return true;
            }
            return false;
        };

        const refreshHubProjects = () => {
            projectsLoading.value = true;
            const tryOnce = () => fetchHubProjectsData().then(applyHubProjectsPayload);
            return tryOnce().then((ok) => {
                if (ok) return true;
                return new Promise((resolve) => setTimeout(resolve, 800)).then(tryOnce);
            }).then((ok) => {
                if (!ok) {
                    projectsError.value = '專案清單暫時讀不到。這不代表你沒有案子。';
                }
            }).finally(() => {
                projectsLoading.value = false;
            });
        };

        const processNotificationAction = async (payload) => {
            try {
                const apiPayload = { ...payload, action: 'process_notification_action' };
                // [v549.0 CORS 修正] 將請求方式改為 FormData，以繞過 CORS 預檢請求。
                const formData = new FormData();
                formData.append('payload', JSON.stringify(apiPayload)); // [v602.0 重構] 改為使用 CONFIG
                const response = await fetch(CONFIG.GAS_WEB_APP_URL, {
                    method: 'POST',
                    body: formData,
                });
                const result = await response.json();
                if (!result.success) throw new Error(result.message);
                return result;
            } catch (error) {
                console.error('[API] 處理通知動作失敗:', error);
                alert(`操作失敗: ${error.message}`);
            }
        };

        const handleNotificationAction = ({ action, notificationId, content }) => {
            const notification = notifications.value.find(n => n.NotificationID === notificationId);
            if (!notification) return;

            const isTaskType = notification.ActionType === 'ReplyText' || notification.ActionType === 'ConfirmCompletion';
            let subAction = '';

            if (action === 'delete') {
                subAction = isTaskType ? 'archive' : 'mark_read';
            } else if (action === 'reply') {
                subAction = 'reply';
            } else if (action === 'complete') {
                subAction = 'complete';
            }

            if (subAction) {
                // 樂觀更新：立即從畫面上移除
                notifications.value = notifications.value.filter(n => n.NotificationID !== notificationId);
                processNotificationAction({ subAction, notificationId, content, userName: userProfile.value.displayName });
            }
        };

        const clearAllNotifications = () => {
            const idsToMarkRead = notifications.value
                .filter(n => n.ActionType === 'None')
                .map(n => n.NotificationID);

            if (idsToMarkRead.length > 0) {
                // 樂觀更新
                notifications.value = notifications.value.filter(n => n.ActionType !== 'None');
                processNotificationAction({ subAction: 'mark_read', notificationIds: idsToMarkRead.join(',') });
            }
        };

        // [v559.8 核心重構] 將所有非同步初始化邏輯移出 onMounted，確保 setup 同步返回。
        const initializeApplication = async () => {
            const isLocalTest = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';

            // 2. [v429.0 效能優化] 如果已有快取，則立即結束載入動畫，讓使用者看到畫面
            if (cachedEmployees && cachedProjects) {
                isLoading.value = false;
                console.log('⚡️ 從快取載入資料，立即渲染畫面。');
            }

            try {
                if (isLocalTest) {
                    userProfile.value = { userId: 'Ud58333430513b7527106fa71d2e30151', displayName: '俊豪 (本地測試)' };
                    operatorProfile.value = {
                        userId: 'Ud58333430513b7527106fa71d2e30151',
                        userName: '俊豪 (本地測試)',
                        permission: 3,
                        group: '設計',
                        shiftStart: '08:30',
                        shiftEnd: '17:30'
                    };
                    syncHubOperatorSession();
                } else {
                    await liff.init({ liffId: CONFIG.HUB_LIFF_ID }); // 使用專屬於主控台的 LIFF ID
                    if (!liff.isLoggedIn()) {
                        liff.login();
                        return;
                    }
                    userProfile.value = await liff.getProfile();
                    refreshHubIdToken();
                    restoreHashAfterRelogin();
                }
                // F6：有快取員工時立刻寫本分頁操作者；核心回來後 applyAttendancePayload 會再覆寫一次
                syncHubOperatorSession();

                // 核心＋專案：
                // - 有快取 → 先畫面、背景更新（不擋「正在驗證…」）
                // - 同 session 20 秒內剛抓過 → 整輪略過（LIFF 連開／重整不會疊很多 GET）
                // - 無快取 → 仍 await 一輪（失敗專案再 retry 一次）
                // 手動重試／iframe invalidate 仍走 refreshHubProjects（不受 20 秒略過影響）
                if (wasHubBootstrapFetchedRecently() && hasWarmHubBootstrapCache()) {
                    console.log('⚡️ 主控台核心／專案 20 秒內剛更新過，略過本輪重抓');
                    projectsLoading.value = false;
                } else if (hasWarmHubBootstrapCache()) {
                    console.log('⚡️ 主控台沿用快取畫面，背景更新核心／專案');
                    projectsLoading.value = false;
                    markHubBootstrapInflight();
                    Promise.all([
                        fetchAttendanceData().catch((e) => {
                            console.warn('[Hub] 背景更新出勤核心失敗（維持快取）:', e);
                            return { success: false };
                        }),
                        fetchHubProjectsData()
                    ]).then(([attendanceResult, projectsResult]) => {
                        let ok = false;
                        if (applyAttendancePayload(attendanceResult)) ok = true;
                        if (applyHubProjectsPayload(projectsResult)) ok = true;
                        if (ok) markHubBootstrapFetched();
                        else clearHubBootstrapInflight();
                    });
                } else {
                    projectsLoading.value = true;
                    markHubBootstrapInflight();
                    const [attendanceResult, projectsResult] = await Promise.all([
                        fetchAttendanceData().catch((e) => {
                            console.warn('[Hub] 取得出勤核心資料失敗（維持快取）:', e);
                            return { success: false };
                        }),
                        fetchHubProjectsData()
                    ]);

                    if (applyAttendancePayload(attendanceResult)) markHubBootstrapFetched();

                    if (!applyHubProjectsPayload(projectsResult)) {
                        const retry = await new Promise((resolve) => setTimeout(resolve, 800)).then(() => fetchHubProjectsData());
                        if (!applyHubProjectsPayload(retry)) {
                            projectsError.value = '專案清單暫時讀不到。這不代表你沒有案子。';
                            clearHubBootstrapInflight();
                        } else {
                            markHubBootstrapFetched();
                        }
                    } else {
                        markHubBootstrapFetched();
                    }
                    projectsLoading.value = false;
                }

                // 今日燈號：SWR（先顯示快取／核心資料，背景抓最新；主控台另每 30 分更新）
                syncPresenceRefreshForView(currentView.value.name);

                // 主控台側欄：今日回報、款項待辦（SWR + 每日快取）
                refreshTodayReportsInBackground();
                refreshPaymentTodosInBackground();
                refreshShopNewOrders();

                // 背景抓當月班表（SWR：先顯示快取；失敗不寫空快取、不把大家都顯示成上班）。
                refreshScheduleInBackground();
            } catch (error) {
                console.error('Initialization Error:', error);
                projectsLoading.value = false;
                // [v605.0 專家級防禦] 解決 invalid authorization code 導致的初始化死循環
                // 當 code 已被使用或過期時，liff.init 會噴出此錯誤。
                // 解決方案：偵測 URL 是否包含 code 且發生錯誤，若是則清空 URL 重新嘗試。
                if (error.message && error.message.includes('invalid authorization code')) {
                    const url = new URL(window.location.href);
                    if (url.searchParams.has('code')) {
                        console.warn('⚠️ 偵測到無效的授權代碼，正在清理 URL 並重試...');
                        url.searchParams.delete('code');
                        url.searchParams.delete('state'); // 同步清理 state
                        window.location.replace(url.toString());
                        return;
                    }
                }
            } finally {
                isLoading.value = false;
            }
        };

        // --- 生命週期鉤子 (Lifecycle Hooks) ---
        onMounted(() => {
            initializeApplication();
        });

        // [v559.3 核心修正] 將 handleIframeMessage 移入 setup 作用域，確保能存取 openLightbox。
        const handleIframeMessage = (event) => {
            // 為了安全，可以檢查 event.origin
            // if (event.origin !== 'https://your-expected-origin.com') return;

            const { type, payload } = event.data;
            if (type === 'spa_hub_invalidate_projects') {
                try {
                    if (hubRef()) hubRef().invalidate('projects');
                    else localStorage.removeItem('spa_hub_projects');
                } catch (e) { /* ignore */ }
                refreshHubProjects();
                return;
            }
            if (type === 'openLightbox' && payload) {
                console.log('[Lightbox] Received message from iframe:', payload);
                openLightbox(payload.images, payload.index);
                return;
            }
            if (type === 'shop_orders_changed') {
                if (event.origin !== window.location.origin) return;
                refreshShopNewOrders();
                return;
            }
            if (type === 'request_hub_profile') {
                if (event.origin !== window.location.origin) return;
                const cu = currentUser.value;
                const up = userProfile.value;
                const projectIds = (allProjects.value || [])
                    .map((p) => String(p.id || p['案號'] || '').trim())
                    .filter(Boolean);
                const profile = {
                    user_id: String(cu?.userId || up?.userId || '').trim(),
                    permission: Number(cu?.permission || 0),
                    display_name: String(
                        cu?.userName || cu?.displayName || up?.displayName || '員工',
                    ).trim(),
                    authorized_project_ids: projectIds,
                    storage_snapshot: {},
                };
                if (event.source && typeof event.source.postMessage === 'function') {
                    event.source.postMessage(
                        { type: 'hub_profile', profile },
                        event.origin,
                    );
                }
                return;
            }
            if (type === 'request_hub_liff_token') {
                let tok = '';
                try {
                    tok = refreshHubIdToken();
                } catch (eTok) {
                    console.warn('[Hub] request_hub_liff_token handler:', eTok);
                    try {
                        if (typeof liff !== 'undefined' && liff.getIDToken) tok = liff.getIDToken() || '';
                        if (tok && !isHubIdTokenFresh(tok)) tok = '';
                    } catch (e2) { /* ignore */ }
                }
                let access = '';
                try {
                    if (typeof liff !== 'undefined' && liff.getAccessToken && liff.isLoggedIn && liff.isLoggedIn()) {
                        access = liff.getAccessToken() || '';
                    }
                } catch (eAccess) { /* ignore */ }
                if (!tok && !access) {
                    console.warn('[Hub] iframe 索取登入票，登入票與通行票目前都沒有');
                }
                if (event.source && typeof event.source.postMessage === 'function') {
                    event.source.postMessage({
                        type: 'hub_liff_token',
                        token: tok,
                        access_token: access
                    }, event.origin || '*');
                }
                return;
            }
            // iframe（如 #/kb）拿到過期／空的 token 或 API 回 401 → 請主控台重新登入取新 token（只接受同網站 iframe）
            if (type === 'request_hub_liff_relogin') {
                if (event.origin !== window.location.origin) return;
                const started = reloginHubLiff({ force: !!(event.data && event.data.force) });
                if (event.source && typeof event.source.postMessage === 'function') {
                    event.source.postMessage({ type: 'hub_liff_relogin_result', started }, event.origin);
                }
                return;
            }
        };
        // 將監聽器放在 setup 函式的頂層，確保它只被註冊一次。
        window.addEventListener('message', handleIframeMessage);

        watch([canViewPresenceLights, currentView], ([, view]) => {
            syncPresenceRefreshForView(view?.name || 'dashboard');
        });
        watch(currentView, (view) => {
            if (view && view.name === 'dashboard') refreshShopNewOrders();
        });
        watch(currentUser, (user) => {
            if (Number(user && user.permission || 0) >= 3 && currentView.value && currentView.value.name === 'dashboard') {
                refreshShopNewOrders();
            }
        });

        onUnmounted(() => {
            stopPresencePolling();
        });

        // 暫時關閉：任務交辦中心（主控台 UX；與假勤審核無關，後端 sendNotification 保留）
        // watch([hasAdminRights, currentView, allEmployees], ([isAdmin, view, employees]) => {
        //     if (isAdmin && view.name === 'dashboard' && employees.length > 0) {
        //         nextTick(() => {
        //             const taskSenderContainer = document.getElementById('task-sender-container');
        //             if (taskSenderContainer) {
        //                 const state = { allEmployees: allEmployees.value, currentUserId: userProfile.value.userId, currentUserName: userProfile.value.displayName };
        //                 const sendRequestFunction = (payload) => apiRequest({ action: 'sendNotification', payload });
        //                 const config = { state, api: { sendRequest: sendRequestFunction }, callbacks: { onSuccess: fetchHubProjectsData } };
        //                 initializeTaskSender(taskSenderContainer, config, { style: 'hub', collapsible: true, groupBy: 'group' });
        //             }
        //         });
        //     }
        // }, { immediate: true });

        // [v411.0 SPA化] 監聽 URL hash 的變化
        window.addEventListener('hashchange', handleRouteChange);
        handleRouteChange(); // 初始載入時執行一次

        return {
            isLoading,
            welcomeMessage,
            userProfile,
            allEmployees,
            allProjects,
            projectsLoading,
            projectsError,
            refreshHubProjects,
            notifications,
            pendingApprovals,
            pendingRequestsRaw,
            todayPresence,
            presenceLoading,
            todayReports,
            todayReportsLoading,
            todayReportsError,
            refreshTodayReportsInBackground,
            onTodayReportsUpdated,
            paymentTodos,
            paymentTodosLoading,
            paymentTodosError,
            refreshPaymentTodosInBackground,
            shopNewOrderCount,
            monthSchedule,
            scheduleLoading,
            scheduleError,
            refreshScheduleInBackground,
            hasAdminRights,
            canViewStaffStatusBoard,
            canUseKnowledgeBase,
            canUseLv2Assistant,
            canUseDispatchEntry,
            handleNotificationAction,
            clearAllNotifications,
            currentUser,
            currentView, // [v411.0 SPA化] 將路由狀態傳給模板
            // 燈箱功能
            lightbox,
            openLightbox,
            closeLightbox,
            showPrevImage, // [v559.10 修正] 導出方法給模板使用
            showNextImage, // [v559.10 修正] 導出方法給模板使用
            handleKeydown, // 解決 Vue warn: Property "handleKeydown" is not defined on instance
            landingPagePublicUrl,
            landingPageUrlCopied,
            copyLandingPageUrl,
            hubLiffId: CONFIG.HUB_LIFF_ID || '',
            iframeDebugParam,
            iframeMountReady,
            isHelpActive,
        };
    }, // [v418.1 修正] 補上遺失的逗號，解決 setup() 與 template 之間的語法錯誤
    template: `
        <div v-if="isLoading" class="fixed inset-0 bg-white flex flex-col items-center justify-center z-50"><div class="spinner w-12 h-12 border-4 border-gray-200 rounded-full"></div><p class="mt-4 text-gray-600">正在驗證您的身分並載入資料...</p></div>
        
        <div v-else id="app-wrapper" class="flex flex-col h-screen" @keydown.esc="closeLightbox" @keydown.left="handleKeydown" @keydown.right="handleKeydown" tabindex="-1">
            <!-- [v559.10 修正] 將燈箱移至 v-else 內部，並與 header/main 成為兄弟節點 -->
            <transition name="fade">
                <div v-if="lightbox.visible" @click="closeLightbox" class="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-[999]">
                    <!-- 上一張按鈕 -->
                    <button v-if="lightbox.images.length > 1" @click.stop="showPrevImage" class="absolute left-4 top-1/2 -translate-y-1/2 text-white text-4xl opacity-50 hover:opacity-100 transition-opacity z-[1001]">&#10094;</button>
                    <!-- 圖片本體 -->
                    <img :src="lightbox.images[lightbox.currentIndex]" @click.stop class="max-w-[80vw] max-h-[90vh] object-contain cursor-default rounded-lg shadow-xl">
                    <!-- 下一張按鈕 -->
                    <button v-if="lightbox.images.length > 1" @click.stop="showNextImage" class="absolute right-4 top-1/2 -translate-y-1/2 text-white text-4xl opacity-50 hover:opacity-100 transition-opacity z-[1001]">&#10095;</button>
                </div>
            </transition>

            <!-- [v419.0 UX優化] 將 header 統一為全寬佈局，解決切換頁面時的跳動問題 -->
            <!-- [v420.0 RWD優化] 增加手機版 header 的響應式設計 -->
            <header class="flex-shrink-0 border-b border-gray-200 py-0.5">
                <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center container mx-auto px-4 sm:px-6 lg:px-8 gap-1">
                     <div class="flex items-center flex-wrap gap-x-6 gap-y-1">
                         <nav class="-mb-px flex gap-6" aria-label="Tabs">
                             <a href="#/dashboard" :class="['py-1.5 px-1 text-base font-bold', currentView.name === 'dashboard' ? 'border-b-2 border-blue-500 text-blue-600' : 'text-gray-500 hover:text-gray-700 hover:border-gray-300']">主控台</a>
                             <a href="#/project-board" :class="['py-1.5 px-1 text-base font-bold', currentView.name === 'project-board' ? 'border-b-2 border-blue-500 text-blue-600' : 'text-gray-500 hover:text-gray-700 hover:border-gray-300']">專案看板</a>
                             <a v-if="canUseKnowledgeBase" href="#/kb" :class="['py-1.5 px-1 text-base font-bold', (currentView.name === 'iframe' && currentView.src === 'modules/kb/index.html') ? 'border-b-2 border-blue-500 text-blue-600' : 'text-gray-500 hover:text-gray-700 hover:border-gray-300']">📚 知識庫</a>
                             <a href="#/help" :class="[
                                 'inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-base font-bold transition-colors border',
                                 isHelpActive
                                     ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                                     : 'bg-sky-50 text-sky-800 border-sky-300 hover:bg-sky-100 hover:border-sky-400'
                             ]"><span aria-hidden="true">📖</span>使用教學</a>
                         </nav>
                     </div>
                </div>
            </header>

            <!-- [v419.0 UX優化] 主要內容區的寬度限制與 header 分離；桌面版管理員右側顯示今日燈號 -->
            <div class="flex flex-grow overflow-hidden min-h-0">
                <HubLeftSidebar v-if="hasAdminRights && currentView.name === 'dashboard'"
                    :allProjects="allProjects"
                    :currentUser="currentUser"
                    :todayReports="todayReports"
                    :todayReportsLoading="todayReportsLoading"
                    :todayReportsError="todayReportsError"
                    :todayPresence="todayPresence"
                    :paymentTodos="paymentTodos"
                    :paymentTodosLoading="paymentTodosLoading"
                    :paymentTodosError="paymentTodosError"
                    @reports-updated="onTodayReportsUpdated"
                    @retry-reports="refreshTodayReportsInBackground"
                    @retry-payments="refreshPaymentTodosInBackground" />
                <main :class="['flex-grow overflow-y-auto min-w-0', { 'container mx-auto max-w-2xl px-4 sm:px-6 lg:px-8': currentView.name !== 'iframe' }]">
                    <div v-if="currentView.name === 'dashboard'" class="py-6">
                        <Dashboard :userProfile="userProfile" :notifications="notifications" :pendingApprovals="pendingApprovals" :allEmployees="allEmployees" :monthSchedule="monthSchedule" :scheduleLoading="scheduleLoading" :scheduleError="scheduleError" :presenceLoading="presenceLoading" :pendingRequestsRaw="pendingRequestsRaw" :todayPresence="todayPresence" :hasAdminRights="hasAdminRights" :canViewStaffStatusBoard="canViewStaffStatusBoard" :currentUser="currentUser" :shopNewOrderCount="shopNewOrderCount" @notification-action="handleNotificationAction" @clear-notifications="clearAllNotifications" @retry-schedule="refreshScheduleInBackground" />
                        <!-- 暫時關閉：任務交辦中心 -->
                        <div v-if="false" id="task-sender-container" class="mt-4"></div>
                        <div class="mt-4 bg-emerald-50/90 px-4 py-3 rounded-lg border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                            <p class="text-sm text-gray-800 m-0 max-w-full">
                                <span class="font-semibold text-emerald-900">公開落地頁</span>
                                <span class="text-gray-600">（官網介紹／案例，貼給客戶）</span>
                            </p>
                            <div class="flex flex-wrap items-center gap-2 flex-shrink-0">
                                <a :href="landingPagePublicUrl" target="_blank" rel="noopener noreferrer"
                                    class="inline-flex items-center text-sm font-semibold bg-white text-emerald-800 border border-emerald-300 py-1.5 px-3 rounded-md hover:bg-emerald-50">開啟網站</a>
                                <button type="button" @click="copyLandingPageUrl"
                                    class="inline-flex items-center text-sm font-semibold bg-emerald-600 text-white py-1.5 px-3 rounded-md hover:bg-emerald-700">
                                    {{ landingPageUrlCopied ? '已複製' : '複製網址' }}
                                </button>
                            </div>
                        </div>
                    </div>
                    <div v-else-if="currentView.name === 'project-board'" class="py-6">
                         <ProjectBoard :projects="allProjects" :userProfile="userProfile" :currentUser="currentUser"
                            :projectsLoading="projectsLoading" :projectsError="projectsError"
                            @retry="refreshHubProjects" />
                    </div>
                    <div v-else-if="currentView.name === 'iframe' && !iframeMountReady" class="h-full min-h-[70vh] flex flex-col items-center justify-center gap-2 bg-gray-50">
                        <div class="spinner w-8 h-8 border-4 border-gray-200 rounded-full"></div>
                        <p class="text-sm text-gray-500 m-0">準備會計模組…</p>
                    </div>
                    <div v-else-if="currentView.name === 'iframe' && iframeMountReady" class="h-full min-h-[70vh]">
                        <!-- :key 含 route params：會計多頁共用 index.html，僅改 route= 也必須整顆重掛 -->
                        <IframeView
                            :key="(currentView.src || '') + (currentView.params || '') + iframeDebugParam"
                            :src="currentView.src + 
                            (currentView.src.includes('?') ? '&' : '?') + 
                            'uid=' + encodeURIComponent(userProfile.userId) + 
                            '&name=' + encodeURIComponent(userProfile.displayName) +
                            '&permission=' + encodeURIComponent(currentUser?.permission || 1) +
                            '&hub_liff_id=' + encodeURIComponent(hubLiffId) +
                            '&shiftStart=' + encodeURIComponent(currentUser?.shiftStart || '08:30') +
                            '&shiftEnd=' + encodeURIComponent(currentUser?.shiftEnd || '17:30') +
                            (currentView.params || '') +
                            iframeDebugParam" />
                    </div>
                </main>
                <StaffTodaySidebar v-if="canViewStaffStatusBoard && currentView.name === 'dashboard'"
                    :allEmployees="allEmployees"
                    :monthSchedule="monthSchedule"
                    :todayPresence="todayPresence"
                    :presenceLoading="presenceLoading"
                    :scheduleLoading="scheduleLoading"
                    :scheduleError="scheduleError"
                    :pendingRequestsRaw="pendingRequestsRaw"
                    @retry-schedule="refreshScheduleInBackground" />
            </div>
        </div>
    `
};

createApp(App).mount('#app');
