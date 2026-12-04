// The trial and buy buttons for Teacher and the School Licence, on the pricing page, the plan
// pages and Your account. Plans, trials and paying are UMS's (server/billing.mjs): what shows
// depends on what UMS says about the signed-in teacher, so the static pages (src/prerender.tsx)
// render the signed-out links and the buttons appear once the app has loaded.
import { useCallback, useEffect, useState } from "react";
import { Link } from "../app/router";
import { ApiError, billingStatus, startCheckout, startTrial, type BillingStatus } from "./api";
import type { Teacher } from "./useTeacher";

export const UMS_PLAN = { teacher: "materials-shop-teacher-paid", school: "materials-shop-school" } as const;
type Plan = "teacher" | "school";
const PENDING = "ms-checkout-started";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The teacher's plan as UMS has it, loaded once for the page. After coming back from a checkout
 * (within 15 minutes) it is read again for a couple of minutes, as UMS hears from Paddle.
 */
export function useBilling(teacher: Teacher | null | undefined, enabled: boolean) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const signedIn = Boolean(teacher?.me);
  const token = teacher?.token;
  const refreshMe = teacher?.refresh;

  const load = useCallback(async () => {
    if (!enabled || !signedIn || !token) return null;
    try {
      const s = await billingStatus(await token());
      setStatus(s);
      return s;
    } catch {
      setStatus(null);
      return null;
    }
  }, [enabled, signedIn, token]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const first = await load();
      const started = Number(sessionStorage.getItem(PENDING) ?? 0);
      if (!first?.enabled || !started || Date.now() - started > 15 * 60_000) return;
      const before = first.licence.ums?.planCode ?? null;
      setChecking(true);
      for (let i = 0; i < 12 && live; i++) {
        await wait(10_000);
        const s = await load();
        if (s?.enabled && ((s.licence.ums?.planCode ?? null) !== before || !s.licence.trial) && s.licence.active) break;
      }
      sessionStorage.removeItem(PENDING);
      if (live) {
        setChecking(false);
        void refreshMe?.();
      }
    })();
    return () => {
      live = false;
    };
  }, [load, refreshMe]);

  return { status, setStatus, checking, reload: load };
}

