// A page for each plan on the pricing page (/pricing/pupils, /pricing/free, /pricing/school-licence):
// what the plan includes, in full. Accounts come from schools only (docs/DATA-RULES.md).
import type { ReactNode } from "react";
import { PlanButtons } from "../teacher/PlanActions";
import type { Teacher } from "../teacher/useTeacher";
import { LEGAL } from "./legal";
import { Link } from "./router";

export const PLAN_PAGES = {
  pupils: "/pricing/pupils",
  free: "/pricing/free",
  school: "/pricing/school-licence",
} as const;

/** The free trial UMS gives a verified school (docs/SUBSCRIPTIONS.md). */
const TRIAL_DAYS = 7;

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
          <Link to={PLAN_PAGES.pupils}>Pupils and quick games</Link>
          <Link to={PLAN_PAGES.free}>School: free plan</Link>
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
      title="Pupils and quick games"
      price="Free, always"
      intro="Pupils play the whole game for free, with or without an account, and anyone can host a quick class game with no account. Without an account, nothing about the player is kept."
      action={
        <>
          <Link to="/play" className="btn">
            Play now
          </Link>
          <Link to="/host" className="btn ghost">
            Host a quick class game
          </Link>
        </>
      }
    >
      <h2>Playing</h2>
      <ul>
        <li>
          <b>Every game mode</b>: a day in the shop (8 customers, 5 stars), or against the clock.
        </li>
        <li>
          <b>Every topic and difficulty</b>: timbers, metals, polymers, textiles, and papers and boards, at starter, standard or expert level, with past-paper customers
          too.
        </li>
        <li>
          <b>Study the materials</b>: every material and property, to revise before or after a game.
        </li>
        <li>
          <b>Revision that adapts</b>: the customers a player got wrong come back more often while they play.
        </li>
        <li>Works on phones, tablets and computers.</li>
      </ul>
      <h2>Without an account</h2>
      <ul>
        <li>Nothing about the player is kept on our server. Only the game settings are kept in the browser.</li>
        <li>Scores last until the page is closed. To keep them, save them to a file and open it next time.</li>
      </ul>
      <h2>Quick class games</h2>
      <ul>
        <li>Anyone hosts one, with no account: pick the game, and put the code on the board.</li>
        <li>Players type the code and get a made-up name, like "red-wood-fox". Nobody types their own name.</li>
        <li>The host can remove a player, start a live game for everyone, and end the game.</li>
        <li>When the game ends, or 3 hours after it starts, the board, the players and their games are deleted.</li>
      </ul>
      <h2>In a school's class</h2>
      <p>
        A pupil whose school has joined signs in with their school account and joins their class with their teacher's code. Their games are then kept for their
        teacher, under the school's agreement. See the <Link to="/privacy">privacy notice</Link>.
      </p>
    </PlanPage>
  );
}

export function FreePlan({ signedIn }: { signedIn: boolean }) {
  return (
    <PlanPage
      id="plan-free"
      title="School: free plan"
      price="Free"
      intro="For each teacher in a school that has joined and that we have checked, before the school buys the School Licence: run live games with one class, for as long as you like."
      action={
        <Link to={signedIn ? "/teacher" : "/signup"} className="btn">
          {signedIn ? "Your teacher page" : "Ask your school to join"}
        </Link>
      }
    >
      <h2>What you get</h2>
      <ul>
        <li>
          <b>1 class</b> of up to <b>30 pupils</b>, made in your school's account, with its join code, link and pupil cards.
        </li>
        <li>
          <b>Live games in the lesson</b>: open a lobby, the class's pupils join from their start screen with one tap, and you start the game for everyone at once.
        </li>
        <li>
          <b>A game leaderboard</b> to show on the board, live as pupils play.
        </li>
        <li>
          <b>Set the game</b> for the class (mode, minutes, topics, difficulty), or let pupils choose.
        </li>
        <li>No card, and no time limit.</li>
      </ul>
      <h2>What isn't included</h2>
      <ul>
        <li>
          <b>Pupil history</b>: each pupil's games, takings and best day, and the spreadsheet download. Your pupils' games are still recorded, so they're there when
          your school buys the licence.
        </li>
        <li>More than one class, homework, shared school results and results by material type.</li>
      </ul>
      <h2>How teachers get an account</h2>
      <p>
        There are no accounts for individual teachers. Your school joins, we check it, and your school's admin invites you. Until then you can{" "}
        <Link to="/host">host a quick class game</Link> with no account.
      </p>
    </PlanPage>
  );
}

export function SchoolLicencePlan({ signedIn, quoteEmail, teacher = null }: { signedIn: boolean; quoteEmail: string; teacher?: Teacher | null }) {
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
      intro="For a school or department: every teacher on one licence, following every pupil's progress, sharing their results, with an analysis of how pupils do on each type of material."
      trial
      action={<PlanButtons teacher={signedIn ? teacher : null} />}
    >
      <h2>What you get</h2>
      <ul>
        <li>
          <b>20 classes across the school</b>, of up to <b>30 pupils</b> each, shared between the school's teachers however you like.
        </li>
        <li>
          <b>Every teacher at the school</b>: everyone who teaches in the school's account is covered.
        </li>
        <li>
          <b>Pupil history</b>: for every pupil, the games they've played, their takings, best day and share of full sales, with a spreadsheet download (CSV).
        </li>
        <li>
          <b>Homework</b>: set a class a game as homework, with a due date and how many games to play to the end, and see who has done it.
        </li>
        <li>
          <b>Shared pupil results</b>: every teacher on the licence sees every class in the school. Only a class's own teacher can change it.
        </li>
        <li>
          <b>Results by material type</b>: for timbers, metals, polymers, textiles, and papers and boards, the share of answers given full marks, part marks or lost.
        </li>
        <li>Live games, the game leaderboard and quick class games, as on the free plan.</li>
      </ul>
      <h2>Free trial</h2>
      <ul>
        <li>
          A school we have checked can try the School Licence free for {TRIAL_DAYS} days. The school's admin starts it here or in Your account, signed in with their
          school account. No card is needed.
        </li>
        <li>Nothing to cancel: when the trial ends the school goes back to the free plan, unless it buys the licence. Nothing is deleted.</li>
        <li>The trial can be used once.</li>
      </ul>
      <h2>Paying</h2>
      <ul>
        <li>£100 a year plus tax, bought by the school's admin for the whole school. Payments are handled by Paddle, the merchant of record for our school account service.</li>
        <li>Renews each year; cancel at any time. A full refund within {LEGAL.refundDays} days of paying (<Link to="/refunds">refund policy</Link>).</li>
        <li>
          Paying by invoice instead?{" "}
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
        The school goes back to the free plan. Classes and results are kept, and show again when the school renews. If the school's agreement with us ends, its data
        is deleted.
      </p>
    </PlanPage>
  );
}
