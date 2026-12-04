// A page for each plan on the pricing page (/pricing/pupils, /pricing/teacher-free,
// /pricing/teacher-paid, /pricing/school-licence): what the plan includes, in full. The limits
// match PLANS in server/accounts.mjs, as the pricing page does.
import type { ReactNode } from "react";
import { PlanButtons } from "../teacher/PlanActions";
import type { Teacher } from "../teacher/useTeacher";
import { LEGAL } from "./legal";
import { Link } from "./router";

export const PLAN_PAGES = {
  pupils: "/pricing/pupils",
  free: "/pricing/teacher-free",
  teacher: "/pricing/teacher-paid",
  school: "/pricing/school-licence",
} as const;

/** The free trial UMS gives (docs/SUBSCRIPTIONS.md). */
const TRIAL_DAYS = 7;

type Buyer = { signedIn: boolean; teacher?: Teacher | null; umsBilling?: boolean };

function TrialSection({ plan, who }: { plan: string; who: string }) {
  return (
    <>
      <h2>Free trial</h2>
      <ul>
        <li>
          Try {plan} free for {TRIAL_DAYS} days, signed in with your school account: {who} starts it here or in Your account. No card is needed.
        </li>
        <li>Nothing to cancel: when the trial ends you go back to Teacher Free, unless you buy the plan. Nothing is deleted.</li>
        <li>Each trial can be used once. Buy during the trial or after, and everything you set up carries on.</li>
      </ul>
    </>
  );
}

function PlanPage({
  id,
  title,
  price,
  intro,
  children,
  action,
  trial = false,
}: {
  id: string;
  title: string;
  price: ReactNode;
  intro: string;
  children: ReactNode;
  action: ReactNode;
  trial?: boolean;
}) {
  return (
    <main className="wrap legal planpage">
      <article className="panel" aria-labelledby={`${id}-h`}>
        <p className="hint">
          <Link to="/pricing">Pricing</Link> › {title}
        </p>
        <h1 id={`${id}-h`}>{title}</h1>
        <p className="price">{price}</p>
        {trial && <p className="trial">{TRIAL_DAYS}-day free trial, no card needed</p>}
        <p className="lead">{intro}</p>
        {children}
        <p className="row">{action}</p>
        <nav className="legal-links" aria-label="Plans">
          <Link to={PLAN_PAGES.pupils}>Pupils</Link>
          <Link to={PLAN_PAGES.free}>Teacher Free</Link>
          <Link to={PLAN_PAGES.teacher}>Teacher Paid</Link>
          <Link to={PLAN_PAGES.school}>School Licence</Link>
          <Link to="/pricing">Compare the plans</Link>
        </nav>
      </article>
    </main>
  );
}

export function PupilsPlan() {
  return (
    <PlanPage
      id="plan-pupils"
      title="Pupils"
      price="Free, always"
      intro="Pupils play the whole game for free, with or without an account. A school or teacher never pays for pupils to play."
      action={
        <Link to="/play" className="btn">
          Play now
        </Link>
      }
    >
      <h2>Playing</h2>
      <ul>
        <li>
          <b>Every game mode</b>: a day in the shop (8 customers, 3 stars), or against the clock.
        </li>
        <li>
          <b>Every topic and difficulty</b>: timbers, metals, polymers, textiles, and papers and boards, at starter, standard or expert level, with past-paper customers
          too.
        </li>
        <li>
          <b>Study the materials</b>: every material and property, to revise before or after a game.
        </li>
        <li>
          <b>Revision that adapts</b>: the customers a pupil got wrong come back more often in their next games.
        </li>
        <li>Works on phones, tablets and computers, and can be installed and played offline.</li>
      </ul>
      <h2>Accounts</h2>
      <ul>
        <li>
          <b>No account needed</b>: play as a guest. Progress and best scores are kept on the device.
        </li>
        <li>Pupils at a school that uses DINO or a school account can sign in with it, so their results can go to their teacher.</li>
      </ul>
      <h2>Classes and live games</h2>
      <ul>
        <li>
          <b>Join a class</b> once with the code the teacher gives, and every game played on that device is recorded for the teacher.
        </li>
        <li>
          <b>Live games</b>: when the teacher starts one in a lesson, it appears on the start screen. One tap to join; everyone gets the same customers, and the
          leaderboard is on the board.
        </li>
        <li>A pupil can leave a class at any time, and their teacher can remove them.</li>
      </ul>
      <h2>Privacy</h2>
      <p>
        In a class a pupil is known by a first name and initial, or the name they type. No email address is needed. See the <Link to="/privacy">privacy notice</Link>.
      </p>
    </PlanPage>
  );
}