function Buttons({
  plan,
  trial,
  buy,
  teacher,
  onStatus,
  buyLabel,
}: {
  plan: Plan;
  trial: boolean;
  buy: boolean;
  teacher: Teacher;
  onStatus: (s: BillingStatus) => void;
  buyLabel: string;
}) {
  const [busy, setBusy] = useState<"trial" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = plan === "school" ? "the School Licence" : "Teacher Paid";

  const run = async (what: "trial" | "buy") => {
    setBusy(what);
    setError(null);
    try {
      const token = await teacher.token();
      if (what === "trial") {
        onStatus(await startTrial(token, plan));
        void teacher.refresh();
      } else {
        const { url } = await startCheckout(token, plan);
        sessionStorage.setItem(PENDING, String(Date.now()));
        window.location.assign(url);
        return;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
      // UMS knows better (a trial used, a school licence that now covers them): show what it says.
      if (e instanceof ApiError && e.status === 409) {
        try {
          onStatus(await billingStatus(await teacher.token()));
        } catch {
          /* keep the message */
        }
      }
    }
    setBusy(null);
  };

  return (
    <>
      <span className="plan-actions">
        {trial && (
          <button type="button" className="btn" disabled={busy !== null} onClick={() => void run("trial")}>
            {busy === "trial" ? "Starting…" : "Start the free trial"}
            <span className="visually-hidden"> of {name}</span>
          </button>
        )}
        {buy && (
          <button type="button" className={trial ? "btn ghost" : "btn"} disabled={busy !== null} onClick={() => void run("buy")}>
            {busy === "buy" ? "Opening the checkout…" : buyLabel}
            <span className="visually-hidden"> {name}</span>
          </button>
        )}
      </span>
      {error && (
        <span className="notice small" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

/**
 * What a teacher can do about one plan. Signed out (or on the static page): a link to sign up or
 * sign in. Without UMS billing: a link to Your account.
 */
export function PlanActions({
  plan,
  teacher,
  status,
  onStatus,
  umsBilling,
  primary = false,
}: {
  plan: Plan;
  teacher?: Teacher | null;
  status: BillingStatus | null;
  onStatus: (s: BillingStatus) => void;
  umsBilling: boolean;
  primary?: boolean;
}) {
  const label = plan === "school" ? "School Licence" : "Teacher";
  const cls = primary ? "btn" : "btn ghost";
  if (!teacher?.me) {
    return (
      // Self sign-up is for teachers only (Leroy, 4 Dec 2026): no school sign-up, so under UMS the
      // School Licence asks a teacher to sign in, then start its trial or buy it for their school.
      <Link
        to={
          umsBilling
            ? plan === "school"
              ? `/signin?next=${encodeURIComponent("/pricing/school-licence")}`
              : `/signup?next=${encodeURIComponent("/pricing/teacher-paid")}`
            : "/signup?next=%2Fteacher%2Faccount"
        }
        className={cls}
      >
        {plan === "school" ? (umsBilling ? "Sign in to try the School Licence" : "Try the School Licence free") : "Try Teacher Paid free"}
      </Link>
    );
  }
  if (!umsBilling || !status) {
    if (umsBilling) return <p className="hint small plan-status">Checking your plan…</p>;
    return (
      <Link to="/teacher/account" className={cls}>
        Your account<span className="visually-hidden"> and {label}</span>
      </Link>
    );
  }
  if (!status.enabled) return <p className="hint small plan-status">Plans are bought with a school account.</p>;
  const l = status.licence;

  if (plan === "teacher") {
    const t = status.teacher;
    if (t.coveredBySchool || l.plan === "school") return <p className="plan-status covered">Covered by your school</p>;
    if (t.planCode === UMS_PLAN.teacher && !t.trial) return <p className="plan-status covered">You're on Teacher Paid</p>;
    return (
      <div className="plan-status">
        {t.trial && <p className="trial-note">Your free trial is on.</p>}
        <Buttons plan="teacher" trial={!t.trial && !t.trialUsed} buy buyLabel={t.trial ? "Buy now" : "Buy"} teacher={teacher} onStatus={onStatus} />
      </div>
    );
  }

  const s = status.school;
  if (!s) return <p className="hint small plan-status">Couldn't check your school's plan just now.</p>;
  const days = s.trialDaysLeft === null ? "" : ` ${s.trialDaysLeft} day${s.trialDaysLeft === 1 ? "" : "s"} left.`;
  if (s.planCode === UMS_PLAN.school && !s.trial) return <p className="plan-status covered">Your school has the School Licence</p>;
  if (!s.canManage) {
    return (
      <p className="plan-status">
        {s.planCode === UMS_PLAN.school && s.trial ? `Your school is trying it.${days} ` : ""}
        <b>Ask your school admin</b> to {s.planCode === UMS_PLAN.school ? "buy it" : "start a free trial or buy it"}.
      </p>
    );
  }
  const trying = s.planCode === UMS_PLAN.school && s.trial;
  return (
    <div className="plan-status">
      {trying && <p className="trial-note">Your school's free trial is on.{days}</p>}
      <Buttons plan="school" trial={!trying && !s.trialUsed} buy buyLabel={trying ? "Buy now" : "Buy for your school"} teacher={teacher} onStatus={onStatus} />
    </div>
  );
}

/** PlanActions with its own copy of the plan, for a page that shows one plan. */
export function PlanButtons({ plan, teacher, umsBilling }: { plan: Plan; teacher?: Teacher | null; umsBilling: boolean }) {
  const { status, setStatus, checking } = useBilling(teacher, umsBilling);
  return (
    <>
      {checking && (
        <span className="sent" role="status">
          Checking for your payment: your plan updates within a minute.
        </span>
      )}
      <PlanActions plan={plan} teacher={teacher} status={status} onStatus={setStatus} umsBilling={umsBilling} primary />
    </>
  );
}
