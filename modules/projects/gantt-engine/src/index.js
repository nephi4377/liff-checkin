/**
 * 主控台自繪甘特圖 — 排程核心（純函式，無 DOM）。
 * 畫面渲染／拖拉手勢請用 gantt-ui，勿在此依賴瀏覽器。
 */

export * from './dateUtils.js';
export * from './holidays.js';
export * from './workdays.js';
export * from './scheduleModel.js';
export * from './dragOps.js';
export * from './cascade.js';
export * from './dependency.js';
export * from './timeline.js';
export * from './snapshot.js';
export * from './templateMerge.js';
export * from './assigneeConflict.js';
export * from './assigneeView.js';
export * from './avoidHolidays.js';
export * from './materialReminders.js';
export * from './clientExport.js';

/** 後端尚缺、前端先相容的欄位清單（總報告用） */
export const BACKEND_MISSING_FIELDS = [
  {
    field: '實際開始日 / actualStart',
    reason: '預排與實排雙軌；後端專案進度表目前僅有預計起迄',
  },
  {
    field: '實際結束日 / actualEnd',
    reason: '同上',
  },
  {
    field: '前置任務 / predecessorIds（Finish-to-Start）',
    reason:
      '專案進度表固定 10 欄無依賴欄；階段 2 以案號隔離本機相容層保存，updateSchedule 不寫入依賴以免破壞既有列',
  },
  {
    field: '版本鎖（optimistic lock / updatedAt）',
    reason: '兩人同時改同一案時擋存檔；前端可帶 client 時間戳，後端需正式欄位',
  },
  {
    field: '上一版備份（server-side schedule revision）',
    reason: '前端記憶體快照僅限當次頁面；重整後需後端版本才可回復',
  },
  {
    field: '跨案師傅撞期專用 API',
    reason: '階段 3 以既有 page=project 只讀通道逐案補抓；讀不到靜默略過',
  },
];
