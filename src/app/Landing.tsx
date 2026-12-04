// The front page: what the game is, and the way in for pupils (play now, no account) and teachers
// (sign in, or sign up free), and the plans.
import type { Auth } from "../auth/useAuth";
import { CONTENT } from "../content";
import { Link } from "./router";
import { Scene } from "./Scene";

export function Landing({ auth, teacherName }: { auth: Auth; teacherName: string | null }) {
  const materials = CONTENT.materials.length;
  return (
    <main className="wrap landing">
      {auth.error && (
        <p className="notice" role="alert">
          {auth.providerName === "DINO" ? "DINO sign-in didn't work: " : ""}
          {auth.error} <Link to="/signin">Try signing in again</Link>
        </p>
      )}
      <section className="panel hero" aria-labelledby="landing-h">
        <h1 id="landing-h">The Materials Shop</h1>
        <p className="lead">
          You run the shop. Customers describe a job. Pick the right material, then say <i>why</i>.
        </p>
        <div className="scene">
          <Scene customer={null} mood="neutral" entering={false} />
        </div>
        <div className="row center">
          <Link to="/play" className="btn">
            Play now
          </Link>
          {teacherName ? (
            <Link to="/teacher" className="btn ghost">
              Your teacher page
            </Link>
          ) : (
            <Link to="/signup" className="btn ghost">
              Teachers: sign up free
            </Link>
          )}
        </div>
        {!teacherName && !auth.user && (
          <p className="hint">
            Already have an account? <Link to="/signin">Sign in</Link>
          </p>
        )}
      </section>

      <ul className="features">
        <li>
          <h2>For pupils</h2>
          <p>
            Serve a day of customers, or race the clock. {materials} materials from timbers, metals, polymers, textiles, papers and boards.
          </p>
          <p className="hint">No account needed: play as a guest, or join your class with its code.</p>
        </li>
        <li>
          <h2>For teachers</h2>
          <p>Make classes, follow every pupil's games, and run live class games with a leaderboard on the board.</p>
          <p className="hint">Free for one class of up to 30 pupils, no card needed.</p>
        </li>
        <li>
          <h2>Built on the specification</h2>
          <p>Based on the Edexcel GCSE Design and Technology specification, with customers taken from Paper 1D past papers.</p>
          <p className="hint">Every wrong answer explains why, and the materials wiki shows each material's properties.</p>
        </li>
      </ul>
      <p className="hint price">
        Pupils always play free. Teachers: free for 1 class with live games, £20 a year for 5 classes with pupil history and homework, and £100 a year for a school licence.{" "}
        <Link to="/pricing">See pricing</Link>
      </p>
    </main>
  );
}
