#!/usr/bin/env node
// The standard test dataset: a realistic, made-up set of the shop's own game data, for a fresh
// database (scripts/release-test.sh, local development). No real people: UMS is the only source of
// schools, classes and pupils, so everything here is keyed on made-up UMS-style ids
// (5eed0000-… UUIDs) and nothing holds a name except quick-game names, which the game makes up
// anyway (colour-material-animal).
//
// Safe to run again: every row has a fixed id, and the seed deletes its own rows and writes them
// fresh in one transaction, with times relative to now. It refuses a database that holds classes
// it did not write (a real one), unless --force.
//
//   node scripts/seed.mjs            DATA_DIR (default .data)/materials-shop.db
//   node scripts/seed.mjs --check    prints what is there and exits non-zero if the seed is missing
//
// In the Docker stack: docker compose run --rm --no-deps -v "$PWD:/repo:ro" api node /repo/scripts/seed.mjs
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../server/db.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const dataDir = process.env.DATA_DIR ?? join(root, ".data");
const NOW = new Date();

/** Fixed made-up UMS-style ids: 5eed0000-<kind>-4000-8000-<n>. */
const id = (kind, n) => `5eed0000-${kind}-4000-8000-${String(n).padStart(12, "0")}`;
const SCHOOLS = [id("5c00", 1), id("5c00", 2)];
// Settings in the shape of the app's Settings (server/leaderboard.mjs parseSettings).
const STARTER_DAY = { mode: "day", minutes: 10, categories: ["timber", "metal", "polymer"], difficulty: "starter", pastPapersOnly: false };
const STANDARD_DAY = { mode: "day", minutes: 10, categories: ["timber", "metal", "polymer", "textile", "paper"], difficulty: "standard", pastPapersOnly: false };
const TIMED_EXPERT = { mode: "timed", minutes: 5, categories: ["timber", "metal", "polymer", "textile", "paper"], difficulty: "expert", pastPapersOnly: true };
const TIMBER_ONLY = { mode: "day", minutes: 10, categories: ["timber"], difficulty: "standard", pastPapersOnly: false };
export const CLASSES = [
  { id: id("c1a5", 1), school: SCHOOLS[0], settings: STANDARD_DAY, pupils: 12, addedDaysAgo: 60 },
  { id: id("c1a5", 2), school: SCHOOLS[0], settings: STARTER_DAY, pupils: 10, addedDaysAgo: 45 },
  { id: id("c1a5", 3), school: SCHOOLS[0], settings: null, pupils: 0, addedDaysAgo: 2 }, // added, nobody has played yet
  { id: id("c1a5", 4), school: SCHOOLS[1], settings: TIMED_EXPERT, pupils: 8, addedDaysAgo: 30 },
];
const LIVE_GAME = { id: "seed-session-live", code: "SEEDLV", classIndex: 0 };
const QUICK_GAME = { id: "seed-session-quick", code: "SEEDQK", hostToken: "seed-quick-game-host-token" };
const FLAG_IDS = Array.from({ length: 6 }, (_, i) => `seed-flag-${i + 1}`);

const hash = (s) => createHash("sha256").update(s).digest("hex");
const ago = (minutes) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const ahead = (minutes) => ago(-minutes);

/** A small fixed random sequence, so every run writes the same data. */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const content = (name) => JSON.parse(readFileSync(join(root, "content", name), "utf8"));
const JOBS = content("jobs.json");
const MATERIALS = new Map(content("materials.json").map((m) => [m.id, m]));
const jobCats = (job) => new Set([...job.good, ...job.ok, ...job.bad].map((m) => MATERIALS.get(m)?.cat).filter(Boolean));

/** One customer's answer, in the shape the game posts (server/classes.mjs parseAnswers). */
function answer(rand, settings, skill) {
  const jobs = JOBS.filter((j) => [...jobCats(j)].some((c) => settings.categories.includes(c)));
  const job = jobs[Math.floor(rand() * jobs.length)];
  const roll = rand();
  const o = roll < skill ? "full" : roll < skill + (1 - skill) / 2 && (job.ok.length || job.good.length) ? "partial" : "lost";
  const from = o === "full" ? job.good : o === "partial" ? (job.ok.length ? job.ok : job.good) : job.bad.length ? job.bad : job.good;
  const m = from[Math.floor(rand() * from.length)];
  // A partial sale is the right material with the wrong reason, or a near-miss material.
  const c = o === "partial" && !job.ok.length ? (MATERIALS.get(m)?.props.find((p) => !job.needs.includes(p)) ?? job.needs[0]) : job.needs[0];
  return { j: job.id, m, c, o };
}

