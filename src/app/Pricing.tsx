// The pricing page (/pricing): pupils free; teachers free for one class (live games, no pupil
// history); the teacher plan (5 classes, pupil history); the school licence (20 classes across a
// school, shared results, results by material type). The plans, their 7-day free trials and paying
// are UMS's (server/billing.mjs): the trial and buy buttons come from PlanActions.
import { PlanActions, useBilling } from "../teacher/PlanActions";
import type { Teacher } from "../teacher/useTeacher";
import { LEGAL } from "./legal";
import { PLAN_PAGES } from "./PlanPages";
import { Link } from "./router";

/** What the pricing page says about tax, paying, trials and refunds (Leroy, 04-12-2026). */
export const PRICE_TERMS = `Prices exclude tax, which is added at checkout. Payments are handled by Paddle, our merchant of record. 7-day free trial, no card needed. ${LEGAL.refundDays}-day full refund.`;

type Card = "pupils" | "free" | "teacher" | "school";

/** The pill on the card of the plan the visitor is on now: a trial says so. */
function CurrentPill({ card, current }: { card: Card; current: { card: Card; trial: boolean } | null }) {
  if (current?.card !== card) return null;
  return <p className="current-plan">{current.trial ? "Your plan: free trial" : "Your plan"}</p>;
}

export function Pricing({
  quoteEmail,
  signedIn,
  pupilSignedIn = false,
  teacher = null,
  umsBilling = false,
}: {
  quoteEmail: string;
  signedIn: boolean;
  /** Signed in, but not as a teacher: the Pupils card is theirs. */
  pupilSignedIn?: boolean;
  teacher?: Teacher | null;
  /** Plans are bought through UMS (AUTH_PROVIDER=ums). */
  umsBilling?: boolean;
}) {
  const { status, setStatus, checking } = useBilling(teacher, umsBilling);
  // UMS's answer when there is one (it is fresher after a trial or checkout), else the teacher's own.
  const licence = status?.enabled ? status.licence : signedIn ? teacher?.me?.licence : null;
  const current: { card: Card; trial: boolean } | null = licence
    ? { card: licence.active ? licence.plan : "free", trial: licence.active && licence.trial }
    : pupilSignedIn
      ? { card: "pupils", trial: false }
      : null;
  const cls = (card: Card, base = "") => [base, current?.card === card ? "current" : ""].filter(Boolean).join(" ") || undefined;
  // Schools that pay by invoice write to this address; the admin makes their licence.
  const invoice = quoteEmail ? `mailto:${quoteEmail}?subject=${encodeURIComponent("Materials Shop school licence by invoice")}` : "";
  return (
    <main className="wrap pricing">
      <section className="panel" aria-labelledby="pricing-h">
        <h1 id="pricing-h">Pricing</h1>
        <p className="lead">Pupils always play free.</p>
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
            <Link to={PLAN_PAGES.pupils}>Pupils</Link>
          </h2>
          <CurrentPill card="pupils" current={current} />
          <p className="price">Free</p>
          <ul>
            <li>Every game mode, topic and difficulty</li>
            <li>Study the materials</li>
            <li>No account needed: play as a guest</li>
            <li>Join a class with its code</li>
          </ul>
          <Link to={PLAN_PAGES.pupils} className="plan-more">
            Full details<span className="visually-hidden"> of Pupils</span>
          </Link>
          <Link to="/play" className="btn ghost">
            Play now
          </Link>
        </li>
        <li className={cls("free")}>
          <h2>
            <Link to={PLAN_PAGES.free}>Teacher Free</Link>
          </h2>
          <CurrentPill card="free" current={current} />
          <p className="price">Free</p>
          <ul>
            <li>
              <b>1 class</b> of up to <b>30 pupils</b>
            </li>
            <li>Live class games with a game leaderboard</li>
            <li>See who's in your class</li>
            <li>No pupil history</li>
            <li>No card, no time limit</li>
          </ul>
          <Link to={PLAN_PAGES.free} className="plan-more">
            Full details<span className="visually-hidden"> of Teacher Free</span>
          </Link>
          <Link to={signedIn ? "/teacher" : "/signup"} className="btn ghost">
            {signedIn ? "Your teacher page" : "Sign up free"}
          </Link>
        </li>
        <li className={cls("teacher", "featured")}>
          <h2>
            <Link to={PLAN_PAGES.teacher}>Teacher Paid</Link>
          </h2>
          <CurrentPill card="teacher" current={current} />
          <p className="price">
            £20 <small>a year + tax</small>
          </p>
          <p className="trial">7-day free trial, no card needed</p>
          <ul>
            <li>
              Up to <b>5 classes</b> of up to <b>30 pupils</b>
            </li>
            <li>Everything in the free plan</li>
            <li>
              <b>Pupil history</b>: every pupil's games, sales and best day, with a spreadsheet download
            </li>
            <li>
              <b>Homework</b> with due dates, and a list of who has done it, who is late and who hasn't started
            </li>
            <li>Paid yearly through Paddle; renews each year, cancel any time</li>
          </ul>
          <Link to={PLAN_PAGES.teacher} className="plan-more">
            Full details<span className="visually-hidden"> of Teacher Paid</span>
          </Link>
          <PlanActions plan="teacher" teacher={signedIn ? teacher : null} status={status} onStatus={setStatus} umsBilling={umsBilling} primary />
        </li>
        <li className={cls("school")}>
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
            <li>Everything in the teacher plan, for every teacher at your school</li>
            <li>
              <b>Shared pupil results</b>: every teacher sees every class's results
            </li>
            <li>
              <b>Results by material type</b>: timbers, metals, polymers and more, for each class and the whole school
            </li>
            <li>Covers every teacher in the school's account</li>
          </ul>
          <Link to={PLAN_PAGES.school} className="plan-more">
            Full details<span className="visually-hidden"> of School Licence</span>
          </Link>
          <PlanActions plan="school" teacher={signedIn ? teacher : null} status={status} onStatus={setStatus} umsBilling={umsBilling} />
          {invoice && (
            <p className="hint small">
              Paying by invoice? <a href={invoice}>Email us</a>.
            </p>
          )}
        </li>
      </ul>
      <section className="panel" aria-labelledby="pricing-faq">
        <h2 id="pricing-faq">If a plan ends</h2>
        <p>
          You go back to the free plan. Nothing is deleted: every class and every pupil's results are kept, and pupil history shows again when you upgrade. Your first
          class carries on as normal, with live games; the others are paused (no new pupils, games not recorded) until you upgrade again.
        </p>
        <h2>Free trials</h2>
        <p>
          Try Teacher Paid or the School Licence free for 7 days, here or in Your account, signed in with your school account. No card is needed and there's nothing to
          cancel: when the trial ends you go back to the free plan, as above, unless you buy the plan. A teacher tries Teacher Paid for themselves; a school's admin
          starts the School Licence trial for the whole school. Each trial can be used once.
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
