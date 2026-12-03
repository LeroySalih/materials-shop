import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../engine/game";
import { createReporter, describeSettings, formatCode, normaliseCode, ordinal, type Membership } from "./leaderboard";

const m: Membership = { code: "K7QM2X", title: "", settings: DEFAULT_SETTINGS, playerId: "p", playerToken: "tok", name: "Sam" };
const p = (served: number, finished = false) => ({ money: served * 50, served, full: served, finished });

describe("helpers", () => {
  it("formats codes and places", () => {
    expect(normaliseCode(" k7q-m2x ")).toBe("K7QM2X");
    expect(formatCode("K7QM2X")).toBe("K7Q-M2X");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  });

  it("describes a class game's settings", () => {
    expect(describeSettings(DEFAULT_SETTINGS)).toBe("A day in the shop · Standard · All topics");
    expect(describeSettings({ ...DEFAULT_SETTINGS, mode: "timed", minutes: 1, categories: ["timber"], difficulty: "expert", pastPapersOnly: true })).toMatch(
      /^Against the clock, 1 minute · Expert · .+ · Past-paper customers only$/,
    );
  });
});

describe("createReporter", () => {
  it("sends progress with the player token, and drops reports overtaken while waiting", async () => {
    const seen: { url: string; auth: string | null; body: unknown }[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const f = (async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
      if (seen.length === 1) await gate;
      return Response.json({ rank: 2, of: 5 });
    }) as typeof fetch;
    const r = createReporter(m, "g1", f, 1);
    const a = r.send(p(0));
    await new Promise((res) => setTimeout(res, 0)); // a is now in flight
    const b = r.send(p(1));
    const c = r.send(p(2, true));
    release();
    expect(await a).toEqual({ ok: true, rank: 2, of: 5 });
    expect(await b).toBeNull();
    expect(await c).toEqual({ ok: true, rank: 2, of: 5 });
    expect(seen.map((s) => (s.body as { served: number }).served)).toEqual([0, 2]);
    expect(seen[0]).toMatchObject({ url: "/api/sessions/K7QM2X/players/p/plays/g1", auth: "Bearer tok" });
  });

  it("retries network and server failures, but not a refusal", async () => {
    let calls = 0;
    const flaky = (async () => {
      calls++;
      if (calls < 3) throw new TypeError("offline");
      return Response.json({ rank: 1, of: 1 });
    }) as unknown as typeof fetch;
    expect(await createReporter(m, "g1", flaky, 1).send(p(1))).toEqual({ ok: true, rank: 1, of: 1 });
    expect(calls).toBe(3);

    calls = 0;
    const gone = (async () => {
      calls++;
      return Response.json({ error: "This class game has stopped taking new games." }, { status: 410 });
    }) as unknown as typeof fetch;
    expect(await createReporter(m, "g1", gone, 1).send(p(0))).toEqual({ ok: false, error: "This class game has stopped taking new games." });
    expect(calls).toBe(1);
  });
});

describe("percentOf", () => {
  it("is takings as a share of £50 for every customer served", async () => {
    const { percentOf } = await import("./leaderboard");
    expect(percentOf(400, 8)).toBe(100);
    expect(percentOf(200, 8)).toBe(50);
    expect(percentOf(125, 3)).toBe(83);
    expect(percentOf(0, 0)).toBeNull();
  });
});
