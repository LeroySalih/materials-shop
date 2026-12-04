// Classes (docs/CLASSES.md): a teacher makes a class (as many as their plan allows: PLANS in
// accounts.mjs) and gets its join code. Pupils join
// once (signed in with DINO, or as a guest with a name; the place is kept on their device) and every
// game they play after that is recorded, so the teacher can track each pupil. A class can fix the
// game settings, or leave pupils to choose.
//
// Teacher (Bearer teacher token):
//   GET    /api/classes                       their classes
//   POST   /api/classes                       {name, settings|null}            within the plan's number of classes
//   GET    /api/classes/<id>                  the class, its pupils and their totals
//   POST   /api/classes/<id>                  {name?, settings?, joining?}     the class must be within the plan
//   POST   /api/classes/<id>/code             a new join code                  the class must be within the plan
//   DELETE /api/classes/<id>                  deletes the class and everything in it
//   GET    /api/classes/<id>/games             every game every pupil has played, newest first
//   GET    /api/classes/<id>/pupils/<pid>     one pupil's games
//   POST   /api/classes/<id>/pupils/<pid>     {name}                           the class must be within the plan
//   DELETE /api/classes/<id>/pupils/<pid>     removes the pupil and their games
// Pupils:
//   GET    /api/class/<code>                  the class's name, teacher, settings, whether it takes pupils
//   POST   /api/class/<code>/join             {name} as a guest, or a DINO (or, under UMS, context) Bearer token
//   GET    /api/class/<code>/pupils/<pid>     (Bearer pupil token) still in the class?
//   POST   /api/class/<code>/pupils/<pid>/plays/<gameId>  (Bearer pupil token) {settings, money, served, full, finished, session?}
//          `session` is the code of the class game it was played in, if any.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cleanNickname, newCode, normaliseCode, parseProgress, parseSettings, percentOf, shortName } from "./leaderboard.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CLASSES = 60; // even with no plan limit (a school licence)
const MAX_PLAYS = 2000; // games per pupil
const hash = (s) => createHash("sha256").update(s).digest("hex");

export function cleanClassName(raw) {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return s || null;
}

