// Class games and quick class games (docs/LEADERBOARD.md): talks to /api/sessions on this site's
// own API. A player keeps their place in sessionStorage, so it ends when the tab closes. In a quick
// game nobody types a name: the game gives each player a random one ("red-wood-fox").
import { CONTENT } from "../content";
import { DIFFICULTY, type Settings } from "../engine/game";

export const SESSIONS_PATH = "/api/sessions";

export interface ClassSession {
  code: string;
  title: string;
  settings: Settings;
  /** Takes new pupils and games. */
  open: boolean;
  /** A live game: pupils wait in a lobby until the teacher starts it for everyone. */
  live: boolean;
  /** When the teacher started a live game; null while it waits. */
  startedAt: string | null;
  /** The class it was started for, if any. */
  classId?: string | null;
  /** Whether its board shows scores, and places. */
  scores?: boolean;
  ranks?: boolean;
  createdAt: string;
  closesAt: string;
  /** In a teacher's list only. */
  players?: number;
  /** A quick game: no account, deleted when it ends. */
  quick?: boolean;
}

export interface BoardPlayer {
  id: string;
  name: string;
  hidden: boolean;
  /** Null until they have a score, or when hidden. */
  rank: number | null;
  money: number | null;
  served: number | null;
  full: number | null;
  /** The best game's takings as a share of the money on offer (see percentOf). */
  percent: number | null;
  /** Takings from all their games in this class game. */
  total: number;
  games: number;
  playing: boolean;
  finished: boolean;
}

export interface Board {
  session: ClassSession;
  players: BoardPlayer[];
}

/** A pupil's place in a class game on this device. */
export interface Membership {
  code: string;
  title: string;
  settings: Settings;
  playerId: string;
  playerToken: string;
  name: string;
  /** A live game, with its shared seed once the teacher has started it. */
  live?: boolean;
  seed?: number | null;
  /** In a live game: this pupil has played their one game. */
  played?: boolean;
  /** When the host started the live game (its shared clock starts then). */
  startedAt?: string | null;
}

/** A live game as one pupil sees it. */
export interface PlayerState {
  session: ClassSession;
  seed?: number | null;
  played?: boolean;
  /** A live game: the player's game so far, as the board has it (null before their first score). */
  play?: LiveScore | null;
  /** A live game: whether it still takes scores. */
  takesScores?: boolean;
}

/** A player's game in a live game, as the board last had it. */
export interface LiveScore {
  gameId: string;
  money: number;
  served: number;
  full: number;
  finished: boolean;
}

export interface Progress {
  money: number;
  served: number;
  full: number;
  finished: boolean;
  /** A class pupil's game sends every answer so far: job, material chosen, the job's material type, outcome. */
  answers?: { j: string; m: string; c: string; o: "full" | "partial" | "lost" }[];
}

export type ReportResult = { ok: true; rank: number | null; of: number } | { ok: false; error: string };

const KEY = "materials-shop.class";

export function loadMembership(): Membership | null {
  try {
    const m = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Membership | null;
    return m && typeof m.playerToken === "string" && m.settings ? m : null;
  } catch {
    return null;
  }
}

export function saveMembership(m: Membership | null): void {
  try {
    if (m) sessionStorage.setItem(KEY, JSON.stringify(m));
    else {
      sessionStorage.removeItem(KEY);
      sessionStorage.removeItem(PLAYING);
    }
  } catch {
    /* ignore */
  }
}

/**
 * A live game in progress, kept for this tab only so a refresh picks up where the player was (the
 * same game id, so the board keeps one score for it). Holds the game's own state (customers,
 * answers, takings), nothing about the player. Cleared when the game ends or they leave.
 */
const PLAYING = "materials-shop.live-play";
export interface LivePlay<S> {
  code: string;
  playerId: string;
  gameId: string;
  state: S;
}

export function loadLivePlay<S>(m: Membership): LivePlay<S> | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PLAYING) ?? "null") as LivePlay<S> | null;
    return p && p.code === m.code && p.playerId === m.playerId && typeof p.gameId === "string" && p.state ? p : null;
  } catch {
    return null;
  }
}

export function saveLivePlay<S>(p: LivePlay<S> | null): void {
  try {
    if (p) sessionStorage.setItem(PLAYING, JSON.stringify(p));
    else sessionStorage.removeItem(PLAYING);
  } catch {
    /* ignore */
  }
}

/** Codes look like "K7Q-M2X" on screen; pupils may type them any way. */
export function normaliseCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export const formatCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)}-${code.slice(3)}` : code);

/** "A day in the shop · Standard · All topics". */
export function describeSettings(s: Settings): string {
  const mode = s.mode === "day" ? "A day in the shop" : `Against the clock, ${s.minutes} minute${s.minutes === 1 ? "" : "s"}`;
  const topics = s.categories.length === 0 ? "All topics" : CONTENT.categories.filter((c) => s.categories.includes(c.id)).map((c) => c.name).join(", ");
  return [mode, DIFFICULTY[s.difficulty].label, topics, s.pastPapersOnly ? "Past-paper customers only" : null].filter(Boolean).join(" · ");
}

/**
 * Takings as a share of the money on offer: every customer served could have paid £50 for a full
 * sale, so a finished day of 8 customers is out of £400. Null before the first customer.
 */
export function percentOf(money: number, served: number): number | null {
  return served > 0 ? Math.round((100 * money) / (50 * served)) : null;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}

async function request<T>(path: string, init: RequestInit & { token?: string | null; body?: string } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  const { token, ...rest } = init;
  let res: Response;
  try {
    res = await fetchImpl(path, {
      ...rest,
      cache: "no-store",
      headers: { ...(rest.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  } catch {
    throw new Error("Couldn't reach the game's server. Check you're online.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Something went wrong (${res.status}).`), { status: res.status });
  return body as T;
}

