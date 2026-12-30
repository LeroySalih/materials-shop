// UMS, the school identity service (https://ums.mr-salih.org; design: LeroySalih/dino-ums,
// docs/design/02-auth-and-tokens.md and 03-api.md). Used when AUTH_PROVIDER=ums.
//
// After a Keycloak sign-in, UMS gives a 15-minute **context token**: an RS256 JWT for one person in
// one group. This file checks those tokens (against UMS's JWKS, with no library) and answers
// "which one capacity lets this person do that?". Capacities are never merged: each check looks
// at one capacity at a time and reports the first that allows it.
//
// Claims: sub = person_id (all data is keyed on it), grp = group_id, caps = capacities, sid =
// Keycloak session. The token has no names or emails.
import { createPublicKey, verify as verifySignature } from "node:crypto";

/** Seconds of clock difference allowed on exp and nbf. */
export const CLOCK_LEEWAY_S = 30;
/** A JWKS is fetched again after this long, or sooner when a token names a key it doesn't have. */
const JWKS_TTL_MS = 10 * 60_000;
/** But never more often than this, so junk tokens can't make us hammer UMS. */
const JWKS_MIN_REFETCH_MS = 30_000;

const b64urlJson = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

export class TokenError extends Error {}

/**
 * UMS's signing keys, fetched from `url` and cached. `get(kid)` resolves to a KeyObject or null.
 * `fetchImpl` and `now` are for tests.
 */
export function createJwks(url, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  let keys = new Map();
  let fetchedAt = 0;
  let inflight = null;

  async function load() {
    const res = await fetchImpl(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`JWKS ${res.status}`);
    const body = await res.json();
    const next = new Map();
    for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
      if (jwk?.kty !== "RSA" || (jwk.use && jwk.use !== "sig") || (jwk.alg && jwk.alg !== "RS256")) continue;
      try {
        next.set(jwk.kid ?? "", createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: "jwk" }));
      } catch {
        /* skip a key we can't read */
      }
    }
    keys = next;
    fetchedAt = now();
  }

  async function refresh() {
    if (!inflight) inflight = load().finally(() => (inflight = null));
    return inflight;
  }

  return {
    async get(kid = "") {
      const age = now() - fetchedAt;
      if (!fetchedAt || age > JWKS_TTL_MS) await refresh();
      else if (!keys.has(kid) && age > JWKS_MIN_REFETCH_MS) await refresh(); // UMS rotated its key
      return keys.get(kid) ?? (keys.size === 1 && !kid ? [...keys.values()][0] : null);
    },
  };
}

/**
 * Checks a UMS context token and returns its claims. Throws TokenError when it is not acceptable:
 * bad shape, not RS256, unknown key, bad signature, wrong iss or aud, expired, or not yet valid.
 * `jwks` is from createJwks (or anything with `get(kid)`); `nowMs` is for tests. `typ`: a token of another
 * kind that UMS signs the same way (its request for an export, ums-export.mjs), which must say so.
 */
export async function verifyContextToken(token, { jwks, issuer, audience, nowMs = Date.now(), typ = null }) {
  if (typeof token !== "string") throw new TokenError("No token.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new TokenError("Not a JWT.");
  let header, claims;
  try {
    header = b64urlJson(parts[0]);
    claims = b64urlJson(parts[1]);
  } catch {
    throw new TokenError("Not a JWT.");
  }
  if (header?.alg !== "RS256") throw new TokenError("Not RS256.");
  if (typ ? header.typ !== typ : header.typ !== undefined && String(header.typ).toLowerCase() !== "at+jwt") throw new TokenError("Not a context token.");
  const key = await jwks.get(header.kid ?? "");
  if (!key) throw new TokenError("Unknown signing key.");
  const ok = verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"));
  if (!ok) throw new TokenError("Bad signature.");
  if (!claims || typeof claims !== "object") throw new TokenError("No claims.");
  if (claims.iss !== issuer) throw new TokenError("Wrong issuer.");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(audience)) throw new TokenError("Wrong audience.");
  const now = nowMs / 1000;
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_LEEWAY_S <= now) throw new TokenError("Expired.");
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf - CLOCK_LEEWAY_S > now)) throw new TokenError("Not valid yet.");
  if (typeof claims.sub !== "string" || !claims.sub) throw new TokenError("No subject.");
  if (typeof claims.grp !== "string" || !claims.grp) throw new TokenError("No group.");
  return { ...claims, caps: normaliseCaps(claims.caps) };
}

/**
 * Checks Keycloak's id_token from the code exchange: RS256 with Keycloak's keys, `iss` the realm,
 * `aud` this client, the `nonce` this sign-in sent, not expired. Returns its claims; throws
 * TokenError otherwise.
 */
