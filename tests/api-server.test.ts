import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer, parseFlag } from "../server/api.mjs";
import { SCHEMA_VERSION, openDb } from "../server/db.mjs";
import { retire, survey } from "../server/retire-legacy.mjs";

const good = { jobId: "sketch-paper", matId: "cartridge-paper", propId: "textured-surface", outcome: "partial", contentVersion: "1.2.0", reason: "wrong-reason" };

// UMS context tokens, signed with a test key: a teacher and a pupil.
const UMS = "https://ums.test";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub: string, caps: unknown[]) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "RS256", typ: "at+jwt", kid: "k1" })}.${b64({ iss: UMS, aud: "material-shop", sub, grp: "g1", caps, iat: now, nbf: now, exp: now + 900, jti: sub })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url")}`;
}
const TEACHER = token("t1", [{ r: "teacher", school: "s1", classes: [] }]);
const PUPIL = token("p1", [{ r: "pupil", school: "s1", classes: [] }]);
const fakeUms = (async (url: string) => (String(url).endsWith("/.well-known/jwks.json") ? Response.json({ keys: [jwk] }) : new Response(null, { status: 404 }))) as typeof fetch;
const UMS_CFG = { issuer: "https://auth.test", clientId: "material-shop", clientSecret: "x", umsOrigin: UMS, umsIssuer: UMS, audience: "material-shop", appOrigin: "https://shop.test", adminPersonIds: [] };

let db: DatabaseSync;
let base: string;
let close: () => void;

beforeEach(async () => {
  db = openDb(":memory:");
  const server = createApiServer({ db, fetchImpl: fakeUms, ums: UMS_CFG });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    server.close();
    db.close();
  };
});
afterEach(() => close());

const post = (path: string, body: unknown, bearer?: string) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });

describe("database", () => {
  it("creates the schema in a file and reopens it without migrating again", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "db-")), "t.db");
    const a = openDb(file);
    expect(a.prepare("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
    a.prepare("INSERT INTO flags (id, at, job_id, mat_id, prop_id, outcome, content_version) VALUES ('x', 't', 'j', 'm', 'p', 'lost', '1.0.0')").run();
    a.close();
    const b = openDb(file);
    expect(b.prepare("SELECT count(*) AS n FROM flags").get()).toEqual({ n: 1 });
    b.close();
  });
});

describe("flags", () => {
  it("checks flags", () => {
    expect(parseFlag(good).error).toBeUndefined();
    expect(parseFlag({ ...good, jobId: "../etc" }).error).toBeTruthy();
    expect(parseFlag({ ...good, outcome: "win" }).error).toBeTruthy();
    expect(parseFlag({ ...good, reason: "My name is Sam" }).error).toBeTruthy(); // fixed choices only
    expect(parseFlag({ ...good, reason: undefined }).error).toBeTruthy();
    expect(parseFlag("x").error).toBeTruthy();
  });

  it("stores a flag from anyone and lists it only for teachers", async () => {
    const r = await post("/api/flags", { ...good, comment: "I'm Sam from 9C" });
    expect(r.status).toBe(201);
    const { id } = await r.json();
    // A typed comment is never stored.
    expect(db.prepare("SELECT id, job_id, reason, comment FROM flags").get()).toEqual({ id, job_id: "sketch-paper", reason: "wrong-reason", comment: "" });

    expect((await fetch(`${base}/api/flags`)).status).toBe(401);
    expect((await fetch(`${base}/api/flags`, { headers: { Authorization: `Bearer ${PUPIL}` } })).status).toBe(401);
    const list = await (await fetch(`${base}/api/flags`, { headers: { Authorization: `Bearer ${TEACHER}` } })).json();
    expect(list.flags).toHaveLength(1);
    expect(list.flags[0].checkedAt).toBeNull();

    expect((await post(`/api/flags/${id}/checked`, {}, PUPIL)).status).toBe(401);
    expect((await post(`/api/flags/${id}/checked`, {}, TEACHER)).status).toBe(200);
    expect((await post("/api/flags/00000000-0000-4000-8000-000000000000/checked", {}, TEACHER)).status).toBe(404);
    const after = await (await fetch(`${base}/api/flags`, { headers: { Authorization: `Bearer ${TEACHER}` } })).json();
    expect(after.flags[0].checkedAt).toEqual(expect.any(String));
    await post(`/api/flags/${id}/checked`, { checked: false }, TEACHER);
    const undone = await (await fetch(`${base}/api/flags`, { headers: { Authorization: `Bearer ${TEACHER}` } })).json();
    expect(undone.flags[0].checkedAt).toBeNull();
  });

  it("rejects bad and oversized bodies, and limits each address", async () => {
    expect((await post("/api/flags", { ...good, matId: "Bad Id" })).status).toBe(400);
    expect((await post("/api/flags", { ...good, jobId: "x".repeat(5000) })).status).toBe(413);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post("/api/flags", good)).status;
    expect(last).toBe(429);
  });
});

