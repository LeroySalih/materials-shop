// Sign-in with UMS (AUTH_PROVIDER=ums): context-token checks, capacity checks, and the whole
// Keycloak + UMS flow against fakes of both. docs/UMS-LOGIN.md.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../server/api.mjs";
import { openDb } from "../server/db.mjs";
import { purgeOldSessions } from "../server/leaderboard.mjs";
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
/** Keycloak's own key, for its id_tokens. */
const KC_KEY = keypair("kc1");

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

/** A class in the fake UMS: its teacher, and each pupil waiting ("pending") or in it ("active"). */
interface FakeClass {
  id: string;
  name: string;
  join_code: string;
  grp: string;
  teacher: string;
  members: Map<string, { status: "pending" | "active"; given: string; family: string; pinCard: boolean }>;
}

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
let pendingCodes: Map<string, { account: string; challenge: string; redirect: string; nonce?: string | null }>;
let refreshTokens: Map<string, string>; // refresh token -> account
let accessTokens: Map<string, { account: string; exp: number }>;
let endedSessions: Set<string>;
let n: number;
let refuseGroups: string | null;
// /v1/context refusing with this error (app_access_pending …), or null.
let refuseContext: string | null;
// Keycloak logins that never finished UMS sign-up (signup_required).
let notSignedUp: Set<string>;
let umsClasses: Map<string, FakeClass>;
// Keycloak's id_token nonce per code, as Keycloak echoes the authorize request's nonce.
let idNonce: string | null;
// UMS billing (docs/SUBSCRIPTIONS.md): what each person gets, each group's plan, and who has had a trial.
let plans: Map<string, Ent>;
let groupPlans: Map<string, { plan_code: string; is_trial: boolean }>;
let managers: Set<string>;
let trialsUsed: Set<string>;
let entCalls: number;
let entVersion: string;
/** UMS's /v1/me/licensed-classes answer, and whether UMS is down for it. */
let licensed: unknown;
let licensedDown: boolean;
let licensedCalls: number;

function kcTokens(account: string, nonce: string | null = null) {
  n++;
  const access = `kc-access-${n}`;
  const refresh = `kc-refresh-${n}`;
  accessTokens.set(access, { account, exp: clock + 300_000 });
  refreshTokens.set(refresh, account);
  const id_token = jwt({ iss: ISSUER, aud: AUD, azp: AUD, sub: `kc-${account}`, nonce: nonce ?? undefined, iat: s(clock), exp: s(clock) + 300 }, { key: KC_KEY.privateKey, kid: "kc1", typ: "JWT" });
  return { access_token: access, refresh_token: refresh, id_token, expires_in: 300, refresh_expires_in: 1800, token_type: "Bearer" };
}

/** The person an account has in a group (its first, when no group is named). */
const personOf = (account: string, grp?: string) => (grp ? ACCOUNTS[account]!.groups.find((g) => g.group_id === grp) : ACCOUNTS[account]!.groups[0])!.person;

/** UMS's class endpoints, with a context token (sub = person) or a Keycloak token for joining. */
function umsClassApi(url: URL, method: string, bearer: string, body: string): Response | null {
  const { sub = "", grp = "" } = subOf(bearer);
  if (url.pathname === "/v1/classes" && method === "POST") {
    const caps = (JSON.parse(Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString() || "{}").caps ?? []) as UmsCap[];
    if (!caps.some((c) => c.r === "teacher")) return Response.json({ error: "forbidden", message: "no" }, { status: 403 });
    const b = JSON.parse(body || "{}");
    expect(b.subject).toBe("Design & Technology");
    const id = `uc-${++n}`;
    const c: FakeClass = { id, name: b.name, join_code: `JN${n}AB`, grp, teacher: sub, members: new Map() };
    umsClasses.set(id, c);
    return Response.json({ class: { id, name: c.name, join_code: c.join_code, join_url: `${UMS}/join/${c.join_code}` } }, { status: 201 });
  }
  const m = /^\/v1\/classes\/([^/]+)\/(join-requests|members|pupils)(?:\/([^/]+)\/(approve|reject))?$/.exec(url.pathname);
  if (m) {
    const c = umsClasses.get(m[1]!);
    if (!c || c.grp !== grp) return Response.json({ error: "not_found", message: "No such class" }, { status: 404 });
    if (c.teacher !== sub) return Response.json({ error: "forbidden", message: "no" }, { status: 403 });
    if (m[2] === "join-requests" && !m[3]) {
      const requests = [...c.members].filter(([, x]) => x.status === "pending").map(([id, x]) => ({ person_id: id, given_name: x.given, family_name: x.family, asked_at: "2026-12-03T08:00:00Z" }));
      return Response.json({ requests });
    }
    if (m[2] === "join-requests" && method === "POST") {
      const x = c.members.get(m[3]!);
      if (!x || x.status !== "pending") return Response.json({ error: "not_found", message: "Nobody is waiting" }, { status: 404 });
      if (m[4] === "approve") x.status = "active";
      else c.members.delete(m[3]!);
      return Response.json({ class_id: c.id, person_id: m[3], status: m[4] === "approve" ? "active" : "rejected" });
    }
    if (m[2] === "members") {
      const members = [{ person_id: c.teacher, given_name: "T", family_name: "T", role: "teacher", email: "t@school.test" }].concat(
        [...c.members].filter(([, x]) => x.status === "active").map(([id, x]) => ({ person_id: id, given_name: x.given, family_name: x.family, role: "pupil", email: null as unknown as string, ...(x.pinCard ? { pupil_code: "sa11" } : {}) })),
      );
      return Response.json({ class: { id: c.id }, members });
    }
    if (m[2] === "pupils" && method === "POST") {
      const list = JSON.parse(body) as { given_name: string; family_name?: string }[];
      const pupils = list.map((p) => {
        const id = `pin-${++n}`;
        c.members.set(id, { status: "active", given: p.given_name, family: p.family_name ?? "", pinCard: true });
        return { person_id: id, school_code: "westfield", pupil_id: `p${n}`, username: `westfield.p${n}`, pin: "123456" };
      });
      return Response.json({ pupils, note: "PINs are shown once." }, { status: 201 });
    }
  }
  const pin = /^\/v1\/persons\/([^/]+)\/pin$/.exec(url.pathname);
  if (pin && method === "POST") {
    const c = [...umsClasses.values()].find((k) => k.teacher === sub && k.members.get(pin[1]!)?.status === "active");
    if (!c) return Response.json({ error: "forbidden", message: "no" }, { status: 403 });
    return Response.json({ username: "westfield.p1", pin: "654321", note: "Shown once." });
  }
  return null;
}

