import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer, parseFlag } from "../server/api.mjs";
import { fixedFlows } from "../server/flows.mjs";
import { SCHEMA_VERSION, openDb } from "../server/db.mjs";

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
  const server = createApiServer({ db, fetchImpl: fakeUms, ums: UMS_CFG, flows: fixedFlows() });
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
    for (let i = 0; i < 121; i++) last = (await post("/api/flags", good)).status;
    expect(last).toBe(429);
  });
});

describe("the upgrade to UMS as the only source of school data (migration 15)", () => {
  it("drops every copy of UMS data (teachers, schools, classes, pupils) and the old games; keeps flags (without typed comments) and sign-ins", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "ms-")), "old.db");
    const old = openDb(file, { upTo: 14 });
    const at = "2026-12-01T00:00:00Z";
    const ins = (sql: string, ...v: (string | number | null)[]) => old.prepare(sql).run(...v);
    ins("INSERT INTO teachers (id, dino_sub, name, created_at, trial_ends_at) VALUES ('t1', 'person-1', 'Leroy Salih', ?, ?)", at, at);
    ins("INSERT INTO classes (id, teacher_id, name, code, created_at, ums_class_id) VALUES ('c1', 't1', '7A', 'CCCCCC', ?, 'uc-1')", at);
    ins("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES ('p1', 'c1', 'h', 'person-2', 'Sam T.', ?)", at);
    ins("INSERT INTO class_plays (pupil_id, game_id, settings, started_at, updated_at) VALUES ('p1', 'g1', '{}', ?, ?)", at, at);
    ins("INSERT INTO flags (id, at, job_id, mat_id, prop_id, outcome, content_version, comment) VALUES ('f1', ?, 'j', 'm', 'p', 'lost', '1.0.0', 'typed')", at);
    ins("INSERT INTO ums_sessions (id_hash, created_at, last_used_at) VALUES ('s1', ?, ?)", at, at);
    old.close();

    const upgraded = openDb(file);
    const tables = (upgraded.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    for (const gone of ["teachers", "schools", "classes", "class_pupils", "billing_events", "subscriptions", "codes", "auth_tokens"]) expect(tables).not.toContain(gone);
    for (const kept of ["shop_classes", "class_plays", "homework", "sessions", "players", "plays", "flags", "ums_sessions"]) expect(tables).toContain(kept);
    expect(upgraded.prepare("SELECT count(*) AS n FROM class_plays").get()).toEqual({ n: 0 });
    expect(upgraded.prepare("SELECT id, comment FROM flags").all()).toEqual([{ id: "f1", comment: "" }]);
    expect(upgraded.prepare("SELECT count(*) AS n FROM ums_sessions").get()).toEqual({ n: 1 });
    // No column anywhere can hold a name: only UMS ids and game data.
    for (const t of ["shop_classes", "class_plays", "homework", "sessions"]) {
      const cols = (upgraded.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);
      expect(cols.filter((c) => /name|email|teacher|pupil_id/.test(c))).toEqual([]);
    }
    upgraded.close();
  });
});
