// The front page: what the game is, and the way in for pupils (play now, no account), teachers
// (sign in with the school account, or host a quick game with no account) and schools (join).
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
          {auth.error} <Link to="/signin">Try signing in again</Link>
        </p>
      )}
      <section className="panel hero" aria-labelledby="landing-h">
        <h1 id="landing-h">The Materials Shop</h1>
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
            <Link to="/host" className="btn ghost">
              Host a quick class game
            </Link>
          )}
        </div>
        {!teacherName && !auth.user && (
          <p className="hint">
            Teachers and pupils with a school account: <Link to="/signin">Sign in</Link>. No school account yet?{" "}
            <Link to="/signup">Ask your school to join</Link>.
          </p>
        )}
      </section>

      <ul className="features">
        <li>
          <h2>For pupils</h2>
          <p>
            Serve a day of customers, or race the clock. {materials} materials from timbers, metals, polymers, textiles, papers and boards.
          </p>
          <p className="hint">No account needed to play or join a quick class game. Nothing about you is kept.</p>
        </li>
        <li>
          <h2>For teachers</h2>
          <p>Host a quick class game with no account, or, with your school's account, follow every pupil's games and set homework.</p>
          <p className="hint">Accounts come from your school, under the school's agreement.</p>
        </li>
        <li>
          <h2>Built on the specification</h2>
          <p>Based on the Edexcel GCSE Design and Technology specification, with customers taken from Paper 1D past papers.</p>
          <p className="hint">Every wrong answer explains why, and the materials wiki shows each material's properties.</p>
        </li>
      </ul>
      <p className="hint price">
        Pupils always play free. Schools: free for 1 class with live games, or £100 a year for a school licence with pupil history, homework and results by
        material type.{" "}
        <Link to="/pricing">See pricing</Link>
      </p>
    </main>
  );
}
