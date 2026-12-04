// Gate for Phase 1: the new engine gives exactly the prototype's results. Content has moved on
// (the materials wiki's properties since 2.0.0, content/CHANGES.md), so only the logic is compared.
import { describe, expect, it } from "vitest";
import { CONTENT } from "../src/content";
import * as E from "../src/engine";
import { loadPrototype } from "./prototype";

const old = loadPrototype();

// The engine comparisons run the prototype's ENGINE on the current content, so they test the logic alone.
const OLDC = JSON.parse(JSON.stringify(CONTENT));

describe("parity with the prototype", () => {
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
    expect(checked).toBe(CONTENT.jobs.length * CONTENT.materials.length * CONTENT.properties.length);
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
    const job = CONTENT.jobs.find((j) => j.id === "pp-burger-package")!;
    const before = { "solid-white-board": 2 };
    const oldMisses = { ...before };
    old.ENGINE.recordMiss(oldMisses, OLDC.jobs.find((j: any) => j.id === job.id));
    expect(E.recordMiss(before, job)).toEqual({ ...oldMisses });
    expect(before).toEqual({ "solid-white-board": 2 });
  });
});
