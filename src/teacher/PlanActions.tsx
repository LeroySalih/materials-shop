// The trial and buy buttons for the School Licence (the only plan to buy), on the pricing page, the
// plan page and Your account. Plans, trials and paying are UMS's (server/billing.mjs): what shows
// depends on what UMS says about the signed-in teacher's school, so the static pages
// (src/prerender.tsx) render the signed-out links and the buttons appear once the app has loaded.
import { useCallback, useEffect, useState } from "react";
import { Link } from "../app/router";
import { ApiError, billingStatus, startCheckout, startTrial, type BillingStatus } from "./api";
import type { Teacher } from "./useTeacher";

export const UMS_PLAN = { school: "materials-shop-school" } as const;
const PENDING = "ms-checkout-started";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The teacher's plan as UMS has it, loaded once for the page. After coming back from a checkout
 * (within 15 minutes) it is read again for a couple of minutes, as UMS hears from Paddle.
 */
export function useBilling(teacher: Teacher | null | undefined) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const signedIn = Boolean(teacher?.me);
  const token = teacher?.token;
  const refreshMe = teacher?.refresh;

  const load = useCallback(async () => {
    if (!signedIn || !token) return null;
    try {
      const s = await billingStatus(await token());
      setStatus(s);
      return s;
    } catch {
      setStatus(null);
      return null;
    }
  }, [signedIn, token]);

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
  trial,
  buy,
  teacher,
  onStatus,
  buyLabel,
}: {
  trial: boolean;
  buy: boolean;
  teacher: Teacher;
  onStatus: (s: BillingStatus) => void;
  buyLabel: string;
}) {
  const [busy, setBusy] = useState<"trial" | "buy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = "the School Licence";

  const run = async (what: "trial" | "buy") => {
    setBusy(what);
    setError(null);
    try {
      const token = await teacher.token();
      if (what === "trial") {
        onStatus(await startTrial(token));
        void teacher.refresh();
      } else {
        const { url } = await startCheckout(token);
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
 * What a teacher can do about the School Licence. Signed out (or on the static page): a link to
 * sign in. A school that isn't verified yet, or a teacher who isn't its admin, is told who to ask.
 */
export function PlanActions({
  teacher,
  status,
  onStatus,
  primary = false,
}: {
  teacher?: Teacher | null;
  status: BillingStatus | null;
  onStatus: (s: BillingStatus) => void;
  primary?: boolean;
}) {
  const cls = primary ? "btn" : "btn ghost";
  if (!teacher?.me) {
    return (
      <Link to={`/signin?next=${encodeURIComponent("/pricing/school-licence")}`} className={cls}>
        Sign in to try the School Licence
      </Link>
    );
  }
  if (!status) return <p className="hint small plan-status">Checking your plan…</p>;
  if (!status.enabled) return <p className="hint small plan-status">Plans are bought by a school.</p>;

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
      <Buttons trial={!trying && !s.trialUsed} buy buyLabel={trying ? "Buy now" : "Buy for your school"} teacher={teacher} onStatus={onStatus} />
    </div>
  );
}

/** PlanActions with its own copy of the plan, for a page that shows one plan. */
export function PlanButtons({ teacher }: { teacher?: Teacher | null }) {
  const { status, setStatus, checking } = useBilling(teacher);
  return (
    <>
      {checking && (
        <span className="sent" role="status">
          Checking for your payment: your plan updates within a minute.
        </span>
      )}
      <PlanActions teacher={teacher} status={status} onStatus={setStatus} primary />
    </>
  );
}
