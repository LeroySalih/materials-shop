import { useEffect, useRef, useState } from "react";
import { CONTENT } from "../content";
import { summarise, type Settings } from "../engine/game";
import type { Misses } from "../engine";
import { useAuth, type Auth } from "../auth/useAuth";
import { buildPayload, sendResult, type SendOutcome } from "../results/callback";
import { classPlayUrl, loadClassMembership, saveClassMembership, type ClassMembership } from "../results/classroom";
import { createProgressReporter, createReporter, loadMembership, saveMembership, type Membership, type ReportResult } from "../results/leaderboard";
import { Account } from "../teacher/Account";
import { Admin } from "../teacher/Admin";
import { ClassView } from "../teacher/ClassView";
import { ResetPassword, TeacherSignIn } from "../teacher/SignIn";
import { TeacherHome } from "../teacher/TeacherHome";
import { useTeacher } from "../teacher/useTeacher";
import { Board, ClassGames } from "./ClassGames";
import { isAllowedCallbackUrl } from "./config";
import { Flags } from "./Flags";
import { Home } from "./Home";
import { Play } from "./Play";
import { Study } from "./Study";
import { Summary } from "./Summary";
import { bestKey, clearProgress, load, save, type Saved } from "./storage";
import { useGame } from "./useGame";

const NO_MISSES: Misses = {};

function addMisses(a: Misses, b: Misses): Misses {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
  return out;
}

type Screen =
  | { name: "home" }
  | { name: "study" }
  | { name: "flags" }
  | { name: "classes" }
  | { name: "board"; code: string; classId?: string }
  | { name: "teacher" }
  | { name: "class"; id: string }
  | { name: "account" }
  | { name: "admin" }
  | { name: "reset"; token: string }
  | { name: "game"; key: number; seed: number };

