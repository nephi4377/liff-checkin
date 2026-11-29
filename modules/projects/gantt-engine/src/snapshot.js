/**
 * 存檔前上一版快照（記憶體內），可回復。不寫暫存檔。
 */

import { cloneRows } from './scheduleModel.js';

/**
 * @returns {{ push: Function, undo: Function, canUndo: Function, clear: Function, size: Function }}
 */
export function createSnapshotStack(max = 20) {
  /** @type {import('./scheduleModel.js').GanttRow[][]} */
  const stack = [];

  return {
    /** 存檔／套範本前呼叫 */
    push(rows, label = '') {
      stack.push({
        at: Date.now(),
        label: String(label || ''),
        rows: cloneRows(rows),
      });
      while (stack.length > max) stack.shift();
    },
    /** @returns {import('./scheduleModel.js').GanttRow[]|null} */
    undo() {
      const item = stack.pop();
      return item ? cloneRows(item.rows) : null;
    },
    canUndo() {
      return stack.length > 0;
    },
    peek() {
      return stack.length ? stack[stack.length - 1] : null;
    },
    clear() {
      stack.length = 0;
    },
    size() {
      return stack.length;
    },
  };
}
