// Flagging an answer the pupil thinks is wrong. Flags go to this site's own API (server/api.mjs,
// stored in SQLite) at /api/flags, with a reason picked from a fixed list: never typed text, and
// nothing that says who flagged it (docs/DATA-RULES.md). Ones that can't be sent wait in memory and
// are retried while the page is open; nothing is written to the browser's storage.
import type { Outcome } from "../engine";

export const FLAGS_PATH = "/api/flags";

/** The reasons a pupil can pick: the same list as FLAG_REASONS in server/api.mjs. */
export const FLAG_REASONS = {
  "wrong-material": "This material should have scored better (or worse)",
  "wrong-reason": "The reason given for this material is wrong",
  "unclear-question": "The customer's job isn't clear",
  other: "Something else is wrong",
} as const;
export type FlagReason = keyof typeof FLAG_REASONS;

export interface FlagInput {
  jobId: string;
  matId: string;
  propId: string;
  outcome: Outcome;
  contentVersion: string;
  reason: FlagReason;
}

export interface StoredFlag extends Omit<FlagInput, "reason"> {
  id: string;
  at: string;
  checkedAt: string | null;
  reason: FlagReason | null;
  /** Typed before 5 Dec 2026, when flags took a comment; cleared by server/retire-legacy.mjs. */
  comment?: string | null;
}

const QUEUE_LIMIT = 50;
let queue: FlagInput[] = [];

function readQueue(): FlagInput[] {
  return queue;
}

function writeQueue(q: FlagInput[]) {
  queue = q.slice(-QUEUE_LIMIT);
}

type Sent = "sent" | "queued" | "rejected";

async function post(flag: FlagInput, fetchImpl: typeof fetch): Promise<Sent> {
  try {
    const res = await fetchImpl(FLAGS_PATH, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(flag), keepalive: true });
    if (res.ok) return "sent";
    return res.status >= 500 || res.status === 429 ? "queued" : "rejected";
  } catch {
    return "queued";
  }
}

/** Sends a flag. Returns "queued" when it will be retried later. */
export async function sendFlag(flag: FlagInput, fetchImpl: typeof fetch = fetch): Promise<Sent> {
  const o = await post(flag, fetchImpl);
  if (o === "queued") writeQueue([...readQueue(), flag]);
  return o;
}

export async function flushFlags(fetchImpl: typeof fetch = fetch): Promise<number> {
  const q = readQueue();
  if (!q.length) return 0;
  const keep: FlagInput[] = [];
  let sent = 0;
  for (const f of q) {
    const o = await post(f, fetchImpl);
    if (o === "sent") sent++;
    else if (o === "queued") keep.push(f);
  }
  writeQueue(keep);
  return sent;
}

export async function listFlags(token: string, fetchImpl: typeof fetch = fetch): Promise<StoredFlag[]> {
  const res = await fetchImpl(FLAGS_PATH, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401) throw new Error("Only signed-in teachers can see flagged answers.");
  if (!res.ok) throw new Error(`Couldn't load flagged answers (${res.status}).`);
  const body = (await res.json()) as { flags?: StoredFlag[] };
  return Array.isArray(body.flags) ? body.flags : [];
}

export async function setChecked(token: string, id: string, checked: boolean, fetchImpl: typeof fetch = fetch): Promise<void> {
  const res = await fetchImpl(`${FLAGS_PATH}/${id}/checked`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ checked }),
  });
  if (!res.ok) throw new Error(`Couldn't save (${res.status}).`);
}