/** The UMS class an app class is tied to. */
const umsIdOf = (classId: string) => (db.prepare("SELECT ums_class_id FROM classes WHERE id = ?").get(classId) as { ums_class_id: string }).ums_class_id;

/** A pupil already let into the UMS class (asked to join, and the teacher said yes in UMS). */
function inClass(account: string, classId: string) {
  askToJoin(account, umsIdOf(classId));
  umsClasses.get(umsIdOf(classId))!.members.get(personOf(account))!.status = "active";
}

/** A pupil asks to join a UMS class on UMS's join page (outside this app). */
function askToJoin(account: string, umsClassId: string) {
  const a = ACCOUNTS[account]!;
  umsClasses.get(umsClassId)!.members.set(personOf(account), { status: "pending", given: a.given, family: a.family, pinCard: false });
}

interface Ent {
  plan: { plan_code: string; plan_name: string; source: string; is_trial: boolean } | null;
  features: Record<string, unknown>;
}
const FEATURES: Record<string, Record<string, unknown>> = {
  free: { max_classes: 1, max_pupils_per_class: 30, live_games: true, pupil_history: false, homework: false, shared_results: false, results_by_material: false, school_code: false },
  "materials-shop-teacher-paid": { max_classes: 5, max_pupils_per_class: 30, live_games: true, pupil_history: true, homework: true, shared_results: false, results_by_material: false, school_code: false },
  "materials-shop-school": { max_classes: 20, max_classes_scope: "school", max_pupils_per_class: 30, live_games: true, pupil_history: true, homework: true, shared_results: true, results_by_material: true, school_code: true },
};
/** The plan UMS gives anyone not in `plans`: its base plan unless a test says otherwise. */
let defaultPlan = "free";
const ent = (code: string, source = "group", is_trial = false): Ent => ({ plan: { plan_code: code, plan_name: code, source, is_trial }, features: FEATURES[code]! });
const subOf = (bearer: string) => JSON.parse(Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString() || "{}") as { sub?: string; grp?: string };
const ACCOUNT_GROUPS = () => Object.values(ACCOUNTS).flatMap((a) => a.groups);

function umsBilling(url: URL, method: string, bearer: string, body: string): Response | null {
  const { sub = "", grp = "" } = subOf(bearer);
  const plan = JSON.parse(body || "{}").plan_code as string | undefined;
  if (url.pathname === "/v1/me/licensed-classes") {
    licensedCalls++;
    if (licensedDown) return Response.json({ error: "down" }, { status: 503 });
    return Response.json(licensed);
  }
  if (url.pathname === "/v1/me/entitlements") {
    entCalls++;
    expect(url.searchParams.get("app")).toBe("material-shop");
    return Response.json({ person_id: sub, app: "material-shop", ...(plans.get(sub) ?? ent(defaultPlan, defaultPlan === "free" ? "group" : "school_licence")) });
  }
  if (url.pathname === "/v1/me/trial" || url.pathname === "/v1/me/checkout") {
    expect(plan).toBe("materials-shop-teacher-paid");
    if (plans.get(sub)?.plan?.source === "school_licence") return Response.json({ error: "covered_by_school_licence", message: "Your school's licence already covers you" }, { status: 409 });
    if (url.pathname.endsWith("/checkout")) return Response.json({ transaction_id: "txn_1", checkout_url: `${UMS}/billing/checkout?_ptxn=txn_1`, plan_code: plan }, { status: 201 });
    if (trialsUsed.has(sub)) return Response.json({ error: "trial_used", message: "used" }, { status: 409 });
    trialsUsed.add(sub);
    plans.set(sub, ent("materials-shop-teacher-paid", "personal", true));
    entVersion = `v${++n}`;
    return Response.json({ person_id: sub, ...plans.get(sub) }, { status: 201 });
  }
  const g = /^\/v1\/groups\/([^/]+)\/(subscription|trial|checkout)$/.exec(url.pathname);
  if (g) {
    if (g[1] !== grp) return Response.json({ error: "not_found" }, { status: 404 });
    const cur = groupPlans.get(grp) ?? { plan_code: "free", is_trial: false };
    if (g[2] === "subscription") {
      return Response.json({
        group_id: grp,
        subscription: { ...cur, trial_days_left: cur.is_trial ? 7 : null, ends_at: null },
        can_manage_billing: managers.has(sub),
        trial: { used: trialsUsed.has(grp), days: 7 },
      });
    }
    if (method !== "POST") return null;
    expect(plan).toBe("materials-shop-school");
    // Noor's own group isn't a verified school: UMS refuses trials and checkout there.
    if (grp === "g-home") return Response.json({ error: "school_not_verified", message: "School not verified" }, { status: 403 });
    if (!managers.has(sub)) return Response.json({ error: "forbidden", message: "Only the group's owner…" }, { status: 403 });
    if (g[2] === "checkout") return Response.json({ transaction_id: "txn_2", checkout_url: `${UMS}/billing/checkout?_ptxn=txn_2` }, { status: 201 });
    if (trialsUsed.has(grp)) return Response.json({ error: "trial_used", message: "This group has already had its free trial" }, { status: 409 });
    trialsUsed.add(grp);
    groupPlans.set(grp, { plan_code: "materials-shop-school", is_trial: true });
    for (const x of ACCOUNT_GROUPS().filter((x) => x.group_id === grp)) plans.set(x.person, ent("materials-shop-school", "group", true));
    entVersion = `v${++n}`;
    return Response.json({ subscription: { plan_code: "materials-shop-school", is_trial: true } }, { status: 201 });
  }
  return null;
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
      return Response.json(kcTokens(p.account, idNonce ?? p.nonce ?? null));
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
  if (url.href === KC.jwks_uri) return Response.json({ keys: [KC_KEY.jwk] });
  const kc = accessTokens.get(bearer);
  const kcAccount = kc && kc.exp > clock && !endedSessions.has(kc.account) ? ACCOUNTS[kc.account] : null;
  if (kcAccount && notSignedUp.has(kc!.account) && (url.pathname === "/v1/me/groups" || url.pathname === "/v1/context")) {
    return Response.json({ error: "signup_required", message: "not signed up", details: { signup_url: `${UMS}/signup?app=material-shop` } }, { status: 403 });
  }
  if (url.href === `${UMS}/v1/me/groups`) {
    if (refuseGroups) return Response.json({ error: refuseGroups, message: "refused", ...(refuseGroups === "signup_required" ? { details: { signup_url: `${UMS}/signup?app=material-shop` } } : {}) }, { status: 403 });
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    return Response.json({ groups: kcAccount.groups.map((g) => ({ group_id: g.group_id, name: g.name, kind: "school", person_id: g.person, schools: [{ name: g.name }], caps: g.caps })) });
  }
  if (url.href === `${UMS}/v1/context` && init.method === "POST") {
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    const g = kcAccount.groups.find((x) => x.group_id === JSON.parse(body).group_id);
    if (!g) return Response.json({ error: "not_in_group" }, { status: 403 });
    if (refuseContext) return Response.json({ error: refuseContext, message: "refused" }, { status: 403 });
    const token = jwt({ iss: UMS, aud: AUD, sub: g.person, grp: g.group_id, caps: g.caps, ent: entVersion, acct: "acct", sid: "sid", iat: s(clock), nbf: s(clock), exp: s(clock) + 900, jti: `j${n++}` });
    return Response.json({ context_token: token, token_type: "Bearer", expires_in: 900 });
  }
  if (url.href === `${UMS}/v1/me`) {
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    return Response.json({ id: "acct", email: `${kcAccount.given.toLowerCase()}@school.test`, username: kcAccount.given.toLowerCase(), display_name: kcAccount.given, locale: "en", status: "active" });
  }
  if (url.href === `${UMS}/v1/me/classes`) {
    const { sub = "" } = subOf(bearer);
    if (!sub) return Response.json({ error: "bad_token" }, { status: 401 });
    const made = [...umsClasses.values()].flatMap((c) =>
      c.teacher === sub
        ? [{ id: c.id, code: null, name: c.name, role: "teacher", school_name: "Westfield", school_id: "s1", join_code: c.join_code, join_url: `${UMS}/join/${c.join_code}` }]
        : c.members.get(sub)?.status === "active"
          ? [{ id: c.id, code: null, name: c.name, role: "pupil", school_name: "Westfield", school_id: "s1" }]
          : [],
    );
    return Response.json({ classes: [{ id: "c-7a", code: "7A-DT", name: "7A Design", subject: "D&T", year_group: "7", academic_year: "2026-27", role: sub === "sam-w" ? "pupil" : "teacher", school_name: "Westfield", school_id: "s1" }, ...made] });
  }
  if (url.href === `${UMS}/v1/me/person`) {
    const sub = JSON.parse(Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString() || "{}").sub;
    const acc = Object.values(ACCOUNTS).find((a) => a.groups.some((g) => g.person === sub));
    const grp = acc?.groups.find((g) => g.person === sub);
    return acc ? Response.json({ id: sub, given_name: acc.given, family_name: acc.family, group_name: grp?.name }) : Response.json({}, { status: 404 });
  }
  if (url.origin === UMS) {
    const billing = umsBilling(url, init.method ?? "GET", bearer, body);
    if (billing) return billing;
    const cls = umsClassApi(url, init.method ?? "GET", bearer, body);
    if (cls) return cls;
  }
  return new Response("not found", { status: 404 });
}) as unknown as typeof fetch;

