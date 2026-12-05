import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, parseConfig } from "./config";

describe("parseConfig", () => {
  it("reads the settings and trims the quote address", () => {
    expect(parseConfig({ quoteEmail: " sales@school.example ", flags: true, leaderboard: true })).toEqual({ quoteEmail: "sales@school.example", flags: true, leaderboard: true });
  });

  it("ignores a quote address that isn't an email address", () => {
    expect(parseConfig({ quoteEmail: "javascript:alert(1)" }).quoteEmail).toBe("");
  });

  it("falls back to defaults for missing or wrong types, and ignores old settings", () => {
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseConfig({ dinoOrigin: "https://dino.test", callbackUrl: "https://x.test", flags: "yes", authProvider: "legacy" })).toEqual(DEFAULT_CONFIG);
  });
});
