import { useEffect, useId, useState } from "react";
import { isStaff } from "../auth/dino";
import type { Auth } from "../auth/useAuth";
import { pendingCount } from "../results/callback";
import { describeSettings, formatCode, getSession, joinSession, type Membership } from "../results/leaderboard";
import { isAllowedCallbackUrl } from "./config";
import { CONTENT } from "../content";
import { DIFFICULTY, MAX_MINUTES, MINUTE_PRESETS, MIN_MINUTES, jobPool, type Difficulty, type Settings } from "../engine/game";
import { Scene } from "./Scene";

export function Home({
  settings,
  onChange,
  onStart,
  onStudy,
  onFlags,
  best,
  onClear,
  auth,
  callbackUrl,
  defaultCallbackUrl,
  onCallbackUrl,
  sendsResults,
  membership,
  joinCode,
  onJoined,
  onLeave,
  onClassGames,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  onStudy: () => void;
  onFlags: () => void;
  best: Record<string, number>;
  onClear: () => void;
  auth: Auth;
  callbackUrl: string;
  defaultCallbackUrl: string;
  onCallbackUrl: (url: string) => void;
  sendsResults: boolean;
  membership: Membership | null;
  /** A code from the game link (?join=CODE). */
  joinCode: string;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
  onClassGames: () => void;
}) {
  const id = useId();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const allCats = settings.categories.length === 0;
  const toggleCat = (cat: string) => {
    const current = allCats ? CONTENT.categories.map((c) => c.id) : settings.categories;
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    if (next.length === 0) return; // keep at least one topic
    set("categories", next.length === CONTENT.categories.length ? [] : next);
  };
  const pool = jobPool(CONTENT, settings).length;
  const bestHere = settings.mode === "day" ? best.day : best[`timed-${settings.minutes}`];
  return (
    <main className="wrap">
      <div className="scene">
        <Scene customer={null} mood="neutral" entering={false} />
      </div>
      <section className="panel start" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`}>The Materials Shop</h1>
        <p>
          You run the shop. Customers describe a job. Pick the right material, then say <i>why</i>.
        </p>
        <p className="hint">
          Based on the Edexcel GCSE Design and Technology specification: timbers, metals, polymers, textiles, papers
          and boards.
        </p>

        <Account auth={auth} sendsResults={sendsResults} />
        {auth.config.leaderboard && auth.ready && <ClassGame auth={auth} membership={membership} joinCode={joinCode} onJoined={onJoined} onLeave={onLeave} />}

        <form
          className="settings"
          onSubmit={(e) => {
            e.preventDefault();
            onStart();
          }}
        >
          {!membership && (
            <>
          <fieldset>
            <legend>Game</legend>
            <label className="choice">
              <input type="radio" name="mode" checked={settings.mode === "day"} onChange={() => set("mode", "day")} />
              <span>
                <b>A day in the shop</b>
                <small>8 customers, 5 stars. A lost sale costs a star.</small>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="mode" checked={settings.mode === "timed"} onChange={() => set("mode", "timed")} />
              <span>
                <b>Against the clock</b>
                <small>Serve as many customers as you can. The clock stops while you read feedback.</small>
              </span>
            </label>
            {settings.mode === "timed" && (
              <div className="minutes">
                <span id={`${id}-min`}>Minutes:</span>
                <div className="seg" role="group" aria-labelledby={`${id}-min`}>
                  {MINUTE_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={settings.minutes === m}
                      className="segbtn"
                      onClick={() => set("minutes", m)}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <label>
                  or
                  <input
                    type="number"
                    min={MIN_MINUTES}
                    max={MAX_MINUTES}
                    value={settings.minutes}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) set("minutes", Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(v))));
                    }}
                    aria-label="Minutes"
                  />
                </label>
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend>Topics</legend>
            <div className="checks">
              {CONTENT.categories.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={allCats || settings.categories.includes(c.id)} onChange={() => toggleCat(c.id)} />
                  {c.name} <small>({c.spec})</small>
                </label>
              ))}
            </div>
            <label className="check">
              <input type="checkbox" checked={settings.pastPapersOnly} onChange={(e) => set("pastPapersOnly", e.target.checked)} />
              Past-paper customers only (Paper 1D)
            </label>
            <p className="hint" aria-live="polite">
              {pool} customers match.
            </p>
          </fieldset>

          <fieldset>
            <legend>Difficulty</legend>
            {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
              <label key={d} className="choice">
                <input type="radio" name="difficulty" checked={settings.difficulty === d} onChange={() => set("difficulty", d)} />
                <span>
                  <b>{DIFFICULTY[d].label}</b>
                  <small>{DIFFICULTY[d].blurb}</small>
                </span>
              </label>
            ))}
          </fieldset>
            </>
          )}

          {auth.user && isStaff(auth.user.roles) && (
            <TeacherSettings
              value={callbackUrl}
              fallback={defaultCallbackUrl}
              onChange={onCallbackUrl}
              onFlags={auth.config.flags ? onFlags : null}
              onClassGames={auth.config.leaderboard ? onClassGames : null}
            />
          )}

          <div className="row center">
            <button type="submit" className="btn">
              Open the shop
            </button>
            <button type="button" className="btn ghost" onClick={onStudy}>
              Study the materials
            </button>
          </div>
          {bestHere ? <p className="hint">Your best for this game: £{bestHere}</p> : null}
        </form>
        <p className="hint small">
          Progress is saved on this device only.{" "}
          <button type="button" className="linkbtn" onClick={onClear}>
            Reset my progress
          </button>
        </p>
      </section>
    </main>
  );
}

function Account({ auth, sendsResults }: { auth: Auth; sendsResults: boolean }) {
  if (!auth.ready) return null;
  return (
    <>
      {auth.error && (
        <p className="notice" role="alert">
          DINO sign-in didn't work: {auth.error}
        </p>
      )}
      {auth.config.dinoOrigin && (
        <div className="account">
          {auth.user ? (
            <>
              <p>
                Signed in with DINO{auth.user.name ? ` as ${auth.user.name}` : ""}.
                {sendsResults ? " Your results go to your teacher." : ""}
              </p>
              <button type="button" className="btn ghost" onClick={auth.signOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <p>Sign in so your teacher sees your results, or just play as a guest.</p>
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                {auth.signingIn ? "Opening DINO…" : "Sign in with DINO"}
              </button>
            </>
          )}
        </div>
      )}
      {!auth.user && auth.startupToken && sendsResults && <p className="hint">You opened this from your teacher's link, so your results will be sent to them.</p>}
    </>
  );
}

function TeacherSettings({
  value,
  fallback,
  onChange,
  onFlags,
  onClassGames,
}: {
  value: string;
  fallback: string;
  onChange: (url: string) => void;
  onFlags: (() => void) | null;
  onClassGames: (() => void) | null;
}) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  const valid = draft === "" || isAllowedCallbackUrl(draft);
  const pending = pendingCount();
  return (
    <fieldset>
      <legend>Teacher settings (this device)</legend>
      <label className="field" htmlFor={`${id}-cb`}>
        Send finished games to (callback URL)
        <input
          id={`${id}-cb`}
          type="url"
          inputMode="url"
          placeholder={fallback || "https://results.example.org/materials-shop"}
          value={draft}
          aria-invalid={!valid}
          aria-describedby={`${id}-cb-help`}
          onChange={(e) => setDraft(e.target.value.trim())}
          onBlur={() => valid && onChange(draft)}
        />
      </label>
      <p className="hint" id={`${id}-cb-help`}>
        {!valid
          ? "Use an https:// address."
          : draft
            ? "Games played on this device are sent here, with the pupil's DINO token or the game link's token."
            : fallback
              ? `Leave empty to use the school default: ${fallback}`
              : "Leave empty to send nothing."}
        {pending > 0 ? ` ${pending} result${pending === 1 ? " is" : "s are"} waiting to be sent.` : ""}
      </p>
      <div className="row">
        {onClassGames && (
          <button type="button" className="btn ghost" onClick={onClassGames}>
            Class leaderboard
          </button>
        )}
        {onFlags && (
          <button type="button" className="btn ghost" onClick={onFlags}>
            Flagged answers
          </button>
        )}
      </div>
    </fieldset>
  );
}

/** Joining a teacher's class game with a code, or the class game this pupil is in. */
function ClassGame({
  auth,
  membership,
  joinCode,
  onJoined,
  onLeave,
}: {
  auth: Auth;
  membership: Membership | null;
  joinCode: string;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
}) {
  const id = useId();
  const [code, setCode] = useState(joinCode);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  // Say so when the class game this pupil joined has stopped taking games.
  useEffect(() => {
    if (!membership) return setFinished(false);
    let live = true;
    getSession(membership.code)
      .then((s) => live && setFinished(!s.open))
      .catch((e: { status?: number }) => live && setFinished(e.status === 404));
    return () => {
      live = false;
    };
  }, [membership]);

  if (membership) {
    return (
      <div className="classgame" role="group" aria-labelledby={`${id}-in`}>
        <p id={`${id}-in`}>
          <b>Class game{membership.title ? `: ${membership.title}` : ""}</b> (code {formatCode(membership.code)}). You're on the
          leaderboard as <b>{membership.name}</b>.
        </p>
        <p className="hint">Your teacher has set the game: {describeSettings(membership.settings)}.</p>
        {finished && (
          <p className="notice" role="status">
            This class game has finished, so new games won't go on its leaderboard.
          </p>
        )}
        <button type="button" className="btn ghost" onClick={onLeave}>
          Leave the class game
        </button>
      </div>
    );
  }

  const signedIn = Boolean(auth.user);
  const join = async () => {
    setError(null);
    setBusy(true);
    try {
      const dinoToken = signedIn ? await auth.dinoToken() : null;
      if (signedIn && !dinoToken) throw new Error("Your DINO sign-in has ended. Sign in again, or sign out and join as a guest.");
      onJoined(await joinSession(code, signedIn ? { dinoToken } : { name }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't join.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="classgame"
      aria-labelledby={`${id}-h`}
      onSubmit={(e) => {
        e.preventDefault();
        void join();
      }}
    >
      <p id={`${id}-h`}>
        <b>Playing in class?</b> Type the code from the board to join your class leaderboard.
      </p>
      <div className="joinrow">
        <label className="field">
          Class code
          <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={9} onChange={(e) => setCode(e.target.value)} />
        </label>
        {!signedIn && (
          <label className="field">
            Your name on the board
            <input value={name} maxLength={20} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <button type="submit" className="btn" disabled={busy || code.trim().length < 6 || (!signedIn && !name.trim())}>
          {busy ? "Joining…" : "Join"}
        </button>
      </div>
      {!signedIn && <p className="hint small">Use your first name, or a nickname your teacher will recognise.</p>}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
