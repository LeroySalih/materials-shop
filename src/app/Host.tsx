// Host a quick class game (docs/LEADERBOARD.md, docs/DATA-RULES.md): no account. Anyone picks the
// settings and gets a code for the board; players join with the code and the game gives each a
// random name. The host token is kept in this tab only (sessionStorage), so the game is run from
// this tab. Ending the game deletes it, its players and their games; so does its end time.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Settings } from "../engine/game";
import { startQuickGame } from "../results/leaderboard";
import { SettingsPicker } from "../teacher/SettingsPicker";
import { Board } from "./ClassGames";
import { place } from "./place";

const KEY = "materials-shop.host";

interface Hosted {
  code: string;
  hostToken: string;
}

function loadHosted(): Hosted | null {
  try {
    const h = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Hosted | null;
    return h && typeof h.code === "string" && typeof h.hostToken === "string" ? h : null;
  } catch {
    return null;
  }
}

function saveHosted(h: Hosted | null) {
  try {
    if (h) sessionStorage.setItem(KEY, JSON.stringify(h));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* without storage the game is held in memory only */
  }
}

export function HostPage({ settings: initial, leaderboard }: { settings: Settings; leaderboard: boolean }) {
  const [hosted, setHosted] = useState<Hosted | null>(loadHosted);
  const [ended, setEnded] = useState(false);
  const keep = (h: Hosted | null) => {
    saveHosted(h);
    setHosted(h);
  };
  const token = useCallback(() => Promise.resolve(hosted?.hostToken ?? ""), [hosted]);
  const onEnded = useCallback(() => {
    saveHosted(null);
    setHosted(null);
    setEnded(true);
  }, []);

  if (!leaderboard) {
    return (
      <main className="wrap">
        <section className="panel">
          <h1>Quick class games</h1>
          <p>Class games aren't switched on for this site.</p>
        </section>
      </main>
    );
  }
  if (hosted) return <Board key={hosted.code} token={token} code={hosted.code} onEnded={onEnded} />;
  return <StartQuickGame initial={initial} ended={ended} onStarted={(h) => keep(h)} />;
}

function StartQuickGame({ initial, ended, onStarted }: { initial: Settings; ended: boolean; onStarted: (h: Hosted) => void }) {
  const id = useId();
  const [settings, setSettings] = useState<Settings>(initial);
  const [live, setLive] = useState(true);
  const [scores, setScores] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { session, hostToken } = await startQuickGame(settings, live, scores);
      onStarted({ code: session.code, hostToken });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the game.");
      setBusy(false);
    }
  };

  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`} ref={heading} tabIndex={-1}>
          Create a game
        </h1>
        {ended && (
          <p className="notice" role="status">
            The game has ended, and everything in it has been deleted.
          </p>
        )}
        <p>
          Guests welcome: no account needed. Put the code on the board; players type it on the Play page and the game gives each of them a made-up name, like
          "red-wood-fox", so nobody types their own. {place().visitLog} Nothing else about the players is kept: when you end the game, or 3 hours after it starts, the board,
          the players and their games are deleted.
        </p>
        <p className="hint">Run the game from this browser tab: closing it leaves the game running until it ends by itself, with no way back to its board.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <fieldset>
            <legend>The game everyone plays</legend>
            <SettingsPicker value={settings} onChange={setSettings} />
          </fieldset>
          <fieldset>
            <legend>How players start</legend>
            <label className="choice">
              <input type="radio" name={`${id}-live`} checked={live} onChange={() => setLive(true)} />
              <span>
                <b>Live game.</b> Players wait in a lobby and you start the game for everyone at once. Everyone gets the same customers and plays one
                game.
              </span>
            </label>
            <label className="choice">
              <input type="radio" name={`${id}-live`} checked={!live} onChange={() => setLive(false)} />
              <span>
                <b>Players start when they're ready.</b> They can play as many games as they like; the board shows who is playing.
              </span>
            </label>
          </fieldset>
          <label className="choice">
            <input type="checkbox" checked={scores} onChange={(e) => setScores(e.target.checked)} />
            <span>
              <b>Show scores and places on the board.</b> Everyone sees them next to the made-up names.
            </span>
          </label>
          <div className="row">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Starting…" : live ? "Open the lobby" : "Start and show the board"}
            </button>
          </div>
        </form>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <p className="hint small">A teacher with a school account can also run games for their own class, from the class page.</p>
      </section>
    </main>
  );
}
