// The game as a pure state machine: (state, action) -> state. No timers or storage here;
// the app sends TICK actions with elapsed time, so tests can drive a whole game exactly.
import type { Content, Job } from "../content/schema";
import {
  evaluate,
  jobCategory,
  pickJobs,
  reasonOptions,
  recordMiss,
  seededRng,
  type Evaluation,
  type Misses,
  type Outcome,
  type Rng,
} from "./index";

export type Mode = "day" | "timed";
export type Difficulty = "starter" | "standard" | "expert";

export interface Settings {
  mode: Mode;
  /** Length of a timed game. */
  minutes: number;
  /** Category ids to include; empty means all. */
  categories: string[];
  difficulty: Difficulty;
  /** Only customers based on Paper 1D past papers. */
  pastPapersOnly: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  mode: "day",
  minutes: 5,
  categories: [],
  difficulty: "standard",
  pastPapersOnly: false,
};

export const DAY_LENGTH = 8;
export const START_STARS = 5;
export const MINUTE_PRESETS = [3, 5, 10] as const;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 30;

/** What each difficulty changes. */
export const DIFFICULTY: Record<Difficulty, { reasons: number; showDefinitions: boolean; showCategory: boolean; label: string; blurb: string }> = {
  starter: { reasons: 4, showDefinitions: true, showCategory: true, label: "Starter", blurb: "4 reasons to pick from, with definitions." },
  standard: { reasons: 8, showDefinitions: true, showCategory: true, label: "Standard", blurb: "8 reasons to pick from, with definitions." },
  expert: { reasons: 8, showDefinitions: false, showCategory: false, label: "Expert", blurb: "8 reasons, no definitions, and no hint about which kind of material." },
};

export type Phase = "choose" | "reason" | "result" | "end";

export interface Answer {
  jobId: string;
  matId: string;
  propId: string;
  outcome: Outcome;
  money: number;
}

export interface GameState {
  settings: Settings;
  seed: number;
  /** Jobs still to come, in order; the current job is queue[0]. */
  queue: Job[];
  /** Every job the settings allow, used to refill a timed game. */
  pool: Job[];
  phase: Phase;
  job: Job;
  tab: string;
  matId: string | null;
  options: string[];
  last: Evaluation | null;
  money: number;
  stars: number;
  answers: Answer[];
  misses: Misses;
  /** Material ids to revise at the end. */
  revise: string[];
  /** Clock time used so far, in ms. Runs only while choosing or giving a reason. */
  elapsedMs: number;
  endedBy: "complete" | "stars" | "time" | null;
  rngState: number;
  /**
   * A live game carried on after the browser lost it: the customers served and served in full, and
   * the takings, before this state began (the board's last score for the game). Counted in the
   * game's totals; `answers` holds only the customers since.
   */
  before?: { served: number; full: number; money: number };
}

export type Action =
  | { type: "tab"; category: string }
  | { type: "choose"; matId: string }
  | { type: "back" }
  | { type: "answer"; propId: string }
  | { type: "next" }
  | { type: "tick"; ms: number }
  /** A live game's shared clock: the time since the host started it, the same for every player. */
  | { type: "clock"; elapsedMs: number }
  | { type: "quit" };

/** Jobs the settings allow. Falls back to all jobs if the filters leave none. */
export function jobPool(content: Content, settings: Settings): Job[] {
  const pool = content.jobs.filter(
    (j) =>
      (!settings.pastPapersOnly || j.paper) &&
      (settings.categories.length === 0 || settings.categories.includes(jobCategory(content, j))),
  );
  return pool.length ? pool : content.jobs.slice();
}

export function timeLimitMs(settings: Settings): number {
  return Math.round(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, settings.minutes)) * 60_000);
}

export function timeLeftMs(state: GameState): number {
  return Math.max(0, timeLimitMs(state.settings) - state.elapsedMs);
}

// The RNG is stored as a number so the state stays plain data.
function nextRng(state: { rngState: number }): Rng {
  return () => {
    const r = seededRng(state.rngState)();
    state.rngState = (state.rngState + 0x9e3779b9) >>> 0;
    return r;
  };
}

function pick(content: Content, pool: Job[], misses: Misses, n: number, rng: Rng): Job[] {
  return pickJobs({ ...content, jobs: pool }, misses, n, rng);
}

export function newGame(content: Content, settings: Settings, misses: Misses, seed: number): GameState {
  const holder = { rngState: seed >>> 0 };
  const rng = nextRng(holder);
  const pool = jobPool(content, settings);
  const queue = pick(content, pool, misses, settings.mode === "day" ? DAY_LENGTH : pool.length, rng);
  const job = queue[0] as Job;
  return {
    settings,
    seed,
    queue,
    pool,
    phase: "choose",
    job,
    tab: jobCategory(content, job),
    matId: null,
    options: [],
    last: null,
    money: 0,
    stars: START_STARS,
    answers: [],
    misses: { ...misses },
    revise: [],
    elapsedMs: 0,
    endedBy: null,
    rngState: holder.rngState,
  };
}

