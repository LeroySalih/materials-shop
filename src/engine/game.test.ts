import { describe, expect, it } from "vitest";
import { CONTENT } from "../content";
import { jobCategory, validReasonsFor } from ".";
import {
  DAY_LENGTH,
  DEFAULT_SETTINGS,
  START_STARS,
  continueGame,
  jobPool,
  newGame,
  reduce,
  summarise,
  timeLeftMs,
  type Action,
  type GameState,
  type Settings,
} from "./game";

const mat = (id: string) => CONTENT.materials.find((m) => m.id === id)!;
const step = (s: GameState, ...actions: Action[]) => actions.reduce((acc, a) => reduce(CONTENT, acc, a), s);

/** Answers the current customer well (good material + valid reason) or badly (a bad material). */
function serve(s: GameState, how: "full" | "lost"): GameState {
  const job = s.job;
  if (how === "full") {
    const m = job.good[0] as string;
    const reason = validReasonsFor(job, mat(m))[0] as string;
    return step(s, { type: "choose", matId: m }, { type: "answer", propId: reason });
  }
  const bad = CONTENT.materials.find((m) => ![...job.good, ...job.ok].includes(m.id))!.id;
  const s2 = step(s, { type: "choose", matId: bad });
  return step(s2, { type: "answer", propId: s2.options[0] as string });
}

const day = (over: Partial<Settings> = {}) => newGame(CONTENT, { ...DEFAULT_SETTINGS, ...over }, {}, 123);
const timed = (over: Partial<Settings> = {}) => newGame(CONTENT, { ...DEFAULT_SETTINGS, mode: "timed", minutes: 3, ...over }, {}, 123);

describe("day mode", () => {
  it("serves 8 customers then ends", () => {
    let s = day();
    expect(s.queue).toHaveLength(DAY_LENGTH);
    for (let i = 0; i < DAY_LENGTH; i++) {
      s = serve(s, "full");
      expect(s.phase).toBe("result");
      s = step(s, { type: "next" });
    }
    expect(s.phase).toBe("end");
    expect(s.endedBy).toBe("complete");
    expect(summarise(s)).toMatchObject({ money: 8 * 50, stars: START_STARS, served: 8, full: 8, lost: 0, revise: [] });
  });

  it("closes early after 5 lost sales", () => {
    let s = day();
    for (let i = 0; i < START_STARS; i++) s = step(serve(s, "lost"), { type: "next" });
    expect(s.phase).toBe("end");
    expect(s.endedBy).toBe("stars");
    expect(summarise(s).served).toBe(5);
  });

  it("records misses and the materials to revise", () => {
    const s = serve(day(), "lost");
    for (const id of s.job.good) {
      expect(s.misses[id]).toBe(1);
      expect(s.revise).toContain(id);
    }
  });

  it("ignores the clock", () => {
    const s = step(day(), { type: "tick", ms: 10 * 60_000 });
    expect(s.phase).toBe("choose");
    expect(s.elapsedMs).toBe(0);
  });

  it("can go back from the reasons to choose again", () => {
    const s = step(day(), { type: "choose", matId: "oak" }, { type: "back" });
    expect(s.phase).toBe("choose");
    expect(s.matId).toBeNull();
  });

  it("shows the job's category when a customer arrives", () => {
    const s = step(day(), { type: "tab", category: "metal" });
    expect(s.tab).toBe("metal");
    const next = step(serve(s, "full"), { type: "next" });
    expect(next.tab).toBe(jobCategory(CONTENT, next.job));
  });
});

