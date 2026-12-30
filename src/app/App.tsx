import { useEffect, useRef, useState, type ReactNode } from "react";
import { CONTENT, jobCategory } from "../content";
import { DAY_LENGTH, continueGame, fullSoFar, servedSoFar, summarise, type GameState, type Settings } from "../engine/game";
import type { Misses } from "../engine";
import { useAuth, type Auth } from "../auth/useAuth";
import { classPlayUrl, loadClassMembership, saveClassMembership, type ClassMembership, type PupilHomework } from "../results/classroom";
import { createProgressReporter, createReporter, loadLivePlay, loadMembership, saveLivePlay, saveMembership, type Membership, type PlayerState, type ReportResult } from "../results/leaderboard";
import { Account } from "../teacher/Account";
import { ClassView } from "../teacher/ClassView";
import { SchoolResults } from "../teacher/SchoolResults";
import { SignInPage } from "../teacher/SignIn";
import { TeacherHome } from "../teacher/TeacherHome";
import { useTeacher, type Teacher } from "../teacher/useTeacher";
import { Board } from "./ClassGames";
import { HostPage } from "./Host";
import { Flags } from "./Flags";
import { GroupPicker, Home } from "./Home";
import { Landing } from "./Landing";
import { Contact, Privacy, Terms } from "./Legal";
import { IdleWatch } from "./IdleWatch";
import { DEFAULT_TITLE, PAGE_META } from "./pageMeta";
import { Profile } from "./Profile";
import { Link, matchPath, navigate, usePath } from "./router";
import { SignInNotice } from "./SignInNotice";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import { Play } from "./Play";
import { Summary } from "./Summary";
import { bestKey, clearProgress, downloadProgress, hasProgress, load, readProgressFile, save, type Saved } from "./storage";
import { useGame } from "./useGame";

const NO_MISSES: Misses = {};

function addMisses(a: Misses, b: Misses): Misses {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
  return out;
}

/**
 * Reads the game code a link can carry (`?join=K7QM2X`), once, before the first page is drawn, and
 * takes it out of the address bar. Old links to `/` with a code open the Play page.
 */
function takeLinkParams(): { joinCode: string } {
  const url = new URL(window.location.href);
  const joinCode = (url.searchParams.get("join") ?? "").slice(0, 12);
  url.searchParams.delete("join");
  if (joinCode && url.pathname === "/") url.pathname = "/play";
  const next = url.pathname + url.search + url.hash;
  if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(null, "", next);
  return { joinCode };
}

/** The query kept between the Play page and the game page, so `?seed=` lasts for every game. */
const kept = () => window.location.search;

/** `?seed=123` makes games repeatable (for tests); otherwise each game is random. */
function seedFor(gameNo: number): number {
  const fixed = Number(new URLSearchParams(window.location.search).get("seed"));
  return Number.isFinite(fixed) && fixed > 0 ? fixed + gameNo : Math.floor(Math.random() * 2 ** 31);
}

/** Pages that already show sign-in problems and the group picker themselves. */
const OWN_AUTH_NOTICES = new Set(["/", "/play", "/signin"]);

/** On every other page: a sign-in that failed or ended says so, and someone in several groups picks one. */
function AuthNotice({ auth }: { auth: Auth }) {
  if (!auth.ready || (!auth.error && !auth.groupChoice)) return null;
  return (
    <div className="wrap authnotice">
      {auth.error && (
        <p className="notice" role="alert">
          {auth.error}{" "}
          {!auth.user && auth.modes.school && (
            <button type="button" className="linkbtn" onClick={auth.signIn}>
              Sign in again
            </button>
          )}
        </p>
      )}
      {auth.groupChoice && <GroupPicker auth={auth} groups={auth.groupChoice} />}
    </div>
  );
}

/** Goes to another page as soon as it is drawn (for pages that need sign-in, or a game). */
function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to]);
  return <Loading />;
}

function Loading() {
  return (
    <main className="wrap">
      <p role="status">Loading…</p>
    </main>
  );
}