beforeEach(async () => {
  clock = NOW;
  log = [];
  n = 0;
  refuseGroups = null;
  refuseContext = null;
  notSignedUp = new Set();
  umsClasses = new Map();
  idNonce = null;
  plans = new Map();
  defaultPlan = "free";
  groupPlans = new Map();
  managers = new Set(["leroy"]);
  trialsUsed = new Set();
  entCalls = 0;
  entVersion = "v0";
  licensed = { app: "material-shop", schools: [] };
  licensedDown = false;
  licensedCalls = 0;
  pendingCodes = new Map();
  refreshTokens = new Map();
  accessTokens = new Map();
  endedSessions = new Set();
  db = openDb(":memory:");
  server = createApiServer({ db, fetchImpl: fake, now: () => new Date(clock), appOrigin: CFG.appOrigin, ums: CFG });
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
  expect(to.searchParams.get("scope")).toBe("openid profile");
  expect(to.searchParams.get("nonce")).toBeTruthy();
  expect(to.searchParams.get("redirect_uri")).toBe("https://shop.test/api/auth/callback");
  expect(to.searchParams.get("code_challenge_method")).toBe("S256");
  const code = `code-${account}`;
  pendingCodes.set(code, { account, challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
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
    expect(JSON.stringify(s1)).not.toMatch(/kc-refresh|kc-access|"kid":"kc1"/);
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
    expect(me).toMatchObject({ via: "ums", name: "Leroy Salih", admin: true });
    expect(me).not.toHaveProperty("email");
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
    expect(to.searchParams.get("id_token_hint")).toMatch(/^ey/);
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
    ["app_access_revoked", "app_access_revoked"],
    ["account_not_active", "account_not_active"],
    ["something_new", "refused"],
  ])("says which step failed when UMS refuses /v1/me/groups with %s", async (umsError, shown) => {
    refuseGroups = umsError;
    const start = await fetch(`${base}/api/auth/login`, { redirect: "manual" });
    const to = new URL(start.headers.get("location")!);
    pendingCodes.set("c", { account: "leroy", challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
    const back = await fetch(`${base}/api/auth/callback?code=c&state=${to.searchParams.get("state")}`, { redirect: "manual" });
    expect(back.headers.get("location")).toBe(`/?signin_error=${shown}`);
  });

  it("a Keycloak login with no UMS account goes to UMS's sign-up, and comes back through sign-in", async () => {
    refuseGroups = "signup_required";
    const start = await fetch(`${base}/api/auth/login?return=%2Fprofile`, { redirect: "manual" });
    const to = new URL(start.headers.get("location")!);
    pendingCodes.set("c", { account: "leroy", challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
    const back = await fetch(`${base}/api/auth/callback?code=c&state=${to.searchParams.get("state")}`, { redirect: "manual" });
    const signup = new URL(back.headers.get("location")!);
    expect(signup.origin + signup.pathname).toBe(`${UMS}/signup`);
    expect(signup.searchParams.get("app")).toBe("material-shop");
    expect(signup.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2Fprofile");
  });

  it("refuses group changes from another site", async () => {
    const cookie = await signIn("noor");
    const r = await fetch(`${base}/api/auth/group`, { method: "POST", headers: { cookie, origin: "https://evil.test", "content-type": "application/json" }, body: '{"group_id":"g-home"}' });
    expect(r.status).toBe(403);
  });

  it("the app's own email sign-in, password reset and licence codes are gone", async () => {
    for (const p of ["signup", "signin", "forgot", "reset", "redeem", "school"]) {
      expect((await fetch(`${base}/api/teacher/${p}`, { method: "POST", body: "{}" })).status).toBe(404);
    }
    db.prepare("INSERT INTO teachers (id, email, password_hash, created_at, trial_ends_at) VALUES ('t-mail', 'a@b.test', 'scrypt$x$y', '2026-01-01', '2027-01-01')").run();
    expect((await api("/api/teacher/me", "ms_old")).status).toBe(401);
    const t = (await session(await signIn("leroy"))).token;
    for (const p of ["/api/admin/codes", "/api/admin/schools"]) expect((await api(p, t)).status).toBe(404);
    const list = await (await api("/api/admin/teachers", t)).json();
    expect(list.teachers.map((x: { id: string }) => x.id)).not.toContain("t-mail");
  });

  it("nothing is sent anywhere but Keycloak and UMS", async () => {
    await signIn("noor");
    const hosts = new Set(log.map((l) => new URL(l.url).host));
    expect([...hosts].sort()).toEqual(["auth.test", "ums.test"]);
  });
});

const json = { "content-type": "application/json" };
const post = (path: string, token: string, body: unknown) => api(path, token, { method: "POST", headers: json, body: JSON.stringify(body) });

/** Starts a sign-in and returns Keycloak's authorize URL and a function that finishes it as `account`. */
async function startSignIn(query = "") {
  const start = await fetch(`${base}/api/auth/login${query}`, { redirect: "manual" });
  const to = new URL(start.headers.get("location")!);
  const finish = (account: string) => {
    pendingCodes.set(`code-${account}`, { account, challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
    return fetch(`${base}/api/auth/callback?code=code-${account}&state=${to.searchParams.get("state")}`, { redirect: "manual" });
  };
  return { to, finish };
}

describe("joining happens in UMS", () => {
  it("there is no public teacher sign-up; Join your class goes to UMS's page, coming back to this site's sign-in", async () => {
    expect((await fetch(`${base}/api/auth/signup?return=%2Fteacher`, { redirect: "manual" })).status).toBe(404);
    const j = new URL((await fetch(`${base}/api/auth/join?code=jn5ab&return=/play`, { redirect: "manual" })).headers.get("location")!);
    expect(j.origin + j.pathname).toBe(`${UMS}/join/JN5AB`);
    expect(j.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2Fplay");
    const plain = new URL((await fetch(`${base}/api/auth/join?return=//evil.test`, { redirect: "manual" })).headers.get("location")!);
    expect(plain.pathname).toBe("/join");
    expect(plain.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2F");
  });

  it("a Keycloak login that never finished UMS sign-up is sent to finish it, then back here", async () => {
    notSignedUp.add("rana" as string);
    ACCOUNTS.rana = { given: "Rana", family: "Khalil", groups: [] };
    try {
      const { finish } = await startSignIn("?return=%2Fteacher");
      const back = await finish("rana");
      const to = new URL(back.headers.get("location")!);
      expect(to.origin + to.pathname).toBe(`${UMS}/signup`);
      expect(to.searchParams.get("app")).toBe("material-shop");
      expect(to.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2Fteacher");
    } finally {
      delete ACCOUNTS.rana;
    }
  });

  it("says so when UMS hasn't let the account into Materials Shop", async () => {
    refuseContext = "app_access_pending";
    const { finish } = await startSignIn();
    expect((await finish("sam")).headers.get("location")).toBe("/?signin_error=app_access_pending");
  });

  it.each(["no_school", "app_holds_no_personal_data"])("explains UMS's schools-only refusal %s", async (code) => {
    refuseContext = code;
    const { finish } = await startSignIn();
    expect((await finish("sam")).headers.get("location")).toBe(`/?signin_error=${code}`);
  });

  it("refuses an id_token with the wrong nonce", async () => {
    idNonce = "not-the-one";
    const { finish } = await startSignIn();
    const back = await finish("sam");
    expect(back.headers.get("location")).toBe("/?signin_error=failed");
    expect(back.headers.get("set-cookie")).toBeNull();
  });

  it("pupils with a PIN card get Keycloak's pupil card page", async () => {
    const { to } = await startSignIn("?pin=1");
    expect(to.searchParams.get("pupil_login")).toBe("pin");
    expect((await startSignIn()).to.searchParams.get("pupil_login")).toBeNull();
  });
});

describe("classes in UMS", () => {
  // Classes need the School Licence: there is no free plan (5 Dec 2026).
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });
  /** Leroy's context token, renewed after making a class (as the browser does when told to). */
  async function teacher() {
    const cookie = await signIn("leroy");
    return { cookie, token: (await session(cookie)).token as string };
  }

  it("a teacher makes a class: UMS makes it too, and the class page shows its join code and link", async () => {
    const { token } = await teacher();
    const r = await post("/api/classes", token, { name: "7A Materials" });
    expect(r.status).toBe(201);
    const cls = await r.json();
    expect(cls).toMatchObject({ name: "7A Materials", ums: true, renew: true });
    const made = [...umsClasses.values()][0]!;
    expect(made).toMatchObject({ name: "7A Materials", teacher: "leroy" });
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.ums.joinCode).toBe(made.join_code);
    const link = new URL(page.ums.joinUrl);
    expect(link.origin + link.pathname).toBe(`${UMS}/join/${made.join_code}`);
    expect(link.searchParams.get("app")).toBe("material-shop");
    expect(link.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2Fplay");
    expect(page.ums.waiting).toEqual([]);
  });

  it("a pupil joins in UMS, waits, the teacher lets them in, and the pupil's games are recorded", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const umsId = [...umsClasses.keys()][0]!;
    const samCookie = await signIn("sam");
    const p = (await session(samCookie)).token;

    // Not let in yet: no class here, and the class can't be joined around UMS.
    expect((await (await api("/api/my-classes", p)).json()).classes).toEqual([]);
    expect((await post(`/api/class/${cls.code}/join`, p, {})).status).toBe(403);
    const guest = await fetch(`${base}/api/class/${cls.code}/join`, { method: "POST", headers: json, body: JSON.stringify({ name: "Guest" }) });
    expect(guest.status).toBe(403);

    askToJoin("sam", umsId);
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.ums.waiting).toEqual([{ personId: "sam-w", name: "Sam Taylor", askedAt: expect.any(String) }]);
    expect((await post(`/api/classes/${cls.id}/waiting/sam-w/let-in`, token, {})).status).toBe(200);
    expect(umsClasses.get(umsId)!.members.get("sam-w")!.status).toBe("active");

    const mine = await (await api("/api/my-classes", p)).json();
    expect(mine.classes).toEqual([expect.objectContaining({ code: cls.code, name: "7A", teacher: "Leroy S." })]);
    const joined = await (await post(`/api/class/${cls.code}/join`, p, {})).json();
    expect(joined.name).toBe("Sam T.");
    expect(db.prepare("SELECT dino_sub FROM class_pupils").all()).toEqual([{ dino_sub: "sam-w" }]);
    const game = "22222222-2222-4222-8222-222222222222";
    const settings = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };
    expect((await post(`/api/class/${cls.code}/pupils/${joined.pupilId}/plays/${game}`, joined.pupilToken, { settings, money: 50, served: 1, full: 1, finished: false })).status).toBe(200);
    // On another device, the pupil's own sign-in is enough.
    expect((await api(`/api/class/${cls.code}/pupils/${joined.pupilId}`, p)).status).toBe(200);
    expect((await api(`/api/class/${cls.code}/pupils/${joined.pupilId}`, (await session(await signIn("noor"))).token)).status).toBe(401);

    const after = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(after.pupils).toEqual([expect.objectContaining({ name: "Sam T.", inUms: true })]);
  });

  it("a class game: the teacher starts it for the class, only the class's pupils join, named as UMS names them; it's kept with the class", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const settings = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);
    const joined = await (await post(`/api/class/${cls.code}/join`, p, {})).json();

    expect((await post("/api/sessions", p, { settings, classId: cls.id, live: true })).status).toBe(401);
    const game = await post("/api/sessions", token, { settings, classId: cls.id, live: true, title: "Lesson 3" });
    expect(game.status).toBe(201);
    const g = await game.json();
    expect(g).toMatchObject({ quick: false, classId: cls.id, deletedAt: null });
    expect(g).not.toHaveProperty("hostToken");
    const status = await (await api(`/api/class/${cls.code}/pupils/${joined.pupilId}`, joined.pupilToken)).json();
    expect(status.liveGame).toMatchObject({ code: g.code });

    // Just the code isn't enough, and nobody can join with a name.
    const anon = await fetch(`${base}/api/sessions/${g.code}/join`, { method: "POST", headers: json, body: JSON.stringify({ name: "Guest" }) });
    expect(anon.status).toBe(401);
    const sam = await fetch(`${base}/api/sessions/${g.code}/join`, { method: "POST", headers: json, body: JSON.stringify({ classPupilId: joined.pupilId, classPupilToken: joined.pupilToken }) });
    expect(sam.status).toBe(201);
    expect((await sam.json()).name).toBe("Sam T.");

    const board = await (await api(`/api/sessions/${g.code}/board`, token)).json();
    expect(board.players.map((x: { name: string }) => x.name)).toEqual(["Sam T."]);
    expect((await api(`/api/sessions/${g.code}/board`, p)).status).toBe(401);
    expect((await api("/api/sessions", token)).status).toBe(200);
    expect((await (await api("/api/sessions", token)).json()).sessions).toEqual([expect.objectContaining({ code: g.code, players: 1 })]);
    // Ended: kept with the class (a school's data), not deleted like a quick game.
    expect((await post(`/api/sessions/${g.code}/end`, token, {})).status).toBe(400);
    expect((await post(`/api/sessions/${g.code}/open`, token, { open: false })).status).toBe(200);
    clock += 2 * 3_600_000;
    purgeOldSessions(db, new Date(clock));
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  it("a class from before school accounts takes no pupils or games; moving it to UMS drops its guest pupils", async () => {
    const { token } = await teacher();
    await api("/api/teacher/me", token);
    const teacherId = (db.prepare("SELECT id FROM teachers").get() as { id: string }).id;
    db.prepare("INSERT INTO classes (id, teacher_id, name, code, created_at) VALUES ('00000000-0000-4000-8000-0000000000c1', ?, 'Old', 'KLDAAA', '2026-11-01')").run(teacherId);
    db.prepare("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000c1', ?, NULL, 'Guest', '2026-11-01')").run(createHash("sha256").update("guest-token").digest("hex"));
    db.prepare("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000c1', 'x', 'sam-w', 'Sam T.', '2026-11-01')").run();
    const view = await (await fetch(`${base}/api/class/KLDAAA`)).json();
    expect(view).toMatchObject({ open: false, tracking: false });
    const settings = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };
    const play = await fetch(`${base}/api/class/KLDAAA/pupils/00000000-0000-4000-8000-0000000000a1/plays/33333333-3333-4333-8333-333333333333`, {
      method: "POST",
      headers: { ...json, authorization: "Bearer guest-token" },
      body: JSON.stringify({ settings, money: 0, served: 0, full: 0, finished: false }),
    });
    expect(play.status).toBe(410);
    expect((await post("/api/sessions", token, { settings, classId: "00000000-0000-4000-8000-0000000000c1" })).status).toBe(404);
    expect((await post("/api/classes/00000000-0000-4000-8000-0000000000c1/ums", token, {})).status).toBe(200);
    expect(db.prepare("SELECT name FROM class_pupils").all()).toEqual([{ name: "Sam T." }]);
  });

  it("the teacher can turn a pupil away", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    askToJoin("sam", [...umsClasses.keys()][0]!);
    expect((await post(`/api/classes/${cls.id}/waiting/sam-w/turn-away`, token, {})).status).toBe(200);
    expect((await (await api(`/api/classes/${cls.id}`, token)).json()).ums.waiting).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n FROM class_pupils").get()).toEqual({ n: 0 });
  });

  it("PIN cards: pupils made in UMS, their sign-ins shown once and never stored here", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const r = await post(`/api/classes/${cls.id}/pin-cards`, token, { pupils: [{ givenName: "Sara", familyName: "A" }, { givenName: "Omar", familyName: "B" }] });
    expect(r.status).toBe(201);
    const { cards } = await r.json();
    expect(cards).toEqual([
      expect.objectContaining({ name: "Sara A", schoolCode: "westfield", username: expect.stringMatching(/^westfield\./), pin: "123456" }),
      expect.objectContaining({ name: "Omar B", pin: "123456" }),
    ]);
    const dump = JSON.stringify(db.prepare("SELECT * FROM class_pupils").all());
    expect(dump).not.toMatch(/123456|westfield\./);
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.pupils.map((p: { name: string; pinCard: boolean }) => [p.name, p.pinCard])).toEqual([["Omar B.", true], ["Sara A.", true]]);
    const reset = await (await post(`/api/classes/${cls.id}/pupils/${page.pupils[0].id}/pin`, token, {})).json();
    expect(reset).toEqual({ name: "Omar B.", username: "westfield.p1", pin: "654321" });
    expect((await post(`/api/classes/${cls.id}/pin-cards`, token, { pupils: [{ givenName: "" }] })).status).toBe(400);
  });

  it("a teacher's UMS classes made elsewhere can be used here, and an older class can move to UMS", async () => {
    const { token } = await teacher();
    // An older class, made before school accounts (no UMS class).
    db.prepare("INSERT INTO teachers (id, dino_sub, name, created_at, trial_ends_at) VALUES ('t-l', 'leroy', 'Leroy Salih', '2026-01-01', '2026-01-01')").run();
    db.prepare("INSERT INTO classes (id, teacher_id, name, code, created_at) VALUES ('00000000-0000-4000-8000-000000000001', 't-l', 'Old 9C', 'OLD9CC', '2026-01-01')").run();
    const list = await (await api("/api/classes", token)).json();
    expect(list.classes[0]).toMatchObject({ name: "Old 9C", ums: false });
    expect(list.umsClasses).toEqual([{ id: "c-7a", name: "7A Design", code: "7A-DT", school: "Westfield" }]);
    const moved = await (await post("/api/classes/00000000-0000-4000-8000-000000000001/ums", token, {})).json();
    expect(moved).toMatchObject({ ums: true, renew: true });
    expect([...umsClasses.values()][0]).toMatchObject({ name: "Old 9C" });
    expect((await post("/api/classes/00000000-0000-4000-8000-000000000001/ums", token, {})).status).toBe(409);
    expect((await post("/api/classes", token, { umsClassId: "c-7a" })).status).toBe(201);
  });

  it("there is no free plan: without the School Licence a teacher can't make a class; the trial lifts it", async () => {
    defaultPlan = "free"; // UMS's base plan, which gives nothing here
    const { token } = await teacher();
    const refused = await post("/api/classes", token, { name: "7A" });
    expect(refused.status).toBe(402);
    expect((await refused.json()).error).toMatch(/need your school's School Licence/);
    expect(umsClasses.size).toBe(0); // nothing made in UMS for a class refused here
    expect((await post("/api/billing/trial", token, { plan: "teacher" })).status).toBe(400); // the Teacher plan is retired
    expect((await post("/api/billing/trial", token, { plan: "school" })).status).toBe(200);
    const linked = await post("/api/classes", token, { umsClassId: "c-7a" });
    expect(linked.status).toBe(201);
    expect(await linked.json()).toMatchObject({ name: "7A Design", ums: true });
    expect((await (await api("/api/classes", token)).json()).umsClasses).toEqual([]);
    expect((await post("/api/classes", token, { umsClassId: "c-7a" })).status).toBe(409);
  });

  it("?renew=1 gives a new context token straight away", async () => {
    const { cookie, token } = await teacher();
    clock += 1000;
    const r = await (await fetch(`${base}/api/auth/session?renew=1`, { headers: { cookie } })).json();
    expect(r.token).not.toBe(token);
  });
});

describe("the classes a school's licence covers, as the school chose them in UMS", () => {
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });

  /** Leroy's classes, oldest first: A, B (in UMS) and Old (from before school accounts, no UMS class). */
  async function setUp() {
    const cookie = await signIn("leroy");
    const token = (await session(cookie)).token as string;
    await api("/api/teacher/me", token); // makes the teacher's row and school
    const t = db.prepare("SELECT id FROM teachers WHERE dino_sub = 'leroy'").get() as { id: string };
    const add = db.prepare("INSERT INTO classes (id, teacher_id, name, code, created_at, ums_class_id) VALUES (?, ?, ?, ?, ?, ?)");
    add.run("00000000-0000-4000-8000-00000000000a", t.id, "A", "AAAAAA", "2026-01-01", "u-a");
    add.run("00000000-0000-4000-8000-00000000000b", t.id, "B", "BBBBBB", "2026-02-01", "u-b");
    add.run("00000000-0000-4000-8000-00000000000c", t.id, "Old", "CCCCCC", "2025-01-01", null);
    return token;
  }
  const tracking = async (token: string) =>
    Object.fromEntries(((await (await api("/api/classes", token)).json()).classes as { name: string; tracking: boolean }[]).map((c) => [c.name, c.tracking]));

  it("the school's chosen classes are covered, whatever their age", async () => {
    const token = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["u-b"] }] };
    expect(await tracking(token)).toEqual({ Old: false, A: false, B: true });
    const r = await post("/api/classes/00000000-0000-4000-8000-00000000000a/code", token, {});
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/isn't one of the classes your school's licence covers.*UMS school page/);
  });

  it("not chosen yet: the school's oldest classes, as before (a class with no UMS class is never covered)", async () => {
    plans.set("leroy", { ...ent("materials-shop-school", "school_licence"), features: { ...ent("materials-shop-school").features, max_classes: 2 } });
    const token = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 2, chosen: false, class_ids: [] }] };
    expect(await tracking(token)).toEqual({ Old: false, A: true, B: false });
  });

  it("a class with no UMS class is never covered, even when chosen", async () => {
    const token = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["u-a", "u-b", ""] }] };
    expect(await tracking(token)).toEqual({ Old: false, A: true, B: true });
  });

  it("when UMS can't be reached, the stored choice stands", async () => {
    const token = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["u-a"] }] };
    expect(await tracking(token)).toEqual({ Old: false, A: true, B: false });
    licensedDown = true;
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["u-b"] }] };
    const calls = licensedCalls;
    expect(await tracking(token)).toEqual({ Old: false, A: true, B: false });
    expect(licensedCalls).toBe(calls + 1); // it did ask
  });

  it("an older class moves to school accounts by linking to the teacher's UMS class of the same name, and is then covered when chosen", async () => {
    const token = await setUp();
    const t = db.prepare("SELECT id FROM teachers WHERE dino_sub = 'leroy'").get() as { id: string };
    db.prepare("INSERT INTO classes (id, teacher_id, name, code, created_at) VALUES ('00000000-0000-4000-8000-00000000000d', ?, '7A Design', 'DDDDDD', '2025-06-01')").run(t.id);
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["c-7a"] }] };
    expect((await tracking(token))["7A Design"]).toBe(false); // no UMS class yet: never covered
    const before = umsClasses.size;
    const r = await post("/api/classes/00000000-0000-4000-8000-00000000000d/ums", token, {});
    expect(r.status).toBe(200);
    expect(umsClasses.size).toBe(before); // linked, not made again
    expect((db.prepare("SELECT ums_class_id FROM classes WHERE id = '00000000-0000-4000-8000-00000000000d'").get() as { ums_class_id: string }).ums_class_id).toBe("c-7a");
    expect((await tracking(token))["7A Design"]).toBe(true);
  });

  it("the class page links a school admin to UMS's school page, and no one else", async () => {
    const token = await setUp();
    const page = async (t: string) => (await (await api("/api/classes/00000000-0000-4000-8000-00000000000a", t)).json()).umsSchoolPage;
    expect(await page(token)).toBeNull();
    const caps = ACCOUNTS.leroy!.groups[0]!.caps;
    caps.push({ r: "school_admin", school: "s1" });
    try {
      const admin = (await session(await signIn("leroy"))).token as string;
      expect(await page(admin)).toBe(`${UMS}/school/s1`);
    } finally {
      caps.pop();
    }
  });
});

