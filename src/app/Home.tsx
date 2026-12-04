import { useEffect, useId, useRef, useState } from "react";
import type { UmsGroup } from "../auth/ums";
import type { Auth } from "../auth/useAuth";
import { checkClassMembership, getClassPublic, joinClass, type ClassMembership, type LiveGameOffer, type PupilHomework } from "../results/classroom";
import { describeSettings, formatCode, getPlayerState, getSession, joinSession, type Membership } from "../results/leaderboard";
import { Link } from "./router";
import { CONTENT } from "../content";
import { DIFFICULTY, MAX_MINUTES, MINUTE_PRESETS, MIN_MINUTES, jobPool, type Difficulty, type Settings } from "../engine/game";
import { Scene } from "./Scene";

const LOBBY_POLL_MS = 2000;
const CLASS_POLL_MS = 5000;

export function Home({
  settings,
  onChange,
  onStart,
  onStudy,
  best,
  onClear,
  auth,
  sendsResults,
  membership,
  joinCode,
  onJoined,
  onLeave,
  onStartLive,
  classroom,
  onJoinedClass,
  onLeaveClass,
  onHomework,
  teacherName,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  onStudy: () => void;
  best: Record<string, number>;
  onClear: () => void;
  auth: Auth;
  sendsResults: boolean;
  membership: Membership | null;
  /** A code from the game link (?join=CODE). */
  joinCode: string;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
  /** The teacher has started the live game this pupil is waiting for. */
  onStartLive: (m: Membership) => void;
  classroom: ClassMembership | null;
  onJoinedClass: (m: ClassMembership | null) => void;
  onLeaveClass: () => void;
  /** Play a homework the teacher set. */
  onHomework: (hw: PupilHomework) => void;
  /** The signed-in teacher's name, or null. */
  teacherName: string | null;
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
        <h1 id={`${id}-h`}>Get ready to open the shop</h1>
        <p>
          You run the shop. Customers describe a job. Pick the right material, then say <i>why</i>.
        </p>
        <p className="hint">
          Choose your game below, then open the shop. Based on the Edexcel GCSE Design and Technology specification: timbers, metals, polymers, textiles, papers
          and boards.
        </p>

        <Account auth={auth} sendsResults={sendsResults} />
        {auth.ready && (
          <Classroom
            classroom={classroom}
            onChange={onJoinedClass}
            onLeave={onLeaveClass}
            membership={membership}
            onJoinedGame={onJoined}
            onHomework={onHomework}
            leaderboard={auth.config.leaderboard}
          />
        )}
        {auth.ready && auth.config.leaderboard && (
          <ClassGame
            auth={auth}
            membership={membership}
            joinCode={joinCode}
            onJoined={onJoined}
            onLeave={onLeave}
            onStartLive={onStartLive}
            onJoinedClass={onJoinedClass}
            inClass={Boolean(classroom)}
          />
        )}

        <form
          className="settings"
          onSubmit={(e) => {
            e.preventDefault();
            onStart();
          }}
        >
          {!membership && !classroom?.settings && (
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

          <div className="row center">
            {!membership?.live && (
              <button type="submit" className="btn">
                Open the shop
              </button>
            )}
            <button type="button" className="btn ghost" onClick={onStudy}>
              Study the materials
            </button>
          </div>
          {bestHere ? <p className="hint">Your best for this game: £{bestHere}</p> : null}
        </form>
        <p className="teacherlink">
          {teacherName ? (
            <Link to="/teacher" className="btn ghost">
              Your teacher page
            </Link>
          ) : (
            <>
              <b>Teachers:</b> make classes, follow every pupil's games and run live class games. Free for one class.{" "}
              <Link to="/signup">Sign up free</Link> or <Link to="/signin">sign in</Link>
            </>
          )}
        </p>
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

/** After a school-account sign-in, for people in several groups (schools): which one to use now. */
export function GroupPicker({ auth, groups }: { auth: Auth; groups: UmsGroup[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="account" role="group" aria-labelledby="group-pick-h">
      <p id="group-pick-h">
        <b>Which school or group are you playing for?</b>
      </p>
      <div className="row">
        {groups.map((g) => (
          <button
            key={g.group_id}
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() => {
              setBusy(g.group_id);
              void auth.pickGroup(g.group_id).finally(() => setBusy(null));
            }}
          >
            {busy === g.group_id ? "Please wait…" : g.name || g.schools.join(", ") || "Unnamed group"}
          </button>
        ))}
      </div>
      <button type="button" className="linkbtn" onClick={auth.signOut}>
        Sign out
      </button>
    </div>
  );
}

function Account({ auth, sendsResults }: { auth: Auth; sendsResults: boolean }) {
  if (!auth.ready) return null;
  return (
    <>
      {auth.error && (
        <p className="notice" role="alert">
          {auth.providerName === "DINO" ? "DINO sign-in didn't work: " : ""}
          {auth.error}
        </p>
      )}
      {auth.groupChoice && <GroupPicker auth={auth} groups={auth.groupChoice} />}
      {auth.provider && !auth.groupChoice && (
        <div className="account">
          {auth.user ? (
            <>
              <p>
                Signed in with {auth.provider === "ums" ? "your school account" : "DINO"}
                {auth.user.name ? ` as ${auth.user.name}` : ""}
                {auth.user.group && auth.groups.length > 1 ? ` (${auth.user.group})` : ""}.
                {sendsResults ? " Your results go to your teacher." : ""}
              </p>
              {auth.groups.length > 1 && (
                <label className="field">
                  Group
                  <select value={auth.user.groupId ?? ""} onChange={(e) => void auth.pickGroup(e.target.value)}>
                    {auth.groups.map((g) => (
                      <option key={g.group_id} value={g.group_id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" className="btn ghost" onClick={auth.signOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <p>Sign in so your teacher sees your results, or just play as a guest.</p>
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                {auth.provider === "ums" ? (auth.signingIn ? "Opening sign-in…" : "Sign in") : auth.signingIn ? "Opening DINO…" : "Sign in with DINO"}
              </button>
            </>
          )}
        </div>
      )}
      {!auth.user && auth.startupToken && sendsResults && <p className="hint">You opened this from your teacher's link, so your results will be sent to them.</p>}
    </>
  );
}

/** The class this pupil joined: every game they play is recorded for their teacher. */
function Classroom({
  classroom,
  onChange,
  onLeave,
  membership,
  onJoinedGame,
  onHomework,
  leaderboard,
}: {
  classroom: ClassMembership | null;
  onChange: (m: ClassMembership | null) => void;
  onLeave: () => void;
  membership: Membership | null;
  onJoinedGame: (m: Membership) => void;
  onHomework: (hw: PupilHomework) => void;
  leaderboard: boolean;
}) {
  const [tracking, setTracking] = useState(true);
  const [removed, setRemoved] = useState(false);
  const [offer, setOffer] = useState<LiveGameOffer | null>(null);
  const [homework, setHomework] = useState<PupilHomework[]>([]);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const id = useId();
  const code = classroom?.code;
  const token = classroom?.pupilToken;
  const latest = useRef(classroom);
  latest.current = classroom;
  const inClassGame = Boolean(membership);
  // While a pupil isn't in a live game, look every few seconds for one the teacher has opened for the class.
  const watching = leaderboard && !(membership?.live && !membership.played);

  // The teacher may have renamed the pupil, changed the class's game, removed them, or opened a live game.
  useEffect(() => {
    if (!classroom) return;
    let live = true;
    let timer = 0;
    const check = async () => {
      const current = latest.current;
      if (!current) return;
      try {
        const r = await checkClassMembership(current);
        if (!live) return;
        setTracking(r.tracking);
        setOffer(r.liveGame);
        setHomework(r.homework);
        if (JSON.stringify(r.membership) !== JSON.stringify(latest.current)) onChange(r.membership);
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (live && (status === 401 || status === 404)) {
          setRemoved(true);
          onChange(null);
          return;
        }
      }
      if (live && watching) timer = window.setTimeout(() => void check(), CLASS_POLL_MS);
    };
    void check();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, token, watching]);

  const joinLive = async (g: LiveGameOffer) => {
    if (!classroom) return;
    setJoining(true);
    setJoinError(null);
    try {
      onJoinedGame(await joinSession(g.code, { classPupil: { id: classroom.pupilId, token: classroom.pupilToken } }));
    } catch (e) {
      setJoinError(e instanceof Error ? e.message : "Couldn't join the live game.");
    } finally {
      setJoining(false);
    }
  };
  const showOffer = offer && membership?.code !== offer.code;

  if (!classroom) {
    return removed ? (
      <p className="notice" role="status">
        You're no longer in your class. If that's a mistake, join again with the code from your teacher.
      </p>
    ) : null;
  }
  return (
    <div className="classgame" role="group" aria-labelledby={`${id}-c`}>
      <p id={`${id}-c`}>
        <b>Your class: {classroom.name}</b> ({classroom.teacher}). You're in it as <b>{classroom.pupilName}</b>, and your teacher sees the
        games you play here.
      </p>
      {classroom.settings && !inClassGame && <p className="hint">Your teacher has set the game: {describeSettings(classroom.settings)}.</p>}
      {!tracking && (
        <p className="notice" role="status">
          Your class isn't recording games at the moment.
        </p>
      )}
      {showOffer && (
        <div className="liveoffer" role="status">
          <p>
            <b>Your teacher has opened a live game{offer.title ? `: ${offer.title}` : ""}.</b> {describeSettings(offer.settings)}.
          </p>
          <button type="button" className="btn" disabled={joining} onClick={() => void joinLive(offer)}>
            {joining ? "Joining…" : "Join the live game"}
          </button>
          {joinError && (
            <p className="notice" role="alert">
              {joinError}
            </p>
          )}
        </div>
      )}
      {tracking && homework.length > 0 && <HomeworkList homework={homework} inClassGame={inClassGame} onPlay={onHomework} />}
      <button type="button" className="btn ghost" onClick={() => window.confirm(`Leave ${classroom.name}? Your teacher will stop seeing your games.`) && onLeave()}>
        Leave the class
      </button>
    </div>
  );
}

const PUPIL_STATUS: Record<PupilHomework["status"], string> = {
  done: "Done",
  "done-late": "Done (late)",
  started: "Started",
  "not-started": "To do",
  late: "Late",
};

const dueText = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.toLocaleDateString(undefined, { weekday: "short" })} ${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
};

/** The homework the teacher set the class: what to play, when it's due, and how the pupil is getting on. */
function HomeworkList({ homework, inClassGame, onPlay }: { homework: PupilHomework[]; inClassGame: boolean; onPlay: (hw: PupilHomework) => void }) {
  const id = useId();
  return (
    <div className="homework" role="group" aria-labelledby={`${id}-h`}>
      <p id={`${id}-h`}>
        <b>Your homework</b>
      </p>
      <ul className="pupilhw">
        {homework.map((hw) => {
          const done = hw.status === "done" || hw.status === "done-late";
          const name = hw.title || describeSettings(hw.settings);
          return (
            <li key={hw.id}>
              <span>
                <b>{name}</b> <span className={`hwstatus ${hw.status}`}>{PUPIL_STATUS[hw.status]}</span>
                <br />
                <small>
                  Due {dueText(hw.dueAt)} · {hw.title ? `${describeSettings(hw.settings)} · ` : ""}
                  {hw.games === 1 ? "play 1 game to the end" : `play ${hw.games} games to the end (${Math.min(hw.completed, hw.games)} done)`}
                  {hw.best ? ` · your best £${hw.best.money}${hw.best.percent === null ? "" : ` (${hw.best.percent}%)`}` : ""}
                </small>
              </span>
              <button type="button" className={done ? "btn ghost" : "btn"} disabled={inClassGame} onClick={() => onPlay(hw)}>
                {done ? "Play it again" : hw.status === "not-started" ? "Do your homework" : "Carry on"}
                <span className="visually-hidden">: {name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {inClassGame && <p className="hint">Leave the class game to do your homework.</p>}
    </div>
  );
}

/**
 * Joining with a code from the teacher: a class game (a leaderboard for one lesson) or a class
 * (joined once; every game recorded). Or the class game this pupil is in.
 */
function ClassGame({
  auth,
  membership,
  joinCode,
  onJoined,
  onLeave,
  onStartLive,
  onJoinedClass,
  inClass,
}: {
  auth: Auth;
  membership: Membership | null;
  joinCode: string;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
  onStartLive: (m: Membership) => void;
  onJoinedClass: (m: ClassMembership) => void;
  inClass: boolean;
}) {
  const id = useId();
  const [code, setCode] = useState(joinCode);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  // A live game: wait in the lobby, asking every 2 seconds, and start the moment the teacher does.
  const waiting = Boolean(membership?.live && !membership.played);
  useEffect(() => {
    if (!membership || !waiting) return;
    let live = true;
    let timer = 0;
    const check = async () => {
      try {
        const r = await getPlayerState(membership);
        if (!live) return;
        setFinished(!r.session.open && !r.seed);
        if (r.played) return onJoined({ ...membership, played: true });
        if (r.seed) return onStartLive({ ...membership, seed: r.seed });
      } catch (e) {
        if (!live) return;
        if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 404) return onLeave();
      }
      timer = window.setTimeout(() => void check(), LOBBY_POLL_MS);
    };
    void check();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership?.code, membership?.playerId, waiting]);

  // Say so when the class game this pupil joined has stopped taking games.
  useEffect(() => {
    if (!membership || membership.live) return setFinished(false);
    let live = true;
    getSession(membership.code)
      .then((s) => live && setFinished(!s.open))
      .catch((e: { status?: number }) => live && setFinished(e.status === 404));
    return () => {
      live = false;
    };
  }, [membership]);

  if (membership?.live) {
    return (
      <div className="classgame lobby" role="group" aria-labelledby={`${id}-in`}>
        <p id={`${id}-in`}>
          <b>Live game{membership.title ? `: ${membership.title}` : ""}</b> (code {formatCode(membership.code)}). You're in as{" "}
          <b>{membership.name}</b>.
        </p>
        <p className="hint">Everyone plays: {describeSettings(membership.settings)}.</p>
        {membership.played ? (
          <p role="status">You've played your game. Your score is on your teacher's board.</p>
        ) : finished ? (
          <p className="notice" role="status">
            This live game has finished.
          </p>
        ) : (
          <p className="waiting" role="status">
            <span className="dot" aria-hidden="true" /> Waiting for your teacher to start the game… It starts by itself, so keep this page open.
          </p>
        )}
        <button type="button" className="btn ghost" onClick={onLeave}>
          Leave the live game
        </button>
      </div>
    );
  }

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
      const dinoToken = signedIn ? await auth.userToken() : null;
      if (signedIn && !dinoToken) throw new Error("Your sign-in has ended. Sign in again, or sign out and join as a guest.");
      const who = signedIn ? { dinoToken } : { name };
      // The code is a class game's or a class's: try the class game first.
      const game = await getSession(code).catch((e: { status?: number }) => (e.status === 404 ? null : Promise.reject(e)));
      if (game) onJoined(await joinSession(code, who));
      else {
        if (inClass) throw new Error("There's no class game with that code. You're already in a class: leave it first to join another.");
        await getClassPublic(code).catch((e: { status?: number; message: string }) =>
          Promise.reject(e.status === 404 ? new Error("There's no class or class game with that code. Check it with your teacher.") : e),
        );
        onJoinedClass(await joinClass(code, who));
        setCode("");
      }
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
        <b>{inClass ? "Playing a class game?" : "Join your class"}</b>{" "}
        {inClass ? "Type the code from the board to join the class leaderboard." : "Type the code from your teacher or the board."}
      </p>
      <div className="joinrow">
        <label className="field">
          Class code
          <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={9} onChange={(e) => setCode(e.target.value)} />
        </label>
        {!signedIn && (
          <label className="field">
            Your name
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