/** Playing without an account is switched off in UMS, or UMS doesn't answer. */
function GuestsClosed({ auth }: { auth: Auth }) {
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="closed-h">
        <h1 id="closed-h">{auth.user ? "Games for guests are closed" : "Sign in to play"}</h1>
        {auth.error && (
          <p className="notice" role="alert">
            {auth.error}
          </p>
        )}
        {auth.groupChoice ? (
          <GroupPicker auth={auth} groups={auth.groupChoice} />
        ) : auth.user ? (
          <p>You can still run a live game for your own class, from the class's page.</p>
        ) : auth.modes.school ? (
          <>
            <p>You need a school account to play at the moment.</p>
            <div className="row">
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                Sign in
              </button>
              <button type="button" className="btn ghost" onClick={auth.signInWithCard} disabled={auth.signingIn}>
                Sign in with a pupil card
              </button>
            </div>
          </>
        ) : (
          <p>The Materials Shop isn't open at the moment. Please try again later.</p>
        )}
      </section>
    </main>
  );
}

function NotFound() {
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="nf-h">
        <h1 id="nf-h">There's no page here</h1>
        <p>
          Try <Link to="/play">playing the game</Link> or going back to <Link to="/">the front page</Link>.
        </p>
      </section>
    </main>
  );
}