export async function verifyIdToken(token, { jwks, issuer, clientId, nonce, nowMs = Date.now() }) {
  if (typeof token !== "string") throw new TokenError("No id_token.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new TokenError("Not a JWT.");
  let header, claims;
  try {
    header = b64urlJson(parts[0]);
    claims = b64urlJson(parts[1]);
  } catch {
    throw new TokenError("Not a JWT.");
  }
  if (header?.alg !== "RS256") throw new TokenError("Not RS256.");
  const key = await jwks.get(header.kid ?? "");
  if (!key) throw new TokenError("Unknown signing key.");
  if (!verifySignature("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], "base64url"))) throw new TokenError("Bad signature.");
  if (claims?.iss !== issuer) throw new TokenError("Wrong issuer.");
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) throw new TokenError("Wrong audience.");
  if (aud.length > 1 && claims.azp !== clientId) throw new TokenError("Wrong azp.");
  if (!nonce || claims.nonce !== nonce) throw new TokenError("Wrong nonce.");
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_LEEWAY_S <= nowMs / 1000) throw new TokenError("Expired.");
  return claims;
}

/** Keeps the capacities we understand, in the token's order. */
export function normaliseCaps(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const c of raw) {
    if (!c || typeof c !== "object" || typeof c.r !== "string") continue;
    const cap = { r: c.r };
    if (typeof c.school === "string") cap.school = c.school;
    if (c.classes === "*" || Array.isArray(c.classes)) cap.classes = c.classes === "*" ? "*" : c.classes.filter((x) => typeof x === "string");
    if (Array.isArray(c.pupils)) cap.pupils = c.pupils.filter((x) => typeof x === "string");
    out.push(cap);
  }
  return out;
}

/**
 * Which capacities may do what in Material-Shop. Each action lists the roles that allow it, in the
 * order they are tried. Teacher first, as UMS does.
 */
export const RULES = {
  /** The teacher area: classes, class games, live games, a teacher account and licence. */
  teach: ["teacher"],
  /** Read and tick off answers pupils flagged. */
  review_flags: ["teacher", "school_admin"],
};

/**
 * The one capacity that allows `action`, or null. Tries the caller's capacities one at a time, in
 * order, and returns the first that the rule allows. Never combines two capacities.
 */
export function capacityFor(caps, action) {
  const roles = RULES[action];
  if (!roles) throw new Error(`Unknown action ${action}`);
  for (const role of roles) {
    const hit = (caps ?? []).find((c) => c.r === role);
    if (hit) return hit;
  }
  return null;
}

/**
 * The one capacity that lets the caller act for a UMS class `{id, school}`, or null: a teacher
 * capacity listing that class (or "*" in the class's school), else a school_admin of its school.
 * A teacher capacity in another school, or a guardian capacity, never counts.
 */
export function capacityForClass(caps, cls, { teacherOnly = false } = {}) {
  for (const c of caps ?? []) {
    if (c.r !== "teacher") continue;
    if (c.classes === "*" ? c.school === cls.school : Array.isArray(c.classes) && c.classes.includes(cls.id)) return c;
  }
  if (teacherOnly) return null;
  return (caps ?? []).find((c) => c.r === "school_admin" && c.school === cls.school) ?? null;
}

/** The one guardian capacity that covers this pupil, or null. */
export function guardianOf(caps, pupilId) {
  return (caps ?? []).find((c) => c.r === "guardian" && Array.isArray(c.pupils) && c.pupils.includes(pupilId)) ?? null;
}

/** A short label for a capacity, for logs and the UI: "teacher", "school_admin" … never names. */
export const capLabel = (cap) => (cap ? cap.r : "none");

/**
 * Where Keycloak sends people back, before "/callback". The UK's sign-in is set up by one script for
 * every app, which registers https://<app>/auth/callback; nginx passes /auth/ on to /api/auth/. The
 * Saudi site keeps the address registered for it by hand.
 */
function signInPath(raw) {
  const p = String(raw ?? "").trim() || "/api/auth";
  if (p !== "/api/auth" && p !== "/auth") throw new Error('SIGN_IN_PATH must be "/api/auth" or "/auth".');
  return p;
}

/**
 * Settings for UMS from the environment. Everything has a default for the school's own servers,
 * except the client secret.
 */
export function umsConfigFromEnv(env = process.env) {
  const trim = (s) => String(s ?? "").trim().replace(/\/+$/, "");
  const umsOrigin = trim(env.UMS_ORIGIN) || "https://ums.mr-salih.org";
  return {
    issuer: trim(env.OIDC_ISSUER) || "https://auth.mr-salih.org/realms/mrsalih",
    clientId: String(env.OIDC_CLIENT_ID ?? "").trim() || "material-shop",
    clientSecret: String(env.KEYCLOAK_CLIENT_SECRET || env.MATERIAL_SHOP_OIDC_SECRET || ""),
    umsOrigin,
    umsIssuer: trim(env.UMS_ISSUER) || umsOrigin,
    audience: String(env.UMS_AUDIENCE ?? "").trim() || "material-shop",
    appOrigin: trim(env.APP_ORIGIN),
    signInPath: signInPath(env.SIGN_IN_PATH),
    adminPersonIds: String(env.ADMIN_PERSON_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    /** Seconds a UMS answer is remembered in memory per context token (ums-api.mjs); 0 turns it off. */
    memoSeconds: Number.isFinite(Number(env.UMS_READ_MEMO_SECONDS)) && String(env.UMS_READ_MEMO_SECONDS ?? "").trim() !== "" ? Math.max(0, Number(env.UMS_READ_MEMO_SECONDS)) : 20,
  };
}
