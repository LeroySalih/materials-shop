// Sends a finished game to the callback URL (docs/CALLBACK.md).
// Auth is a bearer token: the startup token the game was launched with, or the pupil's DINO token.
// Results that can't be sent are queued on the device and retried with the same token while it lasts.
import type { GameState } from "../engine/game";
import { summarise } from "../engine/game";

export const RESULT_SCHEMA = "materials-shop/result@1";

export interface GameResultPayload {
  schema: typeof RESULT_SCHEMA;
  gameId: string;
  contentVersion: string;
  mode: "day" | "timed";
  minutes: number | null;
  difficulty: string;
  categories: string[];
  pastPapersOnly: boolean;
  money: number;
  stars: number | null;
  served: number;
  full: number;
  partial: number;
  lost: number;
  perMinute: number | null;
  endedBy: string | null;
  /** Times each material was the best answer and the pupil missed it, this game only. */
  missedMaterials: Record<string, number>;
  answers: { jobId: string; matId: string; propId: string; outcome: string; money: number }[];
  startedAt: string;
  endedAt: string;
}

export function buildPayload(state: GameState, contentVersion: string, startedAt: Date, endedAt: Date, gameId: string): GameResultPayload {
  const s = summarise(state);
  const missedMaterials: Record<string, number> = {};
  for (const a of state.answers) {
    if (a.outcome === "full") continue;
    const job = [...state.pool, ...state.queue].find((j) => j.id === a.jobId);
    for (const id of job?.good ?? []) missedMaterials[id] = (missedMaterials[id] ?? 0) + 1;
  }
  return {
    schema: RESULT_SCHEMA,
    gameId,
    contentVersion,
    mode: s.mode,
    minutes: s.mode === "timed" ? state.settings.minutes : null,
    difficulty: state.settings.difficulty,
    categories: state.settings.categories,
    pastPapersOnly: state.settings.pastPapersOnly,
    money: s.money,
    stars: s.stars,
    served: s.served,
    full: s.full,
    partial: s.partial,
    lost: s.lost,
    perMinute: s.perMinute,
    endedBy: s.endedBy,
    missedMaterials,
    answers: state.answers.map((a) => ({ ...a })),
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
  };
}

// ---- startup token

const STARTUP = "materials-shop.startup-token";

/**
 * Reads `#token=…` from the address the game was opened with, keeps it for this tab only,
 * and removes it from the address bar so it isn't bookmarked or shared.
 */
export function captureStartupToken(loc: Location = window.location, hist: History = window.history): string | null {
  const params = new URLSearchParams(loc.hash.replace(/^#/, ""));
  const token = params.get("token");
  if (token) {
    try {
      sessionStorage.setItem(STARTUP, token);
    } catch {
      /* ignore */
    }
    params.delete("token");
    const rest = params.toString();
    hist.replaceState(hist.state, "", `${loc.pathname}${loc.search}${rest ? `#${rest}` : ""}`);
    return token;
  }
  try {
    return sessionStorage.getItem(STARTUP);
  } catch {
    return null;
  }
}

// ---- sending and the retry queue

const QUEUE = "materials-shop.pending-results";
const QUEUE_LIMIT = 20;

interface Pending {
  url: string;
  token: string;
  payload: GameResultPayload;
}

function readQueue(): Pending[] {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE) ?? "[]");
    return Array.isArray(q) ? q : [];
  } catch {
    return [];
  }
}

function writeQueue(q: Pending[]) {
  try {
    if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q.slice(-QUEUE_LIMIT)));
    else localStorage.removeItem(QUEUE);
  } catch {
    /* ignore */
  }
}

export type SendOutcome = "sent" | "queued" | "rejected";

async function post(p: Pending, fetchImpl: typeof fetch): Promise<SendOutcome> {
  try {
    const res = await fetchImpl(p.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.token}` },
      body: JSON.stringify(p.payload),
      keepalive: true,
    });
    if (res.ok) return "sent";
    // A 4xx (bad token, bad payload) won't get better by retrying; 5xx and 429 might.
    return res.status >= 500 || res.status === 429 ? "queued" : "rejected";
  } catch {
    return "queued"; // offline or the server is down
  }
}

export async function sendResult(url: string, token: string, payload: GameResultPayload, fetchImpl: typeof fetch = fetch): Promise<SendOutcome> {
  const p = { url, token, payload };
  const outcome = await post(p, fetchImpl);
  if (outcome === "queued") writeQueue([...readQueue().filter((x) => x.payload.gameId !== payload.gameId), p]);
  return outcome;
}

/** Retries queued results. Ones the server rejects (e.g. an expired token) are dropped. */
export async function flushQueue(fetchImpl: typeof fetch = fetch): Promise<number> {
  const q = readQueue();
  if (!q.length) return 0;
  const keep: Pending[] = [];
  let sent = 0;
  for (const p of q) {
    const o = await post(p, fetchImpl);
    if (o === "sent") sent++;
    else if (o === "queued") keep.push(p);
  }
  writeQueue(keep);
  return sent;
}

export function pendingCount(): number {
  return readQueue().length;
}
