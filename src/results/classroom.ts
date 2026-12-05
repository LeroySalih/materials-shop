// A pupil's class (docs/CLASSES.md): one of their UMS classes that uses Materials Shop. UMS says
// which classes they are in; every call carries their UMS context token. Kept in sessionStorage
// (its id, name and settings), so it ends when the tab closes; it is picked up again from their
// school account at the next sign-in (docs/DATA-RULES.md: nothing about a pupil in the browser's storage).
import type { Settings } from "../engine/game";

export interface ClassPublic {
  /** The UMS class id. */
  id: string;
  name: string;
  settings: Settings | null;
  /** The school's licence covers the class: its games are recorded. */
  tracking: boolean;
}

export interface ClassMembership {
  /** The UMS class id. */
  id: string;
  name: string;
  /** The teacher's game settings, or null when pupils choose. */
  settings: Settings | null;
  /** The pupil's name as their teacher sees it (from UMS). */
  pupilName: string;
}

const KEY = "materials-shop.classroom";

export function loadClassMembership(): ClassMembership | null {
  try {
    const m = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as ClassMembership | null;
    return m && typeof m.id === "string" && typeof m.name === "string" ? m : null;
  } catch {
    return null;
  }
}

export function saveClassMembership(m: ClassMembership | null): void {
  try {
    if (m) sessionStorage.setItem(KEY, JSON.stringify(m));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

async function request<T>(path: string, init: { method?: string; token?: string | null; body?: unknown } = {}, f: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await f(path, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      cache: "no-store",
      headers: { ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new Error("Couldn't reach the game's server. Check you're online.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Something went wrong (${res.status}).`), { status: res.status });
  return body as T;
}

/** The signed-in pupil's UMS classes that use Materials Shop. */
export const myClasses = (token: string, f?: typeof fetch) => request<{ classes: ClassPublic[] }>("/api/my-classes", { token }, f);

/** A live game the teacher has opened for the class, offered on the pupil's start screen. */
export interface LiveGameOffer {
  code: string;
  title: string;
  settings: Settings;
  startedAt: string | null;
}

/** Homework the teacher has set the class (server/homework.mjs), and how this pupil is getting on. */
export interface PupilHomework {
  id: string;
  title: string;
  settings: Settings;
  /** How many games to play to the end. */
  games: number;
  setAt: string;
  dueAt: string;
  status: "done" | "done-late" | "started" | "not-started" | "late";
  /** Games played to the end so far. */
  completed: number;
  best: { money: number; percent: number | null } | null;
}

/** The pupil's class as it is now (the teacher may have changed its settings). Throws 401/404 when they're no longer in it. */
export async function checkClassMembership(
  m: ClassMembership,
  token: string,
  f?: typeof fetch,
): Promise<{ membership: ClassMembership; tracking: boolean; liveGame: LiveGameOffer | null; homework: PupilHomework[] }> {
  const r = await request<{ name: string; class: ClassPublic; liveGame?: LiveGameOffer | null; homework?: PupilHomework[] }>(`/api/my-classes/${encodeURIComponent(m.id)}`, { token }, f);
  return {
    membership: { id: r.class.id, name: r.class.name, settings: r.class.settings, pupilName: r.name },
    tracking: r.class.tracking,
    liveGame: r.liveGame ?? null,
    homework: r.homework ?? [],
  };
}

/** A class from the pupil's list, as their membership (their name comes with the first check). */
export const membershipOf = (c: ClassPublic, pupilName = ""): ClassMembership => ({ id: c.id, name: c.name, settings: c.settings, pupilName });

export const classPlayUrl = (m: ClassMembership, gameId: string) => `/api/my-classes/${encodeURIComponent(m.id)}/plays/${gameId}`;
