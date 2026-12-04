// Classes (docs/CLASSES.md): a teacher makes a class (as many as their plan allows: PLANS in
// accounts.mjs) and gets its join code. Pupils join
// once (signed in with DINO, or as a guest with a name; the place is kept on their device) and every
// game they play after that is recorded, so the teacher can track each pupil. A class can fix the
// game settings, or leave pupils to choose.
//
// What a teacher sees depends on their plan (PLANS in accounts.mjs): on the free plan the pupils'
// names but not their games or totals (live games' leaderboards are still there); on the teacher
// plan each pupil's history; on a school licence also every class in the school (read-only, for
// the school's other teachers) and the results by material type, from the answers pupils' games send.
//
// Teacher (Bearer teacher token):
//   GET    /api/classes                       their classes
//   POST   /api/classes                       {name, settings|null}            within the plan's number of classes
//   GET    /api/classes/<id>                  the class, its pupils, and their totals with pupil history
//                                             (a school licence: any class in the school, read-only if not theirs)
//   GET    /api/classes/<id>/analysis          results by material type (school licence)
//   POST   /api/classes/<id>                  {name?, settings?, joining?}     the class must be within the plan
//   POST   /api/classes/<id>/code             a new join code                  the class must be within the plan
//   DELETE /api/classes/<id>                  deletes the class and everything in it
//   GET    /api/classes/<id>/games             every game every pupil has played, newest first (pupil history)
//   GET    /api/classes/<id>/pupils/<pid>     one pupil's games (pupil history)
//   POST   /api/classes/<id>/pupils/<pid>     {name}                           the class must be within the plan
//   DELETE /api/classes/<id>/pupils/<pid>     removes the pupil and their games
//   GET    /api/school                        every class in the teacher's school (school licence)
//   GET    /api/school/analysis               results by material type across the school (school licence)
//   …      /api/classes/<id>/homework…        homework with due dates and completion lists: see homework.mjs
// Pupils:
//   GET    /api/class/<code>                  the class's name, teacher, settings, whether it takes pupils
//   POST   /api/class/<code>/join             {name} as a guest, or a DINO (or, under UMS, context) Bearer token
//   GET    /api/class/<code>/pupils/<pid>     (Bearer pupil token) still in the class? With its open live game and homework.
//   POST   /api/class/<code>/pupils/<pid>/plays/<gameId>  (Bearer pupil token) {settings, money, served, full, finished, session?, answers?}
//          `session` is the code of the class game it was played in, if any. `answers`: every answer so
//          far, [{j: job id, m: material chosen, c: the job's material type, o: "full"|"partial"|"lost"}].
//          `homework`: the id of the homework it is played for (homework.mjs), if any.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createHomework, isCompleted } from "./homework.mjs";
import { cleanNickname, newCode, normaliseCode, parseProgress, parseSettings, percentOf, shortName } from "./leaderboard.mjs";
import { createUmsClasses } from "./ums-classes.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CLASSES = 60; // even with no plan limit (a school licence)
const MAX_PLAYS = 2000; // games per pupil
const hash = (s) => createHash("sha256").update(s).digest("hex");

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const OUTCOMES = new Set(["full", "partial", "lost"]);
const PARTIAL_MONEY = 25;
const FULL_MONEY = 50;

/** A game's answers, checked against its totals: null when none were sent (older games). */
export function parseAnswers(raw, progress) {
  if (raw === undefined || raw === null) return { answers: null };
  if (!Array.isArray(raw) || raw.length !== progress.served) return { error: "Bad answers." };
  let full = 0;
  let partial = 0;
  const answers = [];
  for (const a of raw) {
    if (!a || typeof a !== "object" || !ID.test(a.j) || !ID.test(a.m) || !ID.test(a.c) || !OUTCOMES.has(a.o)) return { error: "Bad answers." };
    if (a.o === "full") full++;
    if (a.o === "partial") partial++;
    answers.push({ j: a.j, m: a.m, c: a.c, o: a.o });
  }
  if (full !== progress.full || full * FULL_MONEY + partial * PARTIAL_MONEY !== progress.money) return { error: "Bad answers." };
  return { answers };
}

const share = (n, of) => (of ? Math.round((100 * n) / of) : null);
const tally = () => ({ answers: 0, full: 0, partial: 0, lost: 0 });
const withPercents = (t) => ({ ...t, fullPercent: share(t.full, t.answers), lostPercent: share(t.lost, t.answers) });

