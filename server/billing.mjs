// Plans and paying, through UMS (docs/SUBSCRIPTIONS.md, docs/DATA-RULES.md). UMS owns the catalog,
// the School Licence's 7-day trial (verified schools only), Paddle and its webhooks: this app keeps
// no Paddle logic. It asks UMS what the signed-in teacher may do
// (`GET /v1/me/entitlements?app=material-shop`) and gates every feature on that answer, never on
// what the browser says. Each call uses the teacher's UMS context token. The only plan sold is the
// School Licence (materials-shop-school, £100 a year plus tax), bought by the school's admin; the
// teacher whose school has no licence has no plan here: no classes (they can still host quick games).
// The Teacher plan and the school free plan are retired (Leroy, 5 Dec 2026).
//
//   GET  /api/billing/status                     the teacher's plan, and whether they may start the school's trial or buy
//   POST /api/billing/trial    {plan: "school"}  starts the School Licence's 7-day trial for the teacher's group
//   POST /api/billing/checkout {plan: "school"}  -> {url}: UMS's checkout page, to send the browser to
//
// The last answer from UMS is kept on the teacher's row (ums_plan), so a class's pupils are counted
// against it while the teacher isn't signed in. It is asked again when the context token's `ent`
// claim changes (UMS changes it with the plan), after ENT_MAX_AGE_MS, and on /api/billing/status.
import { randomInt, randomUUID } from "node:crypto";

export const UMS_APP = "material-shop";
export const SCHOOL_PLAN = "materials-shop-school";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** schools.join_code is required by the table; nothing reads it now. */
const filler = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const ENT_MAX_AGE_MS = 10 * 60_000;

/**
 * A teacher's licence from what UMS last said: `stored` is
 * `{plan, features}` from /v1/me/entitlements, or null (never asked: no licence).
 */
export function licenceFromUms(stored, schoolName = null) {
  const f = stored?.features && typeof stored.features === "object" ? stored.features : {};
  const p = stored?.plan ?? null;
  const full = {
    classes: !("max_classes" in f) ? 1 : f.max_classes === null ? null : Number(f.max_classes) || 1,
    perSchool: f.max_classes_scope === "school",
    pupilsPerClass: Number(f.max_pupils_per_class) || 30,
    liveGames: f.live_games !== false,
    history: f.pupil_history === true,
    homework: f.homework === true,
    schoolResults: f.shared_results === true,
    analysis: f.results_by_material === true,
    schoolCode: f.school_code === true,
  };
  // Only the School Licence (or its trial) gives anything. UMS's base plan ("free") still lists
  // material-shop features, but there is no free plan here, so it counts as no licence.
  const plan = full.perSchool || full.schoolResults || full.analysis || full.history || full.homework ? "school" : "none";
  const limits =
    plan === "school"
      ? full
      : { classes: 0, perSchool: false, pupilsPerClass: full.pupilsPerClass, liveGames: false, history: false, homework: false, schoolResults: false, analysis: false, schoolCode: false };
  return {
    active: plan !== "none",
    plan,
    source: plan,
    until: null,
    renews: false,
    trial: plan !== "none" && Boolean(p?.is_trial),
    limits,
    endedAt: null,
    school: plan === "school" ? { name: schoolName || "Your school" } : null,
    /** Where UMS says the plan comes from: "group" or "school_licence". */
    ums: p ? { planCode: p.plan_code ?? null, planName: p.plan_name ?? null, source: p.source ?? null } : null,
  };
}

/** UMS's /v1/me/licensed-classes answer, cleaned: {schools: [{schoolId, limit, chosen, classIds}]}. */
export function parseLicensed(r) {
  const schools = (Array.isArray(r?.schools) ? r.schools : [])
    .filter((s) => s && typeof s === "object")
    .map((s) => ({
      schoolId: typeof s.school_id === "string" ? s.school_id : null,
      limit: Number.isFinite(s.limit) ? s.limit : null,
      chosen: s.chosen === true,
      classIds: Array.isArray(s.class_ids) ? s.class_ids.filter((id) => typeof id === "string") : [],
    }));
  return { schools };
}

/**
 * The school admin's choice from a stored answer: null when no school in it has chosen (oldest
 * first, as before), else the set of UMS class ids the licence covers.
 */
export function chosenClasses(stored) {
  let parsed;
  try {
    parsed = typeof stored === "string" ? JSON.parse(stored) : stored;
  } catch {
    return null;
  }
  const chosen = (parsed?.schools ?? []).filter((s) => s.chosen);
  if (chosen.length === 0) return null;
  return new Set(chosen.flatMap((s) => s.classIds));
}

