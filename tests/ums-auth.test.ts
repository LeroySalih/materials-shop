// Sign-in with UMS (AUTH_PROVIDER=ums): context-token checks, capacity checks, and the whole
// Keycloak + UMS flow against fakes of both. docs/UMS-LOGIN.md.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../server/api.mjs";
import { openDb } from "../server/db.mjs";
import { parsePeopleCsv, planMapping } from "../server/map-ums-users.mjs";
import { readCookie, sealer } from "../server/oidc.mjs";
import { capacityFor, capacityForClass, createJwks, guardianOf, normaliseCaps, TokenError, verifyContextToken, type UmsCap, type UmsConfig } from "../server/ums.mjs";

const UMS = "https://ums.test";
const ISSUER = "https://auth.test/realms/mrsalih";
const AUD = "material-shop";

function keypair(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" } };
}
const KEY = keypair("k1");
const OTHER = keypair("k2");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims: Record<string, unknown>, { key = KEY.privateKey, kid = "k1", alg = "RS256", typ = "at+jwt" }: { key?: KeyObject; kid?: string; alg?: string; typ?: string } = {}) {
  const head = b64({ alg, typ, kid });
  const body = b64(claims);
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), key).toString("base64url");
  return `${head}.${body}.${sig}`;
}

const NOW = Date.parse("2026-12-03T09:00:00Z");
const s = (ms: number) => Math.floor(ms / 1000);
const claims = (over: Record<string, unknown> = {}) => ({
  iss: UMS,
  aud: AUD,
  sub: "person-1",
  grp: "group-1",
  caps: [{ r: "teacher", school: "school-1", classes: ["c1"] }],
  iat: s(NOW),
  nbf: s(NOW),
  exp: s(NOW) + 900,
  jti: "j1",
  ...over,
});

function jwksFetch(keys: () => unknown[], counter = { n: 0 }) {
  return (async () => {
    counter.n++;
    return Response.json({ keys: keys() });
  }) as unknown as typeof fetch;
}

describe("verifyContextToken", () => {
  const jwks = createJwks(`${UMS}/.well-known/jwks.json`, { fetchImpl: jwksFetch(() => [KEY.jwk]), now: () => NOW });
  const verify = (t: string, nowMs = NOW) => verifyContextToken(t, { jwks, issuer: UMS, audience: AUD, nowMs });

  it("accepts a good token and returns its claims", async () => {
    const c = await verify(jwt(claims()));
    expect(c.sub).toBe("person-1");
    expect(c.grp).toBe("group-1");
    expect(c.caps).toEqual([{ r: "teacher", school: "school-1", classes: ["c1"] }]);
  });

  it("accepts an audience list that includes material-shop", async () => {
    await expect(verify(jwt(claims({ aud: ["dino", AUD] })))).resolves.toBeTruthy();
  });

  it.each([
    ["a token signed by another key", () => jwt(claims(), { key: OTHER.privateKey })],
    ["a wrong issuer", () => jwt(claims({ iss: "https://evil.test" }))],
    ["another app's audience", () => jwt(claims({ aud: "dino" }))],
    ["an expired token", () => jwt(claims({ exp: s(NOW) - 31 }))],
    ["a token not valid yet", () => jwt(claims({ nbf: s(NOW) + 31 }))],
    ["no exp", () => jwt(claims({ exp: undefined }))],
    ["no sub", () => jwt(claims({ sub: "" }))],
    ["no group", () => jwt(claims({ grp: undefined }))],
    ["HS256", () => jwt(claims(), { alg: "HS256" })],
    ["alg none", () => `${b64({ alg: "none", kid: "k1" })}.${b64(claims())}.`],
    ["a Keycloak ID token (typ JWT/ID)", () => jwt(claims(), { typ: "ID" })],
    ["an unknown key id", () => jwt(claims(), { kid: "nope" })],
    ["a tampered payload", () => jwt(claims()).replace(/\.[^.]+\./, `.${b64(claims({ sub: "someone-else" }))}.`)],
    ["junk", () => "not.a.jwt"],
  ])("refuses %s", async (_name, make) => {
    await expect(verify(make())).rejects.toBeInstanceOf(TokenError);
  });

  it("allows 30 seconds of clock difference", async () => {
    await expect(verify(jwt(claims({ exp: s(NOW) - 10 })))).resolves.toBeTruthy();
    await expect(verify(jwt(claims({ nbf: s(NOW) + 10 })))).resolves.toBeTruthy();
  });

  it("fetches the keys again when UMS starts signing with a new key", async () => {
    let clock = NOW;
    let keys = [KEY.jwk];
    const counter = { n: 0 };
    const rotating = createJwks("x", { fetchImpl: jwksFetch(() => keys, counter), now: () => clock });
    const v = (t: string) => verifyContextToken(t, { jwks: rotating, issuer: UMS, audience: AUD, nowMs: NOW });
    await v(jwt(claims()));
    expect(counter.n).toBe(1);
    keys = [KEY.jwk, OTHER.jwk];
    await expect(v(jwt(claims(), { key: OTHER.privateKey, kid: "k2" }))).rejects.toBeInstanceOf(TokenError); // too soon to refetch
    clock += 31_000;
    await expect(v(jwt(claims(), { key: OTHER.privateKey, kid: "k2" }))).resolves.toBeTruthy();
    expect(counter.n).toBe(2);
  });
});