describe("Your profile (/profile)", () => {
  // Classes need the School Licence: there is no free plan (5 Dec 2026).
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });
  const json = { "content-type": "application/json" };

  it("shows a pupil their school account: account, groups with schools and roles, and classes, without storing it", async () => {
    const cookie = await signIn("sam");
    await session(cookie);
    const before = log.length;
    const r = await fetch(`${base}/api/auth/profile`, { headers: { cookie } });
    expect(r.status).toBe(200);
    const p = await r.json();
    expect(p.account).toEqual({ email: "sam@school.test", username: "sam", displayName: "Sam", locale: "en", status: "active" });
    expect(p.person).toEqual({ id: "sam-w", givenName: "Sam", familyName: "Taylor", group: "Westfield" });
    expect(p.groups).toEqual([{ name: "Westfield", kind: "school", current: true, schools: ["Westfield"], roles: ["pupil"] }]);
    expect(p.classes).toEqual([{ name: "7A Design", code: "7A-DT", subject: "D&T", yearGroup: "7", academicYear: "2026-27", role: "pupil", school: "Westfield" }]);
    // No tokens reach the browser, and only Keycloak and UMS were asked.
    expect(JSON.stringify(p)).not.toMatch(/kc-|ey[A-Za-z0-9_-]{10,}/);
    expect(new Set(log.slice(before).map((l) => new URL(l.url).host))).toEqual(new Set(["ums.test"]));
  });

  it("needs a sign-in", async () => {
    expect((await fetch(`${base}/api/auth/profile`)).status).toBe(401);
    expect((await fetch(`${base}/api/me/data`)).status).toBe(401);
    expect((await api("/api/me/data", "forged")).status).toBe(401);
  });

  it("lists everything the database holds about the person, and nobody else's", async () => {
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await api("/api/classes", t, { method: "POST", headers: json, body: JSON.stringify({ name: "7A" }) })).json();
    const samCookie = await signIn("sam");
    const p = (await session(samCookie)).token;
    inClass("sam", cls.id);
    const joined = await (await api(`/api/class/${cls.code}/join`, p, { method: "POST", headers: json, body: "{}" })).json();
    const game = "11111111-1111-4111-8111-111111111111";
    const play = await api(`/api/class/${cls.code}/pupils/${joined.pupilId}/plays/${game}`, joined.pupilToken, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ settings: { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false }, money: 75, served: 2, full: 1, finished: false, answers: [{ j: "kettle", m: "steel", c: "metals", o: "full" }, { j: "chair", m: "pine", c: "woods", o: "partial" }] }),
    });
    expect(play.status).toBeLessThan(300);

    const mine = await (await api("/api/me/data", p)).json();
    expect(mine.id).toBe("sam-w");
    expect(mine.provider).toBe("ums");
    expect(mine.teacher).toBeNull();
    expect(mine.signIns).toHaveLength(1);
    expect(mine.signIns[0]).toEqual({ createdAt: expect.any(String), lastUsedAt: expect.any(String) });
    expect(mine.classes).toHaveLength(1);
    expect(mine.classes[0]).toMatchObject({ className: "7A", teacher: "Leroy Salih", nameShown: "Sam T." });
    expect(mine.classes[0].games[0]).toMatchObject({ money: 75, served: 2, full: 1, finished: false, answers: 2, homework: null, settings: { mode: "day", difficulty: "standard" } });
    expect(JSON.stringify(mine)).not.toMatch(/token|hash|pupilId/i);

    // The plan UMS gave the teacher is stored as an object; the profile gives it in words.
    expect((await api("/api/billing/status", t)).status).toBe(200);
    expect(JSON.parse((db.prepare("SELECT ums_plan FROM teachers").get() as { ums_plan: string }).ums_plan).plan).toBeTypeOf("object");
    const teacher = await (await api("/api/me/data", t)).json();
    expect(teacher.teacher.plan).toBe("School Licence");
    expect(teacher.teacher).toMatchObject({ name: "Leroy Salih", classes: [{ name: "7A", code: cls.code, pupils: 1 }] });
    expect(teacher.classes).toEqual([]);
  });
});

