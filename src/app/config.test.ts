import { afterEach, describe, expect, it, vi } from "vitest";
import { CLOSED, DEFAULT_CONFIG, loadModes, parseConfig } from "./config";

describe("parseConfig", () => {
  it("reads the settings", () => {
    expect(parseConfig({ flags: true, leaderboard: true })).toEqual({ flags: true, leaderboard: true });
  });

  it("falls back to defaults for missing or wrong types, and ignores old settings", () => {
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseConfig({ dinoOrigin: "https://dino.test", callbackUrl: "https://x.test", flags: "yes", authProvider: "legacy" })).toEqual(DEFAULT_CONFIG);
  });
});

describe("loadModes", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ask = (reply: () => Promise<Response>, onLine = true) => {
    vi.stubGlobal("fetch", reply);
    vi.stubGlobal("navigator", { onLine });
    return loadModes();
  };
  const down = () => Promise.reject(new TypeError("Failed to fetch"));

  it("takes the server's answer, and only a plain true opens anything", async () => {
    expect(await ask(async () => Response.json({ guest: true, school: false, answering: true, notice: false, quick: false }))).toEqual({ guest: true, school: false, answering: true, notice: false, quick: false });
    expect(await ask(async () => Response.json({ guest: "yes" }))).toEqual(CLOSED);
  });

  it("no answer while online opens nothing; an installed copy that is offline still plays alone, with the notice", async () => {
    expect(await ask(down)).toEqual(CLOSED);
    expect(await ask(async () => new Response("", { status: 502 }))).toEqual(CLOSED);
    expect(await ask(down, false)).toEqual({ ...CLOSED, guest: true });
  });
});