const at = (code: string) => `${SESSIONS_PATH}/${encodeURIComponent(code)}`;

/** A class game for one of the teacher's classes. */
export const startSession = (token: string, settings: Settings, title: string, live: boolean, classId: string, f?: typeof fetch) =>
  request<ClassSession>(SESSIONS_PATH, { method: "POST", token, body: JSON.stringify({ settings, title, live, classId }) }, f);

/** A quick game: anyone can host one, no account. The host token is the only key to it. */
export async function startQuickGame(settings: Settings, live: boolean, scores = false, f?: typeof fetch): Promise<{ session: ClassSession; hostToken: string }> {
  const { hostToken, ...session } = await request<ClassSession & { hostToken: string }>(SESSIONS_PATH, { method: "POST", body: JSON.stringify({ settings, live, scores }) }, f);
  return { session, hostToken };
}

/** Ends a quick game and deletes everything in it now. */
export const endQuickGame = (token: string, code: string, f?: typeof fetch) => request<unknown>(`${at(code)}/end`, { method: "POST", token }, f);

/** Takes a player out of the game, with their games. */
export const removePlayer = (token: string, code: string, playerId: string, f?: typeof fetch) =>
  request<unknown>(`${at(code)}/players/${playerId}/remove`, { method: "POST", token }, f);

/** Starts a live game for everyone in its lobby. */
export const startLive = (token: string, code: string, f?: typeof fetch) => request<ClassSession>(`${at(code)}/start`, { method: "POST", token }, f);

/** Has the live game started yet? Pupils in the lobby ask every few seconds. */
export const getPlayerState = (m: Membership, f?: typeof fetch) =>
  request<PlayerState>(`${at(m.code)}/players/${m.playerId}`, { token: m.playerToken }, f);

export const listSessions = async (token: string, f?: typeof fetch) => (await request<{ sessions: ClassSession[] }>(SESSIONS_PATH, { token }, f)).sessions;

export const getSession = (code: string, f?: typeof fetch) => request<ClassSession>(at(normaliseCode(code)), {}, f);

export const getBoard = (token: string, code: string, f?: typeof fetch) => request<Board>(`${at(code)}/board`, { token }, f);

export const setOpen = (token: string, code: string, open: boolean, f?: typeof fetch) =>
  request<ClassSession>(`${at(code)}/open`, { method: "POST", token, body: JSON.stringify({ open }) }, f);

export const setHidden = (token: string, code: string, playerId: string, hidden: boolean, f?: typeof fetch) =>
  request<unknown>(`${at(code)}/players/${playerId}/hidden`, { method: "POST", token, body: JSON.stringify({ hidden }) }, f);

/**
 * Joins a quick game (the game names the player), or a class's game as a pupil in the class, signed
 * in with their school account (`umsToken`, their UMS context token).
 */
export async function joinSession(code: string, opts: { umsToken?: string | null } = {}, f?: typeof fetch): Promise<Membership> {
  const r = await request<{ playerId: string; playerToken: string; name: string; session: ClassSession; seed?: number | null; played?: boolean }>(
    `${at(normaliseCode(code))}/join`,
    { method: "POST", body: "{}", token: opts.umsToken ?? undefined },
    f,
  );
  return {
    code: r.session.code,
    title: r.session.title,
    settings: r.session.settings,
    playerId: r.playerId,
    playerToken: r.playerToken,
    name: r.name,
    live: r.session.live,
    seed: r.seed ?? null,
    played: r.played ?? false,
    startedAt: r.session.startedAt ?? null,
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends one game's progress to the class leaderboard as it goes. Reports go one at a time and only
 * the newest matters, so a report that is overtaken is dropped. Network failures are retried a few times.
 */
export function createReporter(m: Membership, gameId: string, fetchImpl: typeof fetch = fetch, retryMs = 1000) {
  return createProgressReporter(`${at(m.code)}/players/${m.playerId}/plays/${gameId}`, m.playerToken, {}, fetchImpl, retryMs);
}

/**
 * The same, for any progress URL; `extra` is sent with every report (a class sends the game's
 * settings). `token` is a token, or a function giving a fresh one (a UMS context token lasts 15 minutes).
 */
export function createProgressReporter(
  url: string,
  token: string | (() => Promise<string | null>),
  extra: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
  retryMs = 1000,
) {
  let latest: Progress | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  async function post(p: Progress): Promise<ReportResult | null> {
    for (let attempt = 0; ; attempt++) {
      if (latest !== p) return null;
      try {
        const bearer = typeof token === "string" ? token : await token();
        const r = await request<{ rank?: number | null; of?: number }>(url, { method: "POST", token: bearer ?? undefined, body: JSON.stringify({ ...extra, ...p }), keepalive: true }, fetchImpl);
        return { ok: true, rank: r.rank ?? null, of: r.of ?? 0 };
      } catch (e) {
        const status = (e as { status?: number }).status;
        const retry = (status === undefined || status >= 500 || status === 429) && attempt < 3;
        if (!retry) return { ok: false, error: e instanceof Error ? e.message : "Couldn't send." };
        await wait(retryMs * 3 ** attempt);
      }
    }
  }

  return {
    /** Resolves with the result, or null when a newer report overtook this one. */
    send(p: Progress): Promise<ReportResult | null> {
      latest = p;
      const next = chain.then(() => post(p));
      chain = next;
      return next;
    },
  };
}
