import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { UmsGroup } from "../auth/ums";
import type { Auth } from "../auth/useAuth";
import { checkClassMembership, membershipOf, myClasses, type ClassMembership, type LiveGameOffer, type PupilHomework } from "../results/classroom";
import { describeSettings, formatCode, getPlayerState, getSession, joinSession, loadLivePlay, normaliseCode, type Membership, type PlayerState } from "../results/leaderboard";
import { Link } from "./router";
import { CONTENT } from "../content";
import { DAY_LENGTH, DIFFICULTY, MAX_MINUTES, MINUTE_PRESETS, MIN_MINUTES, jobPool, timeLimitMs, type Difficulty, type Settings } from "../engine/game";
import { Scene } from "./Scene";

/** The materials wiki (the canonical materials data, scripts/sync-wiki.ts): "Study the materials" opens it. */
const MATERIALS_WIKI = "https://materials-wiki.mr-salih.org";
const LOBBY_POLL_MS = 2000;
const CLASS_POLL_MS = 5000;

export function Home({
  settings,
  onChange,
  onStart,
  best,
  onClear,
  onSaveProgress,
  onOpenProgress,
  hasProgress,
  auth,
  membership,
  joinCode,
  autoJoin = false,
  onJoined,
  onLeave,
  onStartLive,
  onRejoin,
  classroom,
  onJoinedClass,
  onHomework,
  teacherName,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onStart: () => void;
  best: Record<string, number>;
  onClear: () => void;
  /** Save this visit's scores to a file, or open a saved file (nothing about the player is kept in the browser). */
  onSaveProgress: () => void;
  onOpenProgress: (file: File) => Promise<void>;
  hasProgress: boolean;
  auth: Auth;
  membership: Membership | null;
  /** A code from the game link (?join=CODE), or typed on the landing page. */
  joinCode: string;
  /** Join with joinCode straight away (it was typed on the landing page). */
  autoJoin?: boolean;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
  /** The teacher has started the live game this pupil is waiting for. */
  onStartLive: (m: Membership) => void;
  onRejoin: (m: Membership, server: PlayerState | null) => void;
  classroom: ClassMembership | null;
  onJoinedClass: (m: ClassMembership | null) => void;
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

        <Account auth={auth} />
        {!auth.user && (
          <p className="hint">
            You are playing as a guest. Nothing is saved when you close the page.{" "}
            {auth.modes.school ? "If you want to keep your games, sign in before you start." : "If you want to keep your scores, save them to a file below."}
          </p>
        )}
        {auth.ready && <UmsClassJoin auth={auth} classroom={classroom} onJoined={onJoinedClass} />}
        {auth.ready && (
          <Classroom
            auth={auth}
            classroom={classroom}
            onChange={onJoinedClass}
            membership={membership}
            onJoinedGame={onJoined}
            onHomework={onHomework}
            leaderboard={auth.config.leaderboard}
          />
        )}
        {auth.ready && auth.config.leaderboard && (auth.user || membership || auth.modes.quick) && (
          <ClassGame
            auth={auth}
            membership={membership}
            joinCode={joinCode}
            autoJoin={autoJoin}
            onJoined={onJoined}
            onLeave={onLeave}
            onStartLive={onStartLive}
            onRejoin={onRejoin}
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
            <a className="btn ghost" href={MATERIALS_WIKI} target="_blank" rel="noopener">
              Study the materials
            </a>
          </div>
          {bestHere ? <p className="hint">Your best for this game: £{bestHere}</p> : null}
        </form>
        {teacherName && (
          <p className="teacherlink">
            <Link to="/teacher" className="btn ghost">
              Your teacher page
            </Link>
          </p>
        )}
        <ProgressFile hasProgress={hasProgress} onSave={onSaveProgress} onOpen={onOpenProgress} onClear={onClear} />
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

/**
 * Scores last only while the page is open: nothing about the player is kept in the browser
 * (docs/DATA-RULES.md). To keep them, the player saves them to a file and opens it next time.
 */
function ProgressFile({ hasProgress, onSave, onOpen, onClear }: { hasProgress: boolean; onSave: () => void; onOpen: (file: File) => Promise<void>; onClear: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="hint small progressfile">
      <p>
        Your scores and the materials you've missed last until you close this page. Nothing about you is kept in your browser. To keep them, save them to a
        file and open it next time.
      </p>
      <div className="row">
        <button type="button" className="linkbtn" onClick={onSave} disabled={!hasProgress}>
          Save my progress to a file
        </button>
        <button type="button" className="linkbtn" onClick={() => input.current?.click()}>
          Open a progress file
        </button>
        {hasProgress && (
          <button type="button" className="linkbtn" onClick={onClear}>
            Reset my progress
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Progress file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            onOpen(file).then(
              () => setMessage({ ok: true, text: "Your progress is back." }),
              (err: unknown) => setMessage({ ok: false, text: err instanceof Error ? err.message : "Couldn't open that file." }),
            );
          }}
        />
      </div>
      {message && (
        <p className={message.ok ? "hint" : "notice"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </div>
  );
}

function Account({ auth }: { auth: Auth }) {
  if (!auth.ready) return null;
  return (
    <>
      {auth.error && (
        <p className="notice" role="alert">
          {auth.error}
        </p>
      )}
      {auth.groupChoice && <GroupPicker auth={auth} groups={auth.groupChoice} />}
      {!auth.groupChoice && auth.user && (
        <div className="account">
          <p>
            Signed in with your school account
            {auth.user.name ? ` as ${auth.user.name}` : ""}
            {auth.user.group && auth.groups.length > 1 ? ` (${auth.user.group})` : ""}.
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
        </div>
      )}
    </>
  );
}

/**
 * Under UMS (school accounts): a pupil joins a class in UMS (the teacher's UMS link or code, then
 * the teacher lets them in). Signed in, their class here is found by itself: there is no join step
 * in this site. For guests (signed out), the start screen offers "Sign in with a pupil card".
 */
function UmsClassJoin({ auth, classroom, onJoined }: { auth: Auth; classroom: ClassMembership | null; onJoined: (m: ClassMembership) => void }) {
  const [none, setNone] = useState(false);
  const teacherLike = Boolean(auth.user?.roles.some((r) => r === "teacher" || r === "school_admin"));
  const sub = auth.user?.sub;
  useEffect(() => {
    if (!sub || classroom || teacherLike) return;
    let live = true;
    void (async () => {
      try {
        const token = await auth.userToken();
        if (!token) return;
        const { classes } = await myClasses(token);
        if (!live) return;
        // UMS says which classes they're in: the first one that records games.
        const first = classes.find((c) => c.tracking) ?? null;
        if (!first) return setNone(true);
        onJoined(membershipOf(first));
      } catch {
        /* try again next time the start screen opens */
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub, classroom?.id, teacherLike]);

  if (classroom || teacherLike) return null;
  if (auth.user) {
    return none ? (
      <p className="hint">
        Not in a class here yet. Your class shows here once your teacher has let you into it in your school account and your school uses Materials Shop for it.
      </p>
    ) : null;
  }
  const quick = auth.config.leaderboard && auth.modes.quick;
  if (!quick && !auth.modes.school) return null;
  return (
    <div className="classgame" role="group" aria-label={quick ? "Play together" : "Your class"}>
      {quick && (
        <>
          <p>
            <b>Play together</b> Create a game and share its code: everyone who joins plays the same game, and the board shows who has joined. Guests are welcome (no account needed), and the game is deleted when it ends.
          </p>
          <div className="row">
            <Link to="/host" className="btn">
              Create a game
            </Link>
          </div>
        </>
      )}
      {auth.modes.school && (
        <>
          <p>
            <b>In a class?</b> Sign in with your school account and your class's games are kept for your teacher. You can always play as a guest instead.
          </p>
          <div className="row">
            <button type="button" className="btn ghost" onClick={auth.signIn} disabled={auth.signingIn}>
              Sign in
            </button>
            <button type="button" className="btn ghost" onClick={auth.signInWithCard} disabled={auth.signingIn}>
              Sign in with a pupil card
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The pupil's class (from UMS): every game they play is recorded for their teacher. */
function Classroom({
  auth,
  classroom,
  onChange,
  membership,
  onJoinedGame,
  onHomework,
  leaderboard,
}: {
  auth: Auth;
  classroom: ClassMembership | null;
  onChange: (m: ClassMembership | null) => void;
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
  const classId = classroom?.id;
  const latest = useRef(classroom);
  latest.current = classroom;
  const inClassGame = Boolean(membership);
  // While a pupil isn't in a live game, look every few seconds for one the teacher has opened for the class.
  const watching = leaderboard && !(membership?.live && !membership.played);

  // The teacher may have changed the class's game, removed them in UMS, or opened a live game.
  useEffect(() => {
    if (!classroom) return;
    let live = true;
    let timer = 0;
    const check = async () => {
      const current = latest.current;
      if (!current) return;
      try {
        const token = await auth.userToken();
        if (!token) throw Object.assign(new Error("Signed out."), { status: 401 });
        const r = await checkClassMembership(current, token);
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
  }, [classId, watching]);

  const joinLive = async (g: LiveGameOffer) => {
    if (!classroom) return;
    setJoining(true);
    setJoinError(null);
    try {
      onJoinedGame(await joinSession(g.code, { umsToken: await auth.userToken() }));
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
        <b>Your class: {classroom.name}</b>.{classroom.pupilName ? <> You're in it as <b>{classroom.pupilName}</b>.</> : null} Your teacher sees the games
        you play here.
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
 * Joining a game with the code on the board: a quick game (anyone; the game gives each player a
 * random name, nobody types one) or, for a pupil in the class, their class's game. Or the game
 * this player is in.
 */
function ClassGame({
  auth,
  membership,
  joinCode,
  autoJoin = false,
  onJoined,
  onLeave,
  onStartLive,
  onRejoin,
}: {
  auth: Auth;
  membership: Membership | null;
  joinCode: string;
  autoJoin?: boolean;
  onJoined: (m: Membership) => void;
  onLeave: () => void;
  onStartLive: (m: Membership) => void;
  onRejoin: (m: Membership, server: PlayerState | null) => void;
}) {
  const id = useId();
  const [code, setCode] = useState(joinCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  // A live game as the server has this player: their game so far, and whether it still takes scores.
  const [server, setServer] = useState<PlayerState | null>(null);

  // A code typed for another game (on the front page, or a link) wins over the game this tab was
  // in: leave that one, and the form below joins the new one.
  useEffect(() => {
    if (membership && autoJoin && joinCode && normaliseCode(joinCode) !== membership.code) onLeave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The game this tab remembers may be gone (ended and deleted, or from before a clean start), or
  // this player removed from it: then forget it, so the code box shows again.
  useEffect(() => {
    if (!membership) return;
    let live = true;
    setServer(null);
    getPlayerState(membership)
      .then((r) => {
        if (live) setServer(r);
        // Learn when a live game started (its shared clock), for a place kept before this was recorded.
        if (live && membership.live && r.session.startedAt && !membership.startedAt) onJoined({ ...membership, startedAt: r.session.startedAt });
      })
      .catch((e: { status?: number }) => {
        if (live && (e.status === 401 || e.status === 404 || e.status === 410)) onLeave();
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membership?.code, membership?.playerId]);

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
        if (r.seed) return onStartLive({ ...membership, seed: r.seed, startedAt: r.session.startedAt ?? null });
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
        {membership.played && canRejoin(membership, server) ? (
          <>
            <p role="status">Your game is still going.</p>
            <p>
              <button type="button" className="btn" onClick={() => onRejoin(membership, server)}>
                Rejoin game
              </button>
            </p>
          </>
        ) : membership.played ? (
          <p role="status">You've played your game. Your score is on the board.</p>
        ) : finished ? (
          <p className="notice" role="status">
            This live game has finished.
          </p>
        ) : (
          <p className="waiting" role="status">
            <span className="dot" aria-hidden="true" /> Waiting for the game to start… It starts by itself, so keep this page open.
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
          <b>Game{membership.title ? `: ${membership.title}` : ""}</b> (code {formatCode(membership.code)}). You're on the
          board as <b>{membership.name}</b>.
        </p>
        <p className="hint">Everyone plays: {describeSettings(membership.settings)}.</p>
        {finished && (
          <p className="notice" role="status">
            This class game has finished, so new games won't go on its board.
          </p>
        )}
        <button type="button" className="btn ghost" onClick={onLeave}>
          Leave the class game
        </button>
      </div>
    );
  }

  const join = async () => {
    setError(null);
    setBusy(true);
    try {
      const game = await getSession(code).catch((e: { status?: number }) => (e.status === 404 ? null : Promise.reject(e)));
      if (!game) throw new Error("There's no game with that code. Check it on the board.");
      if (game.quick) onJoined(await joinSession(code));
      else if (auth.user) onJoined(await joinSession(code, { umsToken: await auth.userToken() }));
      else throw new Error(`This game is for your teacher's class. ${auth.modes.school ? "Sign in with your school account to join it." : "Joining it needs a school account, and those aren't open yet."}`);
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't join.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AutoJoin when={autoJoin && !membership && code.trim().length >= 6} join={join}>
    <form
      className="classgame"
      aria-labelledby={`${id}-h`}
      onSubmit={(e) => {
        e.preventDefault();
        void join();
      }}
    >
      <p id={`${id}-h`}>
        <b>Playing a game in class?</b> Type the code from the board. The game gives you a name for the board, so you don't type yours.
      </p>
      <div className="joinrow">
        <label className="field">
          Game code
          <input value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={9} onChange={(e) => setCode(e.target.value)} />
        </label>
        <button type="submit" className="btn" disabled={busy || code.trim().length < 6}>
          {busy ? "Joining…" : "Join"}
        </button>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </form>
    </AutoJoin>
  );
}

/** Runs `join` once, on the first render, when `when` is true (a code typed on the landing page). */
function AutoJoin({ when, join, children }: { when: boolean; join: () => Promise<void>; children: ReactNode }) {
  const done = useRef(false);
  useEffect(() => {
    if (!when || done.current) return;
    done.current = true;
    void join();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [when]);
  return <>{children}</>;
}

/**
 * Can this player get back into their live game? Yes while this tab still holds it, or while the
 * server says it still takes scores, their game hasn't finished, and (a timed game) the shared
 * clock hasn't run out: then they carry on with the score the board has.
 */
function canRejoin(m: Membership, server: PlayerState | null): boolean {
  if (loadLivePlay(m)) return true;
  if (!server || !server.takesScores || !server.seed) return false;
  const play = server.play;
  if (play && (play.finished || (m.settings.mode === "day" && play.served >= DAY_LENGTH))) return false;
  const startedAt = Date.parse(server.session.startedAt ?? m.startedAt ?? "");
  if (m.settings.mode === "timed" && Number.isFinite(startedAt)) return Date.now() < startedAt + timeLimitMs(m.settings);
  return true;
}
