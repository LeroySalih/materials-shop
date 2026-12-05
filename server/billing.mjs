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
// Nothing about the plan is stored here: it is asked of UMS on every request that needs it
// (accounts.mjs), with the caller's context token (ums-api.mjs).
export const SCHOOL_PLAN = "materials-shop-school";

/**
 * A licence from UMS's answer: `stored` is `{plan, features}` from /v1/me/entitlements, or
 * null (no licence).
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

/** `h`: send, readBody, limited, umsApi. `getAccounts`: () => accounts. */
export function createBilling(h, getAccounts) {
  const fromUms = (send, res, e) => {
    if (!e?.umsError) throw e;
    if (e.status === 502) return send(res, 502, { error: e.message, code: "unreachable" });
    return send(res, e.status, { error: MESSAGES[e.umsError] ?? e.message, code: e.umsError });
  };

  async function status(t) {
    const licence = await getAccounts().licenceOf(t);
    let school = null;
    if (t.ums.grp) {
      try {
        const s = await h.umsApi.subscription(t.ums.token, t.ums.grp);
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
        if (!e?.umsError) throw e;
      }
    }
    return { enabled: true, licence, school };
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;
    if (!path.startsWith("/api/billing/")) return null;

    if (path === "/api/billing/status" && req.method === "GET") {
      const t = await getAccounts().requireTeacher(req);
      return send(res, 200, await status(t));
    }

    if ((path === "/api/billing/trial" || path === "/api/billing/checkout") && req.method === "POST") {
      const t = await getAccounts().requireTeacher(req);
      if (h.limited(`billing:${t.sub}`, 20)) return send(res, 429, { error: "Too many tries. Try again later." });
      const body = await readBody(req);
      if (body?.plan !== "school") return send(res, 400, { error: "The School Licence is the only plan: the Teacher plan has been retired." });
      const what = path.endsWith("/trial") ? "trial" : "checkout";
      if (!t.ums.grp) return send(res, 400, { error: "Sign in with your school account first." });
      try {
        const r = await h.umsApi.groupPost(t.ums.token, t.ums.grp, what, { plan_code: SCHOOL_PLAN });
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

  return { handle };
}
