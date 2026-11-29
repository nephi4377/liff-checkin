/**
 * 拖拉手勢：電腦立即拖；手機長按約 500ms 才拖（避免跟捲動打架）。
 * 只回報像素／格數變化，日期計算由 controller + engine 處理。
 */

const LONG_PRESS_MS = 500;
const HANDLE_EDGE_PX = 10;

/**
 * @param {HTMLElement} root
 * @param {{
 *   dayWidth: number,
 *   rangeStart: string,
 *   onDragStart: (info: object) => void,
 *   onDragMove: (info: object) => void,
 *   onDragEnd: (info: object) => void,
 *   onDragCancel: () => void,
 * }} opts
 * @returns {{ destroy: () => void }}
 */
export function attachGanttInteractions(root, opts) {
  const main = root.querySelector('.gantt-main');
  if (!main) return { destroy() {} };

  let tip = null;
  let session = null;
  let longPressTimer = null;
  let pressOrigin = null;

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function ensureTip() {
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'gantt-drag-tip';
      tip.dataset.testid = 'gantt-drag-tip';
      document.body.appendChild(tip);
    }
    return tip;
  }

  function removeTip() {
    if (tip) {
      tip.remove();
      tip = null;
    }
  }

  function hitBar(target) {
    return target?.closest?.('.gantt-bar-planned');
  }

  function modeFromTarget(target, bar) {
    const handle = target.closest?.('[data-handle]');
    if (handle) return handle.getAttribute('data-handle') === 'left' ? 'resize-left' : 'resize-right';
    const rect = bar.getBoundingClientRect();
    // fallback: near edges
    return null;
  }

  function beginDrag(bar, clientX, clientY, mode) {
    const rowId = bar.getAttribute('data-row-id');
    const resolvedMode = mode || 'move';
    session = {
      rowId,
      mode: resolvedMode,
      startX: clientX,
      startY: clientY,
      lastX: clientX,
      bar,
    };
    bar.classList.add('is-dragging');
    opts.onDragStart?.({ rowId, mode: resolvedMode, clientX, clientY });
    const t = ensureTip();
    t.textContent = '拖曳中…';
    t.style.left = `${clientX + 12}px`;
    t.style.top = `${clientY + 12}px`;
  }

  function moveDrag(clientX, clientY) {
    if (!session) return;
    const dx = clientX - session.startX;
    const deltaDays = Math.round(dx / opts.dayWidth);
    session.lastX = clientX;
    session.deltaDays = deltaDays;
    const t = ensureTip();
    t.style.left = `${clientX + 12}px`;
    t.style.top = `${clientY + 12}px`;
    opts.onDragMove?.({
      rowId: session.rowId,
      mode: session.mode,
      deltaDays,
      clientX,
      clientY,
      tipEl: t,
    });
  }

  function endDrag() {
    if (!session) return;
    const info = {
      rowId: session.rowId,
      mode: session.mode,
      deltaDays: session.deltaDays || 0,
    };
    session.bar.classList.remove('is-dragging');
    session = null;
    removeTip();
    opts.onDragEnd?.(info);
  }

  function cancelDrag() {
    if (!session) return;
    session.bar.classList.remove('is-dragging');
    session = null;
    removeTip();
    opts.onDragCancel?.();
  }

  function onPointerDown(e) {
    const bar = hitBar(e.target);
    if (!bar) return;

    let mode = modeFromTarget(e.target, bar);
    if (!mode) {
      const rect = bar.getBoundingClientRect();
      if (e.clientX - rect.left <= HANDLE_EDGE_PX) mode = 'resize-left';
      else if (rect.right - e.clientX <= HANDLE_EDGE_PX) mode = 'resize-right';
      else mode = 'move';
    }

    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';

    if (isTouch) {
      pressOrigin = { x: e.clientX, y: e.clientY, bar, mode, pointerId: e.pointerId };
      clearLongPress();
      longPressTimer = setTimeout(() => {
        if (!pressOrigin) return;
        try {
          bar.setPointerCapture?.(e.pointerId);
        } catch (_) {
          /* ignore */
        }
        beginDrag(pressOrigin.bar, pressOrigin.x, pressOrigin.y, pressOrigin.mode);
        pressOrigin = null;
      }, LONG_PRESS_MS);
      return;
    }

    e.preventDefault();
    try {
      bar.setPointerCapture?.(e.pointerId);
    } catch (_) {
      /* ignore */
    }
    beginDrag(bar, e.clientX, e.clientY, mode);
  }

  function onPointerMove(e) {
    if (pressOrigin && !session) {
      const dx = Math.abs(e.clientX - pressOrigin.x);
      const dy = Math.abs(e.clientY - pressOrigin.y);
      if (dx > 10 || dy > 10) {
        // 手指在長按完成前移動 → 當作捲動，取消長按
        clearLongPress();
        pressOrigin = null;
      }
      return;
    }
    if (!session) return;
    e.preventDefault();
    moveDrag(e.clientX, e.clientY);
  }

  function onPointerUp() {
    clearLongPress();
    pressOrigin = null;
    if (session) endDrag();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      clearLongPress();
      pressOrigin = null;
      cancelDrag();
    }
  }

  main.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  return {
    destroy() {
      clearLongPress();
      removeTip();
      main.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
    },
    updateDayWidth(w) {
      opts.dayWidth = w;
    },
    LONG_PRESS_MS,
  };
}

export { LONG_PRESS_MS };
