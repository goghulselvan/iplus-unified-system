import { useEffect, useSyncExternalStore } from "react";

/**
 * The all-schools analysis run lives here, outside the page, so it keeps going when someone
 * clicks to another CRM page and shows its progress again on return. Closing or refreshing
 * the tab still stops it, so the page warns before that.
 */
export interface SchoolRunState { done: number; total: number; failed: string[]; running: boolean }

let state: SchoolRunState = { done: 0, total: 0, failed: [], running: false };
const listeners = new Set<() => void>();
const set = (s: Partial<SchoolRunState>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };

export function useSchoolRun(): SchoolRunState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

/** Runs `write` for each school one after another; ignored if a run is already going. */
export async function startSchoolRun(
  ids: string[], write: (id: string) => Promise<unknown>, nameOf: (id: string) => string,
): Promise<{ ok: number; failed: string[] } | null> {
  if (state.running) return null;
  const failed: string[] = [];
  set({ done: 0, total: ids.length, failed: [], running: true });
  for (const [i, id] of ids.entries()) {
    try { await write(id); } catch { failed.push(nameOf(id)); }
    set({ done: i + 1 });
  }
  set({ running: false, failed });
  return { ok: ids.length - failed.length, failed };
}

/** Asks the browser to confirm before the tab is closed or refreshed while `active`. */
export function useWarnBeforeUnload(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

/** Test helper. */
export const resetSchoolRun = () => set({ done: 0, total: 0, failed: [], running: false });