describe("timed mode", () => {
  it("a live game's shared clock runs between customers too, never goes back, and ends the game at the limit", () => {
    let s = serve(timed({ minutes: 3 }), "full");
    expect(s.phase).toBe("result");
    s = step(s, { type: "clock", elapsedMs: 60_000 });
    expect(timeLeftMs(s)).toBe(120_000);
    s = step(s, { type: "clock", elapsedMs: 30_000 });
    expect(timeLeftMs(s)).toBe(120_000);
    s = step(s, { type: "clock", elapsedMs: 180_000 });
    expect(s.phase).toBe("end");
    expect(s.endedBy).toBe("time");
  });

  it("ends when the time runs out", () => {
    let s = timed({ minutes: 3 });
    s = step(s, { type: "tick", ms: 2 * 60_000 });
    expect(timeLeftMs(s)).toBe(60_000);
    s = step(s, { type: "tick", ms: 60_000 });
    expect(s.phase).toBe("end");
    expect(s.endedBy).toBe("time");
  });

  it("pauses the clock while feedback is on screen", () => {
    const s = serve(timed(), "full");
    expect(step(s, { type: "tick", ms: 60_000 }).elapsedMs).toBe(0);
  });

  it("does not end on lost sales or after 8 customers", () => {
    let s = timed({ minutes: 10 });
    for (let i = 0; i < 12; i++) s = step(serve(s, "lost"), { type: "tick", ms: 1000 }, { type: "next" });
    expect(s.phase).toBe("choose");
    expect(s.stars).toBe(START_STARS);
    expect(s.answers).toHaveLength(12);
  });

  it("deals the jobs again when every one has been served", () => {
    let s = timed({ minutes: 30, categories: ["paper"] });
    const n = s.pool.length;
    for (let i = 0; i < n + 3; i++) s = step(serve(s, "full"), { type: "next" });
    expect(s.phase).toBe("choose");
    expect(s.answers).toHaveLength(n + 3);
  });

  it("reports customers per minute", () => {
    let s = timed({ minutes: 1 });
    s = step(serve(s, "full"), { type: "next" }, { type: "tick", ms: 30_000 });
    s = step(serve(s, "full"), { type: "next" }, { type: "tick", ms: 30_000 });
    expect(summarise(s)).toMatchObject({ served: 2, perMinute: 2, stars: null, endedBy: "time" });
  });
});

describe("settings", () => {
  it("filters jobs by category", () => {
    const pool = jobPool(CONTENT, { ...DEFAULT_SETTINGS, categories: ["metal"] });
    expect(pool.length).toBeGreaterThan(0);
    for (const j of pool) expect(jobCategory(CONTENT, j)).toBe("metal");
  });

  it("can use past-paper customers only", () => {
    const pool = jobPool(CONTENT, { ...DEFAULT_SETTINGS, pastPapersOnly: true });
    expect(pool).toHaveLength(CONTENT.jobs.filter((j) => j.paper).length);
  });

  it("falls back to every job when the filters match none", () => {
    expect(jobPool(CONTENT, { ...DEFAULT_SETTINGS, categories: ["no-such"] })).toHaveLength(CONTENT.jobs.length);
  });

  it("offers 4 reasons on starter, including every need", () => {
    let s = day({ difficulty: "starter" });
    for (let i = 0; i < 8; i++) {
      const job = s.job;
      const s2 = step(s, { type: "choose", matId: job.good[0] as string });
      expect(s2.options.length).toBe(Math.max(4, job.needs.length + 1));
      for (const n of job.needs) expect(s2.options).toContain(n);
      s = step(serve(s, "full"), { type: "next" });
    }
  });

  it("is repeatable for the same seed", () => {
    expect(day().queue.map((j) => j.id)).toEqual(day().queue.map((j) => j.id));
    expect(newGame(CONTENT, DEFAULT_SETTINGS, {}, 1).queue.map((j) => j.id)).not.toEqual(day().queue.map((j) => j.id));
  });
});

describe("carrying on a live game the browser lost", () => {
  it("a day game picks up at the next customer, with the takings and count so far, and ends after the day's last", () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, mode: "day" };
    const fresh = newGame(CONTENT, settings, {}, 42);
    let s = continueGame(CONTENT, settings, 42, { served: 3, full: 2, money: 120 });
    expect(s.job.id).toBe(fresh.queue[3]!.id);
    expect(s.money).toBe(120);
    expect(s.stars).toBe(START_STARS);
    for (let i = 3; i < DAY_LENGTH; i++) s = step(serve(s, "full"), { type: "next" });
    expect(s.phase).toBe("end");
    const sum = summarise(s);
    expect(sum).toMatchObject({ served: DAY_LENGTH, full: 2 + DAY_LENGTH - 3 });
    expect(sum.money).toBeGreaterThan(120);
  });

  it("a timed game keeps the same customers and adds its served count", () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, mode: "timed", minutes: 3 };
    const s = serve(continueGame(CONTENT, settings, 7, { served: 5, full: 4, money: 200 }), "full");
    expect(summarise(s)).toMatchObject({ served: 6, full: 5, money: 250 });
  });
});