export function App() {
  const [{ joinCode, autoJoin }, setLink] = useState<{ joinCode: string; autoJoin?: boolean }>(takeLinkParams);
  const path = usePath();
  const auth = useAuth();
  const baseTeacher = useTeacher(auth);
  // Signing out of the teacher page goes to the sign-in page, not back to a page that needs it.
  const teacher: Teacher = {
    ...baseTeacher,
    signOut: () => {
      baseTeacher.signOut();
      navigate("/signin");
    },
  };
  const [saved, setSaved] = useState<Saved>(load);
  // A guest has seen the notice: in memory only, so the next person to open the site sees it.
  const [guestNoticed, setGuestNoticed] = useState(false);
  const [game, setGame] = useState<{ key: number; seed: number; resume?: { gameId: string; state: GameState } } | null>(null);
  const [membership, setMembership] = useState<Membership | null>(loadMembership);
  const [classroom, setClassroom] = useState<ClassMembership | null>(loadClassMembership);
  // The homework being played: its settings, and every game is recorded against it, until the pupil goes back to the start.
  const [homework, setHomework] = useState<PupilHomework | null>(null);
  const games = useRef(0);
  const joined = (m: Membership | null) => {
    saveMembership(m);
    setMembership(m);
  };
  const joinedClass = (m: ClassMembership | null) => {
    saveClassMembership(m);
    setClassroom(m);
  };
  // In a class game everyone plays the teacher's settings; in a class, the class's if it sets them.
  // Homework is played with the settings the teacher set for it (never while in a class game).
  const settings = membership?.settings ?? homework?.settings ?? classroom?.settings ?? saved.settings;
  const teacherName = teacher.me ? teacher.me.name || "Teacher" : null;

  const update = (next: Saved) => {
    setSaved(next);
    save(next);
  };
  const start = () => {
    games.current += 1;
    setGame({ key: games.current, seed: seedFor(games.current) });
    navigate(`/game${kept()}`);
  };
  /** A live game: everyone gets the teacher's seed, so the same customers. One game each. */
  const startLive = (m: Membership) => {
    if (!m.seed) return;
    joined({ ...m, played: true });
    games.current += 1;
    setGame({ key: games.current, seed: m.seed });
    navigate(`/game${kept()}`);
  };

  /**
   * Back into a live game: from this tab's copy when it has one, otherwise carried on from the
   * board's last score for the same game (the browser lost it: an update, another tab, a crash),
   * or, with no score yet, their one game from the start.
   */
  const rejoin = (m: Membership, server: PlayerState | null) => {
    const local = loadLivePlay<GameState>(m);
    const seed = local?.state.seed ?? server?.seed ?? m.seed ?? null;
    if (seed === null || seed === undefined) return;
    const startedAt = m.startedAt ?? server?.session.startedAt ?? null;
    joined({ ...m, played: true, seed, startedAt });
    games.current += 1;
    if (local) setGame({ key: games.current, seed, resume: { gameId: local.gameId, state: local.state } });
    else if (server?.play) setGame({ key: games.current, seed, resume: { gameId: server.play.gameId, state: continueGame(CONTENT, m.settings, seed, server.play) } });
    else setGame({ key: games.current, seed });
    navigate(`/game${kept()}`);
  };

  const startHomework = (hw: PupilHomework) => {
    if (membership) return;
    setHomework(hw);
    start();
  };

  // A game belongs to the game page: leaving it (Back, or the browser's back button) ends it, and
  // the homework it was played for.
  useEffect(() => {
    if (path === "/game") return;
    if (game) setGame(null);
    if (homework) setHomework(null);
  }, [path, game, homework]);

  // Each public page's own tab title (the static HTML has it too: src/prerender.tsx).
  useEffect(() => {
    document.title = PAGE_META[path]?.title ?? DEFAULT_TITLE;
  }, [path]);

  // The top bar's Sign out: the school account's (it ends the Keycloak session and leaves for Keycloak).
  const signOutEverywhere = () => {
    if (teacher.me) baseTeacher.signOut();
    else if (auth.user || auth.session !== "none") auth.signOut();
  };

  const withBar = (page: ReactNode) => (
    <>
      <SiteHeader
        path={path}
        teacherName={teacherName}
        signedIn={Boolean(auth.user) || auth.session !== "none"}
        onSignIn={auth.modes.school ? auth.signIn : null}
        onSignOut={signOutEverywhere}
      />
      <IdleWatch on={auth.session !== "none"} />
      {!OWN_AUTH_NOTICES.has(path) && <AuthNotice auth={auth} />}
      {page}
      <SiteFooter />
    </>
  );

  if (auth.user && auth.notice) return withBar(<SignInNotice onSeen={auth.noticeSeen} />);
  if (path === "/play" || path === "/game" || path === "/host") {
    if (!auth.ready) return withBar(<Loading />);
    // Nobody new while UMS is silent, but a game already under way may be finished; a plain "off" stops it.
    const finishing = path === "/game" && game !== null && !auth.modes.answering;
    if (!auth.modes.guest && !finishing && (!auth.user || path === "/host")) return withBar(<GuestsClosed auth={auth} />);
    if (!auth.user && auth.modes.notice && !guestNoticed && path !== "/host") return withBar(<SignInNotice onSeen={() => setGuestNoticed(true)} />);
  }

  if (path === "/game") {
    // Opened directly (a reload, a bookmark): a live game in progress picks up where the player was;
    // one that isn't can't be restarted. A practice game starts afresh.
    if (!game) {
      const resume = membership?.live ? loadLivePlay<GameState>(membership) : null;
      if (resume) {
        const go = () => {
          games.current += 1;
          setGame({ key: games.current, seed: resume.state.seed, resume: { gameId: resume.gameId, state: resume.state } });
        };
        return <StartOnMount onStart={go} />;
      }
      if (membership?.live) return <Redirect to={`/play${kept()}`} />;
      return <StartOnMount onStart={start} />;
    }
    return (
      <>
      <Game
        key={game.key}
        seed={game.seed}
        resume={game.resume ?? null}
        settings={settings}
        membership={membership}
        classroom={classroom}
        homework={homework}
        saved={saved}
        auth={auth}
        onSave={update}
        onAgain={membership?.live ? () => navigate(`/play${kept()}`) : start}
        onHome={() => navigate(`/play${kept()}`)}
      />
      <IdleWatch on={auth.session !== "none"} />
      </>
    );
  }
  if (path === "/")
    return withBar(
      <Landing
        auth={auth}
        teacherName={teacherName}
        liveCode={membership?.live ? membership.code : null}
        onJoinGame={(code: string) => {
          setLink({ joinCode: code, autoJoin: true });
          navigate("/play");
        }}
      />,
    );
  // The pricing pages are gone (Leroy, 5 Dec 2026): the School Licence is the school admin's, in UMS.
  if (path === "/pricing" || path.startsWith("/pricing/")) return <Redirect to="/" />;
  if (path === "/terms") return withBar(<Terms />);
  if (path === "/privacy") return withBar(<Privacy />);
  if (path === "/refunds") return <Redirect to="/" />;
  if (path === "/contact") return withBar(<Contact />);
  if (path === "/profile") return withBar(<Profile auth={auth} teacher={teacher} saved={saved} membership={membership} classroom={classroom} />);
  if (path === "/signin") return withBar(<SignInPage auth={auth} teacher={teacher} />);
  if (path === "/host") return withBar(<HostPage settings={saved.settings} leaderboard={auth.config.leaderboard && auth.modes.quick} />);
  if (path === "/play") {
    return withBar(
      <Home
        settings={settings}
        onChange={(next: Settings) => update({ ...saved, settings: next })}
        onStart={start}
        best={saved.best}
        onClear={() => {
          if (window.confirm("Reset your best scores and the materials you've missed?")) setSaved(clearProgress(saved));
        }}
        onSaveProgress={() => downloadProgress(saved)}
        onOpenProgress={async (file) => setSaved(readProgressFile(await file.text(), saved))}
        hasProgress={hasProgress(saved)}
        auth={auth}
        membership={membership}
        joinCode={joinCode}
        autoJoin={autoJoin}
        onJoined={joined}
        onLeave={() => joined(null)}
        onStartLive={startLive}
        onRejoin={rejoin}
        classroom={classroom}
        onJoinedClass={joinedClass}
        onHomework={startHomework}
        teacherName={teacherName}
      />,
    );
  }

  if (path === "/teacher" || path.startsWith("/teacher/")) {
    if (!auth.ready || teacher.me === undefined) return withBar(<Loading />);
    if (teacher.me === null) return <Redirect to={path === "/teacher" ? "/signin" : `/signin?next=${encodeURIComponent(path)}`} />;
    return withBar(<TeacherPages path={path} teacher={teacher} auth={auth} saved={saved} />);
  }
  return withBar(<NotFound />);
}

