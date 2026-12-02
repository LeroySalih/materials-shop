import { describe, expect, it } from "vitest";
import { CONTENT } from "../content";
import { customerLook } from "./Scene";

describe("customerLook", () => {
  it("gives every customer real colours and a valid hairstyle", () => {
    for (const j of CONTENT.jobs) {
      const look = customerLook(j.customer);
      for (const c of [look.skin, look.hair, look.top]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
      expect([0, 1, 2, 3]).toContain(look.style);
    }
  });

  it("is the same every time for the same name", () => {
    expect(customerLook("Mrs Patel")).toEqual(customerLook("Mrs Patel"));
  });
});
