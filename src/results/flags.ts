// Flagging an answer the pupil thinks is wrong. Flags go to this site's own API
// (server/api.mjs, stored in SQLite) at /api/flags. Ones that can't be sent wait on the device and are retried.
import type { Outcome } from "../engine";

export const FLAGS_PATH = "/api/flags";

export interface FlagInput {
  jobId: string;
  matId: string;
  propId: string;
  outcome: Outcome;
  contentVersion: string;
  comment: string;
}

export interface StoredFlag extends FlagInput {
  id: string;
  at: string;
  checkedAt: string | null;
}

const QUEUE = "materials-shop.pending-flags";
const QUEUE_LIMIT = 50;

function readQueue(): FlagInput[] {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE) ?? "[]");
    return Array.isArray(q) ? q : [];
  } catch {
    return [];
  }
}

function writeQueue(q: FlagInput[]) {
  try {
    if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q.slice(-QUEUE_LIMIT)));
    else localStorage.removeItem(QUEUE);
  } catch {
    /* ignore */
  }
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
  if (res.status === 401) throw new Error("Only teachers signed in with DINO can see flagged answers.");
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