/** A class code in the game link, `?join=K7QM2X`, read once and taken out of the address bar. */
function takeJoinCode(): string {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("join") ?? "";
  if (code) {
    url.searchParams.delete("join");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return code.slice(0, 12);
}

/** A password-reset link, `?reset=<token>`, read once and taken out of the address bar. */
function takeResetToken(): string {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("reset") ?? "";
  if (token) {
    url.searchParams.delete("reset");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return token.slice(0, 200);
}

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

export function App() {
  const auth = useAuth();
  const teacher = useTeacher(auth);
  const [saved, setSaved] = useState<Saved>(load);
  const [screen, setScreen] = useState<Screen>(() => {
    const token = takeResetToken();
    return token ? { name: "reset", token } : { name: "home" };
  });
  const [membership, setMembership] = useState<Membership | null>(loadMembership);
  const [classroom, setClassroom] = useState<ClassMembership | null>(loadClassMembership);
  const [joinCode] = useState(takeJoinCode);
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
  const settings = membership?.settings ?? classroom?.settings ?? saved.settings;
  const home = () => setScreen({ name: "home" });
  const teacherArea = () => setScreen({ name: "teacher" });

  const update = (next: Saved) => {
    setSaved(next);
    save(next);
  };
  const start = () => {
    games.current += 1;
    setScreen({ name: "game", key: games.current, seed: seedFor(games.current) });
  };
  /** A live game: everyone gets the teacher's seed, so the same customers. One game each. */
  const startLive = (m: Membership) => {
    if (!m.seed) return;
    joined({ ...m, played: true });
    games.current += 1;
    setScreen({ name: "game", key: games.current, seed: m.seed });
  };

  if (screen.name === "study") return <Study onBack={() => setScreen({ name: "home" })} misses={saved.misses} />;
  if (screen.name === "flags") return <Flags auth={auth} onBack={() => setScreen({ name: "home" })} />;
  if (screen.name === "reset") return <ResetPassword token={screen.token} onDone={teacherArea} />;
  if (["teacher", "class", "account", "admin", "classes", "board"].includes(screen.name)) {
    if (teacher.me === undefined) {
      return (
        <main className="wrap">
          <p role="status">Loading…</p>
        </main>
      );
    }
    if (teacher.me === null) {
      return <TeacherSignIn auth={auth} onSignedIn={(t, m) => (teacher.signedIn(t, m), teacherArea())} onBack={home} />;
    }
  }
  if (screen.name === "teacher") {
    return (
      <TeacherHome
        teacher={teacher}
        settings={saved.settings}
        flags={auth.config.flags}
        leaderboard={auth.config.leaderboard}
        onClass={(id) => setScreen({ name: "class", id })}
        onClassGames={() => setScreen({ name: "classes" })}
        onFlags={() => setScreen({ name: "flags" })}
        onAccount={() => setScreen({ name: "account" })}
        onAdmin={() => setScreen({ name: "admin" })}
        onBack={home}
      />
    );
  }
  if (screen.name === "class") {
    const classId = screen.id;
    return (
      <ClassView
        teacher={teacher}
        classId={classId}
        settings={saved.settings}
        onBack={teacherArea}
        onAccount={() => setScreen({ name: "account" })}
        onBoard={(code) => setScreen({ name: "board", code, classId })}
        leaderboardOn={auth.config.leaderboard}
      />
    );
  }
  if (screen.name === "account") return <Account teacher={teacher} onBack={teacherArea} />;
  if (screen.name === "admin") return <Admin teacher={teacher} onBack={teacherArea} />;
  if (screen.name === "classes") {
    return <ClassGames token={teacher.token} settings={saved.settings} onBoard={(code) => setScreen({ name: "board", code })} onBack={teacherArea} />;
  }
  if (screen.name === "board") {
    const back = screen.classId;
    return <Board token={teacher.token} code={screen.code} onBack={() => setScreen(back ? { name: "class", id: back } : { name: "classes" })} />;
  }
  if (screen.name === "game") {
    return (
      <Game
        key={screen.key}
        seed={screen.seed}
        settings={settings}
        membership={membership}
        classroom={classroom}
        saved={saved}
        auth={auth}
        onSave={update}
        onAgain={membership?.live ? home : start}
        onHome={() => setScreen({ name: "home" })}
      />
    );
  }
  return (
    <Home
      settings={settings}
      onChange={(next: Settings) => update({ ...saved, settings: next })}
      onStart={start}
      onStudy={() => setScreen({ name: "study" })}
      onFlags={() => setScreen({ name: "flags" })}
      best={saved.best}
      onClear={() => {
        if (window.confirm("Reset your best scores and the materials you've missed on this device?")) setSaved(clearProgress(saved));
      }}
      auth={auth}
      callbackUrl={saved.callbackUrl}
      defaultCallbackUrl={auth.config.callbackUrl}
      onCallbackUrl={(callbackUrl) => update({ ...saved, callbackUrl })}
      sendsResults={Boolean(effectiveCallbackUrl(saved, auth) && (auth.startupToken || (auth.provider === "dino" && auth.user)))}
      membership={membership}
      joinCode={joinCode}
      onJoined={joined}
      onLeave={() => joined(null)}
      onStartLive={startLive}
      classroom={classroom}
      onJoinedClass={joinedClass}
      onLeaveClass={() => joinedClass(null)}
      onTeacher={teacherArea}
      teacherName={teacher.me ? teacher.me.name || "Teacher" : null}
    />
  );
}

function Game({
  seed,
  settings,
  membership,
  classroom,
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
  // A pupil in a class: every game is recorded for their teacher, with the settings it was played with.
  const [classReporter] = useState(() =>
    classroom ? createProgressReporter(classPlayUrl(classroom, gameId), classroom.pupilToken, { settings, session: membership?.code ?? null }) : null,
  );
  const key = bestKey(state.settings);

  // In a class game, report the takings after every customer so the teacher's board stays live.
  const finished = state.phase === "end";
  useEffect(() => {
    if (!classReporter) return;
    const full = state.answers.filter((a) => a.outcome === "full").length;
    void classReporter.send({ money: state.money, served: state.answers.length, full, finished });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.answers.length, finished]);
  useEffect(() => {
    if (!reporter) return;
    const full = state.answers.filter((a) => a.outcome === "full").length;
    if (finished) setClassResult("sending");
    void reporter.send({ money: state.money, served: state.answers.length, full, finished }).then((r) => {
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
    return (
      <Summary
        summary={summarise(state)}
        newBest={result?.newBest ?? false}
        sent={sent}
        classResult={classResult}
        onAgain={onAgain}
        onHome={onHome}
      />
    );
  }
  return <Play state={state} dispatch={dispatch} best={saved.best[key] ?? 0} canFlag={auth.config.flags} />;
}