describe("capacity checks (one capacity at a time)", () => {
  const teacherA: UmsCap = { r: "teacher", school: "A", classes: ["7A"] };
  const adminB: UmsCap = { r: "school_admin", school: "B" };
  const guardian: UmsCap = { r: "guardian", pupils: ["sara"] };
  const groupAdmin: UmsCap = { r: "group_admin" };

  it("finds the teacher capacity for the teacher area", () => {
    expect(capacityFor([guardian, teacherA], "teach")).toBe(teacherA);
  });

  it("a guardian, school admin or group admin is not a teacher", () => {
    expect(capacityFor([guardian, adminB, groupAdmin], "teach")).toBeNull();
    expect(capacityFor([], "teach")).toBeNull();
  });

  it("flags: tries teacher first, then school_admin, and reports the one it used", () => {
    expect(capacityFor([adminB, teacherA], "review_flags")).toBe(teacherA);
    expect(capacityFor([adminB, guardian], "review_flags")).toBe(adminB);
    expect(capacityFor([guardian], "review_flags")).toBeNull();
  });

  it("a class: its teacher, or a school admin of its school, never one in another school", () => {
    expect(capacityForClass([teacherA], { id: "7A", school: "A" })).toBe(teacherA);
    expect(capacityForClass([teacherA], { id: "9C", school: "A" })).toBeNull();
    expect(capacityForClass([adminB], { id: "9C", school: "A" })).toBeNull();
    expect(capacityForClass([teacherA, adminB], { id: "8B", school: "B" })).toBe(adminB);
    expect(capacityForClass([teacherA, adminB], { id: "8B", school: "B" }, { teacherOnly: true })).toBeNull();
  });

  it('a teacher with "classes": "*" covers classes in their own school only', () => {
    const many: UmsCap = { r: "teacher", school: "A", classes: "*" };
    expect(capacityForClass([many], { id: "anything", school: "A" })).toBe(many);
    expect(capacityForClass([many], { id: "anything", school: "B" })).toBeNull();
  });

  it("never merges: a guardian of Sara who teaches 7A can't act for 9C as a teacher", () => {
    const caps = [teacherA, guardian];
    expect(capacityForClass(caps, { id: "9C", school: "A" })).toBeNull();
    expect(guardianOf(caps, "sara")).toBe(guardian);
    expect(guardianOf(caps, "omar")).toBeNull();
  });

  it("keeps only well-formed capacities from a token", () => {
    expect(normaliseCaps([{ r: "teacher", school: "A", classes: ["x", 5] }, "junk", { school: "A" }, { r: "guardian", pupils: ["p"] }])).toEqual([
      { r: "teacher", school: "A", classes: ["x"] },
      { r: "guardian", pupils: ["p"] },
    ]);
    expect(normaliseCaps(undefined)).toEqual([]);
  });
});

