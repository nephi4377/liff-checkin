/**
 * GB-92 harness：同源 localStorage 共享隔離 store（雙分頁 sync；零正式連線）
 */
import { createInMemoryLv2Flow } from './lv2-assistant-flow-sim.mjs';

export const GB92_ISOLATED_STORAGE_KEY = 'gb92-lv2-assistant-isolated-v1';

function readStorage(storage, key) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function writeStorage(storage, key, state) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(state));
  } catch (e) {
    /* quota */
  }
}

/**
 * @param {{ storage?: Storage, storageKey?: string, listenStorage?: boolean }} [options]
 */
export function createIsolatedSharedLv2Flow(options = {}) {
  const storageKey = options.storageKey || GB92_ISOLATED_STORAGE_KEY;
  const storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const initialState = readStorage(storage, storageKey);

  const flow = createInMemoryLv2Flow({
    initialState,
    autoCompleteOnDispatch: true,
    completeDelayMs: options.completeDelayMs ?? 150,
    onStateChange: (state) => writeStorage(storage, storageKey, state),
  });

  if (options.listenStorage !== false && storage && typeof window !== 'undefined') {
    window.addEventListener('storage', (ev) => {
      if (ev.key !== storageKey || ev.newValue == null) return;
      try {
        flow.hydrateState(JSON.parse(ev.newValue));
      } catch (e) {
        /* ignore corrupt */
      }
    });
  }

  return flow;
}