class UmsError extends Error {
  constructor(status, code, message) {
    super(message);
    this.umsStatus = status;
    this.code = code;
  }
}

/** `h`: send, readBody, now, fetchImpl, limited. `umsOrigin`: UMS's base URL. `getAccounts`: () => accounts. */
export function createBilling(db, h, umsOrigin, getAccounts) {
  const enabled = Boolean(umsOrigin);
  const q = {
    byId: db.prepare("SELECT * FROM teachers WHERE id = ?"),
    savePlan: db.prepare("UPDATE teachers SET ums_plan = ?, ums_plan_ent = ?, ums_plan_at = ?, school_id = ? WHERE id = ?"),
    schoolOf: db.prepare("SELECT * FROM schools WHERE ums_group_id = ?"),
    insertSchool: db.prepare("INSERT INTO schools (id, name, join_code, owner_id, created_at, ums_group_id) VALUES (?, ?, ?, NULL, ?, ?)"),
    saveLicensed: db.prepare("UPDATE schools SET ums_licensed = ?, ums_licensed_at = ? WHERE id = ?"),
  };
  const nowIso = () => h.now().toISOString();

  async function ums(path, token, { method = "GET", body } = {}) {
    let r;
    try {
      r = await h.fetchImpl(`${umsOrigin}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
    } catch (e) {
      throw new UmsError(0, "unreachable", e instanceof Error ? e.message : String(e));
    }
    const json = await r.json().catch(() => null);
    if (!r.ok) throw new UmsError(r.status, json?.error ?? "error", json?.message ?? `UMS ${r.status}`);
    return json;
  }

  /** The school (a row in schools) for a UMS group, made the first time a licence there is seen. */
  async function schoolFor(groupId, token) {
    const had = q.schoolOf.get(groupId);
    if (had) return had.id;
    let name = "Your school";
    try {
      const p = await ums("/v1/me/person", token);
      if (typeof p?.group_name === "string" && p.group_name.trim()) name = p.group_name.trim().slice(0, 100);
    } catch {
      /* a name isn't worth failing for */
    }
    const id = randomUUID();
    for (let tries = 0; ; tries++) {
      try {
        q.insertSchool.run(id, name, filler(), nowIso(), groupId);
        return id;
      } catch (e) {
        if (q.schoolOf.get(groupId)) return q.schoolOf.get(groupId).id; // made by a request at the same moment
        if (!/UNIQUE/.test(String(e)) || tries > 10) throw e;
      }
    }
  }

  /**
   * Asks UMS for the teacher's plan when what we have is old (or `force`), and keeps it on their
   * row. `u` is the signed-in UMS user: { token, ent, grp }. Returns the row as it now is. If UMS
   * can't be reached the last answer stands.
   */
  async function refresh(row, u, { force = false } = {}) {
    if (!enabled || !u?.token) return row;
    const ent = u.ent == null ? "" : String(u.ent);
    const age = row.ums_plan_at ? h.now().getTime() - Date.parse(row.ums_plan_at) : Infinity;
    if (!force && row.ums_plan && row.ums_plan_ent === ent && age < ENT_MAX_AGE_MS) return row;
    let e;
    try {
      e = await ums(`/v1/me/entitlements?app=${UMS_APP}`, u.token);
    } catch (err) {
      console.error(`[billing] UMS entitlements for teacher ${row.id}: ${err.umsStatus ?? ""} ${err.code ?? err.message}`);
      return row;
    }
    const stored = { plan: e?.plan ?? null, features: e?.features && typeof e.features === "object" ? e.features : {} };
    const perSchool = licenceFromUms(stored).plan === "school";
    const schoolId = perSchool && u.grp ? await schoolFor(u.grp, u.token) : null;
    q.savePlan.run(JSON.stringify(stored), ent, nowIso(), schoolId, row.id);
    if (schoolId) await refreshLicensed(schoolId, u.token);
    return q.byId.get(row.id);
  }

  /**
   * Asks UMS which classes the school's licence covers (the school admin ticks them on UMS's
   * school page) and keeps the answer on the school's row. Asked with the plan (same schedule) and
   * on every GET /api/classes. If UMS can't be reached, the stored answer stands.
   */
  async function refreshLicensed(schoolId, token) {
    if (!enabled || !schoolId || !token) return;
    let r;
    try {
      r = await ums("/v1/me/licensed-classes", token);
    } catch (err) {
      console.error(`[billing] UMS licensed classes for school ${schoolId}: ${err.umsStatus ?? ""} ${err.code ?? err.message}`);
      return;
    }
    q.saveLicensed.run(JSON.stringify(parseLicensed(r)), nowIso(), schoolId);
  }

  const MESSAGES = {
    trial_used: "Your school has already had its free trial, so buy the licence instead.",
    covered_by_school_licence: "Your school's licence already covers you.",
    school_not_verified: "Your school isn't verified yet, so it can't start a trial or buy. Ask the person who runs your school's account to finish verifying it with us.",
    no_school: "Your account isn't in a school. Materials Shop's teacher area is for schools that have joined; ask your school.",
    trial_active: "The free trial is already running.",
    already_paid: "This is already paid for.",
    billing_not_configured: "Paying online isn't set up yet.",
    trials_off: "Free trials aren't offered just now.",
    forbidden: "Only your school's admin can do that. Ask them.",
    not_found: "Paying online isn't set up for your school. Ask your school's admin.",
  };
  const fromUms = (send, res, e) => {
    if (!(e instanceof UmsError)) throw e;
    if (!e.umsStatus || e.umsStatus >= 500) {
      console.error(`[billing] UMS: ${e.umsStatus} ${e.code} ${e.message}`);
      return send(res, 502, { error: "Couldn't reach the school account service just now. Try again in a minute.", code: "unreachable" });
    }
    return send(res, e.umsStatus === 401 ? 401 : e.umsStatus, { error: MESSAGES[e.code] ?? e.message, code: e.code });
  };

  async function signedIn(req) {
    const t = await getAccounts().requireTeacher(req);
    if (!t.ums?.token) throw Object.assign(new Error("Sign in with your school account."), { status: 401 });
    return t;
  }

  async function status(t) {
    const row = await refresh(t.row, t.ums, { force: true });
    const accounts = getAccounts();
    const licence = accounts.licenceOf(row);
    let school = null;
    if (t.ums.grp) {
      try {
        const s = await ums(`/v1/groups/${encodeURIComponent(t.ums.grp)}/subscription?app=${UMS_APP}`, t.ums.token);
        const sub = s?.subscription ?? null;
        school = {
          canManage: Boolean(s?.can_manage_billing),
          trialUsed: Boolean(s?.trial?.used),
          planCode: sub?.plan_code ?? null,
          trial: Boolean(sub?.is_trial),
          trialDaysLeft: sub?.trial_days_left ?? null,
          endsAt: sub?.ends_at ?? null,
        };
      } catch (e) {
        if (!(e instanceof UmsError)) throw e;
        console.error(`[billing] UMS group subscription: ${e.umsStatus} ${e.code}`);
      }
    }
    return {
      enabled: true,
      licence,
      school,
    };
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;
    if (!path.startsWith("/api/billing/")) return null;
    if (!enabled) {
      if (path === "/api/billing/status" && req.method === "GET") return send(res, 200, { enabled: false });
      return send(res, 404, { error: "Plans are bought with a school account. Sign in with your school account to start a trial or buy." });
    }

    if (path === "/api/billing/status" && req.method === "GET") {
      const t = await signedIn(req);
      return send(res, 200, await status(t));
    }

    if ((path === "/api/billing/trial" || path === "/api/billing/checkout") && req.method === "POST") {
      const t = await signedIn(req);
      if (h.limited(`billing:${t.row.id}`, 20)) return send(res, 429, { error: "Too many tries. Try again later." });
      const body = await readBody(req);
      if (body?.plan !== "school") return send(res, 400, { error: "The School Licence is the only plan: the Teacher plan has been retired." });
      const what = path.endsWith("/trial") ? "trial" : "checkout";
      if (!t.ums.grp) return send(res, 400, { error: "Sign in with your school account first." });
      const target = `/v1/groups/${encodeURIComponent(t.ums.grp)}/${what}`;
      try {
        const r = await ums(target, t.ums.token, { method: "POST", body: { plan_code: SCHOOL_PLAN } });
        if (what === "checkout") {
          const url = typeof r?.checkout_url === "string" && /^https:\/\//.test(r.checkout_url) ? r.checkout_url : null;
          if (!url) return send(res, 502, { error: "Couldn't open the checkout just now. Try again in a minute." });
          return send(res, 200, { url });
        }
        return send(res, 200, await status(t));
      } catch (e) {
        return fromUms(send, res, e);
      }
    }
    return send(res, 404, { error: "Not found." });
  }

  return { enabled, refresh, refreshLicensed, handle };
}
