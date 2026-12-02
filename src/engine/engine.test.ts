import { describe, expect, it } from "vitest";
import { CONTENT } from "../content";
import * as E from ".";

const job = (id: string) => CONTENT.jobs.find((j) => j.id === id)!;

describe("evaluate", () => {
  const bench = job("bench"); // needs weather-resistance, durability; good oak, cedar; ok mahogany; bad mdf, balsa

  it("gives a full sale for a good material with a valid reason", () => {
    const r = E.evaluate(CONTENT, bench, "oak", "durability");
    expect(r).toMatchObject({ outcome: "full", money: E.FULL, reasonOk: true, materialRating: "good" });
  });

  it("gives a partial sale for a good material with a reason the job doesn't need", () => {
    const r = E.evaluate(CONTENT, bench, "oak", "hardness");
    expect(r).toMatchObject({ outcome: "partial", money: E.PARTIAL, reasonOk: false });
  });

  it("gives a partial sale for an ok material with a valid reason", () => {
    expect(E.evaluate(CONTENT, bench, "mahogany", "weather-resistance").outcome).toBe("partial");
  });

  it("loses the sale for an ok material with a weak reason", () => {
    expect(E.evaluate(CONTENT, bench, "mahogany", "hardness").outcome).toBe("lost");
  });

  it("does not accept a needed reason the material lacks", () => {
    const c = structuredClone(CONTENT);
    const oak = c.materials.find((m) => m.id === "oak")!;
    oak.props = oak.props.filter((p) => p !== "smooth-finish");
    const r = E.evaluate(c, job("dining-table"), "oak", "smooth-finish");
    expect(r.reasonOk).toBe(false);
    expect(r.outcome).toBe("partial");
  });

  it("uses misconception feedback when there is some", () => {
    const r = E.evaluate(CONTENT, bench, "mdf", "low-cost");
    expect(r.outcome).toBe("lost");
    expect(r.whyText).toBe("MDF swells and breaks down when it gets wet.");
  });

  it("explains a lost sale with the job's needs otherwise", () => {
    expect(E.evaluate(CONTENT, bench, "balsa", "lightweight").whyText).toBe(
      "Balsa isn't a good match here. This job needs: weather resistance, durability.",
    );
  });
});

describe("reasonOptions", () => {
  it("always includes every need, never repeats, and offers at most 8", () => {
    for (const j of CONTENT.jobs) {
      for (const m of CONTENT.materials) {
        const opts = E.reasonOptions(CONTENT, j, m.id, E.seededRng(j.id.length + m.id.length));
        for (const n of j.needs) expect(opts).toContain(n);
        expect(new Set(opts).size).toBe(opts.length);
        expect(opts.length).toBeLessThanOrEqual(Math.max(E.MAX_REASON_OPTIONS, j.needs.length + 2));
      }
    }
  });
});

describe("pickJobs", () => {
  it("picks n different jobs", () => {
    const picked = E.pickJobs(CONTENT, {}, 8, E.seededRng(42));
    expect(picked).toHaveLength(8);
    expect(new Set(picked.map((j) => j.id)).size).toBe(8);
  });

  it("returns every job when n is larger than the pool", () => {
    expect(E.pickJobs(CONTENT, {}, 999, E.seededRng(1))).toHaveLength(CONTENT.jobs.length);
  });

  it("favours jobs whose best materials were missed", () => {
    const misses = { "tracing-paper": 5 }; // only "overlay" has tracing paper as its best answer
    let withMiss = 0;
    let without = 0;
    for (let s = 0; s < 500; s++) {
      if (E.pickJobs(CONTENT, misses, 8, E.seededRng(s)).some((j) => j.id === "overlay")) withMiss++;
      if (E.pickJobs(CONTENT, {}, 8, E.seededRng(s)).some((j) => j.id === "overlay")) without++;
    }
    expect(withMiss).toBeGreaterThan(without * 2);
  });
});

describe("seededRng", () => {
  it("is repeatable and stays in [0, 1)", () => {
    const a = E.seededRng(7), b = E.seededRng(7);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
