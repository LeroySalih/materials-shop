// Teachers sign in with an email and password (or DINO, for Leroy's school), make an account with
// a 30-day free trial, or reset a forgotten password by email. With AUTH_PROVIDER=ums all of that is
// replaced by the school account: one Sign in button; Keycloak's page has "Forgot password?".
import { useEffect, useId, useRef, useState } from "react";
import type { Auth } from "../auth/useAuth";
import { forgotPassword, resetPassword, signIn, signUp, type Me } from "./api";

type Mode = "signin" | "signup" | "forgot";

export function TeacherSignIn({ auth, onSignedIn, onBack }: { auth: Auth; onSignedIn: (token: string, me: Me) => void; onBack: () => void }) {
  if (auth.provider === "ums") return <SchoolAccountSignIn auth={auth} onBack={onBack} />;
  return <EmailSignIn auth={auth} onSignedIn={onSignedIn} onBack={onBack} />;
}

function SchoolAccountSignIn({ auth, onBack }: { auth: Auth; onBack: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const signedInNotTeacher = Boolean(auth.user);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="ums-signin-h">
        <h2 id="ums-signin-h" ref={heading} tabIndex={-1}>
          Teacher sign-in
        </h2>
        {signedInNotTeacher ? (
          <p className="notice" role="status">
            You're signed in{auth.user?.group ? ` to ${auth.user.group}` : ""}, but not as a teacher there. Ask your school to add you as a
            teacher{auth.groups.length > 1 ? ", or pick another group on the start screen" : ""}.
          </p>
        ) : (
          <p className="hint">
            Sign in with your school account. Forgotten your password? Use "Forgot password?" on the sign-in page. Pupils don't need to
            sign in: they can play as guests and join your class with its code.
          </p>
        )}
        {auth.error && (
          <p className="notice" role="alert">
            {auth.error}
          </p>
        )}
        <div className="row">
          {!signedInNotTeacher && (
            <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
              {auth.signingIn ? "Opening sign-in…" : "Sign in"}
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onBack}>
            Back to the start
          </button>
        </div>
      </section>
    </main>
  );
}

function EmailSignIn({ auth, onSignedIn, onBack }: { auth: Auth; onSignedIn: (token: string, me: Me) => void; onBack: () => void }) {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  useEffect(() => heading.current?.focus(), [mode]);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
    setMessage(null);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      if (mode === "forgot") setMessage((await forgotPassword(email)).message);
      else {
        const r = mode === "signup" ? await signUp(email, password, name) : await signIn(email, password);
        onSignedIn(r.token, r.me);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const title = { signin: "Teacher sign-in", signup: "Try it free for 30 days", forgot: "Reset your password" }[mode];
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby={`${id}-h`}>
        <h2 id={`${id}-h`} ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {mode === "signup" ? (
          <p className="hint">
            Make classes, follow every pupil's games and run live class leaderboards. Free for 30 days, no card needed. Pupils always
            play free.
          </p>
        ) : mode === "signin" ? (
          <p className="hint">Pupils don't need an account: they play on the start screen and join your class with its code.</p>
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
          <div className="row">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? "Please wait…" : mode === "signup" ? "Start my free trial" : mode === "signin" ? "Sign in" : "Email me a reset link"}
            </button>
            <button type="button" className="btn ghost" onClick={onBack}>
              Back to the start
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
              New teacher? Start a free trial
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
            At a school that uses DINO?{" "}
            <button type="button" className="linkbtn" onClick={auth.signIn} disabled={auth.signingIn}>
              {auth.signingIn ? "Opening DINO…" : "Sign in with DINO"}
            </button>
          </p>
        )}
      </section>
    </main>
  );
}

export function ResetPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="reset-h">
        <h2 id="reset-h">Choose a new password</h2>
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
