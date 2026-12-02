// Progress saved on this device only. Every read and write is guarded: the game works without storage.
import { DEFAULT_SETTINGS, type GameSummary, type Settings } from "../engine/game";
import type { Misses } from "../engine";

const KEY = "materials-shop.v2";
const HISTORY_LIMIT = 20;

export interface HistoryEntry extends Omit<GameSummary, "revise"> {
  at: string;
  minutes: number | null;
  contentVersion: string;
}

export interface Saved {
  settings: Settings;
  misses: Misses;
  /** Best takings: "day", or "timed-<minutes>". */
  best: Record<string, number>;
  history: HistoryEntry[];
  /** A teacher's callback URL for this device, overriding config.json. Empty uses the default. */
  callbackUrl: string;
}

export const EMPTY: Saved = { settings: DEFAULT_SETTINGS, misses: {}, best: {}, history: [], callbackUrl: "" };

export function bestKey(s: Settings): string {
  return s.mode === "day" ? "day" : `timed-${s.minutes}`;
}

export function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const d = JSON.parse(raw) as Partial<Saved>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) },
      misses: d.misses && typeof d.misses === "object" ? d.misses : {},
      best: d.best && typeof d.best === "object" ? d.best : {},
      history: Array.isArray(d.history) ? d.history.slice(0, HISTORY_LIMIT) : [],
      callbackUrl: typeof d.callbackUrl === "string" ? d.callbackUrl : "",
    };
  } catch {
    return EMPTY;
  }
}

export function save(data: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...data, history: data.history.slice(0, HISTORY_LIMIT) }));
  } catch {
    /* private mode or storage full: carry on without saving */
  }
}

export function clearProgress(data: Saved): Saved {
  const next = { ...data, misses: {}, best: {}, history: [] };
  save(next);
  return next;
}