export function createClasses(db, h, accounts) {
  const q = {
    insert: db.prepare("INSERT INTO classes (id, teacher_id, name, code, settings, created_at) VALUES (:id, :teacherId, :name, :code, :settings, :createdAt)"),
    count: db.prepare("SELECT count(*) AS n FROM classes WHERE teacher_id = ?"),
    of: db.prepare(
      `SELECT c.*, (SELECT count(*) FROM class_pupils p WHERE p.class_id = c.id) AS pupils,
              (SELECT max(g.updated_at) FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id WHERE p.class_id = c.id) AS last_played
       FROM classes c WHERE teacher_id = ? ORDER BY c.name`,
    ),
    byId: db.prepare("SELECT * FROM classes WHERE id = ?"),
    byCode: db.prepare("SELECT * FROM classes WHERE code = ?"),
    sessionCode: db.prepare("SELECT 1 FROM sessions WHERE code = ?"),
    liveGames: db.prepare(
      `SELECT code, title, settings, started_at AS startedAt FROM sessions
       WHERE class_id = ? AND live = 1 AND closed_at IS NULL AND closes_at > ? ORDER BY created_at DESC LIMIT 1`,
    ),
    update: db.prepare("UPDATE classes SET name = :name, settings = :settings, joining = :joining WHERE id = :id"),
    setCode: db.prepare("UPDATE classes SET code = ? WHERE id = ?"),
    remove: db.prepare("DELETE FROM classes WHERE id = ?"),
    teacher: db.prepare("SELECT * FROM teachers WHERE id = ?"),
    pupils: db.prepare(
      `SELECT p.id, p.name, p.joined_at AS joinedAt, p.dino_sub IS NOT NULL AS dino,
              count(g.game_id) AS games, coalesce(sum(g.served), 0) AS served, coalesce(sum(g.full), 0) AS full,
              coalesce(sum(g.money), 0) AS money,
              max(CASE WHEN json_extract(g.settings, '$.mode') = 'day' AND g.finished THEN g.money END) AS bestDay,
              max(g.updated_at) AS lastPlayed
       FROM class_pupils p LEFT JOIN class_plays g ON g.pupil_id = p.id
       WHERE p.class_id = ? GROUP BY p.id ORDER BY lower(p.name)`,
    ),
    pupilCount: db.prepare("SELECT count(*) AS n FROM class_pupils WHERE class_id = ?"),
    names: db.prepare("SELECT lower(name) AS n FROM class_pupils WHERE class_id = ? AND id <> ?"),
    pupil: db.prepare("SELECT * FROM class_pupils WHERE class_id = ? AND id = ?"),
    pupilBySub: db.prepare("SELECT * FROM class_pupils WHERE class_id = ? AND dino_sub = ?"),
    insertPupil: db.prepare("INSERT INTO class_pupils (id, class_id, token_hash, dino_sub, name, joined_at) VALUES (:id, :classId, :tokenHash, :dinoSub, :name, :joinedAt)"),
    setToken: db.prepare("UPDATE class_pupils SET token_hash = ? WHERE id = ?"),
    rename: db.prepare("UPDATE class_pupils SET name = ? WHERE id = ? AND class_id = ?"),
    removePupil: db.prepare("DELETE FROM class_pupils WHERE id = ? AND class_id = ?"),
    games: db.prepare(
      `SELECT g.game_id AS gameId, g.settings, g.started_at AS startedAt, g.updated_at AS updatedAt, g.money, g.served, g.full, g.finished,
              g.session_code AS sessionCode, s.title AS sessionTitle, s.live AS sessionLive
       FROM class_plays g LEFT JOIN sessions s ON s.code = g.session_code
       WHERE g.pupil_id = ? ORDER BY g.started_at DESC LIMIT 500`,
    ),
    allGames: db.prepare(
      `SELECT p.id AS pupilId, p.name AS pupil, g.game_id AS gameId, g.settings, g.started_at AS startedAt, g.updated_at AS updatedAt,
              g.money, g.served, g.full, g.finished, g.session_code AS sessionCode, s.title AS sessionTitle, s.live AS sessionLive
       FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id LEFT JOIN sessions s ON s.code = g.session_code
       WHERE p.class_id = ? ORDER BY g.started_at DESC LIMIT 5000`,
    ),
    play: db.prepare("SELECT * FROM class_plays WHERE pupil_id = ? AND game_id = ?"),
    playCount: db.prepare("SELECT count(*) AS n FROM class_plays WHERE pupil_id = ?"),
    insertPlay: db.prepare(
      `INSERT INTO class_plays (pupil_id, game_id, settings, started_at, updated_at, money, served, full, finished, session_code)
       VALUES (:pupilId, :gameId, :settings, :at, :at, :money, :served, :full, :finished, :sessionCode)`,
    ),
    updatePlay: db.prepare("UPDATE class_plays SET updated_at = :at, money = :money, served = :served, full = :full, finished = :finished WHERE pupil_id = :pupilId AND game_id = :gameId"),
  };
  const nowIso = () => h.now().toISOString();
  const gameView = (g) => ({
    ...g,
    settings: JSON.parse(g.settings),
    finished: Boolean(g.finished),
    percent: percentOf(g.money, g.served),
    sessionTitle: g.sessionTitle ?? null,
    sessionLive: g.sessionLive === null || g.sessionLive === undefined ? null : Boolean(g.sessionLive),
  });

  function teacherView(c, tracking) {
    return {
      id: c.id,
      name: c.name,
      code: c.code,
      settings: c.settings ? JSON.parse(c.settings) : null,
      joining: Boolean(c.joining),
      /** Within the teacher's plan: pupils can join and their games are recorded. */
      tracking,
      createdAt: c.created_at,
      pupils: c.pupils,
      lastPlayed: c.last_played ?? null,
    };
  }

  function pupilView(c, teacherRow) {
    const tracking = accounts.activeClassIds(teacherRow).has(c.id);
    return {
      code: c.code,
      name: c.name,
      teacher: shortName(teacherRow.name) || "your teacher",
      settings: c.settings ? JSON.parse(c.settings) : null,
      /** New pupils can join. */
      open: tracking && Boolean(c.joining),
      /** Games are recorded for the teacher. */
      tracking,
    };
  }

  /** A join code not used by a class or a class game. */
  function freeCode() {
    for (let i = 0; i < 20; i++) {
      const c = newCode();
      if (!q.byCode.get(c) && !q.sessionCode.get(c)) return c;
    }
    throw Object.assign(new Error("Couldn't make a join code. Try again."), { status: 503 });
  }

  function uniqueName(classId, name, exceptId = "") {
    const taken = new Set(q.names.all(classId, exceptId).map((r) => r.n));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) if (!taken.has(`${name} ${i}`.toLowerCase())) return `${name} ${i}`;
  }

  function parseClassSettings(raw) {
    if (raw === null || raw === undefined) return { settings: null };
    return parseSettings(raw);
  }

  async function ownClass(req, id) {
    const t = await accounts.requireTeacher(req);
    const c = UUID.test(id) ? q.byId.get(id) : null;
    if (!c || c.teacher_id !== t.row.id) throw Object.assign(new Error("No such class."), { status: 404 });
    return { t, c };
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/classes") {
      const t = await accounts.requireTeacher(req);
      const licence = accounts.licenceOf(t.row);
      if (req.method === "GET") {
        const active = accounts.activeClassIds(t.row);
        return send(res, 200, { classes: q.of.all(t.row.id).map((c) => teacherView(c, active.has(c.id))), licence });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      const n = q.count.get(t.row.id).n;
      const max = licence.limits.classes;
      if (max !== null && n >= max) {
        return send(res, 402, {
          error: `Your ${licence.plan === "free" ? "free plan" : "plan"} has ${max} class${max === 1 ? "" : "es"}. ${licence.plan === "free" ? "Upgrade to the teacher plan for up to 5 classes" : "Ask about a school licence for more"}, or delete a class you no longer use.`,
        });
      }
      const body = await readBody(req);
      const name = cleanClassName(body?.name);
      if (!name) return send(res, 400, { error: "Give the class a name." });
      const parsed = parseClassSettings(body?.settings);
      if (parsed.error) return send(res, 400, { error: parsed.error });
      if (n >= MAX_CLASSES) return send(res, 409, { error: `You can have up to ${MAX_CLASSES} classes. Delete an old one first.` });
      const c = { id: randomUUID(), teacherId: t.row.id, name, code: freeCode(), settings: parsed.settings ? JSON.stringify(parsed.settings) : null, createdAt: nowIso() };
      q.insert.run(c);
      return send(res, 201, teacherView({ ...q.byId.get(c.id), pupils: 0 }, true));
    }

    let m = /^\/api\/classes\/([^/]+)(\/.*)?$/.exec(path);
    if (m) {
      const { t, c } = await ownClass(req, m[1]);
      const rest = m[2] ?? "";
      const licence = accounts.licenceOf(t.row);

      if (rest === "" && req.method === "GET") {
        const counted = { ...c, pupils: q.pupilCount.get(c.id).n };
        return send(res, 200, { class: teacherView(counted, accounts.activeClassIds(t.row).has(c.id)), pupils: q.pupils.all(c.id).map((p) => ({ ...p, dino: Boolean(p.dino) })), licence });
      }
      if (rest === "" && req.method === "POST") {
        accounts.requireActiveClass(t, c.id, "change things");
        const body = await readBody(req);
        const name = body?.name === undefined ? c.name : cleanClassName(body.name);
        if (!name) return send(res, 400, { error: "Give the class a name." });
        let settings = c.settings;
        if (body?.settings !== undefined) {
          const parsed = parseClassSettings(body.settings);
          if (parsed.error) return send(res, 400, { error: parsed.error });
          settings = parsed.settings ? JSON.stringify(parsed.settings) : null;
        }
        const joining = typeof body?.joining === "boolean" ? (body.joining ? 1 : 0) : c.joining;
        q.update.run({ id: c.id, name, settings, joining });
        return send(res, 200, teacherView({ ...q.byId.get(c.id), pupils: q.pupilCount.get(c.id).n }, true));
      }
      if (rest === "" && req.method === "DELETE") {
        q.remove.run(c.id);
        return send(res, 204);
      }
      if (rest === "/code" && req.method === "POST") {
        accounts.requireActiveClass(t, c.id, "change the code");
        q.setCode.run(freeCode(), c.id);
        return send(res, 200, teacherView({ ...q.byId.get(c.id), pupils: q.pupilCount.get(c.id).n }, true));
      }
      if (rest === "/games" && req.method === "GET") {
        return send(res, 200, { games: q.allGames.all(c.id).map(gameView) });
      }
      const pm = /^\/pupils\/([0-9a-f-]{36})$/.exec(rest);
      if (pm) {
        const p = q.pupil.get(c.id, pm[1]);
        if (!p) return send(res, 404, { error: "No such pupil." });
        if (req.method === "GET") {
          return send(res, 200, {
            pupil: { id: p.id, name: p.name, joinedAt: p.joined_at, dino: Boolean(p.dino_sub) },
            games: q.games.all(p.id).map(gameView),
          });
        }
        if (req.method === "POST") {
          accounts.requireActiveClass(t, c.id, "rename pupils");
          const body = await readBody(req);
          const name = cleanNickname(body?.name);
          if (!name) return send(res, 400, { error: "Type a name: letters, numbers and spaces." });
          q.rename.run(uniqueName(c.id, name, p.id), p.id, c.id);
          return send(res, 200, { id: p.id, name: q.pupil.get(c.id, p.id).name });
        }
        if (req.method === "DELETE") {
          q.removePupil.run(p.id, c.id);
          return send(res, 204);
        }
      }
      return send(res, 404, { error: "Not found." });
    }

    m = /^\/api\/class\/([^/]+)(\/.*)?$/.exec(path);
    if (!m) return null;
    const rest = m[2] ?? "";
    if ((rest === "" || rest === "/join") && h.limited(`join:${h.address(req)}`, 300)) return send(res, 429, { error: "Too many tries. Wait a few minutes." });
    const code = normaliseCode(decodeURIComponent(m[1]));
    const c = code ? q.byCode.get(code) : null;
    if (!c) return send(res, 404, { error: "There's no class with that code. Check it with your teacher." });
    const owner = q.teacher.get(c.teacher_id);
    const view = pupilView(c, owner);

    if (rest === "" && req.method === "GET") return send(res, 200, view);

    if (rest === "/join" && req.method === "POST") {
      if (!view.tracking) return send(res, 410, { error: "This class isn't taking pupils at the moment. Ask your teacher." });
      const body = await readBody(req);
      const token = randomBytes(24).toString("base64url");
      let sub = null;
      let name;
      if (/^Bearer /.test(req.headers.authorization ?? "")) {
        const u = await h.dinoUser(req);
        if (!u) return send(res, 401, { error: "Couldn't check your sign-in. Sign in again, or sign out and join as a guest." });
        sub = u.sub;
        const existing = q.pupilBySub.get(c.id, sub);
        if (existing) {
          q.setToken.run(hash(token), existing.id);
          return send(res, 200, { pupilId: existing.id, pupilToken: token, name: existing.name, class: view });
        }
        name = shortName(u.name) || cleanNickname(body?.name) || "Pupil";
      } else {
        name = cleanNickname(body?.name);
        if (!name) return send(res, 400, { error: "Type your name." });
      }
      if (!c.joining) return send(res, 410, { error: "This class isn't taking new pupils. Ask your teacher." });
      const full = accounts.licenceOf(owner).limits.pupilsPerClass;
      if (q.pupilCount.get(c.id).n >= full) return send(res, 409, { error: `This class is full (${full} pupils). Ask your teacher.` });
      const p = { id: randomUUID(), classId: c.id, tokenHash: hash(token), dinoSub: sub, name: uniqueName(c.id, name), joinedAt: nowIso() };
      q.insertPupil.run(p);
      return send(res, 201, { pupilId: p.id, pupilToken: token, name: p.name, class: view });
    }

    const pm = /^\/pupils\/([0-9a-f-]{36})(\/plays\/([0-9a-f-]{36}))?$/.exec(rest);
    if (pm) {
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const p = bearer && UUID.test(pm[1]) ? q.pupil.get(c.id, pm[1]) : null;
      if (!p || p.token_hash !== hash(bearer)) return send(res, 401, { error: "You're no longer in this class. Join it again with the code." });
      if (!pm[2] && req.method === "GET") {
        // The class's open live game, if the teacher has started one: the pupil's start screen offers it.
        const g = view.tracking ? q.liveGames.get(c.id, nowIso()) : undefined;
        const liveGame = g ? { code: g.code, title: g.title, settings: JSON.parse(g.settings), startedAt: g.startedAt ?? null } : null;
        return send(res, 200, { name: p.name, class: view, liveGame });
      }
      if (pm[2] && req.method === "POST") {
        if (!view.tracking) return send(res, 410, { error: "Your teacher's class isn't recording games at the moment." });
        const gameId = pm[3];
        if (!UUID.test(gameId)) return send(res, 400, { error: "Bad game id." });
        const body = await readBody(req);
        const s = parseSettings(body?.settings); // what was actually played
        if (s.error) return send(res, 400, { error: s.error });
        const parsed = parseProgress(body, s.settings);
        if (parsed.error) return send(res, 400, { error: parsed.error });
        const g = parsed.progress;
        const at = nowIso();
        const sessionCode = body?.session ? normaliseCode(body.session) : null;
        const row = { pupilId: p.id, gameId, settings: JSON.stringify(s.settings), at, money: g.money, served: g.served, full: g.full, finished: g.finished ? 1 : 0, sessionCode };
        const old = q.play.get(p.id, gameId);
        if (!old) {
          if (q.playCount.get(p.id).n >= MAX_PLAYS) return send(res, 429, { error: "That's the most games the class can record for one pupil." });
          if (g.served > 3) return send(res, 409, { error: "This game started before you joined the class." });
          q.insertPlay.run(row);
        } else {
          const same = old.served === g.served && old.money === g.money && old.full === g.full && Boolean(old.finished) === g.finished;
          if (!same) {
            const backwards = g.served < old.served || (g.served === old.served && (g.money !== old.money || g.full !== old.full));
            if (old.finished || backwards) return send(res, 409, { error: "That doesn't follow from the game's last score." });
            const seconds = (Date.parse(at) - Date.parse(old.started_at)) / 1000;
            if (g.served > 3 + seconds / 1.5) return send(res, 409, { error: "Too fast." });
            const { settings: _played, sessionCode: _session, ...update } = row;
            q.updatePlay.run(update);
          }
        }
        return send(res, 200, { ok: true });
      }
    }
    return send(res, 404, { error: "Not found." });
  }

  return { handle, freeCodeCheck: (code) => Boolean(q.byCode.get(code)) };
}
