// Classes (docs/CLASSES.md, docs/DATA-RULES.md). A class is a UMS class: UMS owns it, its name and
// code, its join code and link, who is waiting to join, its pupils and their names, and PIN cards.
// All of that is read live from UMS with the caller's context token (ums-api.mjs) and never stored.
// This app keeps only the game's data, keyed on UMS ids: which UMS classes use Materials Shop and
// their game settings (shop_classes), each pupil's games (class_plays, by person id), homework and
// live games.
//
// What a teacher sees depends on their school's plan (UMS's, billing.mjs): classes need the School
// Licence (there is no free plan). With it: each pupil's history, every class in the school that
// uses Materials Shop (read-only, for the school's other teachers) and the results by material type,
// from the answers pupils' games send. A class the licence doesn't cover keeps its games but takes
// no new ones.
//
// Teacher (Bearer context token, a teacher capacity). <id> is the UMS class id.
//   GET    /api/classes                       their UMS classes in Materials Shop, and the ones not added yet
//   POST   /api/classes                       {umsClassId, settings?} adds one of their UMS classes;
//                                             {name, settings?} makes a class in UMS and adds it
//   GET    /api/classes/<id>                  the class, its pupils (from UMS) and, with pupil history, their totals
//                                             (a school licence: any class in the school, read-only if not theirs)
//   GET    /api/classes/<id>/analysis          results by material type (school licence)
//   POST   /api/classes/<id>                  {settings}                       the class must be covered
//   DELETE /api/classes/<id>                  takes the class out of Materials Shop, with its games and homework
//   GET    /api/classes/<id>/games             every game every pupil has played, newest first (pupil history)
//   GET    /api/classes/<id>/pupils/<pid>     one pupil's games (pupil history); <pid> is their person id
//   POST   /api/classes/<id>/waiting/<pid>/let-in|turn-away   a pupil waiting to join (UMS)
//   POST   /api/classes/<id>/pin-cards        {pupils: [{givenName, familyName}]}  PIN cards (UMS), shown once
//   POST   /api/classes/<id>/pupils/<pid>/pin  a new PIN (UMS), shown once
//   GET    /api/school                        every class in the teacher's school that uses Materials Shop (school licence)
//   GET    /api/school/analysis               results by material type across the school (school licence)
//   …      /api/classes/<id>/homework…        homework with due dates and completion lists: see homework.mjs
// Pupils (Bearer context token):
//   GET    /api/my-classes                    their UMS classes that use Materials Shop
//   GET    /api/my-classes/<id>               one of them: its settings, whether it records games, its open live game and homework
//   POST   /api/my-classes/<id>/plays/<gameId>  {settings, money, served, full, finished, session?, answers?, homework?}
//          `session` is the code of the class game it was played in, if any. `answers`: every answer so
//          far, [{j: job id, m: material chosen, c: the job's material type, o: "full"|"partial"|"lost"}].
//          `homework`: the id of the homework it is played for (homework.mjs), if any.
import { createHomework, isCompleted } from "./homework.mjs";
import { cleanName, normaliseCode, parseProgress, parseSettings, percentOf, shortName } from "./leaderboard.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A UMS id (UMS uses UUIDs; anything else safe in a path is accepted, and must still match UMS). */
const UMS_ID = /^[0-9A-Za-z-]{1,64}$/;
const MAX_PLAYS = 2000; // games per pupil per class

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const OUTCOMES = new Set(["full", "partial", "lost"]);
const PARTIAL_MONEY = 25;
const FULL_MONEY = 50;

/** A game's answers, checked against its totals: null when none were sent. */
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
const fullName = (p) => [p.givenName, p.familyName].filter(Boolean).join(" ") || "A pupil";

export function cleanClassName(raw) {
  const s = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return s || null;
}

/**
 * Names for the pupils behind person ids: UMS's names when the teacher may read the roster, else
 * "Pupil 1", "Pupil 2" … in a fixed order. A pupil who has left the class is named so.
 */
export function namer(roster, personIds = []) {
  if (roster) {
    const names = new Map(roster.map((p) => [p.personId, fullName(p)]));
    return (id) => names.get(id) ?? "A pupil who has left the class";
  }
  const order = new Map([...new Set(personIds)].sort().map((id, i) => [id, `Pupil ${i + 1}`]));
  return (id) => order.get(id) ?? "A pupil";
}

