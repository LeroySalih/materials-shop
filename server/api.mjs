// The game's API: plain Node and its built-in SQLite (db.mjs), no dependencies. Everyone who signs
// in does so with their school account (UMS: oidc.mjs and ums.mjs; docs/UMS-LOGIN.md). It follows
// the UMS data rules (docs/DATA-RULES.md): a school's data only under its agreement, through UMS;
// everything else is zero personal data (quick class games, flags, guests).
//
//   /api/auth…                      sign-in with UMS: see oidc.mjs
//   POST /api/flags                 anyone (guests too): a fixed reason, never typed text; rate-limited per address
//   GET  /api/flags                 a UMS teacher or school_admin capacity
//   POST /api/flags/<id>/checked    the same: marks a flag as checked ({"checked": false} undoes it)
//   GET  /api/modes                 which ways in UMS has open: see flows.mjs
//   /api/sessions…                  class games and quick class games: see leaderboard.mjs
//   /api/teacher/me                 the teacher and their plan, read from UMS: see accounts.mjs
//   /api/classes…, /api/school…, /api/my-classes…   UMS classes and their games: see classes.mjs
//
// UMS is the only source of schools, classes, pupils, names, plans and covered classes: read live
// with the caller's context token (ums-api.mjs), never stored. The database keeps only game data
// keyed on UMS ids (db.mjs, migration 15).
//   POST /api/ums/export            UMS's own request for the school's work kept here: see ums-export.mjs
//   GET  /api/me/data               the signed-in person: everything stored about them (profile.mjs)
//
// Run: node server/api.mjs   (env: see .env.example)
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openDb } from "./db.mjs";
import { createAccounts } from "./accounts.mjs";
import { createClasses } from "./classes.mjs";
import { createFlows, fixedFlows } from "./flows.mjs";
import { createRemovals } from "./removals.mjs";
import { createLeaderboard, purgeOldSessions, quickGamesAt } from "./leaderboard.mjs";
import { createOidc } from "./oidc.mjs";
import { createProfile } from "./profile.mjs";
import { capacityFor, createJwks, TokenError, umsConfigFromEnv, verifyContextToken } from "./ums.mjs";
import { createUmsApi } from "./ums-api.mjs";
import { createUmsExport } from "./ums-export.mjs";

const ID = /^[a-z0-9-]{1,64}$/;
const OUTCOMES = new Set(["full", "partial", "lost"]);
const MAX_BODY = 4096;
const RATE_LIMIT = 120; // flags per address per hour: a whole school often shares one address
/** Why a pupil flags an answer: fixed choices only, so nobody can type personal data into a flag. */
export const FLAG_REASONS = ["wrong-material", "wrong-reason", "unclear-question", "other"];

/** Checks a flag from the game; returns the stored fields or an error message. */
export function parseFlag(raw) {
  if (!raw || typeof raw !== "object") return { error: "Expected a JSON object." };
  for (const k of ["jobId", "matId", "propId"]) if (typeof raw[k] !== "string" || !ID.test(raw[k])) return { error: `Bad ${k}.` };
  if (!OUTCOMES.has(raw.outcome)) return { error: "Bad outcome." };
  if (typeof raw.contentVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(raw.contentVersion)) return { error: "Bad contentVersion." };
  if (!FLAG_REASONS.includes(raw.reason)) return { error: "Bad reason." };
  const gameId = typeof raw.gameId === "string" && /^[0-9a-f-]{36}$/.test(raw.gameId) ? raw.gameId : null;
  return { flag: { jobId: raw.jobId, matId: raw.matId, propId: raw.propId, outcome: raw.outcome, contentVersion: raw.contentVersion, reason: raw.reason, gameId } };
}

/**
 * `db` is an open database from openDb(); `ums` the UMS settings (umsConfigFromEnv). Tests pass a
 * fake `fetchImpl` and `now`.
 */
