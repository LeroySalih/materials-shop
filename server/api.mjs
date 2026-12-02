// The game's API: plain Node and its built-in SQLite (db.mjs), no dependencies.
// It holds flagged answers and the class leaderboard (leaderboard.mjs, docs/LEADERBOARD.md).
//
//   POST /api/flags                 anyone (guests too); rate-limited per address
//   GET  /api/flags                 teachers: Bearer DINO token with the teacher or admin role
//   POST /api/flags/<id>/checked    teachers: marks a flag as checked ({"checked": false} undoes it)
//   /api/sessions…                  the class leaderboard: see leaderboard.mjs
//
// Run: node server/api.mjs   (env: PORT=3000, DATA_DIR=/data, DINO_ORIGIN=https://dino…)
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openDb } from "./db.mjs";
import { createLeaderboard, purgeOldSessions } from "./leaderboard.mjs";

const ID = /^[a-z0-9-]{1,64}$/;
const OUTCOMES = new Set(["full", "partial", "lost"]);
const MAX_BODY = 4096;
const MAX_COMMENT = 500;
const RATE_LIMIT = 30; // flags per address per hour
const STAFF = ["teacher", "admin"];

/** Checks a flag from the game; returns the stored fields or an error message. */
export function parseFlag(raw) {
  if (!raw || typeof raw !== "object") return { error: "Expected a JSON object." };
  for (const k of ["jobId", "matId", "propId"]) if (typeof raw[k] !== "string" || !ID.test(raw[k])) return { error: `Bad ${k}.` };
  if (!OUTCOMES.has(raw.outcome)) return { error: "Bad outcome." };
  if (typeof raw.contentVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(raw.contentVersion)) return { error: "Bad contentVersion." };
  const comment = typeof raw.comment === "string" ? raw.comment.trim().slice(0, MAX_COMMENT) : "";
  const gameId = typeof raw.gameId === "string" && /^[0-9a-f-]{36}$/.test(raw.gameId) ? raw.gameId : null;
  return { flag: { jobId: raw.jobId, matId: raw.matId, propId: raw.propId, outcome: raw.outcome, contentVersion: raw.contentVersion, comment, gameId } };
}

/** `db` is an open database from openDb(). */
export function createApiServer({ db, dinoOrigin = "", fetchImpl = fetch, now = () => new Date() }) {
  const insertFlag = db.prepare(
    `INSERT INTO flags (id, at, job_id, mat_id, prop_id, outcome, content_version, comment, game_id)
     VALUES (:id, :at, :jobId, :matId, :propId, :outcome, :contentVersion, :comment, :gameId)`,
  );
  const selectFlags = db.prepare(
    `SELECT id, at, job_id AS jobId, mat_id AS matId, prop_id AS propId, outcome,
            content_version AS contentVersion, comment, game_id AS gameId, checked_at AS checkedAt
     FROM flags ORDER BY at DESC LIMIT 5000`,
  );
  const checkFlag = db.prepare("UPDATE flags SET checked_at = ? WHERE id = ?");
  const hits = new Map(); // "<bucket>:<address>" -> timestamps this hour
  const userCache = new Map(); // token hash -> { user, until }

  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };

  async function readBody(req) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw Object.assign(new Error("Too large."), { status: 413 });
      chunks.push(c);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
    } catch {
      throw Object.assign(new Error("Expected JSON."), { status: 400 });
    }
  }

  /** True when `key` (a bucket and an address) has gone over `max` requests this hour. */
  function limited(key, max = RATE_LIMIT) {
    const t = now().getTime();
    const recent = (hits.get(key) ?? []).filter((x) => t - x < 3_600_000);
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 10_000) hits.clear();
    return recent.length > max;
  }

  /**
   * The DINO user the bearer token belongs to, checked with DINO's userinfo: { sub, name, staff },
   * or null. Cached for a minute per token, so a board refreshing every few seconds costs DINO little.
   */
  async function dinoUser(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
    if (!m || !dinoOrigin) return null;
    const key = createHash("sha256").update(m[1]).digest("hex");
    const hit = userCache.get(key);
    if (hit && hit.until > Date.now()) return hit.user;
    let user = null;
    try {
      const r = await fetchImpl(`${dinoOrigin}/oauth/userinfo`, { headers: { Authorization: `Bearer ${m[1]}` } });
      if (r.ok) {
        const u = await r.json();
        if (typeof u.sub === "string" && u.sub) {
          const roles = Array.isArray(u.roles) ? u.roles : [];
          user = { sub: u.sub, name: typeof u.name === "string" ? u.name : "", staff: roles.some((x) => STAFF.includes(x)) };
        }
      }
    } catch {
      user = null;
    }
    userCache.set(key, { user, until: Date.now() + 60_000 });
    if (userCache.size > 1000) userCache.clear();
    return user;
  }
  const isStaff = async (req) => Boolean((await dinoUser(req))?.staff);

  const leaderboard = createLeaderboard(db, { send, readBody, dinoUser, limited, now });

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname.replace(/\/+$/, "");
    if (path === "/api/health") {
      db.prepare("SELECT 1").get();
      return send(res, 200, { ok: true });
    }

    if (path === "/api/flags" && req.method === "POST") {
      const address = String(req.headers["cf-connecting-ip"] ?? req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");
      if (limited(`flag:${address}`)) return send(res, 429, { error: "Too many flags. Try again later." });
      const parsed = parseFlag(await readBody(req));
      if (parsed.error) return send(res, 400, { error: parsed.error });
      const flag = { id: randomUUID(), at: now().toISOString(), ...parsed.flag };
      insertFlag.run(flag);
      return send(res, 201, { id: flag.id });
    }

    if (path === "/api/flags" && req.method === "GET") {
      if (!(await isStaff(req))) return send(res, 401, { error: "Sign in with DINO as a teacher." });
      return send(res, 200, { flags: selectFlags.all().map((r) => ({ ...r })) });
    }

    const m = /^\/api\/flags\/([0-9a-f-]{36})\/checked$/.exec(path);
    if (m && req.method === "POST") {
      if (!(await isStaff(req))) return send(res, 401, { error: "Sign in with DINO as a teacher." });
      const body = await readBody(req).catch(() => null);
      const checked = !(body && body.checked === false);
      const { changes } = checkFlag.run(checked ? now().toISOString() : null, m[1]);
      if (!changes) return send(res, 404, { error: "No such flag." });
      return send(res, 200, { id: m[1], checked });
    }

    if (path.startsWith("/api/sessions")) {
      const handled = await leaderboard(req, res, path);
      if (handled !== null) return handled;
    }

    return send(res, 404, { error: "Not found." });
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => send(res, e.status ?? 500, { error: e.status ? e.message : "Server error." }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dataDir = process.env.DATA_DIR ?? "/data";
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "materials-shop.db");
  const db = openDb(file);
  purgeOldSessions(db);
  setInterval(() => purgeOldSessions(db), 6 * 3_600_000).unref();
  const port = Number(process.env.PORT ?? 3000);
  const dinoOrigin = (process.env.DINO_ORIGIN ?? "").replace(/\/+$/, "");
  const server = createApiServer({ db, dinoOrigin }).listen(port, () => {
    console.log(`materials-shop api: listening on ${port}, database ${file}, DINO ${dinoOrigin || "off (teacher pages disabled)"}`);
  });
  const stop = () => server.close(() => (db.close(), process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
