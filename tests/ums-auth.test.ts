// Sign-in with UMS (AUTH_PROVIDER=ums): context-token checks, capacity checks, and the whole
// Keycloak + UMS flow against fakes of both. docs/UMS-LOGIN.md.
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../server/api.mjs";
import { fixedFlows } from "../server/flows.mjs";
import { openDb } from "../server/db.mjs";
import { purgeOldSessions } from "../server/leaderboard.mjs";
import { readCookie, sealer } from "../server/oidc.mjs";
import { createUmsApi } from "../server/ums-api.mjs";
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
  // The fake UMS changes within a test, so nothing is remembered (the memo has its own test).
  memoSeconds: 0,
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
let server: ReturnType<typeof createApiServer>;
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
/** UMS can't be reached for its v1 reads and writes (sign-in still works). */
let umsDown: boolean;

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
    return Response.json({ class: { id, school_id: "s1", name: c.name, code: null, join_code: c.join_code, join_url: `${UMS}/join/${c.join_code}` } }, { status: 201 });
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
      return Response.json({ class: { id: c.id, name: c.name, code: null }, members });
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

/** A pupil already let into the UMS class (asked to join, and the teacher said yes in UMS). */
function inClass(account: string, classId: string) {
  askToJoin(account, classId);
  umsClasses.get(classId)!.members.get(personOf(account))!.status = "active";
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

/** The school admin starts the School Licence trial in UMS (outside this site): every member of the group is covered. */
function trialInUms(grp: string) {
  for (const x of ACCOUNT_GROUPS().filter((x) => x.group_id === grp)) plans.set(x.person, ent("materials-shop-school", "group", true));
}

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

// UMS's sign-in flows, school settings and list of deletions.
let schoolOpen = true;
let answering = true;
let notice = false;
let noSchool = false;
/** The school's data agreement in the token ("read_only", "none"), more of UMS's /v1/context answer, and what /v1/me says about terms. */
let data: string | null = null;
let contextExtra: Record<string, unknown> = {};
let legal: Record<string, unknown> | undefined;
let schoolSettings: Record<string, unknown> = {};
let changes: Record<string, unknown>[] = [];
let changesDown = false;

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
    if (f.get("grant_type") === "client_credentials") return Response.json({ access_token: "app-token", expires_in: 300 });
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
    const token = jwt({ iss: UMS, aud: AUD, sub: g.person, grp: g.group_id, caps: g.caps, ent: entVersion, acct: "acct", sid: "sid", iat: s(clock), nbf: s(clock), exp: s(clock) + 900, jti: `j${n++}`, ...(noSchool ? { data: "no_school" } : data ? { data } : {}) });
    return Response.json({ context_token: token, token_type: "Bearer", expires_in: 900, ...contextExtra });
  }
  if (url.href === `${UMS}/v1/me/notices/seen`) return Response.json({ ok: true });
  if (url.href === `${UMS}/v1/me`) {
    if (!kcAccount) return Response.json({ error: "bad_token" }, { status: 401 });
    return Response.json({ id: "acct", email: `${kcAccount.given.toLowerCase()}@school.test`, username: kcAccount.given.toLowerCase(), display_name: kcAccount.given, locale: "en", status: "active", ...(legal ? { legal } : {}) });
  }
  if (umsDown && url.origin === UMS && url.pathname.startsWith("/v1/") && !["/v1/me/groups", "/v1/context", "/v1/me"].includes(url.pathname)) {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  if (url.href === `${UMS}/v1/me/school-settings`) return Response.json({ schools: [{ school_id: "s1", pupils: schoolSettings }] });
  if (url.pathname === "/v1/apps/changes") {
    if (bearer !== "app-token" || changesDown) return Response.json({ error: "unavailable" }, { status: 503 });
    // Two a page, so reading on is tested too.
    const after = Number(url.searchParams.get("after"));
    const page = changes.slice(after, after + 2);
    return Response.json({ changes: page, more: after + 2 < changes.length, next_after: after + page.length });
  }
  if (url.href === `${UMS}/v1/me/classes`) {
    const { sub = "" } = subOf(bearer);
    if (!sub) return Response.json({ error: "bad_token" }, { status: 401 });
    // `licensed`, as UMS gives it: whether the school's choice includes the class, null when it hasn't chosen.
    const choice = (licensed as { schools: { school_id: string; chosen: boolean; class_ids: string[] }[] }).schools.find((x) => x.school_id === "s1" && x.chosen);
    const lic = (id: string) => (choice ? choice.class_ids.includes(id) : null);
    const made = [...umsClasses.values()].flatMap((c) =>
      c.teacher === sub
        ? [{ id: c.id, code: null, name: c.name, role: "teacher", school_name: "Westfield", school_id: "s1", join_code: c.join_code, join_url: `${UMS}/join/${c.join_code}`, licensed: lic(c.id) }]
        : c.members.get(sub)?.status === "active"
          ? [{ id: c.id, code: null, name: c.name, role: "pupil", school_name: "Westfield", school_id: "s1", licensed: lic(c.id) }]
          : [],
    );
    return Response.json({ classes: [{ id: "c-7a", code: "7A-DT", name: "7A Design", subject: "D&T", year_group: "7", academic_year: "2026-27", role: sub === "sam-w" ? "pupil" : "teacher", school_name: "Westfield", school_id: "s1", licensed: lic("c-7a") }, ...made] });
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
  umsDown = false;
  schoolOpen = answering = true;
  notice = false;
  noSchool = false;
  data = null;
  contextExtra = {};
  legal = undefined;
  schoolSettings = {};
  changes = [];
  changesDown = false;
  pendingCodes = new Map();
  refreshTokens = new Map();
  accessTokens = new Map();
  endedSessions = new Set();
  db = openDb(":memory:");
  server = createApiServer({ db, fetchImpl: fake, now: () => new Date(clock), appOrigin: CFG.appOrigin, ums: CFG, flows: { ...fixedFlows(), school: () => schoolOpen, answering: () => answering, notice: () => notice } });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.close();
  db.close();
});

