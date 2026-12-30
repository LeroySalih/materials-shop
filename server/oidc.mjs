// Sign-in with UMS: OIDC authorization code + PKCE against Keycloak, done here
// on the server as the confidential client "material-shop", then a UMS context token per group.
// The Keycloak refresh token never leaves this server (it is stored encrypted in SQLite); the
// browser holds only an HttpOnly session cookie and, in memory, the current context token, which
// it sends as a Bearer token to the rest of the API. See docs/UMS-LOGIN.md.
//
//   GET  /api/auth/login              starts sign-in: redirects to Keycloak (?pin=1: the pupil card page)
//   GET  /api/auth/callback           Keycloak returns here (the redirect URI to register;
//                                     /auth/callback where SIGN_IN_PATH=/auth, which nginx passes on here)
//   GET  /api/auth/session            {state: "signed_out" | "no_group" | "pick_group" | "signed_in", …};
//                                     renews the context token when it is near its end
//   POST /api/auth/group {group_id}   picks (or switches) the group; a new context token
//   GET  /api/auth/left               {left_s, ended?}: seconds until they are signed out for not using it. Not use itself
//   POST /api/auth/used {idle_s}      they last used the page that many seconds ago
//   POST /api/auth/notice             a pupil has seen the notice shown at each sign-in
//   POST /api/auth/messages           UMS's sign-in notices (`messages` in the session) have been shown
//   POST /api/auth/logout             ends the Keycloak session, then this one; {redirect} for the browser
//
// Nothing here logs tokens, names or emails: only ids and status codes.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createJwks, TokenError, verifyContextToken, verifyIdToken } from "./ums.mjs";

const COOKIE = "ms_session";

const LOGIN_MINUTES = 10;
/** Renew the context token when it has less than this left. */
export const RENEW_EARLY_MS = 2 * 60_000;
/** Use the Keycloak access token only while it has at least this left. */
const ACCESS_EARLY_MS = 30_000;
/** Someone who hasn't used the site for this long is signed out, here and at Keycloak (design rule 17). */
export const IDLE_MS = 2 * 3_600_000;
const NAME_TTL_MS = 60 * 60_000;

/** A page of this site to return to, else "/". */
const safeBack = (back) => (typeof back === "string" && /^\/(?!\/)[\w\-./?=&%]*$/.test(back) ? back : "/");
/** Why UMS refused a context token, in words, by UMS's error code. */
const CONTEXT_MESSAGES = {
  app_access_pending: "Your account is waiting to be allowed into Materials Shop. Ask your teacher or the site's admin.",
  app_access_revoked: "Your account can no longer use Materials Shop. Ask your teacher or the site's admin.",
  signup_required: "Your account isn't finished. Ask your teacher.",
  app_not_enabled: "Your school hasn't switched on the Materials Shop for your class.",
  no_school: "Your account isn't in a school that uses Materials Shop. Teachers get an account from their school.",
  app_holds_no_personal_data: "Materials Shop can't use school accounts in this group. Ask your school.",
  invitation_required: "Teachers get an account from their school. Ask the person who runs your school's account.",
};
/** UMS's refusals the start screen explains (`?signin_error=`), by UMS's error code. */
const KNOWN_REFUSALS = ["signup_required", "app_not_enabled", "account_not_active", "app_access_pending", "app_access_revoked", "no_school", "app_holds_no_personal_data", "invitation_required"];
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
const b64url = (b) => Buffer.from(b).toString("base64url");