export function createApiServer({ db, fetchImpl = fetch, now = () => new Date(), appOrigin = "", ums: umsCfg, umsJwks = null, flows = fixedFlows({ answering: false }) }) {
  if (!umsCfg) throw new Error("The API needs the UMS settings (UMS_ORIGIN, OIDC_ISSUER, MATERIAL_SHOP_OIDC_SECRET …).");
  const jwks = umsJwks ?? createJwks(`${umsCfg.umsOrigin}/.well-known/jwks.json`, { fetchImpl });
  const oidc = createOidc(db, { send: (...a) => send(...a), readBody: (r) => readBody(r), now, fetchImpl, jwks, flows }, umsCfg);
  const removals = createRemovals({ db, appCall: oidc.appCall, now, onPerson: oidc.forget });
  const umsAdmins = new Set(umsCfg.adminPersonIds ?? []);
  const insertFlag = db.prepare(
    `INSERT INTO flags (id, at, job_id, mat_id, prop_id, outcome, content_version, reason, game_id)
     VALUES (:id, :at, :jobId, :matId, :propId, :outcome, :contentVersion, :reason, :gameId)`,
  );
  const selectFlags = db.prepare(
    `SELECT id, at, job_id AS jobId, mat_id AS matId, prop_id AS propId, outcome,
            content_version AS contentVersion, reason, comment, game_id AS gameId, checked_at AS checkedAt
     FROM flags ORDER BY at DESC LIMIT 5000`,
  );
  const checkFlag = db.prepare("UPDATE flags SET checked_at = ? WHERE id = ?");
  const hits = new Map(); // "<bucket>:<address>" -> timestamps this hour
  const userCache = new Map(); // token hash -> { user, until }

  const send = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };

  async function readRaw(req, max = MAX_BODY) {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > max) throw Object.assign(new Error("Too large."), { status: 413 });
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  async function readBody(req) {
    const raw = await readRaw(req);
    try {
      return JSON.parse(raw.toString("utf8") || "null");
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

  /** Addresses and names past their time leave the memory, so nothing is held longer than the privacy page says. */
  function sweep() {
    const t = now().getTime();
    for (const [k, times] of hits) if (t - times[times.length - 1] >= 3_600_000) hits.delete(k);
    for (const [k, v] of userCache) if (v.until <= t) userCache.delete(k);
    umsApi.sweep();
  }

  /**
   * The person a UMS context token (Bearer) belongs to, checked against UMS's keys:
   * { sub, name, staff, reviewer, admin, caps, grp }, or null. `staff` is the teacher capacity
   * (the teacher area) and `reviewer` the capacity that may read flags, each found on its own.
   * The name comes from UMS and is kept in memory only.
   */
  async function umsUser(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
    if (!m) return null;
    const key = createHash("sha256").update(m[1]).digest("hex");
    const hit = userCache.get(key);
    if (hit && hit.until > now().getTime()) return hit.user;
    let claims;
    try {
      claims = await verifyContextToken(m[1], { jwks, issuer: umsCfg.umsIssuer, audience: umsCfg.audience, nowMs: now().getTime() });
    } catch (e) {
      if (e instanceof TokenError) return null;
      throw e; // UMS's keys couldn't be fetched: a 500, not "signed out"
    }
    const user = {
      sub: claims.sub,
      name: await oidc.nameOf(claims.sub, m[1]),
      staff: Boolean(capacityFor(claims.caps, "teach")),
      reviewer: Boolean(capacityFor(claims.caps, "review_flags")),
      admin: umsAdmins.has(claims.sub),
      caps: claims.caps,
      grp: claims.grp,
      /** The school's data agreement: "read_only" after it ends, "none" before it starts (schoolRefuses). */
      data: claims.data,
      // For asking UMS about this person (ums-api.mjs); kept in memory only.
      token: m[1],
    };
    userCache.set(key, { user, until: Math.min(now().getTime() + 60_000, claims.exp * 1000) });
    if (userCache.size > 1000) userCache.clear();
    return user;
  }

  const signedInUser = umsUser;
  const isReviewer = async (req) => Boolean((await signedInUser(req))?.reviewer);

  // The address is used for rate limits only, in memory (`limited`), and never logged or stored. It is the
  // last one in X-Forwarded-For: the one the server's own front door (Caddy in the UK, Cloudflare's tunnel in
  // Saudi Arabia) wrote. Anything before it, and any other header, a visitor could have made up.
  const address = (req) => String(req.headers["x-forwarded-for"] ?? "").split(",").pop().trim() || String(req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");

  /**
   * What the school's data agreement in UMS stops (UMS's integration rule 6), or null. Ended under a year
   * ago: everything can be read and nothing changed. None yet: staff can set up, pupils have no class here.
   */
  async function schoolRefuses(req, path) {
    if (!/^\/api\/(classes|my-classes|sessions)(\/|$)/.test(path)) return null;
    const u = await signedInUser(req);
    if (u?.data === "read_only" && req.method !== "GET") return { error: "Your school's agreement with mr-salih.org has ended. You can look at work, but not change it.", code: "school_read_only" };
    if (u?.data === "none" && !u.staff && path !== "/api/my-classes") return { error: "Your school is still setting up the Materials Shop. Ask your teacher.", code: "no_agreement" };
    return null;
  }
  const umsApi = createUmsApi({ fetchImpl, now }, { umsOrigin: umsCfg.umsOrigin, appOrigin: umsCfg.appOrigin || appOrigin, audience: umsCfg.audience, memoSeconds: umsCfg.memoSeconds ?? 20 });
  const helpers = { send, readBody, readRaw, user: signedInUser, limited, now, address, fetchImpl, appOrigin, umsApi, umsOrigin: umsCfg.umsOrigin, flows, quickGames: quickGamesAt(umsCfg.appOrigin || appOrigin) };
  const accounts = createAccounts(db, helpers);
  const classes = createClasses(db, helpers, accounts);
  const leaderboard = createLeaderboard(db, { ...helpers, accounts });
  const profile = createProfile(db);
  const umsExport = createUmsExport({ db, send, readRaw, now, verify: (t, typ) => verifyContextToken(t, { jwks, issuer: umsCfg.umsIssuer, audience: umsCfg.audience, nowMs: now().getTime(), typ }) });

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname.replace(/\/+$/, "");
    if (path === "/api/health") {
      db.prepare("SELECT 1").get();
      return send(res, 200, { ok: true });
    }
    // The database may be a backup put back: nobody is answered until people deleted since are deleted again.
    if (removals.holding()) return send(res, 503, { error: "The site is starting. Try again in a minute." });

    // Which ways in UMS has open, and whether to show the Childline notice (flows.mjs).
    if (path === "/api/modes" && req.method === "GET") return send(res, 200, { guest: flows.guest(), school: flows.school(), answering: flows.answering(), notice: flows.notice(), quick: helpers.quickGames });

    if (path === "/api/flags" && req.method === "POST") {
      if (limited(`flag:${address(req)}`)) return send(res, 429, { error: "Too many flags. Try again later." });
      const parsed = parseFlag(await readBody(req));
      if (parsed.error) return send(res, 400, { error: parsed.error });
      const flag = { id: randomUUID(), at: now().toISOString(), ...parsed.flag };
      insertFlag.run(flag);
      return send(res, 201, { id: flag.id });
    }

    if (path === "/api/flags" && req.method === "GET") {
      if (!(await isReviewer(req))) return send(res, 401, { error: "Sign in as a teacher." });
      return send(res, 200, { flags: selectFlags.all().map((r) => ({ ...r })) });
    }

    const m = /^\/api\/flags\/([0-9a-f-]{36})\/checked$/.exec(path);
    if (m && req.method === "POST") {
      if (!(await isReviewer(req))) return send(res, 401, { error: "Sign in as a teacher." });
      const body = await readBody(req).catch(() => null);
      const checked = !(body && body.checked === false);
      const { changes } = checkFlag.run(checked ? now().toISOString() : null, m[1]);
      if (!changes) return send(res, 404, { error: "No such flag." });
      return send(res, 200, { id: m[1], checked });
    }

    if (path === "/api/me/data" && req.method === "GET") {
      const u = await signedInUser(req);
      if (!u) return send(res, 401, { error: "Sign in to see your data." });
      // Class names come from UMS for this page; if UMS can't be asked, the games still show.
      const names = new Map((await umsApi.myClasses(u.token).catch(() => [])).map((c) => [c.id, c.name]));
      return send(res, 200, { ...profile.dataFor(u.sub, names), provider: "ums" });
    }

    if (path.startsWith("/api/auth/")) {
      const handled = await oidc.handle(req, res, path);
      if (handled !== null) return handled;
    }

    if (path === "/api/ums/export") return umsExport(req, res);

    const refused = await schoolRefuses(req, path);
    if (refused) return send(res, 403, refused);
    if (path.startsWith("/api/sessions")) {
      const handled = await leaderboard(req, res, path);
      if (handled !== null) return handled;
    }
    if (path.startsWith("/api/teacher/")) {
      const handled = await accounts.handle(req, res, path);
      if (handled !== null) return handled;
    }
    if (path.startsWith("/api/classes") || path.startsWith("/api/my-classes") || path === "/api/school" || path.startsWith("/api/school/")) {
      const handled = await classes.handle(req, res, path);
      if (handled !== null) return handled;
    }

    return send(res, 404, { error: "Not found." });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!e.status) console.error(e);
      send(res, e.status ?? 500, { error: e.status ? e.message : "Server error." });
    });
  });
  /** Tidy-up: expired sign-ins, and what the memory no longer needs. */
  server.purge = () => {
    sweep();
    return oidc.purge();
  };
  /** Deleting in step with UMS (removals.mjs). */
  server.removals = removals;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dataDir = process.env.DATA_DIR ?? "/data";
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "materials-shop.db");
  const db = openDb(file);
  const port = Number(process.env.PORT ?? 3000);
  const appOrigin = (process.env.APP_ORIGIN ?? "").replace(/\/+$/, "");
  const ums = umsConfigFromEnv();
  if (!ums.clientSecret) console.error("materials-shop api: WARNING MATERIAL_SHOP_OIDC_SECRET is empty: nobody can sign in");
  if (!ums.appOrigin) console.error("materials-shop api: WARNING APP_ORIGIN is empty: the redirect URI can't be built");
  const flows = createFlows(ums);
  await flows.check();
  flows.start();
  const server = createApiServer({ db, appOrigin, ums, flows });
  if (ums.clientSecret) server.removals.start();
  // Quick class games keep nothing once they end, so ended ones are deleted every few minutes;
  // class games (a school's data) after 30 days; expired sign-ins with them.
  const tidy = () => {
    purgeOldSessions(db);
    void server.purge();
  };
  tidy();
  setInterval(tidy, 5 * 60_000).unref();
  server.listen(port, () => {
    console.log(`materials-shop api: listening on ${port}, database ${file}, sign-in UMS ${ums.umsOrigin} (redirect URI ${ums.appOrigin}${ums.signInPath}/callback)`);
  });
  const stop = () => server.close(() => (db.close(), process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
