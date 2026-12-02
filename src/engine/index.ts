// Pure game logic: no DOM, no React, no storage. Ported from the prototype's ENGINE;
// tests/parity.test.ts checks it gives the same answers.
import type { Content, Job, Material } from "../content/schema";

export const FULL = 50;
export const PARTIAL = 25;
export const MISS_CAP = 5;
export const MAX_REASON_OPTIONS = 8;

export type Rng = () => number;
export type Outcome = "full" | "partial" | "lost";
export type MaterialRating = "good" | "ok" | "bad";
/** How many times the pupil has missed each material when it was the best answer. */
export type Misses = Record<string, number>;

export interface Evaluation {
  outcome: Outcome;
  money: number;
  /** The chosen reason is one the job needs and the material really has. */
  reasonOk: boolean;
  /** Every reason that would have counted for the chosen material. */
  validReasons: string[];
  materialRating: MaterialRating;
  betterMaterials: string[];
  /** Misconception feedback, or a general note when the sale is lost. */
  whyText: string;
}

function byId<T extends { id: string }>(list: readonly T[], id: string): T {
  const found = list.find((x) => x.id === id);
  if (!found) throw new Error(`Unknown id "${id}"`);
  return found;
}

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** Valid reasons: needed by the job AND true of the material. */
export function validReasonsFor(job: Job, mat: Material): string[] {
  return job.needs.filter((n) => mat.props.includes(n));
}

/**
 * Good material + valid reason = full sale (£50). Good material + weak reason, or
 * ok material + valid reason = partial (£25). Anything else is lost.
 */
export function evaluate(content: Content, job: Job, matId: string, propId: string): Evaluation {
  const mat = byId(content.materials, matId);
  const validReasons = validReasonsFor(job, mat);
  const reasonOk = validReasons.includes(propId);
  const isGood = job.good.includes(matId);
  const isOk = job.ok.includes(matId);

  let outcome: Outcome = "lost";
  if (isGood) outcome = reasonOk ? "full" : "partial";
  else if (isOk && reasonOk) outcome = "partial";

  const propName = (id: string) => byId(content.properties, id).name.toLowerCase();
  const needsText = job.needs.map(propName).join(", ");
  const whyText =
    job.why?.[matId] ??
    (outcome === "lost" ? `${mat.name} isn't a good match here. This job needs: ${needsText}.` : "");

  return {
    outcome,
    money: outcome === "full" ? FULL : outcome === "partial" ? PARTIAL : 0,
    reasonOk,
    validReasons,
    materialRating: isGood ? "good" : isOk ? "ok" : "bad",
    betterMaterials: job.good.slice(),
    whyText,
  };
}

/**
 * Up to `max` (default 8) shuffled reasons to choose from: every need, up to 2 true-but-irrelevant
 * properties of the chosen material (1 when `max` is smaller), then distractors it does not have.
 */
export function reasonOptions(
  content: Content,
  job: Job,
  matId: string,
  rng: Rng,
  max: number = MAX_REASON_OPTIONS,
): string[] {
  const mat = byId(content.materials, matId);
  const chosen = [...job.needs];
  const trueExtras = shuffle(mat.props.filter((p) => !chosen.includes(p)), rng).slice(0, max < MAX_REASON_OPTIONS ? 1 : 2);
  chosen.push(...trueExtras);
  const distractors = shuffle(
    content.properties.map((p) => p.id).filter((p) => !chosen.includes(p) && !mat.props.includes(p)),
    rng,
  );
  for (const d of distractors) {
    if (chosen.length >= max) break;
    chosen.push(d);
  }
  return shuffle(chosen, rng);
}

/** Weighted pick without replacement; jobs whose best materials were missed come up more often. */
export function pickJobs(content: Content, misses: Misses, n: number, rng: Rng): Job[] {
  const weight = (job: Job) => 1 + 3 * job.good.reduce((s, id) => s + Math.min(misses[id] ?? 0, MISS_CAP), 0);
  const pool = content.jobs.slice();
  const picked: Job[] = [];
  while (picked.length < n && pool.length) {
    const total = pool.reduce((s, j) => s + weight(j), 0);
    let r = rng() * total;
    let idx = pool.findIndex((j) => (r -= weight(j)) < 0);
    if (idx < 0) idx = pool.length - 1;
    picked.push(pool.splice(idx, 1)[0] as Job);
  }
  return picked;
}

/** Returns a new misses record with each of the job's best materials counted once more. */
export function recordMiss(misses: Misses, job: Job): Misses {
  const next = { ...misses };
  for (const id of job.good) next[id] = (next[id] ?? 0) + 1;
  return next;
}

/** The category a job is shown under: that of its first good material. */
export function jobCategory(content: Content, job: Job): string {
  return byId(content.materials, job.good[0] as string).cat;
}

/** Small seeded RNG (mulberry32) for repeatable games and tests. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