/**
 * Carries on a live game the browser lost, from the board's last score for it: the same customers
 * (the shared seed), the next one after those already served, and the takings so far. Stars lost
 * before are not known, so a day game carries on with the stars it started with.
 */
export function continueGame(content: Content, settings: Settings, seed: number, before: { served: number; full: number; money: number }): GameState {
  const fresh = newGame(content, settings, {}, seed);
  const served = Math.max(0, Math.floor(before.served));
  const queue = settings.mode === "day" ? fresh.queue.slice(Math.min(served, DAY_LENGTH - 1)) : fresh.queue;
  const job = queue[0] as Job;
  return { ...fresh, queue, job, tab: jobCategory(content, job), money: before.money, before: { served, full: before.full, money: before.money } };
}

/** Customers served in this game, counting any served before it was carried on. */
export const servedSoFar = (state: GameState) => (state.before?.served ?? 0) + state.answers.length;

/** Customers served in full in this game, counting any before it was carried on. */
export const fullSoFar = (state: GameState) => (state.before?.full ?? 0) + state.answers.filter((a) => a.outcome === "full").length;

function end(state: GameState, endedBy: GameState["endedBy"]): GameState {
  return { ...state, phase: "end", endedBy };
}

/** True when the game ends after the current result. */
export function isLastCustomer(state: GameState): boolean {
  if (state.settings.mode === "timed") return timeLeftMs(state) <= 0;
  return servedSoFar(state) >= DAY_LENGTH || state.stars <= 0;
}

export function reduce(content: Content, state: GameState, action: Action): GameState {
  if (state.phase === "end") return state;
  switch (action.type) {
    case "tab":
      return state.phase === "choose" ? { ...state, tab: action.category } : state;

    case "choose": {
      if (state.phase !== "choose") return state;
      const s = { ...state };
      const options = reasonOptions(content, s.job, action.matId, nextRng(s), DIFFICULTY[s.settings.difficulty].reasons);
      return { ...s, phase: "reason", matId: action.matId, options };
    }

    case "back":
      return state.phase === "reason" ? { ...state, phase: "choose", matId: null, options: [] } : state;

    case "answer": {
      if (state.phase !== "reason" || !state.matId) return state;
      const r = evaluate(content, state.job, state.matId, action.propId);
      const missed = r.outcome !== "full";
      return {
        ...state,
        phase: "result",
        last: r,
        money: state.money + r.money,
        stars: state.settings.mode === "day" && r.outcome === "lost" ? state.stars - 1 : state.stars,
        answers: [...state.answers, { jobId: state.job.id, matId: state.matId, propId: action.propId, outcome: r.outcome, money: r.money }],
        misses: missed ? recordMiss(state.misses, state.job) : state.misses,
        revise: missed ? [...new Set([...state.revise, ...state.job.good])] : state.revise,
      };
    }

    case "next": {
      if (state.phase !== "result") return state;
      if (state.settings.mode === "day") {
        if (state.stars <= 0) return end(state, "stars");
        if (servedSoFar(state) >= DAY_LENGTH) return end(state, "complete");
      } else if (timeLeftMs(state) <= 0) {
        return end(state, "time");
      }
      const s = { ...state };
      let queue = s.queue.slice(1);
      if (!queue.length) {
        // Timed game used every job: deal the pool again, not starting with the job just seen.
        queue = pick(content, s.pool, s.misses, s.pool.length, nextRng(s));
        if (queue.length > 1 && queue[0]?.id === s.job.id) queue.push(queue.shift() as Job);
      }
      const job = queue[0] as Job;
      return { ...s, queue, job, phase: "choose", tab: jobCategory(content, job), matId: null, options: [], last: null };
    }

    case "tick": {
      if (state.settings.mode !== "timed" || state.phase === "result" || action.ms <= 0) return state;
      const s = { ...state, elapsedMs: state.elapsedMs + action.ms };
      return timeLeftMs(s) <= 0 ? end(s, "time") : s;
    }

    case "clock": {
      if (state.settings.mode !== "timed") return state;
      const s = { ...state, elapsedMs: Math.max(state.elapsedMs, action.elapsedMs) };
      return timeLeftMs(s) <= 0 ? end(s, "time") : s;
    }

    case "quit":
      return end(state, state.endedBy ?? "complete");
  }
}

export interface GameSummary {
  mode: Mode;
  money: number;
  stars: number | null;
  served: number;
  full: number;
  partial: number;
  lost: number;
  /** Timed games: customers per minute of clock time. */
  perMinute: number | null;
  endedBy: GameState["endedBy"];
  revise: string[];
}

export function summarise(state: GameState): GameSummary {
  const count = (o: Outcome) => state.answers.filter((a) => a.outcome === o).length;
  const minutes = state.elapsedMs / 60_000;
  return {
    mode: state.settings.mode,
    money: state.money,
    stars: state.settings.mode === "day" ? state.stars : null,
    served: servedSoFar(state),
    full: fullSoFar(state),
    partial: count("partial"),
    lost: count("lost"),
    perMinute: state.settings.mode === "timed" && minutes > 0 ? Math.round((servedSoFar(state) / minutes) * 10) / 10 : null,
    endedBy: state.endedBy,
    revise: state.revise,
  };
}