/** Starts a practice game when the game page is opened with none running. */
function StartOnMount({ onStart }: { onStart: () => void }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    onStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Loading />;
}

/** The teacher's pages, under /teacher, for a signed-in teacher. */
function TeacherPages({ path, teacher, auth, saved }: { path: string; teacher: Teacher; auth: Auth; saved: Saved }) {
  const home = () => navigate("/teacher");
  const account = () => navigate("/teacher/account");
  const classPage = (id: string) => navigate(`/teacher/classes/${encodeURIComponent(id)}`);
  const settings = saved.settings;
  if (path === "/teacher") {
    return (
      <TeacherHome
        teacher={teacher}
        settings={settings}
        flags={auth.config.flags}
        quickGames={auth.config.leaderboard && auth.modes.quick}
        onClass={classPage}
        onClassGames={() => navigate("/host")}
        onFlags={() => navigate("/teacher/flags")}
        onAccount={account}
        onSchool={() => navigate("/teacher/school")}
      />
    );
  }
  if (path === "/teacher/account") return <Account teacher={teacher} onBack={home} />;
  if (path === "/teacher/school") return <SchoolResults teacher={teacher} onBack={home} onClass={classPage} />;
  if (path === "/teacher/flags") return <Flags auth={auth} onBack={home} />;
  // Quick games need no account: they moved to /host.
  if (path === "/teacher/quick-games" || path.startsWith("/teacher/quick-games/")) return <Redirect to="/host" />;
  let m = matchPath("/teacher/classes/:id/games/:code", path);
  if (m) {
    const id = m.id!;
    return <Board token={teacher.token} code={m.code!} onBack={() => classPage(id)} />;
  }
  m = matchPath("/teacher/classes/:id", path);
  if (m) {
    const classId = m.id!;
    return (
      <ClassView
        key={classId}
        teacher={teacher}
        classId={classId}
        settings={settings}
        onBack={home}
        onSchool={() => navigate("/teacher/school")}
        onBoard={(code) => navigate(`/teacher/classes/${encodeURIComponent(classId)}/games/${encodeURIComponent(code)}`)}
        leaderboardOn={auth.config.leaderboard}
      />
    );
  }
  return <NotFound />;
}

