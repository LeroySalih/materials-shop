// The pricing page (/pricing): pupils free; teachers free for one class (live games, no pupil
// history); the teacher plan (5 classes, pupil history); the school licence (20 classes across a
// school, shared results, results by material type). The limits match PLANS in server/accounts.mjs.
import { LEGAL } from "./legal";
import { PLAN_PAGES } from "./PlanPages";
import { Link } from "./router";

export function Pricing({ quoteEmail, signedIn }: { quoteEmail: string; signedIn: boolean }) {
  // Schools that pay by invoice write to this address; the admin makes their licence.
  const invoice = quoteEmail ? `mailto:${quoteEmail}?subject=${encodeURIComponent("Materials Shop school licence by invoice")}` : "";
  return (
    <main className="wrap pricing">
      <section className="panel" aria-labelledby="pricing-h">
        <h1 id="pricing-h">Pricing</h1>
        <p className="lead">Pupils always play free.</p>
      </section>
      <ul className="plans">
        <li>
          <h2>
            <Link to={PLAN_PAGES.pupils}>Pupils</Link>
          </h2>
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
        <li>
          <h2>
            <Link to={PLAN_PAGES.free}>Teacher Free</Link>
          </h2>
          <p className="price">£0</p>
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
        <li className="featured">
          <h2>
            <Link to={PLAN_PAGES.teacher}>Teacher Paid</Link>
          </h2>
          <p className="price">
            £20 <small>a year</small>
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
            <li>Paid by card through Paddle; renews each year, cancel any time</li>
          </ul>
          <Link to={PLAN_PAGES.teacher} className="plan-more">
            Full details<span className="visually-hidden"> of Teacher Paid</span>
          </Link>
          <Link to={signedIn ? "/teacher/account" : "/signup?next=%2Fteacher%2Faccount"} className="btn">
            {signedIn ? "Try it free or upgrade" : "Try Teacher Paid free"}
          </Link>
        </li>
        <li>
          <h2>
            <Link to={PLAN_PAGES.school}>School Licence</Link>
          </h2>
          <p className="price">
            £100 <small>a year</small>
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
            <li>One school code for all your teachers</li>
          </ul>
          <Link to={PLAN_PAGES.school} className="plan-more">
            Full details<span className="visually-hidden"> of School Licence</span>
          </Link>
          <Link to={signedIn ? "/teacher/account" : "/signup?next=%2Fteacher%2Faccount"} className="btn ghost">
            {signedIn ? "Try it free or buy" : "Try the School Licence free"}
          </Link>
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
          Try Teacher Paid or the School Licence free for 7 days, from Your account. No card is needed and there's nothing to cancel: when the trial ends you go back to
          the free plan, as above, unless you buy the plan. Each teacher can try each plan once.
        </p>
        <p className="hint">
          Prices include any tax due where you live. Payments are taken by our reseller Paddle. See the <Link to="/terms">terms of service</Link>,{" "}
          <Link to="/refunds">refund policy</Link> ({LEGAL.refundDays} days, full refund) and <Link to="/privacy">privacy notice</Link>.
        </p>
      </section>
    </main>
  );
}