export function cleanClassName(raw) {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return s || null;
}

export function createClasses(db, h, accounts, umsCfg = null) {
  // Under UMS, classes are made in UMS and pupils join through it (ums-classes.mjs).
  const ums = umsCfg ? createUmsClasses(h, umsCfg) : null;
  const q = {
    insert: db.prepare("INSERT INTO classes (id, teacher_id, name, code, settings, created_at, ums_class_id) VALUES (:id, :teacherId, :name, :code, :settings, :createdAt, :umsClassId)"),
    byUms: db.prepare("SELECT * FROM classes WHERE ums_class_id = ?"),
    linkUms: db.prepare("UPDATE classes SET ums_class_id = ? WHERE id = ? AND ums_class_id IS NULL"),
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
      `INSERT INTO class_plays (pupil_id, game_id, settings, started_at, updated_at, money, served, full, finished, session_code, answers, homework_id, completed)
       VALUES (:pupilId, :gameId, :settings, :at, :at, :money, :served, :full, :finished, :sessionCode, :answers, :homeworkId, :completed)`,
    ),
    updatePlay: db.prepare(
      "UPDATE class_plays SET updated_at = :at, money = :money, served = :served, full = :full, finished = :finished, answers = coalesce(:answers, answers), completed = :completed WHERE pupil_id = :pupilId AND game_id = :gameId",
    ),
    schoolClasses: db.prepare(
      `SELECT c.id, c.name, c.teacher_id, t.name AS teacher, c.created_at,
              (SELECT count(*) FROM class_pupils p WHERE p.class_id = c.id) AS pupils,
              (SELECT count(*) FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id WHERE p.class_id = c.id) AS games,
              (SELECT coalesce(sum(g.full), 0) FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id WHERE p.class_id = c.id) AS full,
              (SELECT coalesce(sum(g.served), 0) FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id WHERE p.class_id = c.id) AS served,
              (SELECT max(g.updated_at) FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id WHERE p.class_id = c.id) AS lastPlayed
       FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.school_id = ? ORDER BY c.created_at, c.rowid`,
    ),
    // Every answer in the given classes (a JSON list of class ids), one row each.
    answers: db.prepare(
      `SELECT p.id AS pupilId, p.name AS pupil, json_extract(a.value, '$.j') AS j, json_extract(a.value, '$.m') AS m,
              json_extract(a.value, '$.c') AS c, json_extract(a.value, '$.o') AS o
       FROM class_plays g JOIN class_pupils p ON p.id = g.pupil_id, json_each(g.answers) a
       WHERE g.answers IS NOT NULL AND p.class_id IN (SELECT value FROM json_each(?))`,
    ),
  };

  /**
   * Results by material type (the job's material category) from every recorded answer: how many
   * answers got full marks, part marks or lost, the jobs most often lost, and the materials most
   * often wrongly chosen. With `byPupil`, each pupil's results per material type too.
   */
  function analyse(classIds, byPupil) {
    const cats = new Map();
    const pupils = new Map();
    const total = tally();
    for (const r of q.answers.iterate(JSON.stringify(classIds))) {
      let cat = cats.get(r.c);
      if (!cat) cats.set(r.c, (cat = { ...tally(), jobs: new Map(), wrong: new Map() }));
      for (const t of [total, cat]) {
        t.answers++;
        t[r.o]++;
      }
      const job = cat.jobs.get(r.j) ?? tally();
      job.answers++;
      job[r.o]++;
      cat.jobs.set(r.j, job);
      if (r.o === "lost") cat.wrong.set(r.m, (cat.wrong.get(r.m) ?? 0) + 1);
      if (byPupil) {
        let p = pupils.get(r.pupilId);
        if (!p) pupils.set(r.pupilId, (p = { id: r.pupilId, name: r.pupil, categories: new Map() }));
        const pc = p.categories.get(r.c) ?? tally();
        pc.answers++;
        pc[r.o]++;
        p.categories.set(r.c, pc);
      }
    }
    const categories = [...cats.entries()]
      .map(([id, t]) => ({
        id,
        ...withPercents({ answers: t.answers, full: t.full, partial: t.partial, lost: t.lost }),
        hardestJobs: [...t.jobs.entries()]
          .map(([job, j]) => ({ id: job, ...withPercents(j) }))
          .filter((j) => j.lost + j.partial > 0)
          .sort((a, b) => b.lost / b.answers - a.lost / a.answers || b.answers - a.answers)
          .slice(0, 3),
        wrongChoices: [...t.wrong.entries()]
          .map(([mat, n]) => ({ id: mat, times: n }))
          .sort((a, b) => b.times - a.times || a.id.localeCompare(b.id))
          .slice(0, 3),
      }))
      .sort((a, b) => b.answers - a.answers || a.id.localeCompare(b.id));
    return {
      ...withPercents(total),
      categories,
      pupils: byPupil
        ? [...pupils.values()]
            .map((p) => ({ id: p.id, name: p.name, categories: Object.fromEntries([...p.categories.entries()].map(([c, t]) => [c, withPercents(t)])) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : undefined,
    };
  }
  const homework = createHomework(db, h, accounts);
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
      /** Tied to a class in UMS: pupils join it with the school account (join code or link). */
      ums: Boolean(c.ums_class_id),
    };
  }

  /** The caller's context token (UMS), for asking UMS on their behalf. */
  async function umsToken(req) {
    const u = await h.dinoUser(req);
    if (!u?.token) throw Object.assign(new Error("Sign in again."), { status: 401 });
    return u.token;
  }

  /**
   * A UMS pupil's place in a class here, keyed on their person_id: found, or made (named "Sara A."
   * from UMS) when the class has room. Null when it is full.
   */
  function ensureUmsPupil(c, personId, name, owner) {
    const found = q.pupilBySub.get(c.id, personId);
    if (found) return found;
    const full = accounts.licenceOf(owner).limits.pupilsPerClass;
    if (q.pupilCount.get(c.id).n >= full) return null;
    const p = { id: randomUUID(), classId: c.id, tokenHash: hash(randomBytes(24).toString("base64url")), dinoSub: personId, name: uniqueName(c.id, shortName(name) || "Pupil"), joinedAt: nowIso() };
    q.insertPupil.run(p);
    return q.pupil.get(c.id, p.id);
  }

  /** UMS's side of a class page: join code and link, who is waiting, and pupils on its roster. */
  async function umsSide(req, c, owner) {
    const token = await umsToken(req);
    const [mine, requests, roster] = await Promise.all([
      ums.myClasses(token).catch(() => []),
      ums.joinRequests(token, c.ums_class_id),
      ums.members(token, c.ums_class_id),
    ]);
    const u = mine.find((x) => x.id === c.ums_class_id);
    // Every pupil on the UMS roster has a place here, so their games are recorded.
    const pupils = roster.filter((p) => p.role === "pupil");
    for (const p of pupils) ensureUmsPupil(c, p.personId, `${p.givenName} ${p.familyName}`, owner);
    const pinCard = new Set(pupils.filter((p) => p.pinCard).map((p) => p.personId));
    return {
      joinCode: typeof u?.join_code === "string" ? u.join_code : null,
      joinUrl: ums.joinUrl(typeof u?.join_code === "string" ? u.join_code : null),
      waiting: requests.map((r) => ({ personId: r.personId, name: [r.givenName, r.familyName].filter(Boolean).join(" ") || "A pupil", askedAt: r.askedAt })),
      onRoster: new Set(pupils.map((p) => p.personId)),
      pinCard,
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

  /** The teacher's own class, or (read-only) another class in their school when their licence shows the school's results. */
  async function findClass(req, id) {
    const t = await accounts.requireTeacher(req);
    const c = UUID.test(id) ? q.byId.get(id) : null;
    if (c && c.teacher_id === t.row.id) return { t, c, mine: true };
    if (c && accounts.schoolClassIds(t.row).includes(c.id)) return { t, c, mine: false };
    throw Object.assign(new Error("No such class."), { status: 404 });
  }

  const historyError = (licence) =>
    licence.limits.history ? null : "Each pupil's games and totals come with the teacher plan. Upgrade in Your account to see them.";

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/classes") {
      const t = await accounts.requireTeacher(req);
      const licence = accounts.licenceOf(t.row);
      if (req.method === "GET") {
        const active = accounts.activeClassIds(t.row);
        const rows = q.of.all(t.row.id);
        // Under UMS: the teacher's classes in UMS (made in DINO or by the school) not here yet.
        let umsClasses;
        if (ums) {
          try {
            umsClasses = (await ums.myClasses(await umsToken(req)))
              .filter((x) => x.role === "teacher" && !q.byUms.get(x.id))
              .map((x) => ({ id: x.id, name: String(x.name ?? ""), code: x.code ?? null, school: x.school_name ?? null }));
          } catch {
            umsClasses = null; // UMS unreachable: the list just isn't offered
          }
        }
        return send(res, 200, { classes: rows.map((c) => teacherView(c, active.has(c.id))), licence, counted: accounts.classesCounted(t.row), ...(ums ? { umsClasses } : {}) });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      const n = q.count.get(t.row.id).n;
      const max = licence.limits.classes;
      if (max !== null && accounts.classesCounted(t.row) >= max) {
        const next = {
          free: "Upgrade to the teacher plan for up to 5 classes, or delete a class you no longer use.",
          teacher: "A school licence covers 20 classes across a school. Or delete a class you no longer use.",
          school: "Delete a class the school no longer uses to make room.",
        }[licence.plan];
        const has = licence.plan === "school" ? `Your school licence covers ${max} classes across the school, and they're all made.` : `Your ${licence.plan === "free" ? "free plan" : "plan"} has ${max} class${max === 1 ? "" : "es"}.`;
        return send(res, 402, { error: `${has} ${next}` });
      }
      const body = await readBody(req);
      let name = cleanClassName(body?.name);
      const parsed = parseClassSettings(body?.settings);
      if (parsed.error) return send(res, 400, { error: parsed.error });
      if (n >= MAX_CLASSES) return send(res, 409, { error: `You can have up to ${MAX_CLASSES} classes. Delete an old one first.` });
      let umsClassId = null;
      if (ums) {
        const token = await umsToken(req);
        if (typeof body?.umsClassId === "string") {
          // One of the teacher's UMS classes, used here too.
          const x = (await ums.myClasses(token)).find((k) => k.id === body.umsClassId && k.role === "teacher");
          if (!x) return send(res, 404, { error: "That isn't one of your classes in your school account." });
          if (q.byUms.get(x.id)) return send(res, 409, { error: "That class is already in Materials Shop." });
          name = name ?? cleanClassName(x.name);
          umsClassId = x.id;
        } else {
          if (!name) return send(res, 400, { error: "Give the class a name." });
          umsClassId = (await ums.createClass(token, name)).id;
        }
      }
      if (!name) return send(res, 400, { error: "Give the class a name." });
      const c = { id: randomUUID(), teacherId: t.row.id, name, code: freeCode(), settings: parsed.settings ? JSON.stringify(parsed.settings) : null, createdAt: nowIso(), umsClassId };
      q.insert.run(c);
      // A new UMS class shows in the context token's caps once it is renewed.
      return send(res, 201, { ...teacherView({ ...q.byId.get(c.id), pupils: 0 }, true), renew: Boolean(umsClassId) });
    }

    let m = /^\/api\/classes\/([^/]+)(\/.*)?$/.exec(path);
    if (m) {
      const { t, c, mine } = await findClass(req, m[1]);
      const rest = m[2] ?? "";
      const licence = accounts.licenceOf(t.row);

      if (rest === "" && req.method === "GET") {
        const owner = mine ? t.row : q.teacher.get(c.teacher_id);
        let side = null;
        if (ums && c.ums_class_id && mine) {
          try {
            side = await umsSide(req, c, owner);
          } catch (e) {
            side = { error: e.message };
          }
        }
        const counted = { ...c, pupils: q.pupilCount.get(c.id).n };
        const history = licence.limits.history;
        // Without pupil history: the pupils' names only, not their games or totals.
        const pupils = q.pupils.all(c.id).map((p) => {
          const row = history ? { ...p, dino: Boolean(p.dino) } : { id: p.id, name: p.name, joinedAt: p.joinedAt, dino: Boolean(p.dino) };
          const sub = side?.onRoster ? q.pupil.get(c.id, p.id)?.dino_sub : null;
          return side?.onRoster ? { ...row, inUms: Boolean(sub && side.onRoster.has(sub)), pinCard: Boolean(sub && side.pinCard.has(sub)) } : row;
        });
        return send(res, 200, {
          class: { ...teacherView(counted, accounts.activeClassIds(owner).has(c.id)), mine, teacher: mine ? null : owner.name || "Another teacher" },
          pupils,
          licence,
          ...(side ? { ums: side.error ? { error: side.error } : { joinCode: side.joinCode, joinUrl: side.joinUrl, waiting: side.waiting } } : {}),
        });
      }
      if (rest === "/analysis" && req.method === "GET") {
        if (!licence.limits.analysis) return send(res, 402, { error: "Results by material type come with a school licence." });
        return send(res, 200, analyse([c.id], true));
      }
      const hw = await homework.handleTeacher(req, res, { t, c, mine, licence, rest });
      if (hw !== null) return hw;
      if (req.method !== "GET" && !mine) return send(res, 403, { error: "This is another teacher's class: you can see its results but not change it." });
      if (ums && rest === "/ums" && req.method === "POST") {
        // An older class (from before school accounts): made in UMS too, so pupils join it there.
        // Its pupils so far stay, with their games.
        if (c.ums_class_id) return send(res, 409, { error: "This class already uses school accounts." });
        accounts.requireActiveClass(t, c.id, "change things");
        const made = await ums.createClass(await umsToken(req), c.name);
        q.linkUms.run(made.id, c.id);
        return send(res, 200, { ...teacherView({ ...q.byId.get(c.id), pupils: q.pupilCount.get(c.id).n }, true), renew: true });
      }
      const wm = /^\/waiting\/([^/]+)\/(let-in|turn-away)$/.exec(rest);
      if (ums && wm && req.method === "POST") {
        if (!c.ums_class_id) return send(res, 404, { error: "Not found." });
        const token = await umsToken(req);
        const personId = decodeURIComponent(wm[1]);
        const letIn = wm[2] === "let-in";
        let who = null;
        if (letIn) {
          accounts.requireActiveClass(t, c.id, "let pupils in");
          who = (await ums.joinRequests(token, c.ums_class_id)).find((r) => r.personId === personId);
          if (!who) return send(res, 404, { error: "That pupil isn't waiting any more." });
          const full = licence.limits.pupilsPerClass;
          if (!q.pupilBySub.get(c.id, personId) && q.pupilCount.get(c.id).n >= full) return send(res, 409, { error: `This class is full (${full} pupils).` });
        }
        await ums.decide(token, c.ums_class_id, personId, letIn);
        if (who) ensureUmsPupil(c, personId, `${who.givenName} ${who.familyName}`, t.row);
        return send(res, 200, { ok: true });
      }
      if (ums && rest === "/pin-cards" && req.method === "POST") {
        if (!c.ums_class_id) return send(res, 404, { error: "Not found." });
        accounts.requireActiveClass(t, c.id, "add pupils");
        const body = await readBody(req);
        const list = Array.isArray(body?.pupils) ? body.pupils : [];
        const pupils = list
          .map((p) => ({ givenName: cleanNickname(p?.givenName) ?? "", familyName: cleanNickname(p?.familyName) ?? "" }))
          .filter((p) => p.givenName);
        if (!pupils.length || pupils.length !== list.length) return send(res, 400, { error: "Type each pupil's first name (and family name or initial)." });
        const full = licence.limits.pupilsPerClass;
        if (q.pupilCount.get(c.id).n + pupils.length > full) return send(res, 409, { error: `A class holds ${full} pupils on your plan.` });
        const cards = await ums.pinCards(await umsToken(req), c.ums_class_id, pupils);
        cards.forEach((card, i) => card.personId && ensureUmsPupil(c, card.personId, `${pupils[i]?.givenName ?? ""} ${pupils[i]?.familyName ?? ""}`, t.row));
        // Shown once, to print: never stored or logged here.
        return send(res, 201, { cards: cards.map((card, i) => ({ name: [pupils[i]?.givenName, pupils[i]?.familyName].filter(Boolean).join(" "), ...card })) });
      }
      const rp = /^\/pupils\/([0-9a-f-]{36})\/pin$/.exec(rest);
      if (ums && rp && req.method === "POST") {
        const p = q.pupil.get(c.id, rp[1]);
        if (!p?.dino_sub || !c.ums_class_id) return send(res, 404, { error: "No such pupil." });
        const r = await ums.resetPin(await umsToken(req), p.dino_sub);
        return send(res, 200, { name: p.name, ...r });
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
        const no = historyError(licence);
        if (no) return send(res, 402, { error: no });
        return send(res, 200, { games: q.allGames.all(c.id).map(gameView) });
      }
      const pm = /^\/pupils\/([0-9a-f-]{36})$/.exec(rest);
      if (pm) {
        const p = q.pupil.get(c.id, pm[1]);
        if (!p) return send(res, 404, { error: "No such pupil." });
        if (req.method === "GET") {
          const no = historyError(licence);
          if (no) return send(res, 402, { error: no });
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

    if (path === "/api/school" || path === "/api/school/analysis") {
      if (req.method !== "GET") return send(res, 405, { error: "Use GET." });
      const t = await accounts.requireTeacher(req);
      const licence = accounts.licenceOf(t.row);
      if (!licence.limits.schoolResults || !t.row.school_id) return send(res, 402, { error: "Every class's results across a school come with a school licence." });
      const rows = q.schoolClasses.all(t.row.school_id);
      if (path === "/api/school/analysis") return send(res, 200, analyse(rows.map((r) => r.id), false));
      const max = licence.limits.classes;
      return send(res, 200, {
        school: licence.school,
        limit: max,
        classes: rows.map((r, i) => ({
          id: r.id,
          name: r.name,
          teacher: r.teacher || "A teacher",
          mine: r.teacher_id === t.row.id,
          pupils: r.pupils,
          games: r.games,
          fullPercent: share(r.full, r.served),
          lastPlayed: r.lastPlayed ?? null,
          tracking: max === null || i < max,
        })),
      });
    }

    // A pupil signed in with UMS: their classes here, found from their classes in UMS. The start
    // screen joins them (below) without a code: UMS already let them in.
    if (ums && path === "/api/my-classes" && req.method === "GET") {
      const u = await h.dinoUser(req);
      if (!u?.token) return send(res, 401, { error: "Sign in first." });
      const list = (await ums.myClasses(u.token)).filter((x) => x.role === "pupil").map((x) => q.byUms.get(x.id)).filter(Boolean);
      return send(res, 200, { classes: list.map((c) => pupilView(c, q.teacher.get(c.teacher_id))) });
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

    if (rest === "/join" && req.method === "POST" && ums && c.ums_class_id) {
      // A class tied to UMS: only pupils UMS has let in, signed in with their school account.
      if (!view.tracking) return send(res, 410, { error: "This class isn't taking pupils at the moment. Ask your teacher." });
      const u = /^Bearer /.test(req.headers.authorization ?? "") ? await h.dinoUser(req) : null;
      if (!u?.token) return send(res, 403, { error: "Join this class with \"Join your class\": make an account with your teacher's code, then sign in.", ums: true });
      const inIt = (await ums.myClasses(u.token)).some((x) => x.id === c.ums_class_id && x.role === "pupil");
      if (!inIt) return send(res, 403, { error: "Your teacher hasn't let you into this class yet. Ask them to, then try again.", ums: true });
      const p = ensureUmsPupil(c, u.sub, u.name, owner);
      if (!p) return send(res, 409, { error: "This class is full. Ask your teacher." });
      const token = randomBytes(24).toString("base64url");
      q.setToken.run(hash(token), p.id);
      return send(res, 200, { pupilId: p.id, pupilToken: token, name: p.name, class: view });
    }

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
      // The pupil's device token, or (signed in with UMS, on any device) their own context token.
      const own = p && p.token_hash !== hash(bearer) && ums && p.dino_sub ? (await h.dinoUser(req))?.sub === p.dino_sub : false;
      if (!p || (p.token_hash !== hash(bearer) && !own)) return send(res, 401, { error: "You're no longer in this class. Join it again with the code." });
      if (!pm[2] && req.method === "GET") {
        // The class's open live game, if the teacher has started one: the pupil's start screen offers it.
        const g = view.tracking ? q.liveGames.get(c.id, nowIso()) : undefined;
        const liveGame = g ? { code: g.code, title: g.title, settings: JSON.parse(g.settings), startedAt: g.startedAt ?? null } : null;
        const set = view.tracking ? homework.forPupil(c, owner, p.id) : [];
        return send(res, 200, { name: p.name, class: view, liveGame, homework: set });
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
        const a = parseAnswers(body?.answers, g);
        if (a.error) return send(res, 400, { error: a.error });
        const answers = a.answers ? JSON.stringify(a.answers) : null;
        const at = nowIso();
        const hw = homework.homeworkFor(c, owner, body?.homework, s.settings);
        if (hw.error) return send(res, 400, { error: hw.error });
        // Homework is played on its own, never in a class game.
        const sessionCode = body?.session && !hw.id ? normaliseCode(body.session) : null;
        const old = q.play.get(p.id, gameId);
        const completed = isCompleted(s.settings, g, old ? old.started_at : at, at) ? 1 : 0;
        const row = { pupilId: p.id, gameId, settings: JSON.stringify(s.settings), at, money: g.money, served: g.served, full: g.full, finished: g.finished ? 1 : 0, sessionCode, answers, homeworkId: hw.id, completed };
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
            const { settings: _played, sessionCode: _session, homeworkId: _homework, ...update } = row;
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
