import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, isAllowedCallbackUrl, parseConfig } from "./config";

describe("parseConfig", () => {
  it("trims values and the origin's trailing slash", () => {
    expect(parseConfig({ dinoOrigin: " https://dino.example.org/ ", callbackUrl: "https://r.example.org/x", quoteEmail: " sales@school.example ", flags: true, leaderboard: true })).toEqual({
      authProvider: "legacy",
      dinoOrigin: "https://dino.example.org",
      dinoClientId: "materials_shop",
      callbackUrl: "https://r.example.org/x",
      quoteEmail: "sales@school.example",
      flags: true,
      leaderboard: true,
    });
  });

  it("ignores a quote address that isn't an email address", () => {
    expect(parseConfig({ quoteEmail: "javascript:alert(1)" }).quoteEmail).toBe("");
  });

  it("falls back to defaults for missing or wrong types", () => {
    expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
    expect(parseConfig({ dinoOrigin: 5, dinoClientId: "", flags: "yes", authProvider: "keycloak" })).toEqual(DEFAULT_CONFIG);
  });

  it("reads the sign-in provider", () => {
    expect(parseConfig({ authProvider: "ums" }).authProvider).toBe("ums");
    expect(parseConfig({ authProvider: "legacy" }).authProvider).toBe("legacy");
  });
});

describe("isAllowedCallbackUrl", () => {
  it.each([
    ["https://results.example.org/hook", true],
    ["http://localhost:3000/hook", true],
    ["http://results.example.org/hook", false],
    ["https://user:pw@results.example.org/", false],
    ["https://results.example.org/#x", false],
    ["javascript:alert(1)", false],
    ["not a url", false],
  ])("%s -> %s", (url, ok) => expect(isAllowedCallbackUrl(url)).toBe(ok));
});
