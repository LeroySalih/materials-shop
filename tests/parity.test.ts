// Gate for Phase 1: the new engine and content give exactly the prototype's results.
import { describe, expect, it } from "vitest";
import { CONTENT } from "../src/content";
import * as E from "../src/engine";
import { loadPrototype } from "./prototype";

const old = loadPrototype();

describe("parity with the prototype", () => {
  it("has the same content", () => {
    const strip = (c: any) => ({
      categories: c.categories.map(({ id, name }: any) => ({ id, name })),
      properties: c.properties.map(({ id, name, def, beyond }: any) => ({ id, name, def, beyond: !!beyond })),
      materials: c.materials,
      jobs: c.jobs,
    });
    expect(strip(CONTENT)).toEqual(JSON.parse(JSON.stringify(strip(old.CONTENT))));
  });

  it("scores every job, material and reason the same way", () => {
    let checked = 0;
    for (const job of CONTENT.jobs) {
      const oldJob = old.CONTENT.jobs.find((j: any) => j.id === job.id);
      for (const mat of CONTENT.materials) {
        for (const prop of CONTENT.properties) {
          const a = E.evaluate(CONTENT, job, mat.id, prop.id);
          const b = old.ENGINE.evaluate(old.CONTENT, oldJob, mat.id, prop.id);
          expect(a).toEqual(JSON.parse(JSON.stringify(b)));
          checked++;
        }
      }
    }
    expect(checked).toBe(69 * 35 * 33);
  });

  it("offers the same reasons for the same random numbers", () => {
    for (const job of CONTENT.jobs) {
      const oldJob = old.CONTENT.jobs.find((j: any) => j.id === job.id);
      for (const mat of CONTENT.materials) {
        const seed = job.id.length * 1000 + mat.id.length;
        const a = E.reasonOptions(CONTENT, job, mat.id, E.seededRng(seed));
        const b = old.ENGINE.reasonOptions(old.CONTENT, oldJob, mat.id, E.seededRng(seed));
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
      const b = old.ENGINE.pickJobs(old.CONTENT, { ...misses }, 8, E.seededRng(seed)).map((j: any) => j.id);
      expect(a).toEqual([...b]);
    }
  });

  it("records misses the same way", () => {
    const job = CONTENT.jobs.find((j) => j.id === "takeaway-box")!;
    const before = { "corrugated-board": 2 };
    const oldMisses = { ...before };
    old.ENGINE.recordMiss(oldMisses, old.CONTENT.jobs.find((j: any) => j.id === job.id));
    expect(E.recordMiss(before, job)).toEqual({ ...oldMisses });
    expect(before).toEqual({ "corrugated-board": 2 });
  });
});
