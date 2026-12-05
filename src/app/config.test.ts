import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, parseConfig } from "./config";

describe("parseConfig", () => {
  it("reads the settings", () => {
    expect(parseConfig({ flags: true, leaderboard: true })).toEqual({ flags: true, leaderboard: true });
  });

  it("falls back to defaults for missing or wrong types, and ignores old settings", () => {
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseConfig({ dinoOrigin: "https://dino.test", callbackUrl: "https://x.test", flags: "yes", authProvider: "legacy" })).toEqual(DEFAULT_CONFIG);
  });
});
