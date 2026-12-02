import { describe, expect, it } from "vitest";
import { decodeClaims, isStaff, pkceChallenge } from "./dino";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("pkceChallenge", () => {
  it("matches the RFC 7636 example", async () => {
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("decodeClaims", () => {
  it("reads sub, roles and exp from a DINO access token", () => {
    const jwt = `${b64({ alg: "RS256", typ: "at+jwt" })}.${b64({ sub: "u-1", roles: ["pupil"], exp: 1800000000, sid: "s" })}.sig`;
    expect(decodeClaims(jwt)).toEqual({ sub: "u-1", roles: ["pupil"], exp: 1800000000, aud: undefined, sid: "s" });
  });

  it("returns null for junk", () => {
    expect(decodeClaims("not-a-jwt")).toBeNull();
    expect(decodeClaims(`a.${b64({ roles: [] })}.c`)).toBeNull();
  });
});

describe("isStaff", () => {
  it("is true for teachers and admins only", () => {
    expect(isStaff(["pupil"])).toBe(false);
    expect(isStaff(["pupil", "teacher"])).toBe(true);
    expect(isStaff(["admin"])).toBe(true);
  });
});