/** Signs `account` in through /api/auth/login and Keycloak; returns the session cookie. */
async function signIn(account: string, lands = "/"): Promise<string> {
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
  expect(back.headers.get("location")).toBe(lands);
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
  it("SIGN_IN_PATH=/auth: Keycloak is asked to send people back to /auth/callback, as the UK's has it", async () => {
    const uk = createApiServer({ db, fetchImpl: fake, now: () => new Date(clock), appOrigin: CFG.appOrigin, ums: { ...CFG, signInPath: "/auth" }, flows: fixedFlows() });
    await new Promise<void>((r) => uk.listen(0, "127.0.0.1", r));
    try {
      const at = `http://127.0.0.1:${(uk.address() as AddressInfo).port}`;
      const start = await fetch(`${at}/api/auth/login`, { redirect: "manual" });
      const to = new URL(start.headers.get("location")!);
      expect(to.searchParams.get("redirect_uri")).toBe("https://shop.test/auth/callback");
      pendingCodes.set("uk", { account: "sam", challenge: to.searchParams.get("code_challenge")!, redirect: "https://shop.test/auth/callback", nonce: to.searchParams.get("nonce") });
      const back = await fetch(`${at}/api/auth/callback?code=uk&state=${to.searchParams.get("state")}`, { redirect: "manual" });
      expect(back.headers.get("location")).toBe("/"); // the token exchange named the same address
      expect(back.headers.get("set-cookie")).toMatch(/Path=\/api\/auth/);
    } finally {
      uk.close();
    }
  });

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
    expect(me).toMatchObject({ id: "leroy" });
    expect(me).not.toHaveProperty("email");
    expect((await api("/api/flags", t)).status).toBe(200);

    const p = (await session(await signIn("sam"))).token;
    expect((await api("/api/teacher/me", p)).status).toBe(401);
    expect((await api("/api/flags", p)).status).toBe(401);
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

  it("a Keycloak login with no finished UMS account is told to ask their teacher, and sent nowhere else", async () => {
    refuseGroups = "signup_required";
    const start = await fetch(`${base}/api/auth/login?return=%2Fprofile`, { redirect: "manual" });
    const to = new URL(start.headers.get("location")!);
    pendingCodes.set("c", { account: "leroy", challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
    const back = await fetch(`${base}/api/auth/callback?code=c&state=${to.searchParams.get("state")}`, { redirect: "manual" });
    expect(back.headers.get("location")).toBe("/?signin_error=signup_required");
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
    expect((await api("/api/teacher/me", "ms_old")).status).toBe(401);
    const t = (await session(await signIn("leroy"))).token;
    for (const p of ["/api/admin/codes", "/api/admin/schools", "/api/admin/teachers"]) expect((await api(p, t)).status).toBe(404);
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
  it("this site offers no sign-up and no joining: those are UMS's", async () => {
    for (const p of ["/api/auth/signup?return=%2Fteacher", "/api/auth/join?code=jn5ab&return=/play"]) expect((await fetch(`${base}${p}`, { redirect: "manual" })).status).toBe(404);
    for (const p of ["/api/class/K7QM2X/join", "/api/classes/x/code"]) expect((await fetch(`${base}${p}`, { method: "POST", body: "{}" })).status).toBeGreaterThanOrEqual(400);
  });

  it("a Keycloak login that never finished UMS sign-up is told to ask their teacher, signed out here", async () => {
    notSignedUp.add("rana" as string);
    ACCOUNTS.rana = { given: "Rana", family: "Khalil", groups: [] };
    try {
      const { finish } = await startSignIn("?return=%2Fteacher");
      const back = await finish("rana");
      expect(back.headers.get("location")).toBe("/?signin_error=signup_required");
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

const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };

describe("classes in UMS", () => {
  // Classes need the School Licence: there is no free plan (5 Dec 2026).
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });
  /** Leroy's context token. */
  async function teacher() {
    const cookie = await signIn("leroy");
    return { cookie, token: (await session(cookie)).token as string };
  }

  it("a teacher makes a class: UMS makes it, and the class page shows UMS's join code and link; nothing about it is stored but its UMS ids", async () => {
    const { token } = await teacher();
    const r = await post("/api/classes", token, { name: "7A Materials", settings: SETTINGS });
    expect(r.status).toBe(201);
    const cls = await r.json();
    const made = [...umsClasses.values()][0]!;
    expect(cls).toMatchObject({ id: made.id, name: "7A Materials", ums: true, renew: true, tracking: true });
    expect(made).toMatchObject({ name: "7A Materials", teacher: "leroy" });
    expect(db.prepare("SELECT ums_class_id, ums_school_id, settings FROM shop_classes").all()).toEqual([{ ums_class_id: made.id, ums_school_id: "s1", settings: JSON.stringify(SETTINGS) }]);
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.ums.joinCode).toBe(made.join_code);
    const link = new URL(page.ums.joinUrl);
    expect(link.origin + link.pathname).toBe(`${UMS}/join/${made.join_code}`);
    expect(link.searchParams.get("app")).toBe("material-shop");
    expect(link.searchParams.get("return_to")).toBe("https://shop.test/api/auth/login?return=%2Fplay");
    expect(page.ums.waiting).toEqual([]);
    // The old tables that copied UMS are gone.
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    for (const old of ["teachers", "schools", "classes", "class_pupils"]) expect(tables).not.toContain(old);
  });

  it("a renamed class shows UMS's name at once: names are read live, not copied", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    umsClasses.get(cls.id)!.name = "7A Design (renamed)";
    expect((await (await api("/api/classes", token)).json()).classes[0].name).toBe("7A Design (renamed)");
    expect((await (await api(`/api/classes/${cls.id}`, token)).json()).class.name).toBe("7A Design (renamed)");
  });

  it("a pupil joins in UMS, waits, the teacher lets them in, and the pupil's games are recorded under their person id", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const p = (await session(await signIn("sam"))).token;

    // Not let in yet: no class here, and its games can't be recorded.
    expect((await (await api("/api/my-classes", p)).json()).classes).toEqual([]);
    expect((await api(`/api/my-classes/${cls.id}`, p)).status).toBe(404);

    askToJoin("sam", cls.id);
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.ums.waiting).toEqual([{ personId: "sam-w", name: "Sam Taylor", askedAt: expect.any(String) }]);
    expect((await post(`/api/classes/${cls.id}/waiting/sam-w/let-in`, token, {})).status).toBe(200);
    expect(umsClasses.get(cls.id)!.members.get("sam-w")!.status).toBe("active");

    const mine = await (await api("/api/my-classes", p)).json();
    expect(mine.classes).toEqual([{ id: cls.id, name: "7A", settings: null, tracking: true }]);
    const status = await (await api(`/api/my-classes/${cls.id}`, p)).json();
    expect(status).toMatchObject({ name: "Sam T.", class: { id: cls.id }, liveGame: null, homework: [] });
    const game = "22222222-2222-4222-8222-222222222222";
    expect((await post(`/api/my-classes/${cls.id}/plays/${game}`, p, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false })).status).toBe(200);
    expect(db.prepare("SELECT ums_class_id, person_id FROM class_plays").all()).toEqual([{ ums_class_id: cls.id, person_id: "sam-w" }]);
    // Someone not in the class can't record games in it.
    const noor = (await (await pick(await signIn("noor"), "g-school")).json()).token;
    expect((await post(`/api/my-classes/${cls.id}/plays/${game}`, noor, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false })).status).toBe(404);

    const after = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(after.pupils).toEqual([expect.objectContaining({ id: "sam-w", name: "Sam Taylor", inUms: true, games: 1, money: 50 })]);
    // Removed from the class in UMS: the class is gone for them at once, and their games stay with the class.
    umsClasses.get(cls.id)!.members.delete("sam-w");
    expect((await api(`/api/my-classes/${cls.id}`, p)).status).toBe(404);
    const games = await (await api(`/api/classes/${cls.id}/games`, token)).json();
    expect(games.games).toEqual([expect.objectContaining({ pupilId: "sam-w", pupil: "A pupil who has left the class" })]);
  });

  it("a class game: the teacher starts it for the class, only the class's pupils join, named from UMS and never stored; it's kept with the class", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);

    expect((await post("/api/sessions", p, { settings: SETTINGS, classId: cls.id, live: true })).status).toBe(401);
    const game = await post("/api/sessions", token, { settings: SETTINGS, classId: cls.id, live: true, title: "Lesson 3" });
    expect(game.status).toBe(201);
    const g = await game.json();
    expect(g).toMatchObject({ quick: false, classId: cls.id, deletedAt: null });
    expect(g).not.toHaveProperty("hostToken");
    const status = await (await api(`/api/my-classes/${cls.id}`, p)).json();
    expect(status.liveGame).toMatchObject({ code: g.code });

    // Just the code isn't enough, and nobody can join with a name.
    const anon = await fetch(`${base}/api/sessions/${g.code}/join`, { method: "POST", headers: json, body: JSON.stringify({ name: "Guest" }) });
    expect(anon.status).toBe(401);
    const noor = (await (await pick(await signIn("noor"), "g-school")).json()).token;
    expect((await post(`/api/sessions/${g.code}/join`, noor, {})).status).toBe(401);
    const sam = await post(`/api/sessions/${g.code}/join`, p, {});
    expect(sam.status).toBe(201);
    expect((await sam.json()).name).toBe("Sam T.");
    expect(db.prepare("SELECT person_id, name FROM players").all()).toEqual([{ person_id: "sam-w", name: "" }]);

    const board = await (await api(`/api/sessions/${g.code}/board`, token)).json();
    expect(board.players.map((x: { name: string }) => x.name)).toEqual(["Sam T."]);
    expect((await api(`/api/sessions/${g.code}/board`, p)).status).toBe(401);
    expect((await (await api("/api/sessions", token)).json()).sessions).toEqual([expect.objectContaining({ code: g.code, players: 1 })]);
    // Ended: kept with the class (a school's data), not deleted like a quick game.
    expect((await post(`/api/sessions/${g.code}/end`, token, {})).status).toBe(400);
    expect((await post(`/api/sessions/${g.code}/open`, token, { open: false })).status).toBe(200);
    clock += 2 * 3_600_000;
    purgeOldSessions(db, new Date(clock));
    expect(db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  it("homework: set for the UMS class, seen by its pupils, and the completion list names pupils from UMS", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);
    const due = new Date(clock + 86_400_000).toISOString();
    const hw = await (await post(`/api/classes/${cls.id}/homework`, token, { title: "Woods", settings: SETTINGS, dueAt: due })).json();
    const status = await (await api(`/api/my-classes/${cls.id}`, p)).json();
    expect(status.homework).toEqual([expect.objectContaining({ id: hw.id, status: "not-started" })]);
    const game = "66666666-6666-4666-8666-666666666666";
    expect((await post(`/api/my-classes/${cls.id}/plays/${game}`, p, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false, homework: hw.id })).status).toBe(200);
    const list = await (await api(`/api/classes/${cls.id}/homework/${hw.id}`, token)).json();
    expect(list.pupils).toEqual([expect.objectContaining({ id: "sam-w", name: "Sam Taylor", status: "started", games: 1 })]);
    expect((db.prepare("SELECT ums_class_id FROM homework").get() as { ums_class_id: string }).ums_class_id).toBe(cls.id);
  });

  it("the teacher can turn a pupil away", async () => {
    const { token } = await teacher();
    const cls = await (await post("/api/classes", token, { name: "7A" })).json();
    askToJoin("sam", cls.id);
    expect((await post(`/api/classes/${cls.id}/waiting/sam-w/turn-away`, token, {})).status).toBe(200);
    expect((await (await api(`/api/classes/${cls.id}`, token)).json()).ums.waiting).toEqual([]);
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
    const dump = JSON.stringify([db.prepare("SELECT * FROM shop_classes").all(), db.prepare("SELECT * FROM class_plays").all()]);
    expect(dump).not.toMatch(/123456|westfield\.|Sara|Omar/);
    const page = await (await api(`/api/classes/${cls.id}`, token)).json();
    expect(page.pupils.map((p: { name: string; pinCard: boolean }) => [p.name, p.pinCard])).toEqual([["Omar B", true], ["Sara A", true]]);
    const reset = await (await post(`/api/classes/${cls.id}/pupils/${page.pupils[0].id}/pin`, token, {})).json();
    expect(reset).toEqual({ name: "Omar B", username: "westfield.p1", pin: "654321" });
    expect((await post(`/api/classes/${cls.id}/pin-cards`, token, { pupils: [{ givenName: "" }] })).status).toBe(400);
  });

  it("a teacher's UMS classes made elsewhere can be added here, once", async () => {
    const { token } = await teacher();
    const list = await (await api("/api/classes", token)).json();
    expect(list.classes).toEqual([]);
    expect(list.umsClasses).toEqual([{ id: "c-7a", name: "7A Design", code: "7A-DT", school: "Westfield" }]);
    const added = await post("/api/classes", token, { umsClassId: "c-7a" });
    expect(added.status).toBe(201);
    expect(await added.json()).toMatchObject({ id: "c-7a", name: "7A Design", code: "7A-DT", ums: true });
    expect((await post("/api/classes", token, { umsClassId: "c-7a" })).status).toBe(409);
    expect((await post("/api/classes", token, { umsClassId: "not-mine" })).status).toBe(404);
    expect((await (await api("/api/classes", token)).json()).umsClasses).toEqual([]);
    // Taking it out of Materials Shop leaves the UMS class alone.
    expect((await api("/api/classes/c-7a", token, { method: "DELETE" })).status).toBe(204);
    expect((await (await api("/api/classes", token)).json()).umsClasses).toHaveLength(1);
  });

  it("there is no free plan: without the School Licence a teacher can't add a class; the trial lifts it", async () => {
    defaultPlan = "free"; // UMS's base plan, which gives nothing here
    const { token } = await teacher();
    const refused = await post("/api/classes", token, { name: "7A" });
    expect(refused.status).toBe(402);
    expect((await refused.json()).error).toMatch(/need your school's School Licence/);
    expect(umsClasses.size).toBe(0); // nothing made in UMS for a class refused here
    trialInUms("g-school");
    expect((await post("/api/classes", token, { umsClassId: "c-7a" })).status).toBe(201);
  });

  it("when UMS can't be reached, the teacher area says so: there is no stored copy to fall back on", async () => {
    const { token } = await teacher();
    await post("/api/classes", token, { umsClassId: "c-7a" });
    umsDown = true;
    const r = await api("/api/classes", token);
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/Couldn't reach the school account service/);
  });

  it("?renew=1 gives a new context token straight away", async () => {
    const { cookie, token } = await teacher();
    clock += 1000;
    const r = await (await fetch(`${base}/api/auth/session?renew=1`, { headers: { cookie } })).json();
    expect(r.token).not.toBe(token);
  });
});

