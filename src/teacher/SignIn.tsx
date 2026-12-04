// Teachers sign in with an email and password (or DINO, for Leroy's school), make a free account, or reset a forgotten password by email. With AUTH_PROVIDER=ums all of that is
// replaced by the school account: one Sign in button; Keycloak's page has "Forgot password?".
import { useEffect, useId, useRef, useState } from "react";
import type { Auth } from "../auth/useAuth";
import { GroupPicker } from "../app/Home";
import { Link, navigate, safeNext } from "../app/router";
import { forgotPassword, resetPassword, signIn, signUp } from "./api";
import type { Teacher } from "./useTeacher";

type Mode = "signin" | "signup" | "forgot";

/** Where to go after signing in: `?next=` when it is a page of this site. */
function nextPage(): string | null {
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}

/**
 * Once someone is signed in, the sign-in and sign-up pages send them on: a teacher to the page they
 * asked for (or their teacher page), a pupil to the game, unless they were trying to reach a
 * teacher page, when they are told why they can't.
 */
function useSignedInRedirect(auth: Auth, teacher: Teacher): { notTeacher: boolean } {
  const next = nextPage();
  const wantsTeacher = Boolean(next?.startsWith("/teacher"));
  useEffect(() => {
    if (teacher.me) navigate(next ?? "/teacher", { replace: true });
    else if (teacher.me === null && auth.user && !auth.groupChoice && !wantsTeacher) navigate(next ?? "/play", { replace: true });
  }, [teacher.me, auth.user, auth.groupChoice, next, wantsTeacher]);
  return { notTeacher: teacher.me === null && Boolean(auth.user) && wantsTeacher };
}

export function SignInPage({ auth, teacher }: { auth: Auth; teacher: Teacher }) {
  const { notTeacher } = useSignedInRedirect(auth, teacher);
  if (auth.provider === "ums") return <SchoolAccountSignIn auth={auth} notTeacher={notTeacher} signUp={false} />;
  return <EmailSignIn auth={auth} teacher={teacher} initial="signin" notTeacher={notTeacher} />;
}

export function SignUpPage({ auth, teacher }: { auth: Auth; teacher: Teacher }) {
  const { notTeacher } = useSignedInRedirect(auth, teacher);
  if (auth.provider === "ums") return <SchoolAccountSignIn auth={auth} notTeacher={notTeacher} signUp />;
  return <EmailSignIn auth={auth} teacher={teacher} initial="signup" notTeacher={notTeacher} />;
}

function AgreeNote({ action }: { action: string }) {
  return (
    <p className="hint">
      {action} you agree to the <Link to="/terms">terms of service</Link>. The <Link to="/privacy">privacy notice</Link> says what we keep about you
      and your pupils.
    </p>
  );
}

function NotTeacher({ auth }: { auth: Auth }) {
  return (
    <p className="notice" role="status">
      You're signed in{auth.user?.name ? ` as ${auth.user.name}` : ""}
      {auth.user?.group ? ` at ${auth.user.group}` : ""}, but not as a teacher, so you can't open the teacher page. Ask your school to add
      you as a teacher{auth.groups.length > 1 ? ", or pick another group on the Play page" : ""}. <Link to="/play">Play the game</Link>
    </p>
  );
}

/**
 * With AUTH_PROVIDER=ums: one Sign in button; on /signup, Create a teacher account too, which opens
 * Keycloak's registration page and has UMS make the new teacher's own group (docs/UMS-LOGIN.md).
 * Keycloak resets passwords.
 */
function SchoolAccountSignIn({ auth, notTeacher, signUp }: { auth: Auth; notTeacher: boolean; signUp: boolean }) {
  const next = nextPage();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="ums-signin-h">
        <h1 id="ums-signin-h" ref={heading} tabIndex={-1}>
          {signUp ? "Create a teacher account" : "Sign in"}
        </h1>
        {auth.groupChoice ? (
          <GroupPicker auth={auth} groups={auth.groupChoice} />
        ) : notTeacher ? (
          <NotTeacher auth={auth} />
        ) : signUp ? (
          <>
            <p>
              Create your teacher account on the mr-salih.org sign-up page: your name and email, then confirm your email with the link we send and choose a
              password. You come straight back here, signed in, on <b>Teacher Free</b>: one class of up to 30 pupils, live class games and the game leaderboard, with
              no card and no time limit.{" "}
              {next?.startsWith("/pricing/") ? "Then start the free trial or buy here." : <Link to="/pricing">More classes</Link>}
            </p>
            <p className="hint">
              Already have a school account (DINO, or from your school)? <b>Sign in</b> with it instead. Pupils don't make an account here: they play free as
              guests, or join their class with the code or link their teacher gives them.
            </p>
            <AgreeNote action="By creating an account" />
          </>
        ) : (
          <p className="hint">
            Teachers and pupils sign in with their school account. Forgotten your password? Use "Forgot password?" on the sign-in page.
            Pupils don't have to sign in: they can play as guests, and join their class with the code or link from their teacher.
          </p>
        )}
        {auth.error && (
          <p className="notice" role="alert">
            {auth.error}
          </p>
        )}
        <div className="row">
          {!auth.user && !auth.groupChoice && signUp && (
            <>
              <button type="button" className="btn" onClick={() => auth.signUpTeacher(next ?? "/teacher")} disabled={auth.signingIn}>
                {auth.signingIn ? "Opening sign-up…" : "Create a teacher account"}
              </button>
              <button type="button" className="btn ghost" onClick={auth.signIn} disabled={auth.signingIn}>
                Sign in
              </button>
            </>
          )}
          {!auth.user && !auth.groupChoice && !signUp && (
            <>
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                {auth.signingIn ? "Opening sign-in…" : "Sign in"}
              </button>
              <button type="button" className="btn ghost" onClick={auth.signInWithCard} disabled={auth.signingIn}>
                Sign in with a pupil card
              </button>
              <Link to="/join" className="btn ghost">
                Join your class
              </Link>
            </>
          )}
          <Link to="/play" className="btn ghost">
            Play without signing in
          </Link>
        </div>
        <p className="hint">
          {signUp ? (
            <>
              Already using it? <Link to="/signin">Sign in</Link>
            </>
          ) : (
            <>
              New teacher? <Link to="/signup">Create a teacher account</Link>
            </>
          )}
        </p>
      </section>
    </main>
  );
}

