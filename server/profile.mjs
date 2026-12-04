// "Your data" (docs/PROFILE.md): everything this site's database holds about the signed-in person,
// found by their id (the DINO user id, or under UMS the person_id, kept in the dino_sub columns).
// Read-only, for the person themselves: GET /api/me/data with their own Bearer token.
//
// Flagged answers are not here: a flag stores no name, id or address, so none can be linked to anyone.
// Nothing here is sent anywhere else; it is read from the database and returned to the person.
// Every value returned is a string, number, boolean or null (or lists and objects of them): the
// page shows them as text.
import { licenceFromUms } from "./billing.mjs";

const parseJson = (s) => {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};

/** The parts of a game's settings worth showing (mode, minutes, difficulty …), or null. */
function settingsOf(raw) {
  const s = parseJson(raw);
  if (!s || typeof s !== "object") return null;
  return {
    mode: s.mode === "timed" ? "timed" : "day",
    minutes: Number.isFinite(s.minutes) ? s.minutes : null,
    difficulty: typeof s.difficulty === "string" ? s.difficulty : null,
    categories: Array.isArray(s.categories) ? s.categories.filter((c) => typeof c === "string") : [],
    pastPapersOnly: Boolean(s.pastPapersOnly),
  };
}

const answersCount = (raw) => {
  const a = parseJson(raw);
  return Array.isArray(a) ? a.length : 0;
};

const PLAN_NAMES = { free: "Teacher Free", teacher: "Teacher Paid", school: "School Licence" };

/** The plan UMS last gave a teacher, as words ("Teacher Paid (free trial)"), or null. */
function planName(raw) {
  const stored = parseJson(raw);
  if (!stored) return null;
  const l = licenceFromUms(stored);
  return `${PLAN_NAMES[l.plan] ?? l.plan}${l.trial ? " (free trial)" : ""}`;
}

