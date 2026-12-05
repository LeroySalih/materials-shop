// Teachers and their plans (docs/SUBSCRIPTIONS.md, docs/DATA-RULES.md).
//
// Every teacher signs in with their school account (UMS): a teacher capacity in a verified school.
// Their row here is found by person id (teachers.dino_sub) and made on first sight. There are no
// accounts of this site's own, no licence codes and no plans but UMS's: what a teacher may do is
// what UMS last said (`GET /v1/me/entitlements`, billing.mjs). There is no free plan (Leroy, 5 Dec
// 2026): a teacher whose school has no licence has no classes here, and can host quick class games.
// The School Licence (or its 7-day trial) covers 20 classes across the school, with pupil history,
// homework, every class's results and the results by material type. When a licence ends the
// classes and results are kept, but take no pupils or games until the school renews.
//
//   GET  /api/teacher/me          the teacher, their plan and their school
//   GET  /api/admin/teachers      the site's admin (ADMIN_PERSON_IDS): every teacher and their plan
import { randomUUID } from "node:crypto";
import { chosenClasses } from "./billing.mjs";
import { licenceFromUms } from "./billing.mjs";

/** `h`: send, user (the signed-in UMS user, or null), now, billing. */
export function createAccounts(db, h) {
  const q = {
    byId: db.prepare("SELECT * FROM teachers WHERE id = ?"),
    bySub: db.prepare("SELECT * FROM teachers WHERE dino_sub = ?"),
    insert: db.prepare(
      `INSERT INTO teachers (id, dino_sub, name, created_at, trial_ends_at, last_seen_at)
       VALUES (:id, :sub, :name, :createdAt, :createdAt, :createdAt)`,
    ),
    seen: db.prepare("UPDATE teachers SET last_seen_at = ?, name = CASE WHEN ? <> '' THEN ? ELSE name END WHERE id = ?"),
    school: db.prepare("SELECT * FROM schools WHERE id = ?"),
    allTeachers: db.prepare("SELECT * FROM teachers WHERE dino_sub IS NOT NULL ORDER BY created_at DESC LIMIT 2000"),
    classIds: db.prepare("SELECT id FROM classes WHERE teacher_id = ? ORDER BY created_at, rowid"),
    schoolClassIds: db.prepare(
      "SELECT c.id, c.ums_class_id FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.school_id = ? ORDER BY c.created_at, c.rowid",
    ),
  };

  const nowMs = () => h.now().getTime();
  const nowIso = () => h.now().toISOString();

  /** The teacher's plan: only what UMS last said (billing.mjs). */
  function licenceOf(row) {
    const school = row.school_id ? q.school.get(row.school_id) : null;
    return licenceFromUms(row.ums_plan ? JSON.parse(row.ums_plan) : null, school?.name);
  }

  /**
   * The teacher behind a request: a UMS context token with a teacher capacity. Their row is made
   * on first sight. Returns { row, admin, via, ums } or null.
   */
  async function teacher(req) {
    const u = await h.user(req);
    if (!u?.staff) return null;
    let row = q.bySub.get(u.sub);
    if (!row) {
      try {
        q.insert.run({ id: randomUUID(), sub: u.sub, name: u.name ?? "", createdAt: nowIso() });
      } catch (e) {
        if (!/UNIQUE/.test(String(e))) throw e; // else: two first requests at once
      }
      row = q.bySub.get(u.sub);
    } else if (!row.last_seen_at || nowMs() - Date.parse(row.last_seen_at) > 3_600_000) {
      q.seen.run(nowIso(), u.name ?? "", u.name ?? "", row.id);
    }
    // The plan comes from UMS, asked again when it may have changed (billing.mjs).
    const ums = { token: u.token, ent: u.ent ?? null, grp: u.grp ?? null, caps: u.caps ?? [] };
    row = await h.billing.refresh(row, ums);
    return { row, admin: Boolean(u.admin), via: "ums", ums };
  }

  function me(t) {
    const { row } = t;
    const school = row.school_id ? q.school.get(row.school_id) : null;
    return {
      id: row.id,
      name: row.name,
      via: t.via,
      admin: t.admin,
      createdAt: row.created_at,
      licence: licenceOf(row),
      school: school ? { name: school.name } : null,
    };
  }

  /** Throws a 401 when the request has no teacher. */
  async function requireTeacher(req) {
    const t = await teacher(req);
    if (!t) throw Object.assign(new Error("Sign in as a teacher."), { status: 401 });
    return t;
  }

  /**
   * The classes in a school that its licence covers (ids here). When the school admin has chosen
   * them in UMS, exactly the classes whose UMS class is in that choice, whoever made them; a class
   * with no UMS class is never covered. Otherwise the school's oldest classes, up to `max`.
   */
  function activeSchoolClassIds(schoolId, max) {
    const rows = q.schoolClassIds.all(schoolId);
    const school = q.school.get(schoolId);
    const chosen = chosenClasses(school?.ums_licensed ?? null);
    if (chosen) return new Set(rows.filter((r) => r.ums_class_id && chosen.has(r.ums_class_id)).map((r) => r.id));
    return new Set(rows.slice(0, max ?? undefined).map((r) => r.id));
  }

  /**
   * The ids of the teacher's classes that take pupils and record games: under a school licence,
   * the ones the school covers (activeSchoolClassIds). Classes outside it can still be seen.
   */
  function activeClassIds(row) {
    const l = licenceOf(row);
    const max = l.limits.classes;
    if (l.limits.perSchool && row.school_id) {
      const covered = activeSchoolClassIds(row.school_id, max);
      return new Set(q.classIds.all(row.id).map((r) => r.id).filter((id) => covered.has(id)));
    }
    const ids = q.classIds.all(row.id).map((r) => r.id);
    return new Set(max === null ? ids : ids.slice(0, max));
  }

  /** How many classes count towards the plan's limit: the teacher's own, or the whole school's. */
  function classesCounted(row) {
    const l = licenceOf(row);
    return l.limits.perSchool && row.school_id ? q.schoolClassIds.all(row.school_id).length : q.classIds.all(row.id).length;
  }

  /** Every class in the teacher's school, when their plan lets them see the school's results. */
  function schoolClassIds(row) {
    const l = licenceOf(row);
    return l.limits.schoolResults && row.school_id ? q.schoolClassIds.all(row.school_id).map((r) => r.id) : [];
  }

  /** Throws a 402 unless the class is one the teacher's plan covers. */
  function requireActiveClass(t, classId, doing = "do that") {
    if (activeClassIds(t.row).has(classId)) return;
    const l = licenceOf(t.row);
    throw Object.assign(
      new Error(
        l.plan === "school"
          ? `This class isn't one of the classes your school's licence covers, so you can't ${doing} in it. Your school admin chooses the covered classes on the UMS school page.`
          : `Classes need your school's School Licence, so you can't ${doing} in this one. Ask your school's admin about the licence or its free trial.`,
      ),
      { status: 402 },
    );
  }

  /** Throws a 402 unless the teacher's plan has live games. */
  function requireLiveGames(t) {
    if (licenceOf(t.row).limits.liveGames !== false) return;
    throw Object.assign(new Error("Live games for a class need your school's School Licence. You can host a quick class game instead."), { status: 402 });
  }

  async function handle(req, res, path) {
    const { send } = h;

    if (path === "/api/teacher/me" && req.method === "GET") {
      const t = await requireTeacher(req);
      return send(res, 200, me(t));
    }

    if (path === "/api/admin/teachers" && req.method === "GET") {
      const t = await requireTeacher(req);
      if (!t.admin) return send(res, 403, { error: "Only the site's admin can do that." });
      return send(res, 200, {
        teachers: q.allTeachers.all().map((r) => ({
          id: r.id,
          name: r.name,
          createdAt: r.created_at,
          lastSeenAt: r.last_seen_at,
          school: r.school_id ? (q.school.get(r.school_id)?.name ?? null) : null,
          licence: licenceOf(r),
        })),
      });
    }

    return null;
  }

  return { handle, teacher, requireTeacher, requireActiveClass, requireLiveGames, activeClassIds, activeSchoolClassIds, classesCounted, schoolClassIds, licenceOf, me };
}