describe("the classes a school's licence covers, read live from UMS", () => {
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });

  /** Leroy's classes in Materials Shop, added in the order A, B. */
  async function setUp() {
    const token = (await session(await signIn("leroy"))).token as string;
    const a = await (await post("/api/classes", token, { name: "A" })).json();
    clock += 1000;
    const b = await (await post("/api/classes", token, { name: "B" })).json();
    return { token, a: a.id as string, b: b.id as string };
  }
  const tracking = async (token: string) =>
    Object.fromEntries(((await (await api("/api/classes", token)).json()).classes as { name: string; tracking: boolean }[]).map((c) => [c.name, c.tracking]));

  it("the school's chosen classes are covered, whatever order they were added in", async () => {
    const { token, a, b } = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: [b] }] };
    expect(await tracking(token)).toEqual({ A: false, B: true });
    const r = await post(`/api/classes/${a}`, token, { settings: SETTINGS });
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/isn't one of the classes your school's licence covers.*UMS school page/);
    // The school admin changes the choice in UMS: it shows at once.
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: [a] }] };
    expect(await tracking(token)).toEqual({ A: true, B: false });
  });

  it("not chosen yet: the school's classes in the order they were added, up to the limit", async () => {
    plans.set("leroy", { ...ent("materials-shop-school", "school_licence"), features: { ...ent("materials-shop-school").features, max_classes: 1 } });
    const token = (await session(await signIn("leroy"))).token as string;
    await post("/api/classes", token, { name: "A" });
    // The limit is reached: another class would take no games, so it isn't added.
    const r = await post("/api/classes", token, { name: "B" });
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/covers 1 classes/);
    expect(await tracking(token)).toEqual({ A: true });
  });

  it("a pupil's games are recorded only in a covered class", async () => {
    const { a, b } = await setUp();
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: [a] }] };
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", a);
    inClass("sam", b);
    const mine = await (await api("/api/my-classes", p)).json();
    // B is switched off for the shop in UMS (licensed: false): its pupils don't get it here at all.
    expect(mine.classes.map((c: { name: string; tracking: boolean }) => [c.name, c.tracking])).toEqual([["A", true]]);
    const game = "44444444-4444-4444-8444-444444444444";
    expect((await post(`/api/my-classes/${b}/plays/${game}`, p, { settings: SETTINGS, money: 0, served: 0, full: 0, finished: false })).status).toBe(404);
    expect((await post(`/api/my-classes/${a}/plays/${game}`, p, { settings: SETTINGS, money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
  });

  it("a pupil in a class the school ticked for the shop in UMS has it here with no join step, even before its teacher opens it", async () => {
    await setUp();
    const p = (await session(await signIn("sam"))).token;
    const names = async () => ((await (await api("/api/my-classes", p)).json()).classes as { name: string }[]).map((c) => c.name);
    // Not chosen yet (licensed null) and never added here: not a shop class.
    expect(await names()).not.toContain("7A Design");
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: ["c-7a"] }] };
    expect(await names()).toEqual(["7A Design"]);
    const r = await post("/api/my-classes/c-7a/plays/66666666-6666-4666-8666-666666666666", p, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false });
    expect(r.status).toBe(200);
    // Its row has the school's UMS group, so it goes when UMS deletes the school (removals.mjs), as do older rows without one.
    const group = () => (db.prepare("SELECT ums_group_id AS g FROM shop_classes WHERE ums_class_id = 'c-7a'").get() as { g: string }).g;
    expect(group()).toBe("g-school");
    db.exec("UPDATE shop_classes SET ums_group_id = NULL");
    await names();
    expect(group()).toBe("g-school");
    // Taken off in UMS: gone here at once.
    licensed = { app: "material-shop", schools: [{ school_id: "s1", limit: 20, chosen: true, class_ids: [] }] };
    expect(await names()).toEqual([]);
  });

  it("the class page links a school admin to UMS's school page, and no one else", async () => {
    const { token, a } = await setUp();
    const page = async (t: string) => (await (await api(`/api/classes/${a}`, t)).json()).umsSchoolPage;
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

  it("another teacher in the school sees the class read-only, with its pupils unnamed when UMS won't show them the roster", async () => {
    const { a } = await setUp();
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", a);
    await post(`/api/my-classes/${a}/plays/55555555-5555-4555-8555-555555555555`, p, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false });
    const noor = (await (await pick(await signIn("noor"), "g-school")).json()).token;
    const school = await (await api("/api/school", noor)).json();
    expect(school.classes).toEqual(expect.arrayContaining([expect.objectContaining({ id: a, name: "Another teacher's class", mine: false, games: 1 })]));
    const page = await (await api(`/api/classes/${a}`, noor)).json();
    expect(page.class).toMatchObject({ mine: false });
    expect(page.pupils.map((x: { name: string }) => x.name)).toEqual(["Pupil 1"]);
    expect(page).not.toHaveProperty("ums");
    expect((await post(`/api/classes/${a}`, noor, { settings: SETTINGS })).status).toBe(403);
  });
});