/** Reads one cookie from a Cookie header. */
export function readCookie(header, name) {
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** Encrypts small secrets (refresh tokens) at rest with a key derived from the client secret. */
export function sealer(secret) {
  const key = Buffer.from(hkdfSync("sha256", Buffer.from(secret || "unset"), Buffer.from("materials-shop"), Buffer.from("ums-session-tokens"), 32));
  return {
    seal(plain) {
      if (plain == null) return null;
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
      return `v1.${b64url(iv)}.${b64url(body)}.${b64url(c.getAuthTag())}`;
    },
    open(sealed) {
      if (!sealed) return null;
      try {
        const [v, iv, body, tag] = String(sealed).split(".");
        if (v !== "v1") return null;
        const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
        d.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
      } catch {
        return null; // the secret changed: the session just ends
      }
    },
  };
}

/**
 * `cfg` from umsConfigFromEnv(); `h`: send, readBody, now, fetchImpl, jwks (createJwks of UMS).
 * Returns { handle, purge, redirectUri }.
 */
export function createOidc(db, h, cfg) {
  const q = {
    insertLogin: db.prepare("INSERT INTO ums_logins (state_hash, verifier, return_to, created_at, nonce) VALUES (?, ?, ?, ?, ?)"),
    login: db.prepare("SELECT * FROM ums_logins WHERE state_hash = ?"),
    dropLogin: db.prepare("DELETE FROM ums_logins WHERE state_hash = ?"),
    oldLogins: db.prepare("DELETE FROM ums_logins WHERE created_at < ?"),
    insert: db.prepare(
      `INSERT INTO ums_sessions (id_hash, created_at, last_used_at, kc_sid, refresh_token, access_token, access_expires_at, id_token, groups)
       VALUES (:idHash, :now, :now, :sid, :refresh, :access, :accessExp, :idToken, :groups)`,
    ),
    get: db.prepare("SELECT * FROM ums_sessions WHERE id_hash = ?"),
    tokens: db.prepare("UPDATE ums_sessions SET refresh_token = :refresh, access_token = :access, access_expires_at = :accessExp, id_token = coalesce(:idToken, id_token) WHERE id_hash = :idHash"),
    groups: db.prepare("UPDATE ums_sessions SET groups = ? WHERE id_hash = ?"),
    context: db.prepare("UPDATE ums_sessions SET group_id = :groupId, person_id = :personId, context_token = :token, context_expires_at = :exp, parent_can_see = :parent WHERE id_hash = :idHash"),
    used: db.prepare("UPDATE ums_sessions SET last_used_at = ? WHERE id_hash = ?"),
    drop: db.prepare("DELETE FROM ums_sessions WHERE id_hash = ?"),
    idle: db.prepare("SELECT * FROM ums_sessions WHERE last_used_at <= ?"),
    noticed: db.prepare("UPDATE ums_sessions SET notice_seen = 1 WHERE id_hash = ?"),
  };
  const box = sealer(cfg.clientSecret);
  const nowMs = () => h.now().getTime();
  const nowIso = () => h.now().toISOString();
  const redirectUri = `${cfg.appOrigin}${cfg.signInPath ?? "/api/auth"}/callback`;
  const secureCookie = cfg.appOrigin.startsWith("https://");
  const locks = new Map(); // session id hash -> the renewal in progress
  const messages = new Map(); // session id hash -> UMS's sign-in notices not shown yet: [{ id, text }]; memory only
  const names = new Map(); // person id -> { name, until }; memory only, never stored

  let discovery = null;
  let kcKeys = null; // Keycloak's signing keys, for the id_token
  let discoveredAt = 0;
  async function oidc() {
    if (discovery && nowMs() - discoveredAt < 3_600_000) return discovery;
    const r = await h.fetchImpl(`${cfg.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`OIDC discovery ${r.status}`);
    const d = await r.json();
    if (d.issuer !== cfg.issuer) throw new Error("OIDC discovery: issuer does not match OIDC_ISSUER");
    if (!discovery || discovery.jwks_uri !== d.jwks_uri) kcKeys = d.jwks_uri ? createJwks(d.jwks_uri, { fetchImpl: h.fetchImpl, now: nowMs }) : null;
    discovery = d;
    discoveredAt = nowMs();
    return d;
  }

  const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

  /** The Keycloak token endpoint, as the confidential client (client_secret_basic). */
  async function tokenRequest(form) {
    const d = await oidc();
    const basic = Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString("base64");
    const r = await h.fetchImpl(d.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(10_000),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok || typeof json.access_token !== "string") {
      const err = fail(r.status === 400 || r.status === 401 ? 401 : 502, "Sign-in with your school account didn't work. Try again.", String(json.error ?? r.status));
      throw err;
    }
    return json;
  }

  async function ums(path, token, init = {}) {
    const r = await h.fetchImpl(`${cfg.umsOrigin}${path}`, {
      ...init,
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      signal: AbortSignal.timeout(10_000),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`UMS ${path} ${r.status} ${json?.error ?? ""}`.trim()), { umsStatus: r.status, umsError: json?.error, umsDetails: json?.details ?? null });
    return json;
  }

  function cookie(res, value) {
    const attrs = [`${COOKIE}=${value ?? ""}`, "Path=/api/auth", "HttpOnly", "SameSite=Lax"];
    if (secureCookie) attrs.push("Secure");
    if (value == null) attrs.push("Max-Age=0"); // otherwise a browser-session cookie: closing the browser signs out
    res.setHeader("Set-Cookie", attrs.join("; "));
  }

  function redirect(res, location) {
    res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
    res.end();
  }

  const sessionOf = (req) => {
    const raw = readCookie(req.headers.cookie, COOKIE);
    if (!raw) return null;
    const row = q.get.get(sha256(raw));
    return row ? { ...row } : null;
  };

  /** POSTs must come from this site (SameSite=Lax already stops most cross-site ones). */
  function sameOrigin(req) {
    const origin = req.headers.origin;
    return !origin || !cfg.appOrigin || origin === cfg.appOrigin;
  }

  function storeTokens(idHash, t) {
    q.tokens.run({
      idHash,
      refresh: box.seal(t.refresh_token ?? null),
      access: box.seal(t.access_token),
      accessExp: new Date(nowMs() + (Number(t.expires_in) || 300) * 1000).toISOString(),
      idToken: t.id_token ? box.seal(t.id_token) : null,
    });
  }

  /** A Keycloak access token for this session, refreshed with the refresh token when needed. */
  async function keycloakAccess(s) {
    if (s.access_token && Date.parse(s.access_expires_at) - nowMs() > ACCESS_EARLY_MS) {
      const a = box.open(s.access_token);
      if (a) return a;
    }
    const refresh = box.open(s.refresh_token);
    if (!refresh) throw fail(401, "Your sign-in has ended.", "no_refresh");
    let t;
    try {
      t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
    } catch (e) {
      if (e.status === 401) throw fail(401, "Your sign-in has ended.", "refresh_refused");
      throw e;
    }
    // Keycloak rotates refresh tokens; keep the old one only if it didn't send a new one.
    storeTokens(s.id_hash, { ...t, refresh_token: t.refresh_token ?? refresh });
    Object.assign(s, q.get.get(s.id_hash));
    return t.access_token;
  }

  /** One of UMS's own pages, to send someone to and have them sent back to `back` here; null for any other address. */
  function umsPage(raw, back, extra = {}) {
    try {
      const url = new URL(raw);
      if (url.origin !== new URL(cfg.umsOrigin).origin) return null;
      for (const [k, v] of Object.entries({ ...extra, return_to: `${cfg.appOrigin}${back}` })) url.searchParams.set(k, v);
      return url.href;
    } catch {
      return null;
    }
  }

  /**
   * Asks UMS for a context token for `groupId` and stores it. Returns UMS's page with the pupil privacy
   * notice when this pupil has to see it first (design rule 20), coming back to `back`; else null.
   */
  async function issueContext(s, groupId, back = "/") {
    const access = await keycloakAccess(s);
    let reply;
    try {
      reply = await ums("/v1/context", access, { method: "POST", body: JSON.stringify({ group_id: groupId }) });
    } catch (e) {
      if (e.umsStatus === 401 || e.umsStatus === 403) {
        console.error(`[auth] UMS refused /v1/context: ${e.umsStatus} ${e.umsError ?? ""}`);
        throw Object.assign(fail(401, CONTEXT_MESSAGES[e.umsError] ?? "Your school account can't use Materials Shop in that group.", e.umsError ?? "context_refused"), { details: e.umsDetails });
      }
      throw fail(502, "Couldn't reach the school sign-in service. Try again.", "ums_unreachable");
    }
    const claims = await verifyContextToken(reply.context_token, { jwks: h.jwks, issuer: cfg.umsIssuer, audience: cfg.audience, nowMs: nowMs() });
    // Only school accounts come in here: home accounts and classes without a school have ways in of their own (rule 37).
    if (claims.data === "no_school" || claims.caps.some((c) => c.r === "home_pupil")) throw fail(401, CONTEXT_MESSAGES.no_school, "no_school");
    if (claims.grp !== groupId) throw fail(502, "The school sign-in service sent the wrong group.", "wrong_group");
    q.context.run({ idHash: s.id_hash, groupId, personId: claims.sub, token: reply.context_token, exp: new Date(claims.exp * 1000).toISOString(), parent: reply.pupil_notice?.parent_can_see === true ? 1 : 0 });
    Object.assign(s, q.get.get(s.id_hash));
    const news = (Array.isArray(reply.notices) ? reply.notices : []).filter((x) => x?.id != null && typeof x.text === "string").map((x) => ({ id: x.id, text: x.text }));
    if (news.length) messages.set(s.id_hash, news);
    // The address is for this pupil and works for 10 minutes: never stored or logged.
    return reply.pupil_notice?.needs_showing === true ? umsPage(reply.pupil_notice.show_url, back) : null;
  }

  /** Runs `fn` with no other renewal of the same session at the same time (refresh tokens rotate). */
  async function locked(idHash, fn) {
    while (locks.has(idHash)) await locks.get(idHash).catch(() => undefined);
    const p = fn();
    locks.set(idHash, p);
    try {
      return await p;
    } finally {
      locks.delete(idHash);
    }
  }

  /** The person's name from UMS, cached in memory only ("" if UMS won't say). Boards shorten it to "Sam T.". */
  async function nameOf(personId, contextToken) {
    const hit = names.get(personId);
    if (hit && hit.until > nowMs()) return hit.name;
    let name = "";
    for (const path of ["/v1/me/person", `/v1/persons/${encodeURIComponent(personId)}`]) {
      try {
        const p = await ums(path, contextToken);
        if (p && (p.id === undefined || p.id === personId)) {
          name = [p.given_name, p.family_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ").slice(0, 80);
          break;
        }
      } catch {
        /* try the next */
      }
    }
    names.set(personId, { name, until: nowMs() + NAME_TTL_MS });
    if (names.size > 5000) names.clear();
    return name;
  }

  const groupsOf = (s) => {
    try {
      return JSON.parse(s.groups ?? "[]");
    } catch {
      return [];
    }
  };

  /** What the browser is told about its session. */
  async function view(s) {
    const groups = groupsOf(s);
    if (!s.context_token) {
      if (!groups.length) return { state: "no_group" };
      return { state: "pick_group", groups };
    }
    const claims = await verifyContextToken(s.context_token, { jwks: h.jwks, issuer: cfg.umsIssuer, audience: cfg.audience, nowMs: nowMs() });
    const group = groups.find((g) => g.group_id === claims.grp);
    return {
      state: "signed_in",
      token: s.context_token,
      expiresAt: new Date(claims.exp * 1000).toISOString(),
      // The notice about answers and Childline, at every sign-in of a pupil (design rule 35).
      notice: h.flows.notice() && !s.notice_seen && claims.caps.some((c) => c.r === "pupil"),
      /** A parent can see this pupil's progress: said on every page while it is so (design rule 20). */
      parentCanSee: Boolean(s.parent_can_see) && claims.caps.some((c) => c.r === "pupil"),
      /** The school's data agreement, when it limits what they can do here. */
      ...(claims.data === "read_only" || claims.data === "none" ? { data: claims.data } : {}),
      ...(messages.has(s.id_hash) ? { messages: messages.get(s.id_hash) } : {}),
      user: { sub: claims.sub, grp: claims.grp, caps: claims.caps, name: await nameOf(claims.sub, s.context_token), group: group?.name ?? "" },
      groups: groups.length > 1 ? groups : [],
    };
  }

  /** Ends the Keycloak session, so its page asks for the password again. */
  async function endKeycloak(s) {
    const refresh = box.open(s.refresh_token);
    const d = refresh ? await oidc().catch(() => null) : null;
    if (!d?.end_session_endpoint) return;
    const basic = Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString("base64");
    await h
      .fetchImpl(d.end_session_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` },
        body: new URLSearchParams({ refresh_token: refresh }),
        signal: AbortSignal.timeout(8000),
      })
      .catch(() => undefined);
  }

  /** Why this sign-in is over: "idle", "closed" (UMS switched school accounts off), or null. */
  const over = (s) => (nowMs() - Date.parse(s.last_used_at) >= IDLE_MS ? "idle" : h.flows.answering() && !h.flows.school() ? "closed" : null);

  /** The session of a request, if it isn't over; one that is over is ended everywhere. */
  async function liveSession(req, res) {
    const s = sessionOf(req);
    const why = s ? over(s) : null;
    if (!why) return { s, why: null };
    endSession(res, s);
    await endKeycloak(s);
    return { s: null, why };
  }

  function endSession(res, s) {
    if (s) q.drop.run(s.id_hash);
    cookie(res, null);
  }

  /** A sign-in UMS refused, as a `?signin_error=` code the start screen explains. */
  function refusal(e) {
    if (e.umsError === "unknown_client") return "app_not_registered";
    if (KNOWN_REFUSALS.includes(e.umsError)) return e.umsError;
    return e.umsStatus === 403 || e.umsStatus === 401 ? "refused" : "unreachable";
  }

  async function handle(req, res, path) {
    const { send } = h;
    const url = new URL(req.url ?? "/", "http://x");

    if (path === "/api/auth/login" && req.method === "GET") {
      if (!cfg.clientSecret || !cfg.appOrigin) return send(res, 503, { error: "Sign-in isn't set up on this server yet." });
      if (!h.flows.school()) return redirect(res, `/?signin_error=${h.flows.answering() ? "closed" : "unreachable"}`);
      const d = await oidc().catch(() => null);
      if (!d) return redirect(res, "/?signin_error=unreachable");
      const state = b64url(randomBytes(24));
      const verifier = b64url(randomBytes(48));
      const returnTo = safeBack(url.searchParams.get("return"));
      const nonce = b64url(randomBytes(24));
      q.insertLogin.run(sha256(state), box.seal(verifier), returnTo, nowIso(), nonce);
      const auth = new URLSearchParams({
        response_type: "code",
        client_id: cfg.clientId,
        redirect_uri: redirectUri,
        scope: "openid profile",
        state,
        nonce,
        code_challenge: b64url(createHash("sha256").update(verifier).digest()),
        code_challenge_method: "S256",
      });
      // Pupils with a card from their teacher (school code, pupil ID, PIN): Keycloak's pupil card page.
      if (url.searchParams.get("pin") === "1") auth.set("pupil_login", "pin");
      return redirect(res, `${d.authorization_endpoint}?${auth}`);
    }

    if (path === "/api/auth/callback" && req.method === "GET") {
      const state = url.searchParams.get("state") ?? "";
      const login = state ? q.login.get(sha256(state)) : null;
      if (login) q.dropLogin.run(login.state_hash);
      if (url.searchParams.get("error")) return redirect(res, `/?signin_error=${url.searchParams.get("error") === "access_denied" ? "cancelled" : "failed"}`);
      const code = url.searchParams.get("code");
      if (!login || !code || Date.parse(login.created_at) < nowMs() - LOGIN_MINUTES * 60_000) return redirect(res, "/?signin_error=expired");
      if (!h.flows.school()) return redirect(res, `/?signin_error=${h.flows.answering() ? "closed" : "unreachable"}`);
      let t;
      try {
        t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: box.open(login.verifier) ?? "" });
      } catch (e) {
        console.error(`[auth] code exchange failed: ${e.code ?? e.message}`);
        return redirect(res, "/?signin_error=failed");
      }
      try {
        await oidc();
        if (!kcKeys) throw new TokenError("No Keycloak keys.");
        await verifyIdToken(t.id_token, { jwks: kcKeys, issuer: cfg.issuer, clientId: cfg.clientId, nonce: login.nonce, nowMs: nowMs() });
      } catch (e) {
        console.error(`[auth] id_token refused: ${e instanceof TokenError ? e.message : "keys unavailable"}`);
        return redirect(res, "/?signin_error=failed");
      }
      let groups;
      try {
        const g = await ums("/v1/me/groups", t.access_token);
        groups = (Array.isArray(g.groups) ? g.groups : [])
          .filter((x) => typeof x?.group_id === "string")
          .map((x) => ({ group_id: x.group_id, name: String(x.name ?? ""), schools: (Array.isArray(x.schools) ? x.schools : []).map((s) => String(s?.name ?? "")).filter(Boolean) }));
      } catch (e) {
        // UMS's error code ("unknown_client", "signup_required", "account_not_active" …) says which step failed. No personal data.
        console.error(`[auth] UMS refused /v1/me/groups: ${e.umsStatus ?? "no reply"} ${e.umsError ?? e.message}`);
        return redirect(res, `/?signin_error=${refusal(e)}`);
      }
      const raw = b64url(randomBytes(32));
      const idHash = sha256(raw);
      const sid = (() => {
        try {
          return JSON.parse(Buffer.from(String(t.access_token).split(".")[1], "base64url").toString("utf8")).sid ?? null;
        } catch {
          return null;
        }
      })();
      q.insert.run({ idHash, now: nowIso(), sid, refresh: null, access: null, accessExp: null, idToken: null, groups: JSON.stringify(groups) });
      storeTokens(idHash, t);
      cookie(res, raw);
      const s = q.get.get(idHash);
      const back = login.return_to || "/";
      let first = null; // a page of UMS's they have to see before starting
      if (groups.length === 1) {
        try {
          first = await issueContext({ ...s }, groups[0].group_id, back);
        } catch (e) {
          console.error(`[auth] UMS refused /v1/context: ${e.code ?? e.message}`);
          if (e.code === "signup_required") endSession(res, q.get.get(idHash));
          return redirect(res, `/?signin_error=${KNOWN_REFUSALS.includes(e.code) ? e.code : "context"}`);
        }
        console.log("[auth] signed in (one group)");
      } else {
        // No personal data: only how many groups UMS listed.
        console.log(groups.length ? `[auth] signed in, ${groups.length} groups to pick from` : "[auth] signed in, but UMS lists no active group for this account");
      }
      // Terms UMS needs this person to agree to come first; UMS's page sends them back.
      const legal = (await ums("/v1/me", t.access_token).catch(() => null))?.legal;
      const terms = legal?.needs_acceptance === true ? umsPage(legal.accept_url, back, { app: cfg.audience }) : null;
      return redirect(res, terms ?? first ?? back);
    }

    if (path === "/api/auth/session" && req.method === "GET") {
      const { s, why } = await liveSession(req, res);
      if (!s) return send(res, 200, why ? { state: "signed_out", ended: true, why } : { state: "signed_out" });
      try {
        return send(
          res,
          200,
          await locked(s.id_hash, async () => {
            const cur = q.get.get(s.id_hash);
            if (!cur) return { state: "signed_out" };
            const row = { ...cur };
            // ?renew=1: a new context token now, e.g. after making a class, so it shows in caps.
            const renew = url.searchParams.get("renew") === "1" && sameOrigin(req);
            if (row.context_token && (renew || Date.parse(row.context_expires_at) - nowMs() < RENEW_EARLY_MS)) await issueContext(row, row.group_id);
            // Not use: the page asks for this by itself. Use is told to /api/auth/used.
            return view(row);
          }),
        );
      } catch (e) {
        if (e.status === 401 || e instanceof TokenError) {
          // Why (no personal data): e.g. refresh_refused = Keycloak's session ended (idle or max time).
          console.log(`[auth] a sign-in ended: ${e instanceof TokenError ? `context token not accepted (${e.message})` : (e.code ?? e.message)}`);
          endSession(res, s);
          return send(res, 200, { state: "signed_out", ended: true });
        }
        throw e;
      }
    }

    if (path === "/api/auth/left" && req.method === "GET") {
      const { s, why } = await liveSession(req, res);
      return send(res, 200, s ? { left_s: Math.ceil((Date.parse(s.last_used_at) + IDLE_MS - nowMs()) / 1000) } : { left_s: 0, ended: why ?? "gone" });
    }

    if ((path === "/api/auth/used" || path === "/api/auth/notice" || path === "/api/auth/messages") && req.method === "POST") {
      if (!sameOrigin(req)) return send(res, 403, { error: "Not from this site." });
      const { s } = await liveSession(req, res);
      if (!s) return send(res, 401, { error: "Your sign-in has ended. Sign in again." });
      if (path.endsWith("/notice")) q.noticed.run(s.id_hash);
      else if (path.endsWith("/messages")) {
        const ids = (messages.get(s.id_hash) ?? []).map((x) => x.id);
        messages.delete(s.id_hash);
        // If this doesn't reach UMS, it gives them again with the next token.
        if (ids.length) await locked(s.id_hash, async () => ums("/v1/me/notices/seen", await keycloakAccess({ ...q.get.get(s.id_hash) }), { method: "POST", body: JSON.stringify({ ids }) })).catch((e) => console.error(`[auth] notices/seen failed: ${e.umsStatus ?? e.code ?? "no reply"}`));
      }
      else {
        const idle = (await h.readBody(req))?.idle_s;
        if (!Number.isFinite(idle) || idle < 0) return send(res, 400, { error: "Expected {idle_s}." });
        const at = new Date(nowMs() - idle * 1000).toISOString();
        if (at > s.last_used_at) q.used.run(at, s.id_hash);
      }
      return send(res, 200, { ok: true });
    }

    if (path === "/api/auth/group" && req.method === "POST") {
      if (!sameOrigin(req)) return send(res, 403, { error: "Not from this site." });
      const { s } = await liveSession(req, res);
      if (!s) return send(res, 401, { error: "Sign in first." });
      const body = await h.readBody(req);
      const groupId = typeof body?.group_id === "string" ? body.group_id : "";
      if (!groupsOf(s).some((g) => g.group_id === groupId)) return send(res, 400, { error: "Pick one of your groups." });
      try {
        return send(
          res,
          200,
          await locked(s.id_hash, async () => {
            const row = { ...q.get.get(s.id_hash) };
            const first = await issueContext(row, groupId);
            return { ...(await view(row)), ...(first ? { go: first } : {}) };
          }),
        );
      } catch (e) {
        if (e.code === "refresh_refused" || e.code === "no_refresh") {
          endSession(res, s);
          return send(res, 401, { error: "Your sign-in has ended. Sign in again." });
        }
        throw e;
      }
    }

    // The person's own record in UMS, for the profile page: their account (email, username …), their
    // person in this group, every group with its schools and roles, and their classes. Asked of UMS
    // (in KSA) from here and passed to the browser; nothing is stored or logged.
    if (path === "/api/auth/profile" && req.method === "GET") {
      const { s } = await liveSession(req, res);
      if (!s) return send(res, 401, { error: "Sign in to see your data." });
      let row;
      let access;
      try {
        ({ row, access } = await locked(s.id_hash, async () => {
          const cur = q.get.get(s.id_hash);
          if (!cur) throw fail(401, "Your sign-in has ended.", "gone");
          const r = { ...cur };
          if (r.context_token && Date.parse(r.context_expires_at) - nowMs() < RENEW_EARLY_MS) await issueContext(r, r.group_id);
          return { row: r, access: await keycloakAccess(r) };
        }));
      } catch (e) {
        if (e.status === 401) {
          endSession(res, s);
          return send(res, 401, { error: "Your sign-in has ended. Sign in again." });
        }
        throw e;
      }
      const ctx = row.context_token;
      const tryUms = (p, token) => (token ? ums(p, token).catch(() => null) : Promise.resolve(null));
      const [me, groupsReply, person, classesReply] = await Promise.all([
        tryUms("/v1/me", access),
        tryUms("/v1/me/groups", access),
        tryUms("/v1/me/person", ctx),
        tryUms("/v1/me/classes", ctx),
      ]);
      const str = (x) => (x === undefined || x === null ? null : String(x));
      const groups = Array.isArray(groupsReply?.groups)
        ? groupsReply.groups.map((g) => ({
            name: str(g.name) ?? "",
            kind: str(g.kind),
            current: g.group_id === row.group_id,
            schools: (Array.isArray(g.schools) ? g.schools : []).map((x) => str(x?.name)).filter(Boolean),
            roles: [...new Set((Array.isArray(g.caps) ? g.caps : []).map((c) => str(c?.r)).filter(Boolean))],
          }))
        : groupsOf(row).map((g) => ({ name: g.name, kind: null, current: g.group_id === row.group_id, schools: g.schools ?? [], roles: [] }));
      return send(res, 200, {
        account: me
          ? { email: str(me.email), username: str(me.username), displayName: str(me.display_name), locale: str(me.locale), status: str(me.status) }
          : null,
        person: person ? { id: str(person.id), givenName: str(person.given_name), familyName: str(person.family_name), group: str(person.group_name) } : null,
        groups,
        classes: Array.isArray(classesReply?.classes)
          ? classesReply.classes.map((c) => ({
              name: str(c.name),
              code: str(c.code),
              subject: str(c.subject),
              yearGroup: str(c.year_group),
              academicYear: str(c.academic_year),
              role: str(c.role),
              school: str(c.school_name),
            }))
          : null,
      });
    }

    if (path === "/api/auth/logout" && req.method === "POST") {
      if (!sameOrigin(req)) return send(res, 403, { error: "Not from this site." });
      const s = sessionOf(req);
      const d = await oidc().catch(() => null);
      let redirectTo = "/";
      if (s && d?.end_session_endpoint) {
        const idToken = box.open(s.id_token);
        // 1. End the Keycloak session from here, so it ends even if the browser never gets there.
        await endKeycloak(s);
        // 3. Then send the browser there too, so Keycloak's own cookie goes (shared school devices).
        const p = new URLSearchParams({ client_id: cfg.clientId, post_logout_redirect_uri: `${cfg.appOrigin}/` });
        if (idToken) p.set("id_token_hint", idToken);
        redirectTo = `${d.end_session_endpoint}?${p}`;
      }
      // 2. End this app's session.
      endSession(res, s);
      return send(res, 200, { redirect: redirectTo });
    }

    return null;
  }

  /** Asks UMS something as this app itself (its own client-credentials token), not for a person. */
  async function appCall(path) {
    const t = await tokenRequest({ grant_type: "client_credentials" });
    return ums(path, t.access_token);
  }

  async function purge() {
    for (const [k, v] of names) if (v.until <= nowMs()) names.delete(k);
    for (const k of messages.keys()) if (!q.get.get(k)) messages.delete(k);
    q.oldLogins.run(new Date(nowMs() - LOGIN_MINUTES * 60_000).toISOString());
    for (const s of q.idle.all(new Date(nowMs() - IDLE_MS).toISOString())) {
      q.drop.run(s.id_hash);
      await endKeycloak(s);
    }
  }

  /** Someone UMS deleted: their name leaves the memory too. */
  const forget = (personId) => names.delete(personId);

  return { handle, purge, appCall, forget, nameOf, redirectUri, postLogoutRedirectUri: `${cfg.appOrigin}/` };
}