describe("clean-up of data from before school accounts (retire-legacy.mjs)", () => {
  it("deletes email-only teachers, old classes, guest pupils and quick games; clears emails; keeps school data", () => {
    const at = "2026-12-01T00:00:00Z";
    const ins = (sql: string, ...v: (string | number | null)[]) => db.prepare(sql).run(...v);
    ins("INSERT INTO teachers (id, email, password_hash, dino_sub, name, created_at, trial_ends_at) VALUES ('t-email', 'a@b.test', 'scrypt$x$y', NULL, 'Email Only', ?, ?)", at, at);
    ins("INSERT INTO teachers (id, email, password_hash, dino_sub, name, created_at, trial_ends_at) VALUES ('t-mapped', 'c@d.test', 'scrypt$x$y', 'person-1', 'Mapped', ?, ?)", at, at);
    ins("INSERT INTO classes (id, teacher_id, name, code, created_at) VALUES ('c-email', 't-email', 'Old', 'AAAAAA', ?)", at);
    ins("INSERT INTO classes (id, teacher_id, name, code, created_at) VALUES ('c-old', 't-mapped', 'Old 2', 'BBBBBB', ?)", at);
    ins("INSERT INTO classes (id, teacher_id, name, code, created_at, ums_class_id) VALUES ('c-ums', 't-mapped', 'UMS', 'CCCCCC', ?, 'uc-1')", at);
    ins("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('p-guest-old', 'c-old', 'h', NULL, 'Guest', ?)", at);
    ins("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('p-guest-ums', 'c-ums', 'h', NULL, 'Guest 2', ?)", at);
    ins("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('p-ums', 'c-ums', 'h', 'person-2', 'Sam T.', ?)", at);
    ins("INSERT INTO class_plays (pupil_id, game_id, settings, started_at, updated_at) VALUES ('p-guest-old', 'g1', '{}', ?, ?)", at, at);
    ins("INSERT INTO class_plays (pupil_id, game_id, settings, started_at, updated_at) VALUES ('p-ums', 'g2', '{}', ?, ?)", at, at);
    ins("INSERT INTO sessions (id, code, owner_sub, settings, created_at, closes_at, class_id) VALUES ('s-quick', 'DDDDDD', 't-mapped', '{}', ?, ?, NULL)", at, at);
    ins("INSERT INTO sessions (id, code, owner_sub, settings, created_at, closes_at, class_id) VALUES ('s-old', 'EEEEEE', 't-mapped', '{}', ?, ?, 'c-old')", at, at);
    ins("INSERT INTO sessions (id, code, owner_sub, settings, created_at, closes_at, class_id) VALUES ('s-ums', 'FFFFFF', 't-mapped', '{}', ?, ?, 'c-ums')", at, at);
    ins("INSERT INTO flags (id, at, job_id, mat_id, prop_id, outcome, content_version, comment) VALUES ('f1', ?, 'j', 'm', 'p', 'lost', '1.0.0', 'typed')", at);

    const s = survey(db);
    expect(s.teachersToDelete.map((t) => t.id)).toEqual(["t-email"]);
    expect(s).toMatchObject({ emailsToClear: 2, legacyClasses: 2, legacyClassPupils: 1, legacyClassGames: 1, guestPupilsInUmsClasses: 1, quickGames: 1, flagComments: 1 });

    retire(db);
    const ids = (table: string, col = "id") => (db.prepare(`SELECT ${col} AS id FROM ${table} ORDER BY 1`).all() as { id: string }[]).map((r) => r.id);
    expect(ids("teachers")).toEqual(["t-mapped"]);
    expect(db.prepare("SELECT email, password_hash FROM teachers").get()).toEqual({ email: null, password_hash: null });
    expect(ids("classes")).toEqual(["c-ums"]);
    expect(ids("class_pupils")).toEqual(["p-ums"]);
    expect(ids("class_plays", "game_id")).toEqual(["g2"]);
    expect(ids("sessions")).toEqual(["s-ums"]);
    expect(db.prepare("SELECT comment FROM flags").get()).toEqual({ comment: "typed" }); // kept until asked
    retire(db, { clearFlagComments: true });
    expect(db.prepare("SELECT comment FROM flags").get()).toEqual({ comment: "" });
  });

  it("the upgrade drops Paddle's records, licence codes and old sign-in tokens", () => {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    for (const gone of ["billing_events", "subscriptions", "codes", "code_redemptions", "auth_tokens", "reset_tokens"]) expect(tables).not.toContain(gone);
    const cols = (db.prepare("PRAGMA table_info(teachers)").all() as { name: string }[]).map((r) => r.name);
    expect(cols).not.toContain("pending_school_name");
    expect(cols).not.toContain("ums_teacher_trial_used");
  });
});