function Game({
  seed,
  resume = null,
  settings,
  membership,
  classroom,
  homework,
  saved,
  auth,
  onSave,
  onAgain,
  onHome,
}: {
  seed: number;
  /** A live game picked up after a refresh. */
  resume?: { gameId: string; state: GameState } | null;
  settings: Settings;
  membership: Membership | null;
  classroom: ClassMembership | null;
  homework: PupilHomework | null;
  saved: Saved;
  auth: Auth;
  onSave: (s: Saved) => void;
  onAgain: () => void;
  onHome: () => void;
}) {
  // In a live game nobody's past misses change the customers, so everyone gets the same ones.
  const live = Boolean(membership?.live);
  const startedAtMs = live && membership?.startedAt ? Date.parse(membership.startedAt) : null;
  const [state, dispatch] = useGame(settings, live ? NO_MISSES : saved.misses, seed, { startedAtMs, initial: resume?.state ?? null });
  // A live game starts from no misses, so add its misses to the ones saved before it.
  const [missesBefore] = useState(saved.misses);
  const missesNow = live ? addMisses(missesBefore, state.misses) : state.misses;
  const [result, setResult] = useState<{ newBest: boolean } | null>(null);
  const [classResult, setClassResult] = useState<ReportResult | "sending" | null>(null);
  const [gameId] = useState(() => resume?.gameId ?? crypto.randomUUID());

  // A live game is kept for this tab as it goes, so a refresh picks it up again; gone once it ends.
  useEffect(() => {
    // Not for someone signed in: their work is only on the server (design rule 33), and Rejoin carries on from it.
    if (!live || !membership || auth.user) return;
    saveLivePlay(state.phase === "end" ? null : { code: membership.code, playerId: membership.playerId, gameId, state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.answers.length, state.matId, state.tab]);
  const [reporter] = useState(() => (membership ? createReporter(membership, gameId) : null));
  // A pupil in a class: every game is recorded for their teacher, with the settings it was played
  // with, and the homework it was played for.
  const [classReporter] = useState(() =>
    classroom
      ? createProgressReporter(
          classPlayUrl(classroom, gameId),
          auth.userToken,
          homework ? { settings, homework: homework.id } : { settings, session: membership?.code ?? null },
        )
      : null,
  );
  const key = bestKey(state.settings);

  // In a class game, report the takings after every customer so the teacher's board stays live.
  const finished = state.phase === "end";
  useEffect(() => {
    if (!classReporter) return;
    const full = fullSoFar(state);
    // Each answer with its job's material type, for the school licence's results by material type.
    const answers = state.answers.map((a) => ({
      j: a.jobId,
      m: a.matId,
      c: jobCategory(CONTENT, a.jobId) ?? "other",
      o: a.outcome,
    }));
    void classReporter.send({
      money: state.money,
      served: servedSoFar(state),
      full,
      finished,
      answers,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.answers.length, finished]);
  useEffect(() => {
    if (!reporter) return;
    const full = fullSoFar(state);
    if (finished) setClassResult("sending");
    void reporter
      .send({
        money: state.money,
        served: servedSoFar(state),
        full,
        finished,
      })
      .then((r) => {
        if (r && (finished || !r.ok)) setClassResult(r);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.answers.length, finished]);

  // Save misses as the pupil goes, so leaving mid-game still helps the next one.
  useEffect(() => {
    if (state.misses !== (live ? NO_MISSES : saved.misses) && state.phase !== "end") onSave({ ...saved, misses: missesNow });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.misses]);

  // Record the finished game once (for this visit; the player can save it to a file).
  useEffect(() => {
    if (state.phase !== "end" || result) return;
    const sum = summarise(state);
    const prev = saved.best[key] ?? 0;
    const newBest = sum.served > 0 && sum.money > prev;
    const { revise: _revise, ...rest } = sum;
    onSave({
      ...saved,
      misses: missesNow,
      best: newBest ? { ...saved.best, [key]: sum.money } : saved.best,
      history: [
        {
          ...rest,
          at: new Date().toISOString(),
          minutes: state.settings.mode === "timed" ? state.settings.minutes : null,
          contentVersion: CONTENT.meta.contentVersion,
        },
        ...saved.history,
      ],
    });
    setResult({ newBest });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  if (state.phase === "end") {
    const sum = summarise(state);
    // Played to its end (the server checks the same): the day's 8 customers or out of stars, or the clock ran out.
    const counted = state.settings.mode === "day" ? sum.served >= DAY_LENGTH || state.stars <= 0 : state.endedBy === "time";
    const homeworkNote = homework
      ? counted
        ? `This game counts towards your homework${homework.title ? `: ${homework.title}` : ""}.`
        : "You stopped before the end, so this game doesn't count towards your homework. Play it to the end to count it."
      : null;
    return (
      <Summary summary={sum} newBest={result?.newBest ?? false} classResult={classResult} homeworkNote={homeworkNote} onAgain={onAgain} onHome={onHome} />
    );
  }
  return <Play state={state} dispatch={dispatch} best={saved.best[key] ?? 0} canFlag={auth.config.flags} />;
}
