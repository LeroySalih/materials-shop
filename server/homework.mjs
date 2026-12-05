// Homework (docs/HOMEWORK.md): a teacher whose school has the School Licence (UMS's `homework`
// feature, billing.mjs) sets a class a game: its settings, how many games to play to the end,
// and a due date. Pupils in the class see it on their start screen and play it; each game they play
// for it is recorded with the homework's id. The teacher sees a completion list: who has done it
// (on time or late), who has started, who is late, and who hasn't started, with their results.
//
// A game counts towards homework only when it was played to its end (`completed`): a day in the
// shop with 8 customers served or the stars run out, or a game against the clock that ran for its
// minutes. Pressing "End game" early is recorded, but doesn't count. The day's end is worked out from
// the score; the clock's from the server's own times (the game's first and last report).
//
// Teacher (Bearer context token), under /api/classes/<id> (classes.mjs finds the class; <id> is
// the UMS class id). The pupils on a completion list are the class's pupils in UMS, read live.
//   GET    /homework            the class's homework, newest due first, with counts
//   POST   /homework            {title?, settings, games?, dueAt}             set homework (own class, within the plan)
//   GET    /homework/<hid>      the completion list: every pupil, their status and results
//   POST   /homework/<hid>      {title?, dueAt?}                               change the title or due date
//   DELETE /homework/<hid>      deletes it (pupils' games stay, no longer marked as homework)
// Pupils get their class's homework with their class (GET /api/my-classes/<id>), and send `homework: <id>`
// with each game's progress.
import { randomUUID } from "node:crypto";
import { parseSettings, percentOf } from "./leaderboard.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = 86_400_000;
const DAY_LENGTH = 8;
const START_STARS = 5;
const FULL_MONEY = 50;
const PARTIAL_MONEY = 25;
const MAX_HOMEWORK = 200; // per class
const MAX_GAMES = 10;
const CLOCK_GRACE_MS = 10_000; // network delay between a timed game's first report and its start
/** How far back a pupil still sees homework that was due (done or not). */
export const PUPIL_DAYS_BACK = 28;
const PUPIL_MAX = 20;

/**
 * Was this game played to its end, rather than stopped early? `startedAt` and `at` are the server's
 * times of the game's first and latest report.
 */
export function isCompleted(settings, progress, startedAt, at) {
  if (!progress.finished) return false;
  if (settings.mode === "day") {
    const partial = (progress.money - FULL_MONEY * progress.full) / PARTIAL_MONEY;
    const lost = progress.served - progress.full - partial;
    return progress.served >= DAY_LENGTH || lost >= START_STARS;
  }
  return Date.parse(at) - Date.parse(startedAt) >= settings.minutes * 60_000 - CLOCK_GRACE_MS;
}

export function cleanTitle(raw) {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
}

/** A due date: an ISO time within a year of now. Returns the ISO string or null. */
export function parseDue(raw, nowMs) {
  if (typeof raw !== "string" || raw.length > 40) return null;
  const t = Date.parse(raw);
  if (!Number.isFinite(t) || Math.abs(t - nowMs) > 366 * DAY) return null;
  return new Date(t).toISOString();
}

/**
 * One pupil's standing on one homework, from their games for it:
 * "done" (enough completed games by the due date), "done-late", "started", "not-started", or "late"
 * (due date passed, not done; `started` says whether they began).
 */
export function pupilStatus(hw, plays, nowIso) {
  const completed = plays.filter((g) => g.completed).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const doneAt = completed.length >= hw.games ? completed[hw.games - 1].updated_at : null;
  const status = doneAt ? (doneAt <= hw.due_at ? "done" : "done-late") : nowIso > hw.due_at ? "late" : plays.length ? "started" : "not-started";
  // Their best game for it: the best completed one, else the best of any.
  const pool = completed.length ? completed : plays;
  const best = pool.reduce((b, g) => (!b || g.money > b.money || (g.money === b.money && g.served < b.served) ? g : b), null);
  return {
    status,
    started: plays.length > 0,
    games: plays.length,
    completed: completed.length,
    doneAt,
    best: best ? { money: best.money, served: best.served, full: best.full, percent: percentOf(best.money, best.served), completed: Boolean(best.completed), at: best.updated_at } : null,
  };
}

