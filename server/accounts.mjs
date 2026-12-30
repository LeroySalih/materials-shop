// Teachers and their plans (docs/SUBSCRIPTIONS.md, docs/DATA-RULES.md).
//
// A teacher is a UMS person with a teacher capacity, signed in with their school account. Nothing
// about them is stored here: no teacher row, no copy of their plan, school or classes. Each
// request reads what it needs from UMS with their context token (ums-api.mjs): their plan
// (`/v1/me/entitlements`), their classes and whether the school's licence covers each one
// (`/v1/me/classes`). There is no free plan (Leroy, 5 Dec 2026): a teacher whose school has no
// licence has no classes here, and can host quick class games. The School Licence (or its 7-day
// trial) covers 20 classes across the school, with pupil history, homework, every class's results
// and the results by material type. When a licence ends the games are kept, but classes take no
// games until the school renews.
//
// Which classes the licence covers: the ones the school admin ticked on UMS's school page; until
// they choose, the school's classes in Materials Shop in the order they were added, up to the limit.
//
//   GET  /api/teacher/me          the teacher (as UMS has them), their plan and their school
import { licenceFromUms } from "./billing.mjs";

/** `h`: send, user (the signed-in UMS user, or null), umsApi. */
export function createAccounts(db, h) {
  const q = {
    schoolOrder: db.prepare("SELECT ums_class_id AS id FROM shop_classes WHERE ums_school_id = ? ORDER BY added_at, rowid"),
  };

  /** For 12 months after a school's agreement ends its teachers can still look at everything; api.mjs refuses changes. */
  const stillReadable = (l, t) => (t.data === "read_only" ? { ...l, limits: { ...l.limits, history: true, homework: true, schoolResults: true, analysis: true } } : l);

  /** The teacher's plan, read live from UMS (once per request). */
  async function licenceOf(t) {
    if (!t._licence) t._licence = h.umsApi.entitlements(t.ums.token).then((e) => stillReadable(licenceFromUms(e), t));
    return t._licence;
  }

  /**
   * The teacher behind a request: a UMS context token with a teacher capacity.
   * Returns { sub, name, admin, ums: {token, grp, caps} } or null.
   */
  async function teacher(req) {
    const u = await h.user(req);
    if (!u?.staff) return null;
    return { sub: u.sub, name: u.name ?? "", admin: Boolean(u.admin), data: u.data, ums: { token: u.token, grp: u.grp ?? null, caps: u.caps ?? [] } };
  }

  /** Throws a 401 when the request has no teacher. */
  async function requireTeacher(req) {
    const t = await teacher(req);
    if (!t) throw Object.assign(new Error("Sign in as a teacher."), { status: 401 });
    return t;
  }

  /**
   * Whether a licence covers a UMS class `{id, schoolId, licensed}` (`licensed` as UMS gives it:
   * true/false when the school chose, null when it hasn't). Not chosen: the school's classes in
   * Materials Shop, oldest first, up to the licence's limit.
   */
  function isCovered(licence, cls) {
    if (!licence.active || !cls) return false;
    if (cls.licensed === true || cls.licensed === false) return cls.licensed;
    if (!cls.schoolId) return false;
    const ids = q.schoolOrder.all(cls.schoolId).map((r) => r.id);
    const i = ids.indexOf(cls.id);
    const max = licence.limits.classes;
    return i >= 0 && (max === null || i < max);
  }

  /** The teacher's own classes in UMS (the ones they teach). */
  async function myTeaching(t) {
    return (await h.umsApi.myClasses(t.ums.token)).filter((c) => c.role === "teacher");
  }

  /** Throws a 402 unless the class is one the school's licence covers. */
  async function requireActiveClass(t, cls, doing = "do that") {
    const licence = await licenceOf(t);
    if (isCovered(licence, cls)) return;
    throw Object.assign(
      new Error(
        licence.plan === "school"
          ? `This class isn't one of the classes your school's licence covers, so you can't ${doing} in it. Your school admin chooses the covered classes on the UMS school page.`
          : `Classes need your school's School Licence, so you can't ${doing} in this one. Ask your school's admin about the licence or its free trial.`,
      ),
      { status: 402 },
    );
  }

  /** Throws a 402 unless the teacher's plan has live games. */
  async function requireLiveGames(t) {
    if ((await licenceOf(t)).limits.liveGames !== false) return;
    throw Object.assign(new Error("Live games for a class need your school's School Licence. You can host a quick class game instead."), { status: 402 });
  }

  async function handle(req, res, path) {
    if (path === "/api/teacher/me" && req.method === "GET") {
      const t = await requireTeacher(req);
      const [e, p] = await Promise.all([h.umsApi.entitlements(t.ums.token), h.umsApi.me(t.ums.token)]);
      const licence = stillReadable(licenceFromUms(e, p.groupName), t);
      return h.send(res, 200, {
        id: t.sub,
        name: t.name,
        via: "ums",
        admin: t.admin,
        licence,
        school: p.groupName ? { name: p.groupName } : null,
      });
    }
    return null;
  }

  return { handle, teacher, requireTeacher, requireActiveClass, requireLiveGames, isCovered, licenceOf, myTeaching };
}
