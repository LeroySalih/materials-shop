// What this device keeps (docs/DATA-RULES.md). Only the game settings are kept in the browser's
// storage, and they say nothing about who plays. Best scores, the materials missed and the games
// played last only while the page is open; a player keeps them by saving them to a file and opening
// that file next time. Every read and write is guarded: the game works without storage.
import { DEFAULT_SETTINGS, type GameSummary, type Settings } from "../engine/game";
import type { Misses } from "../engine";

const KEY = "materials-shop.v3";
/** Older keys that held progress as well: their settings are kept, the rest removed on load. */
const OLD_KEYS = ["materials-shop.v2", "materials-shop.v1"];
/** What earlier versions kept in this browser (sign-ins, classes, queued results and flags): removed on load. */
const RETIRED_KEYS = [
  "materials-shop.classroom",
  "materials-shop.teacher",
  "materials-shop.pending-flags",
  "materials-shop.pending-results",
  "materials-shop.dino.tokens",
  "materials-shop.dino.pending",
  "materials-shop.startup-token",
];
const HISTORY_LIMIT = 20;
export const PROGRESS_FILE_KIND = "materials-shop-progress";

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
}

export const EMPTY: Saved = { settings: DEFAULT_SETTINGS, misses: {}, best: {}, history: [] };

export function bestKey(s: Settings): string {
  return s.mode === "day" ? "day" : `timed-${s.minutes}`;
}

function readSettings(raw: unknown): Settings {
  const s = raw && typeof raw === "object" ? (raw as Partial<Settings>) : {};
  return { ...DEFAULT_SETTINGS, ...s };
}

/** The settings kept on this device; progress starts empty on each visit. */
export function load(): Saved {
  try {
    let raw = localStorage.getItem(KEY);
    for (const old of OLD_KEYS) {
      const v = localStorage.getItem(old);
      if (v !== null) {
        if (!raw) {
          // Keep only the settings from the old record, never the progress it held.
          const d = JSON.parse(v) as { settings?: unknown };
          raw = JSON.stringify({ settings: readSettings(d.settings) });
          localStorage.setItem(KEY, raw);
        }
        localStorage.removeItem(old);
      }
    }
    for (const k of RETIRED_KEYS) localStorage.removeItem(k);
    if (!raw) return EMPTY;
    const d = JSON.parse(raw) as { settings?: unknown };
    return { ...EMPTY, settings: readSettings(d.settings) };
  } catch {
    return EMPTY;
  }
}

/** Keeps the settings on this device. Progress is never written to the browser's storage. */
export function save(data: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ settings: data.settings }));
  } catch {
    /* private mode or storage full: carry on without saving */
  }
}

export function clearProgress(data: Saved): Saved {
  return { ...data, misses: {}, best: {}, history: [] };
}

/** True when there is any progress worth saving to a file. */
export const hasProgress = (s: Saved) => s.history.length > 0 || Object.keys(s.best).length > 0 || Object.keys(s.misses).length > 0;

/** The progress as a file's text, for the player to keep. */
export function progressFile(s: Saved): string {
  return JSON.stringify({ kind: PROGRESS_FILE_KIND, version: 1, savedAt: new Date().toISOString(), misses: s.misses, best: s.best, history: s.history.slice(0, HISTORY_LIMIT) }, null, 2);
}

const isNumberMap = (v: unknown): v is Record<string, number> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0);

/** Reads a progress file into `into`; throws a plain message when it isn't one. */
export function readProgressFile(text: string, into: Saved): Saved {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("That file isn't a Materials Shop progress file.");
  }
  if (!d || d.kind !== PROGRESS_FILE_KIND) throw new Error("That file isn't a Materials Shop progress file.");
  const misses = isNumberMap(d.misses) ? d.misses : {};
  const best = isNumberMap(d.best) ? d.best : {};
  const history = Array.isArray(d.history)
    ? (d.history.filter((h) => h && typeof h === "object" && typeof (h as HistoryEntry).at === "string" && typeof (h as HistoryEntry).money === "number") as HistoryEntry[]).slice(0, HISTORY_LIMIT)
    : [];
  return { ...into, misses, best, history };
}

/** Starts a download of the progress file. */
export function downloadProgress(s: Saved): void {
  const blob = new Blob([progressFile(s)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `materials-shop-progress-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