/** Teachers sign in with an email and password (or DINO, for Leroy's school), or make an account. */
function EmailSignIn({ auth, teacher, initial, notTeacher }: { auth: Auth; teacher: Teacher; initial: "signin" | "signup"; notTeacher: boolean }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => setMode(initial), [initial]);
  useEffect(() => heading.current?.focus(), [mode]);

  const go = (m: Mode) => {
    setError(null);
    setMessage(null);
    // Sign-in and sign-up are pages of their own; the password reset stays on the sign-in page.
    if (m === "forgot" || m === initial) return setMode(m);
    const next = new URLSearchParams(window.location.search).get("next");
    navigate(`/${m === "signup" ? "signup" : "signin"}${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode === "forgot") setMessage((await forgotPassword(email)).message);
      else {
        const r = mode === "signup" ? await signUp(email, password, name) : await signIn(email, password);
        teacher.signedIn(r.token, r.me); // the page then moves on to the teacher page
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const title = { signin: "Teacher sign-in", signup: "Sign up free", forgot: "Reset your password" }[mode];
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <h1 id={`${id}-h`} ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {notTeacher && <NotTeacher auth={auth} />}
        {mode === "signup" ? (
          <p className="hint">
            Free for one class of up to 30 pupils, with every pupil's games and live class leaderboards. No card needed. Pupils always
            play free. <Link to="/pricing">See the plans</Link>
          </p>
        ) : mode === "signin" ? (
          <p className="hint">
            Pupils don't need an account: they <Link to="/play">play straight away</Link> and join your class with its code.
          </p>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {mode === "signup" && (
            <label className="field">
              Your name (pupils see it as "Kim L.")
              <input value={name} autoComplete="name" maxLength={80} onChange={(e) => setName(e.target.value)} required />
            </label>
          )}
          <label className="field">
            Email
            <input type="email" value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} required />
          </label>
          {mode !== "forgot" && (
            <label className="field">
              Password{mode === "signup" ? " (at least 8 characters)" : ""}
              <input
                type="password"
                value={password}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                minLength={mode === "signup" ? 8 : undefined}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
          )}
          {mode === "signup" && <AgreeNote action="By making an account" />}
          <div className="row">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Please wait…" : mode === "signup" ? "Make my free account" : mode === "signin" ? "Sign in" : "Email me a reset link"}
            </button>
          </div>
        </form>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="sent sent" role="status">
            {message}
          </p>
        )}
        <p className="row">
          {mode !== "signin" && (
            <button type="button" className="linkbtn" onClick={() => go("signin")}>
              I have an account: sign in
            </button>
          )}
          {mode !== "signup" && (
            <button type="button" className="linkbtn" onClick={() => go("signup")}>
              New teacher? Sign up free
            </button>
          )}
          {mode === "signin" && (
            <button type="button" className="linkbtn" onClick={() => go("forgot")}>
              Forgot your password?
            </button>
          )}
        </p>
        {auth.config.dinoOrigin && !auth.user && (
          <p className="hint">
            At a school that uses DINO? Teachers and pupils can{" "}
            <button type="button" className="linkbtn" onClick={auth.signIn} disabled={auth.signingIn}>
              {auth.signingIn ? "Opening DINO…" : "Sign in with DINO"}
            </button>
          </p>
        )}
        {auth.error && (
          <p className="notice" role="alert">
            DINO sign-in didn't work: {auth.error}
          </p>
        )}
      </section>
    </main>
  );
}

export function ResetPassword({ token, onDone }: { token: string; onDone: () => void }) {
  if (!token) {
    return (
      <main className="wrap">
        <section className="panel" aria-labelledby="reset-h">
          <h1 id="reset-h">Choose a new password</h1>
          <p className="notice" role="status">
            This reset link has been used or is incomplete. Ask for a new one from <Link to="/signin">the sign-in page</Link>.
          </p>
        </section>
      </main>
    );
  }
  return <ResetPasswordForm token={token} onDone={onDone} />;
}

function ResetPasswordForm({ token, onDone }: { token: string; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="reset-h">
        <h1 id="reset-h">Choose a new password</h1>
        {done ? (
          <>
            <p role="status">Your password has been changed. Sign in with it now.</p>
            <button type="button" className="btn" onClick={onDone}>
              Sign in
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              resetPassword(token, password)
                .then(() => setDone(true))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "That didn't work."))
                .finally(() => setBusy(false));
            }}
          >
            <label className="field">
              New password (at least 8 characters)
              <input type="password" value={password} autoComplete="new-password" minLength={8} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <div className="row">
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving…" : "Save my new password"}
              </button>
              <button type="button" className="btn ghost" onClick={onDone}>
                Cancel
              </button>
            </div>
            {error && (
              <p className="notice" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </section>
    </main>
  );
}
