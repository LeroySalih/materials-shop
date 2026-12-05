// The front page: what the game is, and the way in for pupils (play now, no account), teachers
// (sign in with the school account) and schools (join). Hosting a quick class game is offered to
// signed-in teachers only (Leroy, 5 Dec 2026), from their teacher page.
import type { Auth } from "../auth/useAuth";
import { CONTENT } from "../content";
import { useState } from "react";
import { Link } from "./router";
import { Scene } from "./Scene";

/** A signed-in pupil types the code from the board: the Play page joins them to that game. */
function JoinGameBox({ onJoin }: { onJoin: (code: string) => void }) {
  const [code, setCode] = useState("");
  const clean = code.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return (
    <form
      className="joinrow center"
      aria-label="Join a class game"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean.length >= 6) onJoin(clean);
      }}
    >
      <label className="field">
        Game code from the board
        <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={9} onChange={(e) => setCode(e.target.value)} />
      </label>
      <button type="submit" className="btn" disabled={clean.length < 6}>
        Join the game
      </button>
    </form>
  );
}

export function Landing({ auth, teacherName, onJoinGame }: { auth: Auth; teacherName: string | null; onJoinGame?: (code: string) => void }) {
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
          {teacherName && (
            <>
              <Link to="/teacher" className="btn ghost">
                Your teacher page
              </Link>
              <Link to="/host" className="btn ghost">
                Host a quick class game
              </Link>
            </>
          )}
        </div>
        {!teacherName && auth.user && onJoinGame && auth.config.leaderboard && <JoinGameBox onJoin={onJoinGame} />}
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
          <p className="hint">No account needed to play. Without one, nothing about you is kept.</p>
        </li>
        <li>
          <h2>For teachers</h2>
          <p>With your school's account, run live games in the lesson, follow every pupil's games and set homework.</p>
          <p className="hint">Accounts come from your school, under the school's agreement.</p>
        </li>
      </ul>
      <p className="hint price">
        Pupils always play free. Schools: £100 a year for the School Licence, with classes, pupil history, homework and results by material type.{" "}
        <Link to="/pricing">See pricing</Link>
      </p>
    </main>
  );
}
