// "Your data" (docs/PROFILE.md): everything this site's database holds about the signed-in person,
// found by their UMS person id. It is only game data: names, schools, classes and plans live in UMS
// (class names here are read from UMS for the page, not stored). Quick class games and guests'
// play keep nothing that could be shown here.
// Read-only, for the person themselves: GET /api/me/data with their own Bearer token.
//
// Flagged answers are not here: a flag stores no name, id or address, so none can be linked to anyone.
// Nothing here is sent anywhere else; it is read from the database and returned to the person.
// Every value returned is a string, number, boolean or null (or lists and objects of them): the
// page shows them as text.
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

export function createProfile(db) {
  const q = {
    pupilClasses: db.prepare("SELECT DISTINCT ums_class_id AS id FROM class_plays WHERE person_id = ?"),
    pupilPlays: db.prepare(
      `SELECT cp.game_id, cp.settings, cp.started_at, cp.updated_at, cp.money, cp.served, cp.full, cp.finished,
              cp.completed, cp.session_code, cp.answers, h.title AS homework_title, cp.homework_id
       FROM class_plays cp LEFT JOIN homework h ON h.id = cp.homework_id
       WHERE cp.ums_class_id = ? AND cp.person_id = ? ORDER BY cp.started_at DESC`,
    ),
    classHomework: db.prepare(
      `SELECT h.id, h.title, h.games, h.set_at, h.due_at,
              (SELECT count(*) FROM class_plays cp WHERE cp.homework_id = h.id AND cp.person_id = ? AND cp.completed = 1) AS done
       FROM homework h WHERE h.ums_class_id = ? ORDER BY h.due_at DESC`,
    ),
    hosted: db.prepare(
      `SELECT s.code, s.title, s.created_at, s.live, s.ums_class_id,
              (SELECT count(*) FROM players p WHERE p.session_id = s.id) AS players
       FROM sessions s WHERE s.owner_sub = ? ORDER BY s.created_at DESC`,
    ),
    players: db.prepare(
      `SELECT p.id, p.joined_at, p.hidden, s.code, s.title, s.created_at, s.live
       FROM players p JOIN sessions s ON s.id = p.session_id WHERE p.person_id = ? ORDER BY p.joined_at DESC`,
    ),
    plays: db.prepare(
      `SELECT started_at, updated_at, money, served, full, finished FROM plays WHERE player_id = ? ORDER BY started_at DESC`,
    ),
    signIns: db.prepare(
      `SELECT created_at, last_used_at FROM ums_sessions WHERE person_id = ? ORDER BY last_used_at DESC`,
    ),
  };

  /**
   * Everything stored about `sub`, shaped for the profile page. `classNames` maps UMS class ids to
   * their names, as UMS gave them for this request.
   */
  function dataFor(sub, classNames = new Map()) {
    const className = (id) => (id ? (classNames.get(id) ?? "A class you were in") : null);
    const hosted = q.hosted.all(sub).map((s) => ({
      code: s.code,
      title: s.title,
      createdAt: s.created_at,
      live: Boolean(s.live),
      className: className(s.ums_class_id),
      players: s.players,
    }));
    const teacher = hosted.length ? { games: hosted } : null;

    const classes = q.pupilClasses.all(sub).map(({ id }) => ({
      className: className(id),
      games: q.pupilPlays.all(id, sub).map((g) => ({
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
      homework: q.classHomework.all(sub, id).map((h) => ({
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
