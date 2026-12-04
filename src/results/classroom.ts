// A pupil's class (docs/CLASSES.md): joined once with the class code, kept on this device in
// localStorage (unlike a class game, which ends with the tab), so every game they play is recorded
// for their teacher until they leave the class or the teacher removes them.
import type { Settings } from "../engine/game";
import { normaliseCode } from "./leaderboard";

export interface ClassPublic {
  code: string;
  name: string;
  teacher: string;
  settings: Settings | null;
  open: boolean;
  tracking: boolean;
}

export interface ClassMembership {
  code: string;
  name: string;
  teacher: string;
  /** The teacher's game settings, or null when pupils choose. */
  settings: Settings | null;
  pupilId: string;
  pupilToken: string;
  /** The pupil's name in the class. */
  pupilName: string;
}

const KEY = "materials-shop.classroom";

export function loadClassMembership(): ClassMembership | null {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? "null") as ClassMembership | null;
    return m && typeof m.pupilToken === "string" && typeof m.code === "string" ? m : null;
  } catch {
    return null;
  }
}

export function saveClassMembership(m: ClassMembership | null): void {
  try {
    if (m) localStorage.setItem(KEY, JSON.stringify(m));
    else localStorage.removeItem(KEY);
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

const at = (code: string) => `/api/class/${encodeURIComponent(normaliseCode(code))}`;

export const getClassPublic = (code: string, f?: typeof fetch) => request<ClassPublic>(at(code), {}, f);

/** Under UMS: the classes here that UMS has let this signed-in pupil into. */
export const myClasses = (token: string, f?: typeof fetch) => request<{ classes: ClassPublic[] }>("/api/my-classes", { token }, f);

export async function joinClass(code: string, opts: { dinoToken?: string | null; name?: string }, f?: typeof fetch): Promise<ClassMembership> {
  const r = await request<{ pupilId: string; pupilToken: string; name: string; class: ClassPublic }>(
    `${at(code)}/join`,
    { token: opts.dinoToken, body: opts.name ? { name: opts.name } : {} },
    f,
  );
  return { code: r.class.code, name: r.class.name, teacher: r.class.teacher, settings: r.class.settings, pupilId: r.pupilId, pupilToken: r.pupilToken, pupilName: r.name };
}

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

/** The pupil's class as it is now (the teacher may have renamed them or changed the settings). Throws 401 if they were removed. */
export async function checkClassMembership(
  m: ClassMembership,
  f?: typeof fetch,
): Promise<{ membership: ClassMembership; tracking: boolean; liveGame: LiveGameOffer | null; homework: PupilHomework[] }> {
  const r = await request<{ name: string; class: ClassPublic; liveGame?: LiveGameOffer | null; homework?: PupilHomework[] }>(`${at(m.code)}/pupils/${m.pupilId}`, { token: m.pupilToken }, f);
  return {
    membership: { ...m, name: r.class.name, teacher: r.class.teacher, settings: r.class.settings, pupilName: r.name },
    tracking: r.class.tracking,
    liveGame: r.liveGame ?? null,
    homework: r.homework ?? [],
  };
}

export const classPlayUrl = (m: ClassMembership, gameId: string) => `${at(m.code)}/pupils/${m.pupilId}/plays/${gameId}`;
