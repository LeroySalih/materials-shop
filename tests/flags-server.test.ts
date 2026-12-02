import { mkdtemp, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFlagsServer, parseFlag } from "../server/flags.mjs";

const good = { jobId: "sketch-paper", matId: "cartridge-paper", propId: "textured-surface", outcome: "partial", contentVersion: "1.2.0", comment: " I think texture matters " };

const dino = (async (_url: string, init?: RequestInit) => {
  const auth = new Headers(init?.headers).get("authorization");
  if (auth === "Bearer teacher") return Response.json({ sub: "t1", roles: ["teacher"] });
  if (auth === "Bearer pupil") return Response.json({ sub: "p1", roles: ["pupil"] });
  return new Response(null, { status: 401 });
}) as typeof fetch;

let dir: string;
let base: string;
let close: () => void;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "flags-"));
  const server = createFlagsServer({ dataDir: dir, dinoOrigin: "https://dino.test", fetchImpl: dino });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
afterEach(() => close());

const post = (path: string, body: unknown, token?: string) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

describe("flags service", () => {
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
    const line = JSON.parse((await readFile(join(dir, "flags.jsonl"), "utf8")).trim());
    expect(line).toMatchObject({ id, jobId: "sketch-paper", comment: "I think texture matters" });

    expect((await fetch(`${base}/api/flags`)).status).toBe(401);
    expect((await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer pupil" } })).status).toBe(401);
    const list = await (await fetch(`${base}/api/flags`, { headers: { Authorization: "Bearer teacher" } })).json();
    expect(list.flags).toHaveLength(1);
    expect(list.flags[0].checkedAt).toBeNull();

    expect((await post(`/api/flags/${id}/checked`, {}, "pupil")).status).toBe(401);
    expect((await post(`/api/flags/${id}/checked`, {}, "teacher")).status).toBe(200);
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
