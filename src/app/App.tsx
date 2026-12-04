import { useEffect, useRef, useState, type ReactNode } from "react";
import { CONTENT, jobCategory } from "../content";
import { DAY_LENGTH, summarise, type Settings } from "../engine/game";
import type { Misses } from "../engine";
import { CALLBACK_PATH } from "../auth/dino";
import { useAuth, type Auth } from "../auth/useAuth";
import { buildPayload, sendResult, type SendOutcome } from "../results/callback";
import { classPlayUrl, loadClassMembership, saveClassMembership, type ClassMembership, type PupilHomework } from "../results/classroom";
import { createProgressReporter, createReporter, loadMembership, saveMembership, type Membership, type ReportResult } from "../results/leaderboard";
import { Account } from "../teacher/Account";
import { Admin } from "../teacher/Admin";
import { ClassView } from "../teacher/ClassView";
import { SchoolResults } from "../teacher/SchoolResults";
import { DeviceSettings } from "../teacher/DeviceSettings";
import { ResetPassword, SignInPage, SignUpPage } from "../teacher/SignIn";
import { TeacherHome } from "../teacher/TeacherHome";
import { useTeacher, type Teacher } from "../teacher/useTeacher";
import { Board, ClassGames } from "./ClassGames";
import { isAllowedCallbackUrl } from "./config";
import { Flags } from "./Flags";
import { GroupPicker, Home } from "./Home";
import { Landing } from "./Landing";
import { Contact, Privacy, Refunds, Terms } from "./Legal";
import { DEFAULT_TITLE, PAGE_META } from "./pageMeta";
import { PupilsPlan, SchoolLicencePlan, TeacherFreePlan, TeacherPaidPlan } from "./PlanPages";
import { Pricing } from "./Pricing";
import { Profile } from "./Profile";
import { JoinPage } from "./JoinPage";
import { Link, matchPath, navigate, usePath } from "./router";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";
import { Play } from "./Play";
import { Summary } from "./Summary";
import { bestKey, clearProgress, load, save, type Saved } from "./storage";
import { useGame } from "./useGame";

const NO_MISSES: Misses = {};

function addMisses(a: Misses, b: Misses): Misses {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
  return out;
}

/**
 * Reads the parameters a link can carry, once, before the first page is drawn, and takes them out of
 * the address bar: a class code (`?join=K7QM2X`, from a class link) and a password-reset token
 * (`/reset-password?token=…`, or the older `/?reset=…`). Old links to `/` with a class code now
 * open the Play page, and old reset links the reset page.
 */
function takeLinkParams(): { joinCode: string; resetToken: string } {
  const url = new URL(window.location.href);
  const joinCode = (url.searchParams.get("join") ?? "").slice(0, 12);
  const resetToken = (url.searchParams.get("reset") ?? (url.pathname === "/reset-password" ? url.searchParams.get("token") : null) ?? "").slice(0, 200);
  url.searchParams.delete("join");
  url.searchParams.delete("reset");
  if (url.pathname === "/reset-password") url.searchParams.delete("token");
  if (joinCode && url.pathname === "/") url.pathname = "/play";
  if (resetToken) url.pathname = "/reset-password";
  const next = url.pathname + url.search + url.hash;
  if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.replaceState(null, "", next);
  return { joinCode, resetToken };
}

/** The query kept between the Play page and the game page, so `?seed=` lasts for every game. */
const kept = () => window.location.search;

/** `?seed=123` makes games repeatable (for tests); otherwise each game is random. */
function seedFor(gameNo: number): number {
  const fixed = Number(new URLSearchParams(window.location.search).get("seed"));
  return Number.isFinite(fixed) && fixed > 0 ? fixed + gameNo : Math.floor(Math.random() * 2 ** 31);
}

/** The callback URL in use: the teacher's override on this device, else config.json. */
export function effectiveCallbackUrl(saved: Saved, auth: Auth): string {
  const url = saved.callbackUrl || auth.config.callbackUrl;
  return url && isAllowedCallbackUrl(url) ? url : "";
}

/** Pages that already show sign-in problems and the group picker themselves. */
const OWN_AUTH_NOTICES = new Set(["/", "/play", "/signin", "/signup", "/join"]);