describe("plans from UMS", () => {
  const json = { "content-type": "application/json" };
  const post = (path: string, token: string, body: unknown) => api(path, token, { method: "POST", headers: json, body: JSON.stringify(body) });
  /** A fresh context token for `account` (as the browser gets one every 15 minutes). */
  const tokenFor = async (cookie: string) => {
    clock += 16 * 60_000;
    return (await session(cookie)).token as string;
  };

  it("a verified school's teacher has no plan until the School Licence trial; the trial gives classes and pupil history; its end pauses them, nothing deleted", async () => {
    const cookie = await signIn("leroy");
    let t = (await session(cookie)).token;
    const status = await (await api("/api/billing/status", t)).json();
    expect(status).toMatchObject({ enabled: true, licence: { plan: "none", active: false, limits: { classes: 0, history: false, liveGames: false } }, school: { canManage: true, trialUsed: false, planCode: "free" } });
    expect(status).not.toHaveProperty("teacher");
    expect((await post("/api/classes", t, { name: "7A" })).status).toBe(402);

    // The Teacher plan is retired: no personal trial or checkout, and UMS's routes for them aren't called.
    for (const what of ["trial", "checkout"]) {
      const r = await post(`/api/billing/${what}`, t, { plan: "teacher" });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatch(/retired/);
    }
    expect(log.some((l) => l.url.endsWith("/v1/me/trial") || l.url.endsWith("/v1/me/checkout"))).toBe(false);

    const trial = await post("/api/billing/trial", t, { plan: "school" });
    expect(trial.status).toBe(200);
    expect(await trial.json()).toMatchObject({ licence: { plan: "school", trial: true } });
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    expect((await post("/api/classes", t, { name: "7B" })).status).toBe(201);
    expect((await api(`/api/classes/${cls.id}/games`, t)).status).toBe(200);

    const again = await post("/api/billing/trial", t, { plan: "school" });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ code: "trial_used", error: /already had its free trial/ });
    const checkout = await (await post("/api/billing/checkout", t, { plan: "school" })).json();
    expect(checkout).toEqual({ url: `${UMS}/billing/checkout?_ptxn=txn_2` });

    // The trial ends in UMS: the next token has a new `ent`, so the app asks again. Classes paused, nothing deleted.
    for (const x of ACCOUNT_GROUPS()) plans.delete(x.person);
    entVersion = "v-ended";
    t = await tokenFor(cookie);
    const me = await (await api("/api/teacher/me", t)).json();
    expect(me.licence).toMatchObject({ plan: "none", trial: false });
    const list = await (await api("/api/classes", t)).json();
    expect(list.classes.map((c: { tracking: boolean }) => c.tracking)).toEqual([false, false]);
    expect((await api(`/api/classes/${cls.id}/games`, t)).status).toBe(402);
  });

  it("an unverified school can't start a trial or buy: UMS's answer is explained", async () => {
    const noor = (await (await pick(await signIn("noor"), "g-home")).json()).token;
    for (const what of ["trial", "checkout"]) {
      const r = await post(`/api/billing/${what}`, noor, { plan: "school" });
      expect(r.status).toBe(403);
      expect(await r.json()).toMatchObject({ code: "school_not_verified", error: /isn't verified yet/ });
    }
  });

  it("asks UMS once per plan version, not on every request, and never trusts the browser", async () => {
    const t = (await session(await signIn("leroy"))).token;
    for (let i = 0; i < 5; i++) await api("/api/teacher/me", t);
    expect(entCalls).toBe(1);
    // A plan in the request body is ignored: only UMS's answer counts.
    expect((await post("/api/classes", t, { name: "7A", plan: "school" })).status).toBe(402);
  });

  it("a school admin starts the School Licence trial for the group; colleagues are covered, and can't buy for the school", async () => {
    const leroy = (await session(await signIn("leroy"))).token;
    const r = await post("/api/billing/trial", leroy, { plan: "school" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ licence: { plan: "school", trial: true, school: { name: "Westfield" }, limits: { classes: 20, perSchool: true, analysis: true } }, school: { trial: true, planCode: "materials-shop-school" } });
    // Noor teaches at the same school (group): covered, and their classes count across the school.
    const noorCookie = await signIn("noor");
    const noor = (await (await pick(noorCookie, "g-school")).json()).token;
    const me = await (await api("/api/teacher/me", noor)).json();
    expect(me.licence).toMatchObject({ plan: "school", school: { name: "Westfield" } });
    const leroyRow = db.prepare("SELECT school_id FROM teachers WHERE dino_sub = 'leroy'").get() as { school_id: string };
    const noorRow = db.prepare("SELECT school_id FROM teachers WHERE dino_sub = 'noor-w'").get() as { school_id: string };
    expect(noorRow.school_id).toBe(leroyRow.school_id);
    const st = await (await api("/api/billing/status", noor)).json();
    expect(st.school).toMatchObject({ canManage: false });
    const buy = await post("/api/billing/checkout", noor, { plan: "school" });
    expect(buy.status).toBe(403);
    expect((await buy.json()).error).toMatch(/school's admin/);
    expect((await post("/api/billing/trial", leroy, { plan: "school" })).status).toBe(409);
  });

  it("a teacher covered by their school's licence sees it; there are no licence codes", async () => {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    expect(await (await api("/api/billing/status", t)).json()).toMatchObject({ licence: { plan: "school", ums: { source: "school_licence" } } });
    expect((await post("/api/teacher/redeem", t, { code: "ABCD-EFGH-JKLM" })).status).toBe(404);
    expect((await api("/api/admin/codes", t)).status).toBe(404);
  });

  it("an old Teacher plan answer from UMS counts as the School Licence's features, never as a plan of its own", async () => {
    plans.set("leroy", ent("materials-shop-teacher-paid", "personal"));
    const t = (await session(await signIn("leroy"))).token;
    expect((await (await api("/api/teacher/me", t)).json()).licence.plan).toBe("school");
  });

  it("a class's pupils are counted against the teacher's last plan from UMS while the teacher is away", async () => {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    await post("/api/classes", t, { name: "7A" });
    const second = await (await post("/api/classes", t, { name: "7B" })).json();
    const calls = entCalls;
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", second.id);
    expect((await post(`/api/class/${second.code}/join`, p, {})).status).toBe(200);
    expect(entCalls).toBe(calls);
  });
});

describe("UMS is the only sign-in", () => {
  it("the API won't start without UMS's settings", () => {
    expect(() => createApiServer({ db: openDb(":memory:") } as unknown as Parameters<typeof createApiServer>[0])).toThrow(/UMS settings/);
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
