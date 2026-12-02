import { beforeEach, describe, expect, it, vi } from "vitest";
import { groupFlags } from "../app/Flags";
import { flushFlags, sendFlag, type StoredFlag } from "./flags";

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
});

const flag = { jobId: "bench", matId: "pine", propId: "durability", outcome: "lost" as const, contentVersion: "1.2.0", comment: "" };

describe("flags", () => {
  it("queues a flag when offline and sends it later", async () => {
    expect(await sendFlag(flag, vi.fn(async () => Promise.reject(new Error("offline"))))).toBe("queued");
    const online = vi.fn(async () => new Response(null, { status: 201 }));
    expect(await flushFlags(online)).toBe(1);
    expect(await flushFlags(online)).toBe(0);
  });

  it("drops a flag the server rejects", async () => {
    expect(await sendFlag(flag, vi.fn(async () => new Response(null, { status: 400 })))).toBe("rejected");
    expect(await flushFlags(vi.fn())).toBe(0);
  });

  it("groups the same answer to the same customer, most-flagged first", () => {
    const f = (id: string, matId: string, at: string): StoredFlag => ({ ...flag, id, matId, at, checkedAt: null });
    const groups = groupFlags([f("1", "oak", "2026-12-02T10:00:00Z"), f("2", "pine", "2026-12-02T11:00:00Z"), f("3", "pine", "2026-12-02T09:00:00Z")]);
    expect(groups.map((g) => [g.matId, g.flags.length])).toEqual([
      ["pine", 2],
      ["oak", 1],
    ]);
  });
});