/** On every other page: a sign-in that failed or ended says so, and someone in several groups picks one. */
function AuthNotice({ auth }: { auth: Auth }) {
  if (!auth.ready || (!auth.error && !auth.groupChoice)) return null;
  return (
    <div className="wrap authnotice">
      {auth.error && (
        <p className="notice" role="alert">
          {auth.providerName === "DINO" ? "DINO sign-in didn't work: " : ""}
          {auth.error}{" "}
          {!auth.user && auth.provider && (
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
  const [{ joinCode, resetToken }] = useState(takeLinkParams);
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
  const [game, setGame] = useState<{ key: number; seed: number } | null>(null);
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

  // The top bar's Sign out: every sign-in on this device. Under UMS the teacher's sign-out is the
  // school account's (it ends the Keycloak session and leaves for Keycloak); under DINO a teacher
  // signed in with DINO is also signed out of DINO, and an email teacher's token is revoked.
  const signOutEverywhere = () => {
    const ums = auth.provider === "ums";
    if (teacher.me) baseTeacher.signOut();
    if ((auth.user || auth.session !== "none") && !(ums && teacher.me)) auth.signOut();
    if (!ums) navigate("/");
  };

  const withBar = (page: ReactNode) => (
    <>
      <SiteHeader
        path={path}
        teacherName={teacherName}
        signedIn={Boolean(auth.user) || auth.session !== "none"}
        onSignIn={auth.provider === "ums" ? auth.signIn : undefined}
        onSignOut={signOutEverywhere}
      />
      {!OWN_AUTH_NOTICES.has(path) && <AuthNotice auth={auth} />}
      {page}
      <SiteFooter />
    </>
  );

  if (path === "/game") {
    if (!game) {
      // Opened directly (a reload, a bookmark): a live game can't be restarted, a practice game can.
      if (membership?.live) return <Redirect to={`/play${kept()}`} />;
      return <StartOnMount onStart={start} />;
    }
    return (
      <Game
        key={game.key}
        seed={game.seed}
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
    );
  }
  if (path === CALLBACK_PATH) return <Loading />; // DINO's sign-in coming back; useAuth moves on
  if (path === "/") return withBar(<Landing auth={auth} teacherName={teacherName} />);
  const umsBilling = auth.config.authProvider === "ums";
  if (path === "/pricing") return withBar(<Pricing quoteEmail={auth.config.quoteEmail} signedIn={Boolean(teacherName)} pupilSignedIn={Boolean(auth.user) && teacher.me === null} teacher={teacher} umsBilling={umsBilling} />);
  if (path === "/pricing/pupils") return withBar(<PupilsPlan />);
  if (path === "/pricing/teacher-free") return withBar(<TeacherFreePlan signedIn={Boolean(teacherName)} />);
  if (path === "/pricing/teacher-paid") return withBar(<TeacherPaidPlan signedIn={Boolean(teacherName)} teacher={teacher} umsBilling={umsBilling} />);
  if (path === "/pricing/school-licence")
    return withBar(<SchoolLicencePlan signedIn={Boolean(teacherName)} quoteEmail={auth.config.quoteEmail} teacher={teacher} umsBilling={umsBilling} />);
  if (path === "/terms") return withBar(<Terms />);
  if (path === "/privacy") return withBar(<Privacy />);
  if (path === "/refunds") return withBar(<Refunds />);
  if (path === "/contact") return withBar(<Contact />);
  if (path === "/profile") return withBar(<Profile auth={auth} teacher={teacher} saved={saved} membership={membership} classroom={classroom} />);
  if (path === "/signin") return withBar(<SignInPage auth={auth} teacher={teacher} />);
  if (path === "/join") return withBar(<JoinPage auth={auth} />);
  if (path === "/signup") return withBar(<SignUpPage auth={auth} teacher={teacher} />);
  if (path === "/reset-password") return withBar(<ResetPassword token={resetToken} onDone={() => navigate("/signin")} />);
  if (path === "/play") {
    return withBar(
      <Home
        settings={settings}
        onChange={(next: Settings) => update({ ...saved, settings: next })}
        onStart={start}
        best={saved.best}
        onClear={() => {
          if (window.confirm("Reset your best scores and the materials you've missed on this device?")) setSaved(clearProgress(saved));
        }}
        auth={auth}
        sendsResults={Boolean(effectiveCallbackUrl(saved, auth) && (auth.startupToken || (auth.provider === "dino" && auth.user)))}
        membership={membership}
        joinCode={joinCode}
        onJoined={joined}
        onLeave={() => joined(null)}
        onStartLive={startLive}
        classroom={classroom}
        onJoinedClass={joinedClass}
        onLeaveClass={() => joinedClass(null)}
        onHomework={startHomework}
        teacherName={teacherName}
      />,
    );
  }

  if (path === "/teacher" || path.startsWith("/teacher/")) {
    if (!auth.ready || teacher.me === undefined) return withBar(<Loading />);
    if (teacher.me === null) return <Redirect to={path === "/teacher" ? "/signin" : `/signin?next=${encodeURIComponent(path)}`} />;
    return withBar(<TeacherPages path={path} teacher={teacher} auth={auth} saved={saved} onSave={update} />);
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
function TeacherPages({ path, teacher, auth, saved, onSave }: { path: string; teacher: Teacher; auth: Auth; saved: Saved; onSave: (s: Saved) => void }) {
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
        leaderboard={auth.config.leaderboard}
        onClass={classPage}
        onClassGames={() => navigate("/teacher/quick-games")}
        onFlags={() => navigate("/teacher/flags")}
        onAccount={account}
        onAdmin={() => navigate("/teacher/admin")}
        onSchool={() => navigate("/teacher/school")}
        deviceSettings={<DeviceSettings value={saved.callbackUrl} fallback={auth.config.callbackUrl} onChange={(callbackUrl) => onSave({ ...saved, callbackUrl })} />}
      />
    );
  }
  if (path === "/teacher/account") return <Account teacher={teacher} onBack={home} />;
  if (path === "/teacher/admin") return <Admin teacher={teacher} onBack={home} />;
  if (path === "/teacher/school") return <SchoolResults teacher={teacher} onBack={home} onClass={classPage} />;
  if (path === "/teacher/flags") return <Flags auth={auth} onBack={home} />;
  if (path === "/teacher/quick-games") {
    return <ClassGames token={teacher.token} settings={settings} onBoard={(code) => navigate(`/teacher/quick-games/${encodeURIComponent(code)}`)} onBack={home} />;
  }
  let m = matchPath("/teacher/quick-games/:code", path);
  if (m) return <Board token={teacher.token} code={m.code!} onBack={() => navigate("/teacher/quick-games")} />;
  m = matchPath("/teacher/classes/:id/games/:code", path);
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
        onAccount={account}
        onBoard={(code) => navigate(`/teacher/classes/${encodeURIComponent(classId)}/games/${encodeURIComponent(code)}`)}
        leaderboardOn={auth.config.leaderboard}
      />
    );
  }
  return <NotFound />;
}

function Game({
  seed,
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
  const [state, dispatch] = useGame(settings, live ? NO_MISSES : saved.misses, seed);
  // A live game starts from no misses, so add its misses to the ones saved before it.
  const [missesBefore] = useState(saved.misses);
  const missesNow = live ? addMisses(missesBefore, state.misses) : state.misses;
  const [result, setResult] = useState<{ newBest: boolean } | null>(null);
  const [sent, setSent] = useState<SendOutcome | "sending" | null>(null);
  const [classResult, setClassResult] = useState<ReportResult | "sending" | null>(null);
  const startedAt = useRef(new Date());
  const [gameId] = useState(() => crypto.randomUUID());
  const [reporter] = useState(() => (membership ? createReporter(membership, gameId) : null));
  // A pupil in a class: every game is recorded for their teacher, with the settings it was played
  // with, and the homework it was played for.
  const [classReporter] = useState(() =>
    classroom
      ? createProgressReporter(
          classPlayUrl(classroom, gameId),
          classroom.pupilToken,
          homework ? { settings, homework: homework.id } : { settings, session: membership?.code ?? null },
        )
      : null,
  );
  const key = bestKey(state.settings);

  // In a class game, report the takings after every customer so the teacher's board stays live.
  const finished = state.phase === "end";
  useEffect(() => {
    if (!classReporter) return;
    const full = state.answers.filter((a) => a.outcome === "full").length;
    // Each answer with its job's material type, for the school licence's results by material type.
    const answers = state.answers.map((a) => ({
      j: a.jobId,
      m: a.matId,
      c: jobCategory(CONTENT, a.jobId) ?? "other",
      o: a.outcome,
    }));
    void classReporter.send({
      money: state.money,
      served: state.answers.length,
      full,
      finished,
      answers,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.answers.length, finished]);
  useEffect(() => {
    if (!reporter) return;
    const full = state.answers.filter((a) => a.outcome === "full").length;
    if (finished) setClassResult("sending");
    void reporter
      .send({
        money: state.money,
        served: state.answers.length,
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

  // Record the finished game once, and send it to the callback URL when there is one.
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

    const url = effectiveCallbackUrl(saved, auth);
    if (!url || sum.served === 0) return;
    setSent("sending");
    void (async () => {
      const token = await auth.callbackToken();
      if (!token) return setSent(null);
      const payload = buildPayload(state, CONTENT.meta.contentVersion, startedAt.current, new Date(), crypto.randomUUID());
      setSent(await sendResult(url, token, payload));
    })();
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
      <Summary summary={sum} newBest={result?.newBest ?? false} sent={sent} classResult={classResult} homeworkNote={homeworkNote} onAgain={onAgain} onHome={onHome} />
    );
  }
  return <Play state={state} dispatch={dispatch} best={saved.best[key] ?? 0} canFlag={auth.config.flags} />;
}