/** A game of `served` customers and its totals. */
function game(rand, settings, skill, served) {
  const answers = Array.from({ length: served }, () => answer(rand, settings, skill));
  const full = answers.filter((a) => a.o === "full").length;
  const partial = answers.filter((a) => a.o === "partial").length;
  return { answers, served, full, money: 50 * full + 25 * partial };
}

function seed(db) {
  const rand = prng(20261207);
  const counts = { shop_classes: 0, homework: 0, class_plays: 0, sessions: 0, players: 0, plays: 0, flags: 0 };
  const ins = (table, row) => {
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((k) => `:${k}`).join(", ")})`).run(row);
    counts[table]++;
  };

  // Out with the seed's own rows (homework, class games, players and plays go with their class).
  const del = (sql, ...ids) => db.prepare(sql).run(...ids);
  for (const c of CLASSES) del("DELETE FROM shop_classes WHERE ums_class_id = ?", c.id);
  del("DELETE FROM sessions WHERE id IN (?, ?) OR code IN (?, ?)", LIVE_GAME.id, QUICK_GAME.id, LIVE_GAME.code, QUICK_GAME.code);
  for (const f of FLAG_IDS) del("DELETE FROM flags WHERE id = ?", f);

  CLASSES.forEach((c, ci) => {
    ins("shop_classes", { ums_class_id: c.id, ums_school_id: c.school, settings: c.settings && JSON.stringify(c.settings), added_at: ago(c.addedDaysAgo * 1440) });
    if (!c.settings) return;
    const settings = JSON.stringify(c.settings);
    // Homework: one finished last week, one due next week.
    const homework = [
      { id: `seed-hw-${ci + 1}-1`, title: "Materials revision", games: 2, set: 10 * 1440, due: 3 * 1440 },
      { id: `seed-hw-${ci + 1}-2`, title: "Practice before the mock", games: 1, set: 1440, due: -7 * 1440 },
    ];
    for (const h of homework) ins("homework", { id: h.id, ums_class_id: c.id, title: h.title, settings, games: h.games, set_at: ago(h.set), due_at: ago(h.due) });
    for (let p = 1; p <= c.pupils; p++) {
      const person = id(`9a${String(ci + 1).padStart(2, "0")}`, p);
      const skill = 0.35 + rand() * 0.55;
      const games = 1 + Math.floor(rand() * 4);
      for (let g = 1; g <= games; g++) {
        const startedMin = Math.floor((1 + rand() * 20) * 1440);
        const finished = c.settings.mode === "day" ? rand() > 0.15 : true;
        const served = c.settings.mode === "day" ? (finished ? 8 : 2 + Math.floor(rand() * 5)) : 6 + Math.floor(rand() * 12);
        const r = game(rand, c.settings, skill, served);
        const hw = g === 1 && p % 3 !== 0 ? homework[0].id : null;
        ins("class_plays", {
          ums_class_id: c.id, person_id: person, game_id: id("6a3e", (ci + 1) * 10000 + p * 100 + g), settings,
          started_at: ago(startedMin), updated_at: ago(startedMin - c.settings.minutes), money: r.money, served: r.served, full: r.full,
          finished: finished ? 1 : 0, session_code: null, answers: JSON.stringify(r.answers), homework_id: hw, completed: finished ? 1 : 0,
        });
      }
    }
  });

  // A class game from yesterday's lesson: closed, everyone played the same customers.
  const live = CLASSES[LIVE_GAME.classIndex];
  ins("sessions", {
    id: LIVE_GAME.id, code: LIVE_GAME.code, owner_sub: id("7eac", 1), title: "Lesson starter", settings: JSON.stringify(live.settings),
    created_at: ago(1500), closes_at: ago(1320), closed_at: ago(1450), live: 1, started_at: ago(1490), seed: 424242, ums_class_id: live.id, host_hash: null,
  });
  for (let p = 1; p <= 8; p++) {
    const pid = `seed-live-player-${p}`;
    ins("players", { id: pid, session_id: LIVE_GAME.id, token_hash: hash(`seed-live-${p}`), person_id: id("9a01", p), name: "", joined_at: ago(1495), hidden: 0 });
    const r = game(rand, live.settings, 0.4 + rand() * 0.5, 8);
    ins("plays", { player_id: pid, game_id: id("6a3e", 900 + p), started_at: ago(1490), updated_at: ago(1475), money: r.money, served: r.served, full: r.full, finished: 1 });
  }

  // A quick class game open now (no class, no sign-in): made-up names only.
  const names = ["teal-oak-otter", "amber-steel-wren", "plum-felt-badger", "navy-acrylic-heron", "lime-balsa-gecko"];
  ins("sessions", {
    id: QUICK_GAME.id, code: QUICK_GAME.code, owner_sub: "", title: "", settings: JSON.stringify(STARTER_DAY),
    created_at: ago(5), closes_at: ahead(175), closed_at: null, live: 0, started_at: null, seed: null, ums_class_id: null, host_hash: hash(QUICK_GAME.hostToken),
  });
  names.forEach((name, i) => {
    const pid = `seed-quick-player-${i + 1}`;
    ins("players", { id: pid, session_id: QUICK_GAME.id, token_hash: hash(`seed-quick-${i}`), person_id: null, name, joined_at: ago(4), hidden: 0 });
    const r = game(rand, STARTER_DAY, 0.5 + rand() * 0.4, 1 + i);
    ins("plays", { player_id: pid, game_id: id("6a3e", 800 + i), started_at: ago(3), updated_at: ago(1), money: r.money, served: r.served, full: r.full, finished: 0 });
  });

  // Flagged answers: fixed reasons only, two already checked by a teacher.
  const reasons = ["wrong-material", "wrong-reason", "unclear-question", "other"];
  FLAG_IDS.forEach((fid, i) => {
    const job = JOBS[(i * 7) % JOBS.length];
    const mat = (job.bad[0] ?? job.good[0]);
    ins("flags", {
      id: fid, at: ago((i + 1) * 600), job_id: job.id, mat_id: mat, prop_id: job.needs[0], outcome: i % 2 ? "partial" : "lost",
      content_version: content("meta.json").contentVersion, comment: "", reason: reasons[i % reasons.length], game_id: null, checked_at: i < 2 ? ago(i * 60 + 30) : null,
    });
  });
  return counts;
}

/** What the seed wrote that is still there. */
export function seedPresent(db) {
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  return {
    shop_classes: n(`SELECT count(*) AS n FROM shop_classes WHERE ums_class_id LIKE '5eed0000-%'`),
    class_plays: n(`SELECT count(*) AS n FROM class_plays WHERE ums_class_id LIKE '5eed0000-%'`),
    homework: n(`SELECT count(*) AS n FROM homework WHERE id LIKE 'seed-hw-%'`),
    sessions: n(`SELECT count(*) AS n FROM sessions WHERE id LIKE 'seed-session-%'`),
    players: n(`SELECT count(*) AS n FROM players WHERE id LIKE 'seed-%'`),
    plays: n(`SELECT count(*) AS n FROM plays WHERE player_id LIKE 'seed-%'`),
    flags: n(`SELECT count(*) AS n FROM flags WHERE id LIKE 'seed-flag-%'`),
  };
}

export function runSeed(file, { force = false } = {}) {
  const db = openDb(file);
  try {
    const others = db.prepare(`SELECT count(*) AS n FROM shop_classes WHERE ums_class_id NOT LIKE '5eed0000-%'`).get().n;
    if (others && !force) throw new Error(`${file} holds ${others} real class(es): the seed is for test databases only (--force to seed anyway).`);
    db.exec("BEGIN");
    try {
      const counts = seed(db);
      db.exec("COMMIT");
      return counts;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, "materials-shop.db");
  try {
    if (args.has("--check")) {
      const db = openDb(file);
      const present = seedPresent(db);
      db.close();
      console.log(`seed: ${file}: ${JSON.stringify(present)}`);
      process.exit(Object.values(present).every((v) => v > 0) ? 0 : 1);
    }
    const counts = runSeed(file, { force: args.has("--force") });
    console.log(`seed: wrote ${JSON.stringify(counts)} to ${file}`);
  } catch (e) {
    console.error(`seed: ${e.message}`);
    process.exit(1);
  }
}