export function TeacherFreePlan({ signedIn }: { signedIn: boolean }) {
  return (
    <PlanPage
      id="plan-free"
      title="Teacher Free"
      price="Free"
      intro="For a teacher trying the Materials Shop with one class: run live games in lessons with a leaderboard, for as long as you like."
      action={
        <Link to={signedIn ? "/teacher" : "/signup"} className="btn">
          {signedIn ? "Your teacher page" : "Sign up free"}
        </Link>
      }
    >
      <h2>What you get</h2>
      <ul>
        <li>
          <b>1 class</b> of up to <b>30 pupils</b>, with its own join code and link.
        </li>
        <li>
          <b>Live games in the lesson</b>: open a lobby, the class's pupils join from their start screen with one tap, and you start the game for everyone at once.
          Everyone gets the same customers.
        </li>
        <li>
          <b>A game leaderboard</b> to show on the board, live as pupils play, and kept afterwards to look back on.
        </li>
        <li>
          <b>Quick class games</b>: a game code for any group, with no class needed.
        </li>
        <li>
          <b>Set the game</b> for the class (mode, minutes, topics, difficulty), or let pupils choose.
        </li>
        <li>
          <b>See who's in your class</b>, rename or remove pupils, stop new pupils joining, or make a new code.
        </li>
        <li>No card, and no time limit.</li>
      </ul>
      <h2>What isn't included</h2>
      <ul>
        <li>
          <b>Pupil history</b>: each pupil's games, takings, best day and share of full sales, and the spreadsheet download. Your pupils' games are still recorded, so
          they're all there when you upgrade.
        </li>
        <li>More than one class, homework, shared school results and results by material type.</li>
      </ul>
      <p>
        Want more? <Link to={PLAN_PAGES.teacher}>Teacher Paid</Link> adds pupil history, homework and 5 classes for £20 a year.
      </p>
    </PlanPage>
  );
}

export function TeacherPaidPlan({ signedIn, teacher = null, umsBilling = false }: Buyer) {
  return (
    <PlanPage
      id="plan-teacher"
      title="Teacher Paid"
      price={
        <>
          £20 <small>a year + tax</small>
        </>
      }
      intro="For a teacher using the Materials Shop with several classes through the year, who wants to follow every pupil's progress."
      trial
      action={<PlanButtons plan="teacher" teacher={signedIn ? teacher : null} umsBilling={umsBilling} />}
    >
      <h2>What you get</h2>
      <ul>
        <li>
          <b>
            Everything in <Link to={PLAN_PAGES.free}>Teacher Free</Link>
          </b>
          : live games, the game leaderboard, quick class games.
        </li>
        <li>
          <b>Up to 5 classes</b> of up to <b>30 pupils</b> each.
        </li>
        <li>
          <b>Pupil history</b>: for every pupil, the games they've played, their takings, best day and share of full sales, and when they last played. Open a pupil to see
          each game: when, the settings, and whether it was on their own, in a class game or a live game. Sort the class by any column.
        </li>
        <li>
          <b>Every game in one list</b>, with a <b>spreadsheet download (CSV)</b> for your markbook.
        </li>
        <li>
          <b>Homework</b>: set a class a game as homework, with a due date and how many games to play to the end. Pupils see it on their start screen. For each homework,
          see who has done it, who did it late, who has started, who hasn't, and who is late, with their scores and a spreadsheet download.
        </li>
      </ul>
      <TrialSection plan="Teacher Paid" who="you" />
      <h2>Paying</h2>
      <ul>
        <li>£20 a year. Prices exclude tax, which is added at checkout. Payments are handled by Paddle, our merchant of record, who send your receipt.</li>
        <li>Renews each year; cancel at any time with the link in Paddle's receipt email, and keep the plan to the end of the year you paid for.</li>
        <li>
          A full refund within {LEGAL.refundDays} days of paying (<Link to="/refunds">refund policy</Link>).
        </li>
        <li>Discount codes go in Paddle's checkout.</li>
      </ul>
      <h2>If the plan ends</h2>
      <p>
        You go back to Teacher Free. Nothing is deleted. Your oldest class carries on; the others are paused (no new pupils, games not recorded) and pupil history is
        hidden until you upgrade again.
      </p>
      <p>
        A whole department? A <Link to={PLAN_PAGES.school}>School Licence</Link> covers 20 classes for £100 a year.
      </p>
    </PlanPage>
  );
}

