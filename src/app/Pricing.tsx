// The pricing page (/pricing). Pupils play free; quick class games need no account. Accounts come
// from schools only (docs/DATA-RULES.md): a teacher in a school that has joined is on the free plan
// (one class, live games, no pupil history) until the school buys the School Licence (20 classes,
// pupil history, homework, shared results, results by material type). The plan, its 7-day trial
// (verified schools only) and paying are UMS's (server/billing.mjs): the buttons come from PlanActions.
import { PlanActions, useBilling } from "../teacher/PlanActions";
import type { Teacher } from "../teacher/useTeacher";
import { LEGAL } from "./legal";
import { PLAN_PAGES } from "./PlanPages";
import { Link } from "./router";

/** What the pricing page says about tax, paying, trials and refunds. */
export const PRICE_TERMS = `Prices exclude tax, which is added at checkout. Payments are handled by Paddle, the merchant of record for our school account service. 7-day free trial for schools we have checked, no card needed. ${LEGAL.refundDays}-day full refund.`;

type Card = "pupils" | "free" | "school";

/** The pill on the card of the plan the visitor's school is on now: a trial says so. */
function CurrentPill({ card, current }: { card: Card; current: { card: Card; trial: boolean } | null }) {
  if (current?.card !== card) return null;
  return <p className="current-plan">{current.trial ? "Your school's plan: free trial" : "Your school's plan"}</p>;
}

export function Pricing({ quoteEmail, signedIn, teacher = null }: { quoteEmail: string; signedIn: boolean; teacher?: Teacher | null }) {
  const { status, setStatus, checking } = useBilling(signedIn ? teacher : null);
  // UMS's answer when there is one (it is fresher after a trial or checkout), else the teacher's own.
  const licence = status?.enabled ? status.licence : signedIn ? teacher?.me?.licence : null;
  const current: { card: Card; trial: boolean } | null = licence ? { card: licence.active ? licence.plan : "free", trial: licence.active && licence.trial } : null;
  const cls = (card: Card, base = "") => [base, current?.card === card ? "current" : ""].filter(Boolean).join(" ") || undefined;
  const invoice = quoteEmail ? `mailto:${quoteEmail}?subject=${encodeURIComponent("Materials Shop school licence by invoice")}` : "";
  return (
    <main className="wrap pricing">
      <section className="panel" aria-labelledby="pricing-h">
        <h1 id="pricing-h">Pricing</h1>
        <p className="lead">Pupils always play free, and anyone can host a quick class game with no account.</p>
        <p>
          Accounts are for schools: once your school has joined and we have checked it, its teachers and pupils sign in with their school account, and
          everything about them is kept under the school's agreement with us. There are no accounts for individual teachers.
        </p>
        <p className="hint">{PRICE_TERMS}</p>
        {checking && (
          <p className="sent" role="status">
            Checking for your payment: your plan updates within a minute.
          </p>
        )}
      </section>
      <ul className="plans">
        <li className={cls("pupils")}>
          <h2>
            <Link to={PLAN_PAGES.pupils}>Pupils and quick games</Link>
          </h2>
          <CurrentPill card="pupils" current={current} />
          <p className="price">Free</p>
          <ul>
            <li>Every game mode, topic and difficulty</li>
            <li>Study the materials</li>
            <li>No account: nothing about the player is kept</li>
            <li>
              <b>Quick class games</b>: anyone hosts one with no account; players get made-up names, and it is deleted when it ends
            </li>
          </ul>
          <Link to={PLAN_PAGES.pupils} className="plan-more">
            Full details<span className="visually-hidden"> of Pupils and quick games</span>
          </Link>
          <Link to="/play" className="btn ghost">
            Play now
          </Link>
          <Link to="/host" className="btn ghost">
            Host a quick class game
          </Link>
        </li>
        <li className={cls("free")}>
          <h2>
            <Link to={PLAN_PAGES.free}>School: free plan</Link>
          </h2>
          <CurrentPill card="free" current={current} />
          <p className="price">Free</p>
          <ul>
            <li>For each teacher in a school that has joined</li>
            <li>
              <b>1 class</b> of up to <b>30 pupils</b>, who sign in with their school account
            </li>
            <li>Live class games with a game leaderboard</li>
            <li>No pupil history</li>
          </ul>
          <Link to={PLAN_PAGES.free} className="plan-more">
            Full details<span className="visually-hidden"> of School: free plan</span>
          </Link>
          <Link to={signedIn ? "/teacher" : "/signup"} className="btn ghost">
            {signedIn ? "Your teacher page" : "Ask your school to join"}
          </Link>
        </li>
        <li className={cls("school", "featured")}>
          <h2>
            <Link to={PLAN_PAGES.school}>School Licence</Link>
          </h2>
          <CurrentPill card="school" current={current} />
          <p className="price">
            £100 <small>a year + tax</small>
          </p>
          <p className="trial">7-day free trial, no card needed</p>
          <ul>
            <li>
              <b>20 classes</b> across the school, up to <b>30 pupils</b> each
            </li>
            <li>
              <b>Pupil history</b> and <b>homework</b>, with spreadsheet downloads
            </li>
            <li>
              <b>Shared pupil results</b>: every teacher sees every class's results
            </li>
            <li>
              <b>Results by material type</b>, for each class and the whole school
            </li>
            <li>Covers every teacher in the school's account</li>
          </ul>
          <Link to={PLAN_PAGES.school} className="plan-more">
            Full details<span className="visually-hidden"> of School Licence</span>
          </Link>
          <PlanActions teacher={signedIn ? teacher : null} status={status} onStatus={setStatus} primary />
          {invoice && (
            <p className="hint small">
              Paying by invoice? <a href={invoice}>Email us</a>.
            </p>
          )}
        </li>
      </ul>
      <section className="panel" aria-labelledby="pricing-faq">
        <h2 id="pricing-faq">If the licence ends</h2>
        <p>
          The school goes back to the free plan. Each teacher's first class carries on as normal, with live games; the others are paused (no new pupils, games
          not recorded) and pupil history is hidden until the school renews. If the school's agreement with us ends, its data is deleted.
        </p>
        <h2>Free trial</h2>
        <p>
          A school we have checked can try the School Licence free for 7 days. The school's admin starts it, here or in Your account, signed in with their school
          account. No card is needed and there's nothing to cancel. The trial can be used once.
        </p>
        <p className="hint">{PRICE_TERMS}</p>
        <nav className="legal-links" aria-label="Policies and contact">
          <Link to="/terms">Terms of service</Link>
          <Link to="/privacy">Privacy notice</Link>
          <Link to="/refunds">Refund policy</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </section>
    </main>
  );
}