describe("session helpers", () => {
  it("seals and opens refresh tokens, and a changed secret opens nothing", () => {
    const a = sealer("secret-1");
    const sealed = a.seal("refresh-token-value")!;
    expect(sealed).not.toContain("refresh-token-value");
    expect(a.open(sealed)).toBe("refresh-token-value");
    expect(sealer("secret-2").open(sealed)).toBeNull();
    expect(a.open(`${sealed.slice(0, -2)}xx`)).toBeNull();
  });

  it("reads a cookie", () => {
    expect(readCookie("a=1; ms_session=abc%3D; b=2", "ms_session")).toBe("abc=");
    expect(readCookie(undefined, "ms_session")).toBeNull();
  });
});

// --- the whole flow, against fake Keycloak and UMS ---------------------------------------------

const CFG: UmsConfig = {
  issuer: ISSUER,
  clientId: "material-shop",
  clientSecret: "kc-secret",
  umsOrigin: UMS,
  umsIssuer: UMS,
  audience: AUD,
  appOrigin: "https://shop.test",
  adminPersonIds: ["leroy"],
};
const KC = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/protocol/openid-connect/auth`,
  token_endpoint: `${ISSUER}/protocol/openid-connect/token`,
  end_session_endpoint: `${ISSUER}/protocol/openid-connect/logout`,
  jwks_uri: `${ISSUER}/protocol/openid-connect/certs`,
};

interface Account {
  groups: { group_id: string; name: string; person: string; caps: UmsCap[] }[];
  given: string;
  family: string;
}
const ACCOUNTS: Record<string, Account> = {
  noor: {
    given: "Noor",
    family: "Haddad",
    groups: [
      { group_id: "g-school", name: "Westfield", person: "noor-w", caps: [{ r: "teacher", school: "s1", classes: ["7A"] }, { r: "guardian", pupils: ["sara"] }] },
      { group_id: "g-home", name: "Noor's classes", person: "noor-h", caps: [{ r: "teacher", school: "s2", classes: [] }] },
    ],
  },
  sam: { given: "Sam", family: "Taylor", groups: [{ group_id: "g-school", name: "Westfield", person: "sam-w", caps: [{ r: "pupil", school: "s1", classes: ["7A"] }] }] },
  leroy: { given: "Leroy", family: "Salih", groups: [{ group_id: "g-school", name: "Westfield", person: "leroy", caps: [{ r: "teacher", school: "s1", classes: [] }] }] },
};

let clock: number;
let db: DatabaseSync;
let base: string;
let server: Server;
let log: { url: string; method: string; body: string; auth: string | null }[];
let pendingCodes: Map<string, { account: string; challenge: string; redirect: string }>;
let refreshTokens: Map<string, string>; // refresh token -> account
let accessTokens: Map<string, { account: string; exp: number }>;
let endedSessions: Set<string>;
let n: number;
let refuseGroups: string | null;

function kcTokens(account: string) {
  n++;
  const access = `kc-access-${n}`;
  const refresh = `kc-refresh-${n}`;
  accessTokens.set(access, { account, exp: clock + 300_000 });
  refreshTokens.set(refresh, account);
  return { access_token: access, refresh_token: refresh, id_token: `kc-id-${n}`, expires_in: 300, refresh_expires_in: 1800, token_type: "Bearer" };
}

const fake = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const headers = new Headers(init.headers);
  const body = typeof init.body === "string" ? init.body : init.body instanceof URLSearchParams ? init.body.toString() : "";
  log.push({ url: url.origin + url.pathname, method: init.method ?? "GET", body, auth: headers.get("authorization") });
  const bearer = headers.get("authorization")?.replace(/^Bearer /, "") ?? "";

  if (url.href === `${ISSUER}/.well-known/openid-configuration`) return Response.json(KC);
  if (url.href === KC.token_endpoint) {
    const expected = `Basic ${Buffer.from("material-shop:kc-secret").toString("base64")}`;
    if (headers.get("authorization") !== expected) return Response.json({ error: "unauthorized_client" }, { status: 401 });
    const f = new URLSearchParams(body);
    if (f.get("grant_type") === "authorization_code") {
      const p = pendingCodes.get(f.get("code") ?? "");
      pendingCodes.delete(f.get("code") ?? "");
      const challenge = createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url");
      if (!p || p.challenge !== challenge || p.redirect !== f.get("redirect_uri")) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json(kcTokens(p.account));
    }
    if (f.get("grant_type") === "refresh_token") {
      const account = refreshTokens.get(f.get("refresh_token") ?? "");
      refreshTokens.delete(f.get("refresh_token") ?? ""); // rotation: each refresh token works once
      if (!account || endedSessions.has(account)) return Response.json({ error: "invalid_grant" }, { status: 400 });
      return Response.json(kcTokens(account));
    }
    return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
  }
  if (url.href === KC.end_session_endpoint && init.method === "POST") {
    const account = refreshTokens.get(new URLSearchParams(body).get("refresh_token") ?? "");
    if (account) endedSessions.add(account);
    return new Response(null, { status: 204 });
  }
  if (url.href === `${UMS}/.well-known/jwks.json`) return Response.json({ keys: [KEY.jwk] });
  const kc = accessTokens.get(bearer);
  const kcAccount = kc && kc.exp > clock && !endedSessions.has(kc.account) ? ACCOUNTS[kc.account] : null;
  if (url.href === `${UMS}/v1/me/groups`) {
    if (refuseGroups) return Response.json({ error: refuseGroups, message: "refused" }, { status: 403 });
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    return Response.json({ groups: kcAccount.groups.map((g) => ({ group_id: g.group_id, name: g.name, kind: "school", person_id: g.person, schools: [{ name: g.name }], caps: g.caps })) });
  }
  if (url.href === `${UMS}/v1/context` && init.method === "POST") {
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    const g = kcAccount.groups.find((x) => x.group_id === JSON.parse(body).group_id);
    if (!g) return Response.json({ error: "not_in_group" }, { status: 403 });
    const token = jwt({ iss: UMS, aud: AUD, sub: g.person, grp: g.group_id, caps: g.caps, acct: "acct", sid: "sid", iat: s(clock), nbf: s(clock), exp: s(clock) + 900, jti: `j${n++}` });
    return Response.json({ context_token: token, token_type: "Bearer", expires_in: 900 });
  }
  if (url.href === `${UMS}/v1/me/person`) {
    const sub = JSON.parse(Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString() || "{}").sub;
    const acc = Object.values(ACCOUNTS).find((a) => a.groups.some((g) => g.person === sub));
    return acc ? Response.json({ id: sub, given_name: acc.given, family_name: acc.family }) : Response.json({}, { status: 404 });
  }
  return new Response("not found", { status: 404 });
}) as unknown as typeof fetch;

beforeEach(async () => {
  clock = NOW;
  log = [];
  n = 0;
  refuseGroups = null;
  pendingCodes = new Map();
  refreshTokens = new Map();
  accessTokens = new Map();
  endedSessions = new Set();
  db = openDb(":memory:");
  server = createApiServer({ db, fetchImpl: fake, now: () => new Date(clock), appOrigin: CFG.appOrigin, authProvider: "ums", ums: CFG });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.close();
  db.close();
});

/** Signs `account` in through /api/auth/login and Keycloak; returns the session cookie. */
async function signIn(account: string): Promise<string> {
  const start = await fetch(`${base}/api/auth/login`, { redirect: "manual" });
  expect(start.status).toBe(302);
  const to = new URL(start.headers.get("location")!);
  expect(to.origin + to.pathname).toBe(KC.authorization_endpoint);
  expect(to.searchParams.get("client_id")).toBe("material-shop");
  expect(to.searchParams.get("scope")).toBe("openid");
  expect(to.searchParams.get("redirect_uri")).toBe("https://shop.test/api/auth/callback");
  expect(to.searchParams.get("code_challenge_method")).toBe("S256");
  const code = `code-${account}`;
  pendingCodes.set(code, { account, challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")! });
  const back = await fetch(`${base}/api/auth/callback?code=${code}&state=${to.searchParams.get("state")}`, { redirect: "manual" });
  expect(back.status).toBe(302);
  expect(back.headers.get("location")).toBe("/");
  const cookie = back.headers.get("set-cookie")!;
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/Secure/);
  expect(cookie).toMatch(/SameSite=Lax/);
  return cookie.split(";")[0]!;
}

const session = async (cookie: string) => (await fetch(`${base}/api/auth/session`, { headers: { cookie } })).json();
const pick = async (cookie: string, group_id: string) =>
  fetch(`${base}/api/auth/group`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ group_id }) });
const api = (path: string, token: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers } });

describe("UMS sign-in flow", () => {
  it("one group: signed in straight away, with a context token keyed on the person id", async () => {
    const cookie = await signIn("sam");
    const s1 = await session(cookie);
    expect(s1.state).toBe("signed_in");
    expect(s1.user).toMatchObject({ sub: "sam-w", grp: "g-school", name: "Sam Taylor", group: "Westfield" });
    expect(s1.token).toMatch(/^ey/);
    // The refresh token never reaches the browser, and is stored encrypted.
    expect(JSON.stringify(s1)).not.toMatch(/kc-refresh|kc-access|kc-id/);
    const row = db.prepare("SELECT refresh_token FROM ums_sessions").get() as { refresh_token: string };
    expect(row.refresh_token).toMatch(/^v1\./);
    expect(row.refresh_token).not.toContain("kc-refresh");
  });

  it("several groups: a picker, then the chosen group's capacities", async () => {
    const cookie = await signIn("noor");
    const s1 = await session(cookie);
    expect(s1.state).toBe("pick_group");
    expect(s1.groups.map((g: { group_id: string }) => g.group_id)).toEqual(["g-school", "g-home"]);
    expect((await pick(cookie, "not-mine")).status).toBe(400);
    const chosen = await (await pick(cookie, "g-home")).json();
    expect(chosen.state).toBe("signed_in");
    expect(chosen.user).toMatchObject({ sub: "noor-h", grp: "g-home" });
    // Switching group: a new context token, a different person id, no new Keycloak sign-in.
    const school = await (await pick(cookie, "g-school")).json();
    expect(school.user.sub).toBe("noor-w");
    expect(school.user.caps.map((c: UmsCap) => c.r)).toEqual(["teacher", "guardian"]);
  });

  it("a teacher capacity gets the teacher area, keyed on sub; a pupil doesn't", async () => {
    const t = (await session(await signIn("leroy"))).token;
    const me = await (await api("/api/teacher/me", t)).json();
    expect(me).toMatchObject({ via: "ums", name: "Leroy Salih", admin: true, email: null });
    expect((db.prepare("SELECT dino_sub FROM teachers").get() as { dino_sub: string }).dino_sub).toBe("leroy");
    expect((await api("/api/flags", t)).status).toBe(200);

    const p = (await session(await signIn("sam"))).token;
    expect((await api("/api/teacher/me", p)).status).toBe(401);
    expect((await api("/api/flags", p)).status).toBe(401);
  });

  it("an existing DINO teacher row is found by sub (DINO ids became person ids)", async () => {
    db.prepare("INSERT INTO teachers (id, dino_sub, name, created_at, trial_ends_at) VALUES ('t-old', 'leroy', 'Old', '2026-01-01', '2026-02-01')").run();
    const t = (await session(await signIn("leroy"))).token;
    expect((await (await api("/api/teacher/me", t)).json()).id).toBe("t-old");
  });

  it("refuses forged, foreign and expired tokens at the API", async () => {
    const forged = jwt(claims({ sub: "leroy", grp: "g-school", caps: [{ r: "teacher", school: "s1", classes: [] }] }), { key: OTHER.privateKey });
    expect((await api("/api/teacher/me", forged)).status).toBe(401);
    const dinoAud = jwt(claims({ sub: "leroy", aud: "dino", iat: s(clock), nbf: s(clock), exp: s(clock) + 900 }));
    expect((await api("/api/teacher/me", dinoAud)).status).toBe(401);
    const t = (await session(await signIn("leroy"))).token;
    clock += 16 * 60_000;
    expect((await api("/api/teacher/me", t)).status).toBe(401);
  });

  it("renews the context token with the refresh token before it expires", async () => {
    const cookie = await signIn("sam");
    const first = await session(cookie);
    clock += 14 * 60_000; // 1 minute left
    const second = await session(cookie);
    expect(second.state).toBe("signed_in");
    expect(second.token).not.toBe(first.token);
    expect(Date.parse(second.expiresAt)).toBeGreaterThan(Date.parse(first.expiresAt));
    expect(log.some((l) => l.url === KC.token_endpoint && l.body.includes("grant_type=refresh_token"))).toBe(true);
    // Two renewals at once don't trip over the rotating refresh token.
    clock += 14 * 60_000;
    const [a, b] = await Promise.all([session(cookie), session(cookie)]);
    expect([a.state, b.state]).toEqual(["signed_in", "signed_in"]);
  });

  it("when Keycloak ends the session, renewal fails and the app session ends", async () => {
    const cookie = await signIn("sam");
    endedSessions.add("sam");
    clock += 14 * 60_000;
    const r = await fetch(`${base}/api/auth/session`, { headers: { cookie } });
    expect(await r.json()).toEqual({ state: "signed_out", ended: true });
    expect(r.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect(db.prepare("SELECT count(*) AS n FROM ums_sessions").get()).toEqual({ n: 0 });
  });

  it("sign-out ends the Keycloak session, then the app's, and sends the browser to end_session", async () => {
    const cookie = await signIn("sam");
    const r = await fetch(`${base}/api/auth/logout`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{}" });
    const { redirect } = await r.json();
    const to = new URL(redirect);
    expect(to.origin + to.pathname).toBe(KC.end_session_endpoint);
    expect(to.searchParams.get("post_logout_redirect_uri")).toBe("https://shop.test/");
    expect(to.searchParams.get("id_token_hint")).toMatch(/^kc-id-/);
    expect(endedSessions.has("sam")).toBe(true);
    const ends = log.findIndex((l) => l.url === KC.end_session_endpoint);
    expect(ends).toBeGreaterThan(-1);
    expect(await session(cookie)).toEqual({ state: "signed_out" });
  });

  it("refuses a callback with a wrong or reused state", async () => {
    const r = await fetch(`${base}/api/auth/callback?code=x&state=forged`, { redirect: "manual" });
    expect(r.headers.get("location")).toBe("/?signin_error=expired");
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  it.each([
    ["unknown_client", "app_not_registered"],
    ["no_account", "no_account"],
    ["account_not_active", "account_not_active"],
    ["something_new", "refused"],
  ])("says which step failed when UMS refuses /v1/me/groups with %s", async (umsError, shown) => {
    refuseGroups = umsError;
    const start = await fetch(`${base}/api/auth/login`, { redirect: "manual" });
    const to = new URL(start.headers.get("location")!);
    pendingCodes.set("c", { account: "leroy", challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")! });
    const back = await fetch(`${base}/api/auth/callback?code=c&state=${to.searchParams.get("state")}`, { redirect: "manual" });
    expect(back.headers.get("location")).toBe(`/?signin_error=${shown}`);
  });

  it("refuses group changes from another site", async () => {
    const cookie = await signIn("noor");
    const r = await fetch(`${base}/api/auth/group`, { method: "POST", headers: { cookie, origin: "https://evil.test", "content-type": "application/json" }, body: '{"group_id":"g-home"}' });
    expect(r.status).toBe(403);
  });

  it("the app's own email sign-in and password reset are off, and old email sign-ins don't count", async () => {
    for (const p of ["signup", "signin", "forgot", "reset"]) {
      expect((await fetch(`${base}/api/teacher/${p}`, { method: "POST", body: "{}" })).status).toBe(410);
    }
    db.prepare("INSERT INTO teachers (id, email, created_at, trial_ends_at) VALUES ('t-mail', 'a@b.test', '2026-01-01', '2027-01-01')").run();
    db.prepare("INSERT INTO auth_tokens (token_hash, teacher_id, created_at, expires_at) VALUES (?, 't-mail', '2026-01-01', '2027-01-01')").run(
      createHash("sha256").update("ms_old").digest("hex"),
    );
    expect((await api("/api/teacher/me", "ms_old")).status).toBe(401);
  });

  it("a pupil joins a class with their UMS token, stored by person id with a short name", async () => {
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await api("/api/classes", t, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "7A" }) })).json();
    const p = (await session(await signIn("sam"))).token;
    const joined = await (await api(`/api/class/${cls.code}/join`, p, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
    expect(joined.name).toBe("Sam T.");
    expect(db.prepare("SELECT dino_sub FROM class_pupils").get()).toEqual({ dino_sub: "sam-w" });
  });

  it("nothing is sent anywhere but Keycloak and UMS", async () => {
    await signIn("noor");
    const hosts = new Set(log.map((l) => new URL(l.url).host));
    expect([...hosts].sort()).toEqual(["auth.test", "ums.test"]);
  });
});

describe("legacy mode is unchanged", () => {
  it("has no /api/auth routes", async () => {
    const legacy = createApiServer({ db: openDb(":memory:") });
    await new Promise<void>((r) => legacy.listen(0, "127.0.0.1", r));
    const r = await fetch(`http://127.0.0.1:${(legacy.address() as AddressInfo).port}/api/auth/session`);
    expect(r.status).toBe(404);
    legacy.close();
  });
});