const COUNT_KEYS = { done: "done", "done-late": "doneLate", started: "started", "not-started": "notStarted", late: "late" };

export function createHomework(db, h) {
  const q = {
    insert: db.prepare("INSERT INTO homework (id, ums_class_id, title, settings, games, set_at, due_at) VALUES (:id, :classId, :title, :settings, :games, :setAt, :dueAt)"),
    count: db.prepare("SELECT count(*) AS n FROM homework WHERE ums_class_id = ?"),
    ofClass: db.prepare("SELECT * FROM homework WHERE ums_class_id = ? ORDER BY due_at DESC, set_at DESC"),
    forPupils: db.prepare("SELECT * FROM homework WHERE ums_class_id = ? AND due_at > ? ORDER BY due_at, set_at LIMIT ?"),
    byId: db.prepare("SELECT * FROM homework WHERE id = ? AND ums_class_id = ?"),
    update: db.prepare("UPDATE homework SET title = :title, due_at = :dueAt WHERE id = :id"),
    remove: db.prepare("DELETE FROM homework WHERE id = ?"),
    plays: db.prepare(
      `SELECT homework_id, person_id AS pupil_id, money, served, full, finished, completed, started_at, updated_at
       FROM class_plays WHERE ums_class_id = ? AND homework_id IS NOT NULL`,
    ),
    pupilPlays: db.prepare(
      "SELECT homework_id, money, served, full, finished, completed, started_at, updated_at FROM class_plays WHERE ums_class_id = ? AND person_id = ? AND homework_id IS NOT NULL",
    ),
  };
  const nowIso = () => h.now().toISOString();

  const view = (hw) => ({ id: hw.id, title: hw.title, settings: JSON.parse(hw.settings), games: hw.games, setAt: hw.set_at, dueAt: hw.due_at });

  /** Every homework id -> pupil id -> their games for it. */
  function playsByHomework(classId) {
    const out = new Map();
    for (const g of q.plays.all(classId)) {
      let m = out.get(g.homework_id);
      if (!m) out.set(g.homework_id, (m = new Map()));
      const list = m.get(g.pupil_id) ?? [];
      list.push(g);
      m.set(g.pupil_id, list);
    }
    return out;
  }

  const planError = (licence) => (licence.limits.homework ? null : "Homework with due dates comes with your school's School Licence.");

  /**
   * Requests under /api/classes/<id>/homework. Returns null for other paths. `pupils()` gives the
   * class's pupils [{id, name}] (from UMS); `requireActive(doing)` throws unless the licence covers it.
   */
  async function handleTeacher(req, res, { c, mine, licence, rest, pupils: pupilsOf, requireActive }) {
    const m = /^\/homework(?:\/([^/]+))?$/.exec(rest);
    if (!m) return null;
    const { send, readBody } = h;
    const no = planError(licence);
    if (no) return send(res, 402, { error: no });
    if (req.method !== "GET" && !mine) return send(res, 403, { error: "This is another teacher's class: you can see its homework but not change it." });
    const now = nowIso();

    if (!m[1]) {
      if (req.method === "GET") {
        const pupils = await pupilsOf();
        const plays = playsByHomework(c.id);
        return send(res, 200, {
          pupils: pupils.length,
          homework: q.ofClass.all(c.id).map((hw) => {
            const counts = { done: 0, doneLate: 0, started: 0, notStarted: 0, late: 0 };
            const byPupil = plays.get(hw.id) ?? new Map();
            for (const p of pupils) counts[COUNT_KEYS[pupilStatus(hw, byPupil.get(p.id) ?? [], now).status]]++;
            return { ...view(hw), counts };
          }),
        });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      await requireActive("set homework");
      const body = await readBody(req);
      const s = parseSettings(body?.settings);
      if (s.error) return send(res, 400, { error: s.error });
      const games = body?.games === undefined ? 1 : body.games;
      if (!Number.isInteger(games) || games < 1 || games > MAX_GAMES) return send(res, 400, { error: `Choose between 1 and ${MAX_GAMES} games.` });
      const dueAt = parseDue(body?.dueAt, h.now().getTime());
      if (!dueAt) return send(res, 400, { error: "Choose a due date within the next year." });
      if (dueAt <= now) return send(res, 400, { error: "Choose a due date in the future." });
      if (q.count.get(c.id).n >= MAX_HOMEWORK) return send(res, 409, { error: `A class can have up to ${MAX_HOMEWORK} homeworks. Delete old ones first.` });
      const hw = { id: randomUUID(), classId: c.id, title: cleanTitle(body?.title), settings: JSON.stringify(s.settings), games, setAt: now, dueAt };
      q.insert.run(hw);
      return send(res, 201, view(q.byId.get(hw.id, c.id)));
    }

    const hw = UUID.test(m[1]) ? q.byId.get(m[1], c.id) : null;
    if (!hw) return send(res, 404, { error: "No such homework." });
    if (req.method === "GET") {
      const byPupil = playsByHomework(c.id).get(hw.id) ?? new Map();
      return send(res, 200, {
        homework: view(hw),
        pupils: (await pupilsOf()).map((p) => ({ id: p.id, name: p.name, ...pupilStatus(hw, byPupil.get(p.id) ?? [], now) })),
      });
    }
    if (req.method === "POST") {
      await requireActive("change homework");
      const body = await readBody(req);
      const title = body?.title === undefined ? hw.title : cleanTitle(body.title);
      let dueAt = hw.due_at;
      if (body?.dueAt !== undefined) {
        dueAt = parseDue(body.dueAt, h.now().getTime());
        if (!dueAt) return send(res, 400, { error: "Choose a due date within a year of today." });
      }
      q.update.run({ id: hw.id, title, dueAt });
      return send(res, 200, view(q.byId.get(hw.id, c.id)));
    }
    if (req.method === "DELETE") {
      q.remove.run(hw.id);
      return send(res, 204);
    }
    return send(res, 405, { error: "Use GET, POST or DELETE." });
  }

  /**
   * The homework a pupil sees on their start screen: not yet due, or due in the last few weeks,
   * soonest due first, each with how they're getting on. Empty when the school's plan has no homework.
   */
  function forPupil(c, licence, personId) {
    if (!licence.limits.homework) return [];
    const now = nowIso();
    const since = new Date(h.now().getTime() - PUPIL_DAYS_BACK * DAY).toISOString();
    const mine = new Map();
    for (const g of q.pupilPlays.all(c.id, personId)) mine.set(g.homework_id, [...(mine.get(g.homework_id) ?? []), g]);
    return q.forPupils.all(c.id, since, PUPIL_MAX).map((hw) => {
      const s = pupilStatus(hw, mine.get(hw.id) ?? [], now);
      return { ...view(hw), status: s.status, completed: s.completed, best: s.best ? { money: s.best.money, percent: s.best.percent } : null };
    });
  }

  /**
   * The homework a game is played for: its id when the game's settings are the homework's and the
   * school's plan has homework; null when no homework was named (or it was deleted, or the plan
   * lapsed: the game is still recorded); an error when the settings don't match.
   */
  function homeworkFor(c, licence, raw, settings) {
    if (raw === undefined || raw === null) return { id: null };
    if (typeof raw !== "string" || !UUID.test(raw)) return { error: "Bad homework." };
    const hw = q.byId.get(raw, c.id);
    if (!hw || !licence.limits.homework) return { id: null };
    if (hw.settings !== JSON.stringify(settings)) return { error: "This game isn't the one your teacher set for homework." };
    return { id: hw.id };
  }

  return { handleTeacher, forPupil, homeworkFor };
}