export function createClasses(db, h, accounts) {
  const ums = h.umsApi;
  const q = {
    shop: db.prepare("SELECT * FROM shop_classes WHERE ums_class_id = ?"),
    addShop: db.prepare("INSERT INTO shop_classes (ums_class_id, ums_school_id, settings, added_at, ums_group_id) VALUES (?, ?, ?, ?, ?)"),
    setGroup: db.prepare("UPDATE shop_classes SET ums_group_id = ? WHERE ums_class_id = ?"),
    setSettings: db.prepare("UPDATE shop_classes SET settings = ? WHERE ums_class_id = ?"),
    removeShop: db.prepare("DELETE FROM shop_classes WHERE ums_class_id = ?"),
    schoolCount: db.prepare("SELECT count(*) AS n FROM shop_classes WHERE ums_school_id = ?"),
    ofSchools: db.prepare("SELECT * FROM shop_classes WHERE ums_school_id IN (SELECT value FROM json_each(?)) ORDER BY added_at, rowid"),
    classStats: db.prepare(
      `SELECT count(*) AS games, count(DISTINCT person_id) AS players, coalesce(sum(full), 0) AS full, coalesce(sum(served), 0) AS served,
              max(updated_at) AS lastPlayed
       FROM class_plays WHERE ums_class_id = ?`,
    ),
    liveGame: db.prepare(
      `SELECT code, title, settings, started_at AS startedAt FROM sessions
       WHERE ums_class_id = ? AND live = 1 AND closed_at IS NULL AND closes_at > ? ORDER BY created_at DESC LIMIT 1`,
    ),
    totals: db.prepare(
      `SELECT person_id AS id, count(*) AS games, sum(served) AS served, sum(full) AS full, sum(money) AS money,
              max(CASE WHEN json_extract(settings, '$.mode') = 'day' AND finished THEN money END) AS bestDay,
              max(updated_at) AS lastPlayed
       FROM class_plays WHERE ums_class_id = ? GROUP BY person_id`,
    ),
    players: db.prepare("SELECT DISTINCT person_id AS id FROM class_plays WHERE ums_class_id = ?"),
    games: db.prepare(
      `SELECT g.game_id AS gameId, g.settings, g.started_at AS startedAt, g.updated_at AS updatedAt, g.money, g.served, g.full, g.finished,
              g.session_code AS sessionCode, s.title AS sessionTitle, s.live AS sessionLive
       FROM class_plays g LEFT JOIN sessions s ON s.code = g.session_code
       WHERE g.ums_class_id = ? AND g.person_id = ? ORDER BY g.started_at DESC LIMIT 500`,
    ),
    allGames: db.prepare(
      `SELECT g.person_id AS pupilId, g.game_id AS gameId, g.settings, g.started_at AS startedAt, g.updated_at AS updatedAt,
              g.money, g.served, g.full, g.finished, g.session_code AS sessionCode, s.title AS sessionTitle, s.live AS sessionLive
       FROM class_plays g LEFT JOIN sessions s ON s.code = g.session_code
       WHERE g.ums_class_id = ? ORDER BY g.started_at DESC LIMIT 5000`,
    ),
    play: db.prepare("SELECT * FROM class_plays WHERE ums_class_id = ? AND person_id = ? AND game_id = ?"),
    playCount: db.prepare("SELECT count(*) AS n FROM class_plays WHERE ums_class_id = ? AND person_id = ?"),
    insertPlay: db.prepare(
      `INSERT INTO class_plays (ums_class_id, person_id, game_id, settings, started_at, updated_at, money, served, full, finished, session_code, answers, homework_id, completed)
       VALUES (:classId, :personId, :gameId, :settings, :at, :at, :money, :served, :full, :finished, :sessionCode, :answers, :homeworkId, :completed)`,
    ),
    updatePlay: db.prepare(
      `UPDATE class_plays SET updated_at = :at, money = :money, served = :served, full = :full, finished = :finished,
              answers = coalesce(:answers, answers), completed = :completed
       WHERE ums_class_id = :classId AND person_id = :personId AND game_id = :gameId`,
    ),
    // Every answer in the given classes (a JSON list of UMS class ids), one row each.
    answers: db.prepare(
      `SELECT g.person_id AS pupilId, json_extract(a.value, '$.j') AS j, json_extract(a.value, '$.m') AS m,
              json_extract(a.value, '$.c') AS c, json_extract(a.value, '$.o') AS o
       FROM class_plays g, json_each(g.answers) a
       WHERE g.answers IS NOT NULL AND g.ums_class_id IN (SELECT value FROM json_each(?))`,
    ),
  };

  /**
   * Results by material type (the job's material category) from every recorded answer: how many
   * answers got full marks, part marks or lost, the jobs most often lost, and the materials most
   * often wrongly chosen. With `nameOf`, each pupil's results per material type too.
   */
  function analyse(classIds, nameOf = null) {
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
      if (nameOf) {
        let p = pupils.get(r.pupilId);
        if (!p) pupils.set(r.pupilId, (p = { id: r.pupilId, name: nameOf(r.pupilId), categories: new Map() }));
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
      pupils: nameOf
        ? [...pupils.values()]
            .map((p) => ({ id: p.id, name: p.name, categories: Object.fromEntries([...p.categories.entries()].map(([c, t]) => [c, withPercents(t)])) }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : undefined,
    };
  }

  const homework = createHomework(db, h);
  const nowIso = () => h.now().toISOString();
  const gameView = (g) => ({
    ...g,
    settings: JSON.parse(g.settings),
    finished: Boolean(g.finished),
    percent: percentOf(g.money, g.served),
    sessionTitle: g.sessionTitle ?? null,
    sessionLive: g.sessionLive === null || g.sessionLive === undefined ? null : Boolean(g.sessionLive),
  });

  /** UMS's school page, where a school admin chooses the classes the licence covers; null for other teachers. */
  function umsSchoolPage(t) {
    const admin = (t.ums?.caps ?? []).find((c) => c?.r === "school_admin" && typeof c.school === "string");
    return admin && h.umsOrigin ? `${h.umsOrigin}/school/${encodeURIComponent(admin.school)}` : null;
  }

  /** The schools the teacher works in (their teacher and school admin capacities). */
  const schoolsOf = (t) => [...new Set((t.ums?.caps ?? []).filter((c) => (c.r === "teacher" || c.r === "school_admin") && typeof c.school === "string").map((c) => c.school))];

  function classView(cls, shop, { tracking, mine, pupils = null }) {
    const stats = q.classStats.get(cls.id);
    return {
      id: cls.id,
      name: cls.name ?? "A class in your school",
      code: cls.code ?? "",
      settings: shop.settings ? JSON.parse(shop.settings) : null,
      joining: true,
      /** Covered by the school's licence: its games are recorded. */
      tracking,
      createdAt: shop.added_at,
      pupils: pupils ?? stats.players,
      games: stats.games,
      lastPlayed: stats.lastPlayed ?? null,
      mine,
      teacher: null,
      ums: true,
    };
  }

  /** The class's roster from UMS, or null when this teacher may not read it (another teacher's class). */
  async function rosterOf(token, classId) {
    try {
      const r = await ums.members(token, classId);
      return { name: r.name, code: r.code, pupils: r.members.filter((p) => p.role === "pupil") };
    } catch (e) {
      if (e.status === 403 || e.status === 404) return null;
      throw e;
    }
  }

  /**
   * The teacher's own class (one they teach in UMS, in Materials Shop), or, read-only, another class
   * in their school when their licence shows the school's results. `cls` is
   * {id, name, code, schoolId, licensed, joinCode}.
   */
  async function findClass(req, id) {
    const t = await accounts.requireTeacher(req);
    const shop = UMS_ID.test(id) ? q.shop.get(id) : null;
    if (!shop) throw Object.assign(new Error("No such class."), { status: 404 });
    const own = (await accounts.myTeaching(t)).find((c) => c.id === id);
    const licence = await accounts.licenceOf(t);
    if (own) return { t, cls: own, shop, mine: true, licence };
    if (licence.limits.schoolResults && schoolsOf(t).includes(shop.ums_school_id)) {
      const s = (await ums.licensedClasses(t.ums.token)).find((x) => x.schoolId === shop.ums_school_id);
      const cls = { id, name: null, code: null, schoolId: shop.ums_school_id, licensed: s?.chosen ? s.classIds.has(id) : null, joinCode: null };
      return { t, cls, shop, mine: false, licence };
    }
    throw Object.assign(new Error("No such class."), { status: 404 });
  }

  const historyError = (licence) => (licence.limits.history ? null : "Each pupil's games and totals come with your school's School Licence.");

  /**
   * A UMS class's row here: the one a teacher added, or, for a class the school admin ticked for
   * Materials Shop in UMS (`licensed: true`), one made now. Only ids and the shop's settings. `grp` is
   * the caller's UMS group, which every row needs so the class goes when UMS deletes the school
   * (removals.mjs): rows from before it was kept get it here.
   */
  function shopRow(cls, grp) {
    const row = q.shop.get(cls.id);
    if (row && !row.ums_group_id && grp) q.setGroup.run(grp, cls.id);
    if (!row && cls.licensed === true && cls.schoolId) q.addShop.run(cls.id, cls.schoolId, null, nowIso(), grp);
    return q.shop.get(cls.id);
  }

  /** A pupil's class here: a UMS class they are a pupil in, not switched off for the shop (`licensed: false`), and in the shop. */
  const pupilsShopClass = (c, grp) => c.role === "pupil" && c.licensed !== false && shopRow(c, grp);

  async function pupilClass(req, id) {
    const u = await h.user(req);
    if (!u?.token) throw Object.assign(new Error("Sign in with your school account."), { status: 401 });
    const cls = UMS_ID.test(id) ? (await ums.myClasses(u.token)).find((c) => c.id === id && pupilsShopClass(c, u.grp)) : null;
    const shop = cls ? q.shop.get(cls.id) : null;
    if (!shop) throw Object.assign(new Error("You're not in that class. Ask your teacher."), { status: 404 });
    const licence = await accounts.licenceOf({ ums: { token: u.token } });
    return { u, cls, shop, licence, tracking: accounts.isCovered(licence, cls) };
  }

  const pupilView = (cls, shop, tracking) => ({
    id: cls.id,
    name: cls.name,
    settings: shop.settings ? JSON.parse(shop.settings) : null,
    /** Games are recorded for the teacher. */
    tracking,
  });

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/classes") {
      const t = await accounts.requireTeacher(req);
      const [licence, mine] = await Promise.all([accounts.licenceOf(t), accounts.myTeaching(t)]);
      if (req.method === "GET") {
        const added = mine.filter((c) => shopRow(c, t.ums.grp));
        // Each class's pupils, counted from UMS's roster.
        const counts = await Promise.all(added.map((c) => rosterOf(t.ums.token, c.id).then((r) => r?.pupils.length ?? null, () => null)));
        return send(res, 200, {
          classes: added.map((c, i) => classView(c, q.shop.get(c.id), { tracking: accounts.isCovered(licence, c), mine: true, pupils: counts[i] })),
          licence,
          umsClasses: mine.filter((c) => !q.shop.get(c.id)).map((c) => ({ id: c.id, name: c.name, code: c.code, school: c.schoolName })),
        });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      if (!licence.active) return send(res, 402, { error: "Classes need your school's School Licence. Ask your school's admin about the licence or its 7-day free trial. You can host a quick class game meanwhile." });
      const body = await readBody(req);
      const parsed = body?.settings === undefined || body?.settings === null ? { settings: null } : parseSettings(body.settings);
      if (parsed.error) return send(res, 400, { error: parsed.error });
      // Until the school admin chooses the covered classes in UMS, the licence covers the school's
      // first classes here; past that, a new one would take no games, so it isn't added.
      const max = licence.limits.classes;
      const full = async (schoolId, licensed) => {
        if (max === null || !schoolId || q.schoolCount.get(schoolId).n < max) return false;
        if (licensed !== undefined) return licensed === null;
        const s = (await ums.licensedClasses(t.ums.token)).find((x) => x.schoolId === schoolId);
        return !s?.chosen;
      };
      const fullError = () =>
        send(res, 402, {
          error: `Your school licence covers ${max} classes across the school, and they're all in use. Your school admin chooses which classes the licence covers on the UMS school page.`,
        });
      let cls;
      if (typeof body?.umsClassId === "string") {
        cls = mine.find((c) => c.id === body.umsClassId);
        if (!cls) return send(res, 404, { error: "That isn't one of your classes in your school account." });
        if (q.shop.get(cls.id)) return send(res, 409, { error: "That class is already in Materials Shop." });
        if (await full(cls.schoolId, cls.licensed)) return fullError();
      } else {
        const name = cleanClassName(body?.name);
        if (!name) return send(res, 400, { error: "Give the class a name." });
        // UMS makes the class in the teacher's school (their teacher capacity's).
        const school = t.ums.caps.find((c) => c.r === "teacher" && typeof c.school === "string")?.school ?? null;
        if (await full(school, undefined)) return fullError();
        const made = await ums.createClass(t.ums.token, name);
        cls = { id: made.id, name: made.name, code: made.code, schoolId: made.schoolId ?? school, licensed: null };
      }
      if (!cls.schoolId) return send(res, 400, { error: "That class isn't in a school." });
      q.addShop.run(cls.id, cls.schoolId, parsed.settings ? JSON.stringify(parsed.settings) : null, nowIso(), t.ums.grp);
      // A class just made in UMS shows in the context token's caps once it is renewed.
      return send(res, 201, { ...classView(cls, q.shop.get(cls.id), { tracking: accounts.isCovered(licence, cls), mine: true, pupils: 0 }), renew: true });
    }

    let m = /^\/api\/classes\/([^/]+)(\/.*)?$/.exec(path);
    if (m) {
      const { t, cls, shop, mine, licence } = await findClass(req, m[1]);
      const rest = m[2] ?? "";
      const token = t.ums.token;
      const tracking = accounts.isCovered(licence, cls);

      if (rest === "" && req.method === "GET") {
        const [roster, waiting] = await Promise.all([
          rosterOf(token, cls.id),
          mine ? ums.joinRequests(token, cls.id).catch(() => null) : null,
        ]);
        const name = cls.name ?? roster?.name ?? null;
        const totals = new Map(q.totals.all(cls.id).map((r) => [r.id, r]));
        const ids = roster ? roster.pupils.map((p) => p.personId) : [...totals.keys()];
        const nameOf = namer(roster?.pupils ?? null, [...totals.keys()]);
        const history = licence.limits.history;
        const pupils = ids
          .map((id) => {
            const p = roster?.pupils.find((x) => x.personId === id);
            const row = { id, name: nameOf(id), joinedAt: null, dino: true, inUms: Boolean(p), pinCard: Boolean(p?.pinCard) };
            if (!history) return row;
            const g = totals.get(id);
            return { ...row, games: g?.games ?? 0, served: g?.served ?? 0, full: g?.full ?? 0, money: g?.money ?? 0, bestDay: g?.bestDay ?? null, lastPlayed: g?.lastPlayed ?? null };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
        return send(res, 200, {
          class: classView({ ...cls, name, code: cls.code ?? roster?.code ?? null }, shop, { tracking, mine, pupils: ids.length }),
          // Where the school admin chooses the licence's classes: only for a teacher who is one.
          umsSchoolPage: umsSchoolPage(t),
          pupils,
          licence,
          ...(mine
            ? {
                ums: waiting
                  ? {
                      joinCode: cls.joinCode,
                      joinUrl: ums.joinUrl(cls.joinCode),
                      waiting: waiting.map((r) => ({ personId: r.personId, name: fullName(r), askedAt: r.askedAt })),
                    }
                  : { joinCode: cls.joinCode, joinUrl: ums.joinUrl(cls.joinCode), error: "Couldn't ask UMS who is waiting to join." },
              }
            : {}),
        });
      }
      if (rest === "/analysis" && req.method === "GET") {
        if (!licence.limits.analysis) return send(res, 402, { error: "Results by material type come with a school licence." });
        const roster = await rosterOf(token, cls.id);
        return send(res, 200, analyse([cls.id], namer(roster?.pupils ?? null, q.players.all(cls.id).map((r) => r.id))));
      }
      const hw = await homework.handleTeacher(req, res, {
        c: cls,
        mine,
        licence,
        rest,
        requireActive: (doing) => accounts.requireActiveClass(t, cls, doing),
        pupils: async () => {
          const roster = await rosterOf(token, cls.id);
          const ids = roster ? roster.pupils.map((p) => p.personId) : q.players.all(cls.id).map((r) => r.id);
          const nameOf = namer(roster?.pupils ?? null, ids);
          return ids.map((id) => ({ id, name: nameOf(id) })).sort((a, b) => a.name.localeCompare(b.name));
        },
      });
      if (hw !== null) return hw;
      if (rest === "/games" && req.method === "GET") {
        const no = historyError(licence);
        if (no) return send(res, 402, { error: no });
        const games = q.allGames.all(cls.id);
        const nameOf = namer((await rosterOf(token, cls.id))?.pupils ?? null, games.map((g) => g.pupilId));
        return send(res, 200, { games: games.map((g) => ({ ...gameView(g), pupil: nameOf(g.pupilId) })) });
      }
      const pm = /^\/pupils\/([0-9A-Za-z-]{1,64})$/.exec(rest);
      if (pm && req.method === "GET") {
        const no = historyError(licence);
        if (no) return send(res, 402, { error: no });
        const roster = await rosterOf(token, cls.id);
        const onRoster = roster?.pupils.some((p) => p.personId === pm[1]);
        const games = q.games.all(cls.id, pm[1]);
        if (!onRoster && !games.length) return send(res, 404, { error: "No such pupil." });
        const nameOf = namer(roster?.pupils ?? null, q.players.all(cls.id).map((r) => r.id));
        return send(res, 200, { pupil: { id: pm[1], name: nameOf(pm[1]), joinedAt: null, dino: true }, games: games.map(gameView) });
      }
      if (req.method !== "GET" && !mine) return send(res, 403, { error: "This is another teacher's class: you can see its results but not change it." });

      const wm = /^\/waiting\/([^/]+)\/(let-in|turn-away)$/.exec(rest);
      if (wm && req.method === "POST") {
        const personId = decodeURIComponent(wm[1]);
        const letIn = wm[2] === "let-in";
        if (letIn) {
          await accounts.requireActiveClass(t, cls, "let pupils in");
          const [waiting, roster] = await Promise.all([ums.joinRequests(token, cls.id), rosterOf(token, cls.id)]);
          if (!waiting.some((r) => r.personId === personId)) return send(res, 404, { error: "That pupil isn't waiting any more." });
          const full = licence.limits.pupilsPerClass;
          if ((roster?.pupils.length ?? 0) >= full) return send(res, 409, { error: `This class is full (${full} pupils).` });
        }
        await ums.decide(token, cls.id, personId, letIn);
        return send(res, 200, { ok: true });
      }
      if (rest === "/pin-cards" && req.method === "POST") {
        await accounts.requireActiveClass(t, cls, "add pupils");
        const body = await readBody(req);
        const list = Array.isArray(body?.pupils) ? body.pupils : [];
        const pupils = list.map((p) => ({ givenName: cleanName(p?.givenName) ?? "", familyName: cleanName(p?.familyName) ?? "" })).filter((p) => p.givenName);
        if (!pupils.length || pupils.length !== list.length) return send(res, 400, { error: "Type each pupil's first name (and family name or initial)." });
        const full = licence.limits.pupilsPerClass;
        const roster = await rosterOf(token, cls.id);
        if ((roster?.pupils.length ?? 0) + pupils.length > full) return send(res, 409, { error: `A class holds ${full} pupils on your plan.` });
        const cards = await ums.pinCards(token, cls.id, pupils);
        // Shown once, to print: never stored or logged here.
        return send(res, 201, { cards: cards.map((card, i) => ({ name: [pupils[i]?.givenName, pupils[i]?.familyName].filter(Boolean).join(" "), ...card })) });
      }
      const rp = /^\/pupils\/([0-9A-Za-z-]{1,64})\/pin$/.exec(rest);
      if (rp && req.method === "POST") {
        const roster = await rosterOf(token, cls.id);
        const p = roster?.pupils.find((x) => x.personId === rp[1]);
        if (!p) return send(res, 404, { error: "No such pupil." });
        const r = await ums.resetPin(token, p.personId);
        return send(res, 200, { name: fullName(p), ...r });
      }
      if (rest === "" && req.method === "POST") {
        await accounts.requireActiveClass(t, cls, "change things");
        const body = await readBody(req);
        if (body?.settings !== undefined) {
          const parsed = body.settings === null ? { settings: null } : parseSettings(body.settings);
          if (parsed.error) return send(res, 400, { error: parsed.error });
          q.setSettings.run(parsed.settings ? JSON.stringify(parsed.settings) : null, cls.id);
        }
        return send(res, 200, classView(cls, q.shop.get(cls.id), { tracking, mine }));
      }
      if (rest === "" && req.method === "DELETE") {
        q.removeShop.run(cls.id);
        return send(res, 204);
      }
      return send(res, 404, { error: "Not found." });
    }

    if (path === "/api/school" || path === "/api/school/analysis") {
      if (req.method !== "GET") return send(res, 405, { error: "Use GET." });
      const t = await accounts.requireTeacher(req);
      const licence = await accounts.licenceOf(t);
      const schools = schoolsOf(t);
      if (!licence.limits.schoolResults || !schools.length) return send(res, 402, { error: "Every class's results across a school come with a school licence." });
      const rows = q.ofSchools.all(JSON.stringify(schools));
      if (path === "/api/school/analysis") return send(res, 200, analyse(rows.map((r) => r.ums_class_id)));
      const [mine, licensed] = await Promise.all([accounts.myTeaching(t), ums.licensedClasses(t.ums.token)]);
      const classes = await Promise.all(
        rows.map(async (r) => {
          const own = mine.find((c) => c.id === r.ums_class_id);
          const s = licensed.find((x) => x.schoolId === r.ums_school_id);
          const cls = own ?? { id: r.ums_class_id, schoolId: r.ums_school_id, licensed: s?.chosen ? s.classIds.has(r.ums_class_id) : null };
          // Another teacher's class is named only when UMS lets this teacher read it (a school admin).
          const roster = own ? null : await rosterOf(t.ums.token, r.ums_class_id).catch(() => null);
          const stats = q.classStats.get(r.ums_class_id);
          return {
            id: r.ums_class_id,
            name: own?.name ?? roster?.name ?? "Another teacher's class",
            teacher: own ? null : "Another teacher",
            mine: Boolean(own),
            pupils: roster ? roster.pupils.length : stats.players,
            games: stats.games,
            fullPercent: share(stats.full, stats.served),
            lastPlayed: stats.lastPlayed ?? null,
            tracking: accounts.isCovered(licence, cls),
          };
        }),
      );
      return send(res, 200, { school: licence.school, limit: licence.limits.classes, classes });
    }

    // A pupil signed in with their school account: their UMS classes that use Materials Shop.
    if (path === "/api/my-classes" && req.method === "GET") {
      const u = await h.user(req);
      if (!u?.token) return send(res, 401, { error: "Sign in first." });
      if (u.data === "none" && !u.staff) return send(res, 200, { classes: [] });
      const list = (await ums.myClasses(u.token)).filter((c) => pupilsShopClass(c, u.grp));
      const licence = list.length ? await accounts.licenceOf({ ums: { token: u.token } }) : null;
      return send(res, 200, { classes: list.map((c) => pupilView(c, q.shop.get(c.id), accounts.isCovered(licence, c))) });
    }

    m = /^\/api\/my-classes\/([^/]+)(\/plays\/([^/]+))?$/.exec(path);
    if (!m) return null;
    const { u, cls, shop, licence, tracking } = await pupilClass(req, m[1]);

    if (!m[2] && req.method === "GET") {
      // The class's open live game, if the teacher has started one: the pupil's start screen offers it.
      const g = tracking ? q.liveGame.get(cls.id, nowIso()) : undefined;
      const liveGame = g ? { code: g.code, title: g.title, settings: JSON.parse(g.settings), startedAt: g.startedAt ?? null } : null;
      const set = tracking ? homework.forPupil(cls, licence, u.sub) : [];
      return send(res, 200, { name: shortName(u.name) || "you", class: pupilView(cls, shop, tracking), liveGame, homework: set });
    }
    if (m[2] && req.method === "POST") {
      if (!tracking) return send(res, 410, { error: "Your teacher's class isn't recording games at the moment." });
      const gameId = m[3];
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
      const hw = homework.homeworkFor(cls, licence, body?.homework, s.settings);
      if (hw.error) return send(res, 400, { error: hw.error });
      // Homework is played on its own, never in a class game.
      const sessionCode = body?.session && !hw.id ? normaliseCode(body.session) : null;
      const old = q.play.get(cls.id, u.sub, gameId);
      const completed = isCompleted(s.settings, g, old ? old.started_at : at, at) ? 1 : 0;
      const row = { classId: cls.id, personId: u.sub, gameId, settings: JSON.stringify(s.settings), at, money: g.money, served: g.served, full: g.full, finished: g.finished ? 1 : 0, sessionCode, answers, homeworkId: hw.id, completed };
      if (!old) {
        if (q.playCount.get(cls.id, u.sub).n >= MAX_PLAYS) return send(res, 429, { error: "That's the most games the class can record for one pupil." });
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
    return send(res, 404, { error: "Not found." });
  }

  return { handle };
}