describe("mapping existing users to UMS", () => {
  const people = parsePeopleCsv('person_id,email\r\n"dino-1",\nperson-mail,Kim@School.test\nperson-x,twice@s.test\nperson-y,twice@s.test\nperson-dup,dup@s.test\n');

  it("reads the UMS export", () => {
    expect(people[0]).toEqual({ personId: "dino-1", email: "" });
    expect(people[1]).toEqual({ personId: "person-mail", email: "kim@school.test" });
  });

  it("matches by id first, then email, and reports everyone not matched by id", () => {
    const plan = planMapping(
      people,
      [
        { id: "t1", email: null, dino_sub: "dino-1" },
        { id: "t2", email: "kim@school.test", dino_sub: null },
        { id: "t3", email: "twice@s.test", dino_sub: null },
        { id: "t4", email: "nobody@s.test", dino_sub: null },
        { id: "t5", email: null, dino_sub: "dino-gone" },
        { id: "t6", email: "dup@s.test", dino_sub: null },
        { id: "t7", email: null, dino_sub: "person-dup" },
      ],
      ["dino-1", "dino-2"],
    );
    expect(plan.byId.map((r) => r.teacherId)).toEqual(["t1", "t7"]);
    expect(plan.byEmail).toEqual([{ teacherId: "t2", email: "kim@school.test", personId: "person-mail", hadDinoSub: null }]);
    expect(plan.ambiguous.map((r) => r.teacherId)).toEqual(["t3"]);
    expect(plan.conflicts).toEqual([{ teacherId: "t6", email: "dup@s.test", personId: "person-dup", otherTeacherId: "t7" }]);
    expect(plan.unmatched.map((r) => r.teacherId)).toEqual(["t4", "t5"]);
    expect(plan.pupils).toEqual({ byId: 1, unmatched: 1 });
  });

  it("needs a person_id column", () => {
    expect(() => parsePeopleCsv("id,email\n1,a@b.c")).toThrow(/person_id/);
  });
});
