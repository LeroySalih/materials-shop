import { describe, expect, it } from "vitest";
import { rawContent } from ".";
import { validateContent } from "./validate";

describe("content", () => {
  it("passes validation with no errors", () => {
    const { content, issues } = validateContent(rawContent);
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
    expect(content).not.toBeNull();
  });
});

describe("validateContent", () => {
  const base = () => structuredClone(rawContent) as any;

  it("catches an unknown material on a job", () => {
    const c = base();
    c.jobs[0].good.push("unobtainium");
    expect(validateContent(c).issues).toContainEqual(expect.objectContaining({ level: "error", message: expect.stringContaining("unobtainium") }));
  });

  it("catches a duplicate id", () => {
    const c = base();
    c.materials.push({ ...c.materials[0] });
    expect(validateContent(c).issues.some((i) => i.message.includes("more than once"))).toBe(true);
  });

  it("catches a material in both good and bad", () => {
    const c = base();
    c.jobs[0].bad.push(c.jobs[0].good[0]);
    expect(validateContent(c).issues.some((i) => i.message.includes("more than one of good/ok/bad"))).toBe(true);
  });

  it("catches a good material that can never score", () => {
    const c = base();
    c.jobs.find((j: any) => j.id === "bench").good.push("copier-paper");
    expect(validateContent(c).issues.some((i) => i.level === "error" && i.message.includes("none of the needed"))).toBe(true);
  });

  it("catches an unknown past paper", () => {
    const c = base();
    c.jobs.find((j: any) => j.paper).paper = "Summer 2031";
    expect(validateContent(c).issues.some((i) => i.message.includes("not a recognised past paper"))).toBe(true);
  });

  it("catches a misshapen entry through the schema", () => {
    const c = base();
    c.materials[0].color = "brown";
    expect(validateContent(c).content).toBeNull();
  });
});
