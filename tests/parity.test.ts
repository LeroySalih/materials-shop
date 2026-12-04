// Gate for Phase 1: the new engine and content give exactly the prototype's results.
import { describe, expect, it } from "vitest";
import { CONTENT } from "../src/content";
import * as E from "../src/engine";
import { loadPrototype } from "./prototype";

const old = loadPrototype();

/** Deliberate content changes since the prototype (see content/CHANGES.md), applied to the prototype's copy. */
function applyKnownChanges(c: any) {
  c.materials.find((m: any) => m.id === "oak").props.push("smooth-finish");
  c.jobs.find((j: any) => j.id === "cereal-box").customer = "Mr Harris";
  const ply = c.materials.find((m: any) => m.id === "plywood");
  ply.props = ply.props.filter((p: string) => p !== "waterproof");
  const salad = c.jobs.find((j: any) => j.id === "pp-salad-servers");
  salad.needs = salad.needs.filter((n: string) => n !== "waterproof");
  c.jobs.find((j: any) => j.id === "pp-scissors").customer = "Chef Tara";
  const caseJob = c.jobs.find((j: any) => j.id === "display-case");
  caseJob.needs = caseJob.needs.map((n: string) => (n === "weather-resistance" ? "toughness" : n));
  // 1.3.0: properties the materials wiki gives that the game lacked.
  const wikiAdds: Record<string, string[]> = {
    brass: ["heat-conductor"],
    copper: ["toughness"],
    biopol: ["electrical-insulator", "lightweight"],
    acrylic: ["easy-to-mould", "hygienic"],
    hips: ["rigidity"],
    wool: ["durability"],
    "acrylic-fibre": ["durability", "crease-resistance"],
    "warp-knit": ["elasticity"],
    pine: ["durability"],
    calico: ["durability", "strength"],
    "tracing-paper": ["strength"],
    "folding-boxboard": ["low-cost"],
    mahogany: ["easy-to-work"],
  };
  for (const [id, props] of Object.entries(wikiAdds)) c.materials.find((m: any) => m.id === id).props.push(...props);
  return c;
}

// The engine comparisons run the prototype's ENGINE on the current content, so they test the logic alone.
const OLDC = JSON.parse(JSON.stringify(CONTENT));

describe("parity with the prototype", () => {
  it("has the same content, apart from the listed changes", () => {
    const strip = (c: any) => ({
      categories: c.categories.map(({ id, name }: any) => ({ id, name })),
      properties: c.properties.map(({ id, name, def, beyond }: any) => ({ id, name, def, beyond: !!beyond })),
      materials: c.materials,
      jobs: c.jobs,
    });
    expect(strip(CONTENT)).toEqual(applyKnownChanges(JSON.parse(JSON.stringify(strip(old.CONTENT)))));
  });

  it("scores every job, material and reason the same way", () => {
    let checked = 0;
    for (const job of CONTENT.jobs) {
      const oldJob = OLDC.jobs.find((j: any) => j.id === job.id);
      for (const mat of CONTENT.materials) {
        for (const prop of CONTENT.properties) {
          const a = E.evaluate(CONTENT, job, mat.id, prop.id);
          const b = old.ENGINE.evaluate(OLDC, oldJob, mat.id, prop.id);
          expect(a).toEqual(JSON.parse(JSON.stringify(b)));
          checked++;
        }
      }
    }
    expect(checked).toBe(69 * 35 * 33);
  });

  it("offers the same reasons for the same random numbers", () => {
    for (const job of CONTENT.jobs) {
      const oldJob = OLDC.jobs.find((j: any) => j.id === job.id);
      for (const mat of CONTENT.materials) {
        const seed = job.id.length * 1000 + mat.id.length;
        const a = E.reasonOptions(CONTENT, job, mat.id, E.seededRng(seed));
        const b = old.ENGINE.reasonOptions(OLDC, oldJob, mat.id, E.seededRng(seed));
        expect(a).toEqual([...b]);
      }
    }
  });

  it("picks the same jobs for the same misses and random numbers", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const misses: Record<string, number> = {};
      const rng = E.seededRng(seed * 7);
      for (const m of CONTENT.materials) if (rng() < 0.3) misses[m.id] = Math.floor(rng() * 8);
      const a = E.pickJobs(CONTENT, misses, 8, E.seededRng(seed)).map((j) => j.id);
      const b = old.ENGINE.pickJobs(OLDC, { ...misses }, 8, E.seededRng(seed)).map((j: any) => j.id);
      expect(a).toEqual([...b]);
    }
  });

  it("records misses the same way", () => {
    const job = CONTENT.jobs.find((j) => j.id === "takeaway-box")!;
    const before = { "corrugated-board": 2 };
    const oldMisses = { ...before };
    old.ENGINE.recordMiss(oldMisses, OLDC.jobs.find((j: any) => j.id === job.id));
    expect(E.recordMiss(before, job)).toEqual({ ...oldMisses });
    expect(before).toEqual({ "corrugated-board": 2 });
  });
});