export function createProfile(db) {
  const q = {
    teacher: db.prepare(
      `SELECT t.id, t.email, t.name, t.created_at, t.trial_ends_at, t.last_seen_at, t.ums_plan, t.ums_plan_at,
              t.ums_mapped_at, t.pending_school_name, s.name AS school_name
       FROM teachers t LEFT JOIN schools s ON s.id = t.school_id WHERE t.dino_sub = ?`,
    ),
    teacherClasses: db.prepare(
      `SELECT c.id, c.name, c.code, c.created_at, c.joining,
              (SELECT count(*) FROM class_pupils p WHERE p.class_id = c.id) AS pupils,
              (SELECT count(*) FROM homework h WHERE h.class_id = c.id) AS homework
       FROM classes c WHERE c.teacher_id = ? ORDER BY c.created_at`,
    ),
    teacherSessions: db.prepare(
      `SELECT s.code, s.title, s.created_at, s.live, c.name AS class_name,
              (SELECT count(*) FROM players p WHERE p.session_id = s.id) AS players
       FROM sessions s LEFT JOIN classes c ON c.id = s.class_id WHERE s.owner_sub = ? ORDER BY s.created_at DESC`,
    ),
    codes: db.prepare(
      `SELECT c.code, r.at, r.ends_at FROM code_redemptions r JOIN codes c ON c.id = r.code_id WHERE r.teacher_id = ? ORDER BY r.at`,
    ),
    pupilClasses: db.prepare(
      `SELECT p.id, p.name, p.joined_at, c.name AS class_name, c.id AS class_id, t.name AS teacher_name
       FROM class_pupils p JOIN classes c ON c.id = p.class_id JOIN teachers t ON t.id = c.teacher_id
       WHERE p.dino_sub = ? ORDER BY p.joined_at`,
    ),
    pupilPlays: db.prepare(
      `SELECT cp.game_id, cp.settings, cp.started_at, cp.updated_at, cp.money, cp.served, cp.full, cp.finished,
              cp.completed, cp.session_code, cp.answers, h.title AS homework_title, cp.homework_id
       FROM class_plays cp LEFT JOIN homework h ON h.id = cp.homework_id
       WHERE cp.pupil_id = ? ORDER BY cp.started_at DESC`,
    ),
    classHomework: db.prepare(
      `SELECT h.id, h.title, h.games, h.set_at, h.due_at,
              (SELECT count(*) FROM class_plays cp WHERE cp.homework_id = h.id AND cp.pupil_id = ? AND cp.completed = 1) AS done
       FROM homework h WHERE h.class_id = ? ORDER BY h.due_at DESC`,
    ),
    players: db.prepare(
      `SELECT p.id, p.name, p.joined_at, p.hidden, s.code, s.title, s.created_at, s.live
       FROM players p JOIN sessions s ON s.id = p.session_id WHERE p.dino_sub = ? ORDER BY p.joined_at DESC`,
    ),
    plays: db.prepare(
      `SELECT started_at, updated_at, money, served, full, finished FROM plays WHERE player_id = ? ORDER BY started_at DESC`,
    ),
    signIns: db.prepare(
      `SELECT created_at, last_used_at FROM ums_sessions WHERE person_id = ? ORDER BY last_used_at DESC`,
    ),
  };

  /** Everything stored about `sub`, shaped for the profile page. */
  function dataFor(sub) {
    const t = q.teacher.get(sub);
    const teacher = t
      ? {
          name: t.name,
          email: t.email ?? null,
          createdAt: t.created_at,
          trialEndsAt: t.trial_ends_at,
          lastSeenAt: t.last_seen_at ?? null,
          school: t.school_name ?? null,
          pendingSchoolName: t.pending_school_name ?? null,
          plan: planName(t.ums_plan),
          planCheckedAt: t.ums_plan_at ?? null,
          linkedToSchoolAccountAt: t.ums_mapped_at ?? null,
          codes: q.codes.all(t.id).map((r) => ({ code: r.code, at: r.at, endsAt: r.ends_at })),
          classes: q.teacherClasses.all(t.id).map((c) => ({
            name: c.name,
            code: c.code,
            createdAt: c.created_at,
            takingPupils: Boolean(c.joining),
            pupils: c.pupils,
            homework: c.homework,
          })),
          games: q.teacherSessions.all(t.id).map((s) => ({
            code: s.code,
            title: s.title,
            createdAt: s.created_at,
            live: Boolean(s.live),
            className: s.class_name ?? null,
            players: s.players,
          })),
        }
      : null;

    const classes = q.pupilClasses.all(sub).map((p) => ({
      className: p.class_name,
      teacher: p.teacher_name || null,
      nameShown: p.name,
      joinedAt: p.joined_at,
      games: q.pupilPlays.all(p.id).map((g) => ({
        startedAt: g.started_at,
        updatedAt: g.updated_at,
        settings: settingsOf(g.settings),
        money: g.money,
        served: g.served,
        full: g.full,
        finished: Boolean(g.finished),
        completed: Boolean(g.completed),
        liveGame: g.session_code ?? null,
        homework: g.homework_id ? g.homework_title || "Homework" : null,
        answers: answersCount(g.answers),
      })),
      homework: q.classHomework.all(p.id, p.class_id).map((h) => ({
        title: h.title,
        games: h.games,
        setAt: h.set_at,
        dueAt: h.due_at,
        done: h.done,
      })),
    }));

    const classGames = q.players.all(sub).map((p) => ({
      code: p.code,
      title: p.title,
      createdAt: p.created_at,
      live: Boolean(p.live),
      nameShown: p.name,
      joinedAt: p.joined_at,
      removedByTeacher: Boolean(p.hidden),
      plays: q.plays.all(p.id).map((g) => ({
        startedAt: g.started_at,
        updatedAt: g.updated_at,
        money: g.money,
        served: g.served,
        full: g.full,
        finished: Boolean(g.finished),
      })),
    }));

    const signIns = q.signIns.all(sub).map((r) => ({ createdAt: r.created_at, lastUsedAt: r.last_used_at }));

    return { id: sub, teacher, classes, classGames, signIns };
  }

  return { dataFor };
}