export function SchoolLicencePlan({ signedIn, quoteEmail, teacher = null, umsBilling = false }: Buyer & { quoteEmail: string }) {
  const invoice = quoteEmail ? `mailto:${quoteEmail}?subject=${encodeURIComponent("Materials Shop school licence by invoice")}` : "";
  return (
    <PlanPage
      id="plan-school"
      title="School Licence"
      price={
        <>
          £100 <small>a year + tax</small>
        </>
      }
      intro="For a school or department: every teacher on one licence, sharing their pupils' results, with an analysis of how pupils do on each type of material."
      trial
      action={<PlanButtons plan="school" teacher={signedIn ? teacher : null} umsBilling={umsBilling} />}
    >
      <h2>What you get</h2>
      <ul>
        <li>
          <b>
            Everything in <Link to={PLAN_PAGES.teacher}>Teacher Paid</Link>
          </b>
          , for every teacher on the licence: live games, pupil history, homework and the spreadsheet download.
        </li>
        <li>
          <b>20 classes across the school</b>, of up to <b>30 pupils</b> each, shared between the school's teachers however you like.
        </li>
        <li>
          <b>Every teacher at the school</b>: everyone who teaches in the school's account is covered, with nothing to share or enter.
        </li>
        <li>
          <b>Shared pupil results</b>: every teacher on the licence sees every class in the school, with each class's pupils, games and share of full sales, and can open
          any class to see its pupils' results. Only a class's own teacher can change it.
        </li>
        <li>
          <b>Results by material type</b>: for timbers, metals, polymers, textiles, and papers and boards, the share of answers given full marks, part marks or lost; the
          customers' jobs pupils lose most often; and the wrong materials they pick most. For each class, each pupil, and the whole school, to show where to teach next.
        </li>
      </ul>
      <TrialSection plan="the School Licence" who="your school's admin" />
      <p>The trial covers every teacher in the school while it runs. A teacher who isn't the school's admin asks them to start it.</p>
      <h2>Paying</h2>
      <ul>
        <li>£100 a year plus tax, through Paddle, our merchant of record, bought by the school's admin for the whole school.</li>
        <li>Renews each year; cancel at any time. A full refund within {LEGAL.refundDays} days of paying.</li>
        <li>
          Paying by invoice instead, after the trial or without one?{" "}
          {invoice ? (
            <>
              <a href={invoice}>Email us</a> and we'll set up the licence once the school has paid.
            </>
          ) : (
            "Ask us, and we'll set up the licence once the school has paid."
          )}
        </li>
      </ul>
      <h2>If the licence ends</h2>
      <p>
        Each teacher goes back to Teacher Free, or to Teacher Paid if they have their own. Nothing is deleted: classes and results are kept, and show again when the
        school renews.
      </p>
    </PlanPage>
  );
}
