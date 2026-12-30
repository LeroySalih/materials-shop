// The front page: what the game is, a card for each way in that UMS has open (guest, school account;
// Leroy, 30 Dec 2026), and a quick game anyone can create or join with a code, with
// no account (Leroy, 5 Dec 2026). Signed-in pupils get the code box but not "Create a game".
import type { Auth } from "../auth/useAuth";
import { CONTENT } from "../content";
import { useState } from "react";
import { place } from "./place";
import { Link } from "./router";
import { formatCode } from "../results/leaderboard";
import { Scene } from "./Scene";

/** Anyone not a teacher types the code from the board: the Play page joins them to that game. */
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

export function Landing({
  auth,
  teacherName,
  onJoinGame,
  liveCode = null,
}: {
  auth: Auth;
  teacherName: string | null;
  onJoinGame?: (code: string) => void;
  /** The live game this tab is in, if any: a way back to it. */
  liveCode?: string | null;
}) {
  const materials = CONTENT.materials.length;
  const guests = auth.modes.guest;
  const guestCard = guests && !auth.user;
  const schoolCard = auth.modes.school || !!auth.user;
  return (
    <main className="wrap landing">
      {auth.error && (
        <p className="notice" role="alert">
          {auth.error} {auth.modes.school && <Link to="/signin">Try signing in again</Link>}
        </p>
      )}
      <section className="panel hero" aria-labelledby="landing-h">
        <h1 id="landing-h">The Materials Shop</h1>
        <p>
          Serve a day of customers, or race the clock. Choose from {materials} materials: timbers, metals, polymers, textiles, papers and boards. Each customer
          tells you why your choice was right or wrong.
        </p>
        <div className="scene">
          <Scene customer={null} mood="neutral" entering={false} />
        </div>
        <div className="row center">
          {(guests || auth.user) && (
            <Link to="/play" className="btn">
              Play now
            </Link>
          )}
          {!guests && !auth.user && auth.modes.school && (
            <Link to="/signin" className="btn">
              Sign in to play
            </Link>
          )}
          {teacherName && (
            <Link to="/teacher" className="btn ghost">
              Your teacher page
            </Link>
          )}
          {guests && (teacherName || !auth.user) && auth.config.leaderboard && auth.modes.quick && (
            <Link to="/host" className="btn ghost">
              Create a game
            </Link>
          )}
        </div>
        {liveCode && (
          <p className="row center" role="status">
            You're in live game {formatCode(liveCode)}.{" "}
            <Link to="/play" className="btn">
              Rejoin game
            </Link>
          </p>
        )}
        {(auth.user || (guests && auth.modes.quick)) && !teacherName && onJoinGame && auth.config.leaderboard && <JoinGameBox onJoin={onJoinGame} />}
      </section>

      {/* One card for each sign-in flow UMS has switched on for this app (design rule 37): never one for a flow that is off. */}
      {(guestCard || schoolCard) && (
        <ul className="features" aria-label="Ways to play">
          {guestCard && (
            <li>
              <h2>Play as a guest</h2>
              <p>You don't need an account, and nothing you do in the game is kept.</p>
              {place().visitLog && <p className="hint">{place().visitLog}</p>}
            </li>
          )}
          {schoolCard && (
            <li>
              <h2>Use your school account</h2>
              <p>Pupils play in their class and see their homework. Teachers run live games, set homework and follow every pupil's games.</p>
              <p className="hint">Accounts come from your school, under the school's agreement.</p>
              {!auth.user && (
                <Link to="/signin" className="btn ghost">
                  Sign in
                </Link>
              )}
            </li>
          )}
        </ul>
      )}
    </main>
  );
}