describe("Your profile (/profile)", () => {
  beforeEach(() => {
    defaultPlan = "materials-shop-school";
  });

  it("shows a pupil their school account: account, groups with schools and roles, and classes, without storing it", async () => {
    const cookie = await signIn("sam");
    await session(cookie);
    const before = log.length;
    const r = await fetch(`${base}/api/auth/profile`, { headers: { cookie } });
    expect(r.status).toBe(200);
    const p = await r.json();
    expect(p.account).toEqual({ email: "sam@school.test", username: "sam", displayName: "Sam", locale: "en", status: "active", ...(legal ? { legal } : {}) });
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

  it("lists everything the database holds about the person (game data only), and nobody else's", async () => {
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);
    const game = "11111111-1111-4111-8111-111111111111";
    const play = await post(`/api/my-classes/${cls.id}/plays/${game}`, p, {
      settings: SETTINGS,
      money: 75,
      served: 2,
      full: 1,
      finished: false,
      answers: [{ j: "kettle", m: "steel", c: "metals", o: "full" }, { j: "chair", m: "pine", c: "woods", o: "partial" }],
    });
    expect(play.status).toBe(200);

    const mine = await (await api("/api/me/data", p)).json();
    expect(mine.id).toBe("sam-w");
    expect(mine.provider).toBe("ums");
    expect(mine.teacher).toBeNull();
    expect(mine.signIns).toHaveLength(1);
    expect(mine.classes).toHaveLength(1);
    expect(mine.classes[0].className).toBe("7A"); // from UMS, for this page
    expect(mine.classes[0].games[0]).toMatchObject({ money: 75, served: 2, full: 1, finished: false, answers: 2, homework: null, settings: { mode: "day", difficulty: "standard" } });
    expect(JSON.stringify(mine)).not.toMatch(/token|hash|pupilId/i);

    await post("/api/sessions", t, { settings: SETTINGS, classId: cls.id });
    const teacher = await (await api("/api/me/data", t)).json();
    expect(teacher.teacher.games).toEqual([expect.objectContaining({ className: "7A", players: 0 })]);
    expect(teacher.classes).toEqual([]);
  });
});

describe("plans from UMS", () => {
  /** A fresh context token for `account` (as the browser gets one every 15 minutes). */
  const tokenFor = async (cookie: string) => {
    clock += 16 * 60_000;
    return (await session(cookie)).token as string;
  };

  it("a teacher has no plan until the school's licence (or its trial) in UMS; its end pauses classes, nothing deleted", async () => {
    const cookie = await signIn("leroy");
    let t = (await session(cookie)).token;
    expect((await (await api("/api/teacher/me", t)).json()).licence).toMatchObject({ plan: "none", active: false, limits: { classes: 0, history: false, liveGames: false } });
    expect((await post("/api/classes", t, { name: "7A" })).status).toBe(402);

    trialInUms("g-school");
    expect((await (await api("/api/teacher/me", t)).json()).licence).toMatchObject({ plan: "school", trial: true });
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    expect((await post("/api/classes", t, { name: "7B" })).status).toBe(201);
    expect((await api(`/api/classes/${cls.id}/games`, t)).status).toBe(200);

    // The trial ends in UMS: the next request sees it. Classes paused, nothing deleted.
    for (const x of ACCOUNT_GROUPS()) plans.delete(x.person);
    t = await tokenFor(cookie);
    const me = await (await api("/api/teacher/me", t)).json();
    expect(me.licence).toMatchObject({ plan: "none", trial: false });
    const list = await (await api("/api/classes", t)).json();
    expect(list.classes.map((c: { tracking: boolean }) => c.tracking)).toEqual([false, false]);
    expect((await api(`/api/classes/${cls.id}/games`, t)).status).toBe(402);
    expect(db.prepare("SELECT count(*) AS n FROM shop_classes").get()).toEqual({ n: 2 });
  });

  it("this site sells nothing: no billing, trial or checkout routes", async () => {
    const t = (await session(await signIn("leroy"))).token;
    expect((await api("/api/billing/status", t)).status).toBe(404);
    for (const what of ["trial", "checkout"]) expect((await post(`/api/billing/${what}`, t, { plan: "school" })).status).toBe(404);
    expect(log.some((l) => /\/(trial|checkout|subscription)$/.test(new URL(l.url).pathname))).toBe(false);
  });

  it("asks UMS on every request (nothing stored), and never trusts the browser", async () => {
    const t = (await session(await signIn("leroy"))).token;
    const before = entCalls;
    for (let i = 0; i < 3; i++) await api("/api/teacher/me", t);
    expect(entCalls).toBe(before + 3);
    // A plan in the request body is ignored: only UMS's answer counts.
    expect((await post("/api/classes", t, { name: "7A", plan: "school" })).status).toBe(402);
    // The plan changes in UMS: the very next request has it.
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    expect((await (await api("/api/teacher/me", t)).json()).licence.plan).toBe("school");
  });

  it("a school's trial in UMS covers every teacher in the group", async () => {
    trialInUms("g-school");
    const noor = (await (await pick(await signIn("noor"), "g-school")).json()).token;
    const me = await (await api("/api/teacher/me", noor)).json();
    expect(me).toMatchObject({ licence: { plan: "school", trial: true, school: { name: "Westfield" } }, school: { name: "Westfield" } });
  });

  it("a teacher covered by their school's licence sees it; there are no licence codes or admin teacher lists", async () => {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    expect((await (await api("/api/teacher/me", t)).json()).licence).toMatchObject({ plan: "school", ums: { source: "school_licence" } });
    expect((await post("/api/teacher/redeem", t, { code: "ABCD-EFGH-JKLM" })).status).toBe(404);
    for (const p of ["/api/admin/codes", "/api/admin/teachers"]) expect((await api(p, t)).status).toBe(404);
  });

  it("an old Teacher plan answer from UMS counts as the School Licence's features, never as a plan of its own", async () => {
    plans.set("leroy", ent("materials-shop-teacher-paid", "personal"));
    const t = (await session(await signIn("leroy"))).token;
    expect((await (await api("/api/teacher/me", t)).json()).licence.plan).toBe("school");
  });

  it("a pupil's games are checked against the school's plan with the pupil's own token, the teacher needn't be signed in", async () => {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    plans.set("sam-w", ent("materials-shop-school", "school_licence"));
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);
    expect((await (await api("/api/my-classes", p)).json()).classes[0].tracking).toBe(true);
    plans.delete("sam-w"); // the school's licence ends
    expect((await (await api("/api/my-classes", p)).json()).classes[0].tracking).toBe(false);
  });
});

