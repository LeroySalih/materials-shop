// The game's API: plain Node and its built-in SQLite (db.mjs); nodemailer only for reset emails.
// It holds flagged answers, the class leaderboard (leaderboard.mjs, docs/LEADERBOARD.md), teacher
// accounts and licences (accounts.mjs), paying with Paddle (billing.mjs) and classes (classes.mjs);
// see docs/SUBSCRIPTIONS.md and docs/CLASSES.md.
//
// Who is signed in depends on AUTH_PROVIDER: "legacy" (DINO tokens, plus email-and-password teachers)
// or "ums" (UMS context tokens from a Keycloak sign-in, oidc.mjs and ums.mjs; docs/UMS-LOGIN.md).
//
//   /api/auth…                      sign-in with UMS (AUTH_PROVIDER=ums only): see oidc.mjs
//   POST /api/flags                 anyone (guests too); rate-limited per address
//   GET  /api/flags                 teachers: a DINO teacher/admin, or under UMS a teacher or school_admin capacity
//   POST /api/flags/<id>/checked    teachers: marks a flag as checked ({"checked": false} undoes it)
//   /api/sessions…                  the class leaderboard: see leaderboard.mjs
//   /api/teacher…, /api/admin…      teacher accounts, licences, codes: see accounts.mjs
//   /api/billing…                   Paddle checkout and webhook: see billing.mjs
//   /api/classes…, /api/class/…     classes and their pupils: see classes.mjs
//
// Run: node server/api.mjs   (env: see .env.example and docs/SUBSCRIPTIONS.md)
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openDb } from "./db.mjs";
import { createAccounts } from "./accounts.mjs";
import { createBilling } from "./billing.mjs";
import { createClasses } from "./classes.mjs";
import { createLeaderboard, purgeOldSessions } from "./leaderboard.mjs";
import { createMailer } from "./mailer.mjs";
import { createOidc } from "./oidc.mjs";
import { capacityFor, createJwks, TokenError, umsConfigFromEnv, verifyContextToken } from "./ums.mjs";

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

/** Billing settings from the environment (docs/SUBSCRIPTIONS.md). */
export function billingConfigFromEnv(env = process.env) {
  return {
    environment: env.PADDLE_ENV === "production" ? "production" : "sandbox",
    clientToken: env.PADDLE_CLIENT_TOKEN ?? "",
    apiKey: env.PADDLE_API_KEY ?? "",
    webhookSecret: env.PADDLE_WEBHOOK_SECRET ?? "",
    prices: { teacher: env.PADDLE_PRICE_TEACHER ?? "", school: env.PADDLE_PRICE_SCHOOL ?? "" },
    labels: { teacher: env.PRICE_TEACHER_LABEL || "£10 a year", school: env.PRICE_SCHOOL_LABEL || "£30 a year" },
  };
}

const NO_BILLING = billingConfigFromEnv({});

/** "legacy" (DINO sign-in and email teachers, the default until UMS is tested) or "ums". */
export const authProviderFromEnv = (env = process.env) => (String(env.AUTH_PROVIDER ?? "").trim().toLowerCase() === "ums" ? "ums" : "legacy");

/**
 * `db` is an open database from openDb(). The rest default to "off" for tests: no Paddle, no email,
 * no admins.
 */
