/**
 * 拖拉手勢：電腦立即拖；手機長按約 500ms 才拖（避免跟捲動打架）。
 * 只回報像素／格數變化，日期計算由 controller + engine 處理。
 */

const LONG_PRESS_MS = 500;
const LONG_PRESS_HANDLE_MS = 280;
const HANDLE_EDGE_PX = 10;
const HANDLE_EDGE_TOUCH_PX = 28;
const SCROLL_CANCEL_PX = 12;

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

  function isCoarsePointer() {
    if (typeof matchMedia === 'function') {
      return matchMedia('(pointer: coarse)').matches;
    }
    return false;
  }

  function edgeHitPx() {
    return isCoarsePointer() ? HANDLE_EDGE_TOUCH_PX : HANDLE_EDGE_PX;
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
    bar.classList.remove('is-press-pending');
    bar.classList.add('is-dragging');
    try {
      bar.style.touchAction = 'none';
    } catch (_) {
      /* ignore */
    }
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
    session.bar.style.touchAction = '';
    session = null;
    removeTip();
    opts.onDragEnd?.(info);
  }

  function cancelDrag() {
    if (!session) return;
    session.bar.classList.remove('is-dragging');
    session.bar.style.touchAction = '';
    session = null;
    removeTip();
    opts.onDragCancel?.();
  }

  function clearPressPending(bar) {
    if (bar) bar.classList.remove('is-press-pending');
  }

  function onPointerDown(e) {
    const bar = hitBar(e.target);
    if (!bar) return;

    let mode = modeFromTarget(e.target, bar);
    const edgePx = edgeHitPx();
    if (!mode) {
      const rect = bar.getBoundingClientRect();
      if (e.clientX - rect.left <= edgePx) mode = 'resize-left';
      else if (rect.right - e.clientX <= edgePx) mode = 'resize-right';
      else mode = 'move';
    }

    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const onHandle = mode === 'resize-left' || mode === 'resize-right';

    if (isTouch) {
      pressOrigin = {
        x: e.clientX,
        y: e.clientY,
        bar,
        mode,
        pointerId: e.pointerId,
        onHandle,
      };
      clearLongPress();
      bar.classList.add('is-press-pending');
      const delay = onHandle ? LONG_PRESS_HANDLE_MS : LONG_PRESS_MS;
      longPressTimer = setTimeout(() => {
        if (!pressOrigin) return;
        const origin = pressOrigin;
        pressOrigin = null;
        try {
          origin.bar.setPointerCapture?.(origin.pointerId);
        } catch (_) {
          /* ignore */
        }
        beginDrag(origin.bar, origin.x, origin.y, origin.mode);
      }, delay);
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
      if (e.pointerId !== pressOrigin.pointerId) return;
      const dx = e.clientX - pressOrigin.x;
      const dy = e.clientY - pressOrigin.y;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      const moved = adx > SCROLL_CANCEL_PX || ady > SCROLL_CANCEL_PX;
      // 長按未完成前的明顯滑動＝交給瀏覽器捲動時間軸，取消長按
      if (moved) {
        clearLongPress();
        clearPressPending(pressOrigin.bar);
        pressOrigin = null;
      }
      return;
    }
    if (!session) return;
    e.preventDefault();
    moveDrag(e.clientX, e.clientY);
  }

  function onPointerUp(e) {
    clearLongPress();
    if (pressOrigin) {
      clearPressPending(pressOrigin.bar);
      pressOrigin = null;
    }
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
  main.addEventListener('pointermove', onPointerMove, { passive: false });
  main.addEventListener('pointerup', onPointerUp);
  main.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);

  return {
    destroy() {
      clearLongPress();
      removeTip();
      main.removeEventListener('pointerdown', onPointerDown);
      main.removeEventListener('pointermove', onPointerMove);
      main.removeEventListener('pointerup', onPointerUp);
      main.removeEventListener('pointercancel', onPointerUp);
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
