import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer, parseFlag } from "../server/api.mjs";
import { SCHEMA_VERSION, openDb } from "../server/db.mjs";

const good = { jobId: "sketch-paper", matId: "cartridge-paper", propId: "textured-surface", outcome: "partial", contentVersion: "1.2.0", comment: " I think texture matters " };

const dino = (async (_url: string, init?: RequestInit) => {
  const auth = new Headers(init?.headers).get("authorization");
  if (auth === "Bearer teacher") return Response.json({ sub: "t1", roles: ["teacher"] });
  if (auth === "Bearer pupil") return Response.json({ sub: "p1", roles: ["pupil"] });
  return new Response(null, { status: 401 });
}) as typeof fetch;

let db: DatabaseSync;
let base: string;
let close: () => void;

beforeEach(async () => {
  db = openDb(":memory:");
  const server = createApiServer({ db, dinoOrigin: "https://dino.test", fetchImpl: dino });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    server.close();
    db.close();
  };
});
afterEach(() => close());

const post = (path: string, body: unknown, token?: string) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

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
    expect(parseFlag("x").error).toBeTruthy();
  });

  it("stores a flag from anyone and lists it only for teachers", async () => {
    const r = await post("/api/flags", good);
    expect(r.status).toBe(201);
    const { id } = await r.json();
    expect(db.prepare("SELECT id, job_id, comment FROM flags").get()).toEqual({ id, job_id: "sketch-paper", comment: "I think texture matters" });

    expect((await fetch(`${base}/api/flags`)).status).toBe(401);
    expect((await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer pupil" } })).status).toBe(401);
    const list = await (await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer teacher" } })).json();
    expect(list.flags).toHaveLength(1);
    expect(list.flags[0].checkedAt).toBeNull();

    expect((await post(`/api/flags/${id}/checked`, {}, "pupil")).status).toBe(401);
    expect((await post(`/api/flags/${id}/checked`, {}, "teacher")).status).toBe(200);
    expect((await post("/api/flags/00000000-0000-4000-8000-000000000000/checked", {}, "teacher")).status).toBe(404);
    const after = await (await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer teacher" } })).json();
    expect(after.flags[0].checkedAt).toEqual(expect.any(String));
    await post(`/api/flags/${id}/checked`, { checked: false }, "teacher");
    const undone = await (await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer teacher" } })).json();
    expect(undone.flags[0].checkedAt).toBeNull();
  });

  it("rejects bad and oversized bodies, and limits each address", async () => {
    expect((await post("/api/flags", { ...good, matId: "Bad Id" })).status).toBe(400);
    expect((await post("/api/flags", { ...good, comment: "x".repeat(5000) })).status).toBe(413);
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post("/api/flags", good)).status;
    expect(last).toBe(429);
  });
});