export function createApiServer({
  db,
  dinoOrigin = "",
  fetchImpl = fetch,
  now = () => new Date(),
  billing: billingCfg = NO_BILLING,
  mailer = createMailer({}),
  appOrigin = "",
  adminEmails = [],
  trialDays,
  authProvider = "legacy",
  ums: umsCfg = null,
  umsJwks = null,
}) {
  const useUms = authProvider === "ums";
  if (useUms && !umsCfg) throw new Error("AUTH_PROVIDER=ums needs the UMS settings.");
  const jwks = useUms ? (umsJwks ?? createJwks(`${umsCfg.umsOrigin}/.well-known/jwks.json`, { fetchImpl })) : null;
  const oidc = useUms ? createOidc(db, { send: (...a) => send(...a), readBody: (r) => readBody(r), now, fetchImpl, jwks }, umsCfg) : null;
  const umsAdmins = new Set(umsCfg?.adminPersonIds ?? []);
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
          user = { sub: u.sub, name: typeof u.name === "string" ? u.name : "", staff: roles.some((x) => STAFF.includes(x)), admin: roles.includes("admin") };
        }
      }
    } catch {
      user = null;
    }
    userCache.set(key, { user, until: Date.now() + 60_000 });
    if (userCache.size > 1000) userCache.clear();
    return user;
  }

  /**
   * Under UMS: the person a context token (Bearer) belongs to, checked against UMS's keys:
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
    };
    userCache.set(key, { user, until: Math.min(now().getTime() + 60_000, claims.exp * 1000) });
    if (userCache.size > 1000) userCache.clear();
    return user;
  }

  /** The signed-in user behind a request's Bearer token, whichever sign-in this server uses. */
  const signedInUser = useUms ? umsUser : dinoUser;
  const isStaff = async (req) => {
    const u = await signedInUser(req);
    return Boolean(useUms ? u?.reviewer : u?.staff);
  };

  const address = (req) => String(req.headers["cf-connecting-ip"] ?? req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");
  const helpers = { send, readBody, readRaw, dinoUser: signedInUser, provider: authProvider, limited, now, address, fetchImpl, mailer, appOrigin, adminEmails, trialDays };
  const accounts = createAccounts(db, helpers);
  const classes = createClasses(db, helpers, accounts);
  const billing = createBilling(db, helpers, accounts, billingCfg);
  const leaderboard = createLeaderboard(db, { ...helpers, accounts, codeTaken: classes.freeCodeCheck });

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
      if (!(await isStaff(req))) return send(res, 401, { error: "Sign in as a teacher." });
      return send(res, 200, { flags: selectFlags.all().map((r) => ({ ...r })) });
    }

    const m = /^\/api\/flags\/([0-9a-f-]{36})\/checked$/.exec(path);
    if (m && req.method === "POST") {
      if (!(await isStaff(req))) return send(res, 401, { error: "Sign in as a teacher." });
      const body = await readBody(req).catch(() => null);
      const checked = !(body && body.checked === false);
      const { changes } = checkFlag.run(checked ? now().toISOString() : null, m[1]);
      if (!changes) return send(res, 404, { error: "No such flag." });
      return send(res, 200, { id: m[1], checked });
    }

    if (path.startsWith("/api/auth/")) {
      if (!oidc) return send(res, 404, { error: "Sign-in here is off (AUTH_PROVIDER is not ums)." });
      const handled = await oidc.handle(req, res, path);
      if (handled !== null) return handled;
    }

    if (path.startsWith("/api/sessions")) {
      const handled = await leaderboard(req, res, path);
      if (handled !== null) return handled;
    }
    if (path.startsWith("/api/teacher/") || path.startsWith("/api/admin/")) {
      const handled = await accounts.handle(req, res, path);
      if (handled !== null) return handled;
    }
    if (path.startsWith("/api/billing/")) {
      const handled = await billing.handle(req, res, path);
      if (handled !== null) return handled;
    }
    if (path.startsWith("/api/classes") || path.startsWith("/api/class/")) {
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
  /** Daily tidy-up: expired sign-ins, and classes of teachers whose licence ended over 12 months ago. */
  server.purge = () => {
    accounts.purge();
    oidc?.purge();
    return classes.purge();
  };
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dataDir = process.env.DATA_DIR ?? "/data";
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "materials-shop.db");
  const db = openDb(file);
  const port = Number(process.env.PORT ?? 3000);
  const dinoOrigin = (process.env.DINO_ORIGIN ?? "").replace(/\/+$/, "");
  const billing = billingConfigFromEnv();
  const mailer = createMailer();
  const appOrigin = (process.env.APP_ORIGIN ?? "").replace(/\/+$/, "");
  const adminEmails = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const trialDays = Number(process.env.TRIAL_DAYS) > 0 ? Math.round(Number(process.env.TRIAL_DAYS)) : undefined;
  const authProvider = authProviderFromEnv();
  const ums = authProvider === "ums" ? umsConfigFromEnv() : null;
  if (ums && !ums.clientSecret) console.error("materials-shop api: WARNING AUTH_PROVIDER=ums but MATERIAL_SHOP_OIDC_SECRET is empty: nobody can sign in");
  if (ums && !ums.appOrigin) console.error("materials-shop api: WARNING AUTH_PROVIDER=ums but APP_ORIGIN is empty: the redirect URI can't be built");
  const server = createApiServer({ db, dinoOrigin, billing, mailer, appOrigin, adminEmails, trialDays, authProvider, ums });
  const tidy = () => {
    purgeOldSessions(db);
    server.purge();
  };
  tidy();
  setInterval(tidy, 6 * 3_600_000).unref();
  server.listen(port, () => {
    console.log(
      `materials-shop api: listening on ${port}, database ${file}, sign-in ${authProvider}` +
        (ums ? ` (UMS ${ums.umsOrigin}, redirect URI ${ums.appOrigin}/api/auth/callback), ` : `, DINO ${dinoOrigin || "off"}, `) +
        `Paddle ${billing.clientToken && billing.webhookSecret && billing.prices.teacher ? billing.environment : "off"}, ` +
        `email ${mailer.configured ? "on" : "off"}, admins ${adminEmails.length}${appOrigin ? "" : ", WARNING APP_ORIGIN not set (reset links won't work)"}`,
    );
  });
  const stop = () => server.close(() => (db.close(), process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
