// The School Licence, as UMS gives it (docs/SUBSCRIPTIONS.md, docs/DATA-RULES.md). UMS owns plans,
// trials and paying; this site shows no prices and sells nothing (Leroy, 5 Dec 2026: "remove all
// pricing information"). It asks UMS what the signed-in teacher may do
// (`GET /v1/me/entitlements?app=material-shop`, accounts.mjs) and gates every feature on that
// answer, never on what the browser says. Nothing about the plan is stored here.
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