describe("UK design rules: ways in, time limit, notice", () => {
  const authPost = (path: string, cookie: string, body: unknown = {}) => fetch(`${base}/api/auth/${path}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  const left = async (cookie: string) => (await fetch(`${base}/api/auth/left`, { headers: { cookie } })).json();
  const HOUR = 3_600_000;

  it("nobody new signs in while UMS has school accounts off or doesn't answer", async () => {
    const cookie = await signIn("sam");
    const start = await fetch(`${base}/api/auth/login`, { redirect: "manual" });
    const state = new URL(start.headers.get("location")!).searchParams.get("state");
    const login = async () => (await fetch(`${base}/api/auth/login`, { redirect: "manual" })).headers.get("location");
    schoolOpen = answering = false;
    expect(await login()).toBe("/?signin_error=unreachable");
    expect((await session(cookie)).state).toBe("signed_in"); // those in stay in while UMS is silent
    answering = true;
    expect(await login()).toBe("/?signin_error=closed");
    const back = await fetch(`${base}/api/auth/callback?code=x&state=${state}`, { redirect: "manual" });
    expect(back.headers.get("location")).toBe("/?signin_error=closed");
    expect(await session(cookie)).toEqual({ state: "signed_out", ended: true, why: "closed" });
    expect(endedSessions.has("sam")).toBe(true);
  });

  it("signs people out after 2 hours unused, here and at Keycloak; the page's own requests aren't use", async () => {
    const cookie = await signIn("sam");
    expect(await left(cookie)).toEqual({ left_s: 7200 });
    clock += HOUR;
    await session(cookie);
    expect(await left(cookie)).toEqual({ left_s: 3600 });
    expect((await authPost("used", cookie, { idle_s: 600 })).status).toBe(200); // last used 10 minutes ago
    expect(await left(cookie)).toEqual({ left_s: 6600 });
    expect((await authPost("used", cookie, { idle_s: 1800 })).status).toBe(200); // never moves it back
    expect(await left(cookie)).toEqual({ left_s: 6600 });
    expect((await authPost("used", cookie, { idle_s: -5 })).status).toBe(400);
    clock += 2 * HOUR;
    expect(await left(cookie)).toEqual({ left_s: 0, ended: "idle" });
    expect(endedSessions.has("sam")).toBe(true);
    expect(await session(cookie)).toEqual({ state: "signed_out" });
    expect((await authPost("used", cookie, { idle_s: 0 })).status).toBe(401);
  });

  it("the tidy-up signs out those whose browser is gone too", async () => {
    await signIn("sam");
    clock += 2 * HOUR;
    await server.purge();
    expect(endedSessions.has("sam")).toBe(true);
    expect(db.prepare("SELECT count(*) AS n FROM ums_sessions").get()).toEqual({ n: 0 });
  });

  it("the notice is for pupils, at every sign-in, until they press OK", async () => {
    notice = true;
    const cookie = await signIn("sam");
    expect((await session(cookie)).notice).toBe(true);
    expect((await authPost("notice", cookie)).status).toBe(200);
    expect((await session(cookie)).notice).toBe(false);
    expect((await session(await signIn("sam"))).notice).toBe(true);
    expect((await session(await signIn("leroy"))).notice).toBe(false);
  });

  it("classes without a school don't come in with a school account", async () => {
    noSchool = true;
    const start = await fetch(`${base}/api/auth/login`, { redirect: "manual" });
    const to = new URL(start.headers.get("location")!);
    pendingCodes.set("c", { account: "leroy", challenge: to.searchParams.get("code_challenge")!, redirect: to.searchParams.get("redirect_uri")!, nonce: to.searchParams.get("nonce") });
    const back = await fetch(`${base}/api/auth/callback?code=c&state=${to.searchParams.get("state")}`, { redirect: "manual" });
    expect(back.headers.get("location")).toMatch(/^\/\?signin_error=/);
    expect(db.prepare("SELECT count(*) AS n FROM ums_sessions WHERE context_token IS NOT NULL").get()).toEqual({ n: 0 });
  });
});

describe("a class game's scores and places are the school's choice", () => {
  it("off by default; a change in UMS shows on the board, places only with leaderboards", async () => {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    const g = await (await post("/api/sessions", t, { settings: SETTINGS, classId: cls.id, live: true, scores: true })).json();
    expect(g).toMatchObject({ scores: false, ranks: false }); // a teacher can't turn them on
    const shown = async (settings: Record<string, unknown>) => {
      schoolSettings = settings;
      clock += 60_000;
      const b = await (await api(`/api/sessions/${g.code}/board`, t)).json();
      return [b.session.scores, b.session.ranks];
    };
    expect(await shown({ leaderboards: true })).toEqual([true, false]);
    expect(await shown({ leaderboards: true, rankings: true })).toEqual([true, true]);
    expect(await shown({ leaderboards: false, rankings: true })).toEqual([false, false]);
  });
});

describe("deleting in step with UMS", () => {
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  /** Leroy's class with a live game Sam has joined. */
  async function classWithSam() {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    const p = (await session(await signIn("sam"))).token;
    inClass("sam", cls.id);
    const g = await (await post("/api/sessions", t, { settings: SETTINGS, classId: cls.id, live: true })).json();
    expect((await post(`/api/sessions/${g.code}/join`, p, {})).status).toBe(201);
    return cls.id as string;
  }

  it("a deleted person's games, places and sign-in go; the class stays; what went is on record without names", async () => {
    await classWithSam();
    changes = [{ id: 1, change: "archived", person_id: "x" }, { id: 2, change: "archived", person_id: "y" }, { id: 3, change: "removed", person_id: "sam-w" }];
    await server.removals.check();
    expect([count("players"), count("sessions"), count("shop_classes")]).toEqual([0, 1, 1]);
    expect(db.prepare("SELECT person_id FROM ums_sessions").all()).toEqual([{ person_id: "leroy" }]);
    expect(db.prepare("SELECT action, target FROM audit_log").all()).toEqual([{ action: "delete.person", target: "sam-w" }]);
  });

  it("a deleted class or school takes everything in it", async () => {
    const id = await classWithSam();
    changes = [{ id: 1, change: "class_removed", class_id: id, person_id: "leroy" }];
    await server.removals.check();
    expect([count("players"), count("sessions"), count("shop_classes")]).toEqual([0, 0, 0]);
    expect(count("ums_sessions")).toBe(2);
    await classWithSam();
    const grp = (db.prepare("SELECT ums_group_id AS g FROM shop_classes").get() as { g: string }).g;
    changes = [{ id: 2, change: "group_removed", group_id: grp, person_id: "nobody" }];
    await server.removals.check();
    expect([count("players"), count("sessions"), count("shop_classes"), count("ums_sessions")]).toEqual([0, 0, 0, 0]);
  });

  it("an archived person is signed out once and keeps their games", async () => {
    await classWithSam();
    changes = [{ id: 1, change: "archived", person_id: "sam-w" }];
    await server.removals.check();
    expect([count("players"), count("ums_sessions")]).toEqual([1, 1]);
    await signIn("sam"); // let back in
    await server.removals.check();
    expect(count("ums_sessions")).toBe(2);
  });

  it("an old backup put back answers nobody until UMS's list has been read", async () => {
    db.prepare("INSERT INTO settings (key, value) VALUES ('ums_removals_checked_at', ?)").run(new Date(clock - 3 * 3_600_000).toISOString());
    server.close();
    server = createApiServer({ db, fetchImpl: fake, now: () => new Date(clock), appOrigin: CFG.appOrigin, ums: CFG, flows: fixedFlows() });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    changesDown = true;
    await server.removals.check();
    expect((await fetch(`${base}/api/auth/session`)).status).toBe(503);
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    changesDown = false;
    await server.removals.check();
    expect((await fetch(`${base}/api/auth/session`)).status).toBe(200);
  });
});

describe("when a school's agreement has ended, or not begun", () => {
  async function classWithSam() {
    plans.set("leroy", ent("materials-shop-school", "school_licence"));
    const t = (await session(await signIn("leroy"))).token;
    const cls = await (await post("/api/classes", t, { name: "7A" })).json();
    inClass("sam", cls.id);
    return cls.id as string;
  }

  it("ended: everything can still be looked at and nothing changed, by teacher or pupil", async () => {
    const id = await classWithSam();
    data = "read_only";
    plans.clear(); // the licence went with the agreement
    const cookie = await signIn("leroy");
    const s1 = await session(cookie);
    expect(s1.data).toBe("read_only");
    expect((await api("/api/classes", s1.token)).status).toBe(200);
    expect((await api(`/api/classes/${id}`, s1.token)).status).toBe(200);
    for (const [path, body] of [["/api/classes", { name: "8B" }], [`/api/classes/${id}`, { settings: SETTINGS }], ["/api/sessions", { settings: SETTINGS, classId: id, live: true }]] as const) {
      const r = await post(path, s1.token, body);
      expect([path, r.status, (await r.json()).code]).toEqual([path, 403, "school_read_only"]);
    }
    const p = (await session(await signIn("sam"))).token;
    const r = await post(`/api/my-classes/${id}/plays/44444444-4444-4444-8444-444444444444`, p, { settings: SETTINGS, money: 0, served: 0, full: 0, finished: false });
    expect(r.status).toBe(403);
  });

  it("not begun: a teacher can set up, and a pupil has no class here", async () => {
    const id = await classWithSam();
    data = "none";
    const p = (await session(await signIn("sam"))).token;
    expect(await (await api("/api/my-classes", p)).json()).toEqual({ classes: [] });
    const r = await api(`/api/my-classes/${id}`, p);
    expect([r.status, (await r.json()).code]).toEqual([403, "no_agreement"]);
    expect((await api("/api/classes", (await session(await signIn("leroy"))).token)).status).toBe(200);
  });
});

describe("what UMS wants people to see at sign-in", () => {
  it("a pupil who hasn't seen the privacy notice goes to UMS's page and back; only to UMS", async () => {
    contextExtra = { pupil_notice: { needs_showing: true, show_url: `${UMS}/notice/abc`, parent_can_see: true } };
    const cookie = await signIn("sam", `${UMS}/notice/abc?return_to=${encodeURIComponent("https://shop.test/")}`);
    expect(await session(cookie)).toMatchObject({ state: "signed_in", parentCanSee: true });
    contextExtra = { pupil_notice: { needs_showing: true, show_url: "https://evil.test/notice" } };
    const again = await signIn("sam", "/");
    expect((await session(again)).parentCanSee).toBe(false);
  });

  it("terms to agree to come first", async () => {
    legal = { needs_acceptance: true, accept_url: `${UMS}/legal/accept` };
    await signIn("leroy", `${UMS}/legal/accept?app=material-shop&return_to=${encodeURIComponent("https://shop.test/")}`);
  });

  it("someone in several groups gets the page to go to when they pick one", async () => {
    contextExtra = { pupil_notice: { needs_showing: true, show_url: `${UMS}/notice/abc` } };
    const r = await (await pick(await signIn("noor"), "g-school")).json();
    expect(r.go).toBe(`${UMS}/notice/abc?return_to=${encodeURIComponent("https://shop.test/")}`);
  });

  it("UMS's own notices are given until the page says they were shown, then UMS is told", async () => {
    contextExtra = { notices: [{ id: "n1", text: "Your password was changed." }] };
    const cookie = await signIn("sam");
    expect((await session(cookie)).messages).toEqual([{ id: "n1", text: "Your password was changed." }]);
    expect((await fetch(`${base}/api/auth/messages`, { method: "POST", headers: { cookie } })).status).toBe(200);
    expect(await session(cookie)).not.toHaveProperty("messages");
    expect(log.find((l) => l.url === `${UMS}/v1/me/notices/seen`)?.body).toBe('{"ids":["n1"]}');
  });
});

describe("UMS's export of a school's work", () => {
  let jti = 0;
  const ask = (over: Record<string, unknown> = {}, how: Parameters<typeof jwt>[1] = {}) =>
    fetch(`${base}/api/ums/export`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ request: jwt({ iss: UMS, aud: AUD, sub: "leroy", grp: "g-school", scope: "school", iat: s(clock), nbf: s(clock), exp: s(clock) + 300, jti: `x${++jti}`, ...over }, { typ: "app-export+jwt", ...how }) }),
    });

  async function played() {
    defaultPlan = "materials-shop-school";
    const t = (await session(await signIn("leroy"))).token;
    const id = (await (await post("/api/classes", t, { name: "7A" })).json()).id as string;
    inClass("sam", id);
    const p = (await session(await signIn("sam"))).token;
    expect((await post(`/api/my-classes/${id}/plays/44444444-4444-4444-8444-444444444444`, p, { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false })).status).toBe(200);
    return { id, t };
  }

  it("a school's classes with their games, by id and with no names, and it goes on record", async () => {
    const { id } = await played();
    const r = await ask();
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toMatchObject({ app: "material-shop", classes: [{ class_id: id, games: [{ person_id: "sam-w", money: 50, served: 1 }] }] });
    expect(JSON.stringify(body)).not.toMatch(/Sam|Taylor|Leroy|Salih/);
    expect(db.prepare("SELECT actor, action, target, counts FROM audit_log").all()).toEqual([{ actor: "leroy", action: "export.school", target: "g-school", counts: '{"classes":1}' }]);
    expect((await (await ask({ grp: "g-other" })).json()).classes).toEqual([]);
  });

  it("a teacher's classes hold only the pupils UMS names", async () => {
    const { id } = await played();
    const games = async (pupils: string[]) => (await (await ask({ scope: "classes", classes: [{ id, pupils }] })).json()).classes[0].games.length;
    expect([await games(["sam-w"]), await games(["someone-else"])]).toEqual([1, 0]);
  });

  it("only UMS's own request opens it, and once", async () => {
    const { t } = await played();
    expect((await fetch(`${base}/api/ums/export`, { method: "POST", headers: json, body: JSON.stringify({ request: t }) })).status).toBe(401); // a sign-in token isn't one
    expect((await ask({}, { key: OTHER.privateKey })).status).toBe(401);
    expect((await ask({ aud: "maths-ranger" })).status).toBe(401);
    expect((await ask({ exp: s(clock) + 3600 })).status).toBe(400);
    expect((await ask({ scope: "classes" })).status).toBe(400);
    expect((await ask({ jti: "same" })).status).toBe(200);
    expect((await ask({ jti: "same" })).status).toBe(409);
    expect((await api("/api/teacher/me", jwt(claims({ sub: "leroy", iat: s(clock), nbf: s(clock), exp: s(clock) + 300 }), { typ: "app-export+jwt" }))).status).toBe(401); // nor the other way round
  });
});

describe("UMS answers remembered for a few seconds, in memory only", () => {
  it("asks UMS once for the same question within the memo time, again after it, and at once after a write", async () => {
    const calls: string[] = [];
    let t = 0;
    const f = (async (u: string) => {
      calls.push(new URL(u).pathname);
      return Response.json({ classes: [] });
    }) as unknown as typeof fetch;
    const umsApi = createUmsApi({ fetchImpl: f, now: () => new Date(t) }, { umsOrigin: UMS, memoSeconds: 20 });
    await umsApi.myClasses("tok");
    await umsApi.myClasses("tok");
    expect(calls).toHaveLength(1);
    await umsApi.myClasses("other");
    expect(calls).toHaveLength(2);
    t += 21_000;
    await umsApi.myClasses("tok");
    expect(calls).toHaveLength(3);
    umsApi.forget("tok");
    await umsApi.myClasses("tok");
    expect(calls).toHaveLength(4);
  });
});

describe("UMS is the only sign-in", () => {
  it("the API won't start without UMS's settings", () => {
    expect(() => createApiServer({ db: openDb(":memory:") } as unknown as Parameters<typeof createApiServer>[0])).toThrow(/UMS settings/);
  });
});
