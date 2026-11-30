/**
 * 多步 Undo／Redo（記憶體內）。預設至少 20 步；切換案件或重新載入時 clear。
 */

import { cloneRows } from './scheduleModel.js';

/**
 * @param {number} [max]
 * @returns {{
 *   push: Function,
 *   undo: Function,
 *   redo: Function,
 *   canUndo: Function,
 *   canRedo: Function,
 *   clear: Function,
 *   size: Function,
 *   redoSize: Function,
 * }}
 */
export function createSnapshotStack(max = 20) {
  const limit = Math.max(1, Number(max) || 20);
  /** @type {{ at: number, label: string, rows: import('./scheduleModel.js').GanttRow[] }[]} */
  const undoStack = [];
  /** @type {{ at: number, label: string, rows: import('./scheduleModel.js').GanttRow[] }[]} */
  const redoStack = [];

  function push(rows, label = '') {
    undoStack.push({
      at: Date.now(),
      label: String(label || ''),
      rows: cloneRows(rows),
    });
    while (undoStack.length > limit) undoStack.shift();
    // 新操作後不能再往前重做
    redoStack.length = 0;
  }

  /** @returns {import('./scheduleModel.js').GanttRow[]|null} */
  function undo(currentRows) {
    const item = undoStack.pop();
    if (!item) return null;
    if (currentRows) {
      redoStack.push({
        at: Date.now(),
        label: item.label,
        rows: cloneRows(currentRows),
      });
      while (redoStack.length > limit) redoStack.shift();
    }
    return cloneRows(item.rows);
  }

  /** @returns {import('./scheduleModel.js').GanttRow[]|null} */
  function redo(currentRows) {
    const item = redoStack.pop();
    if (!item) return null;
    if (currentRows) {
      undoStack.push({
        at: Date.now(),
        label: item.label,
        rows: cloneRows(currentRows),
      });
      while (undoStack.length > limit) undoStack.shift();
    }
    return cloneRows(item.rows);
  }

  return {
    push,
    undo,
    redo,
    canUndo() {
      return undoStack.length > 0;
    },
    canRedo() {
      return redoStack.length > 0;
    },
    peek() {
      return undoStack.length ? undoStack[undoStack.length - 1] : null;
    },
    clear() {
      undoStack.length = 0;
      redoStack.length = 0;
    },
    size() {
      return undoStack.length;
    },
    redoSize() {
      return redoStack.length;
    },
  };
}

/** 別名：語意更清楚 */
export const createHistoryStack = createSnapshotStack;
