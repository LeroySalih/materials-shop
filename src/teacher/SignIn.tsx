// Everyone signs in with their school account (UMS): one Sign in button, and Keycloak's page has
// "Forgot password?". This site only signs in (docs/DATA-RULES.md): accounts and joining a class are
// in UMS. Teachers get an account from their school.
import { useEffect, useRef } from "react";
import type { Auth } from "../auth/useAuth";
import { GroupPicker } from "../app/Home";
import { Link, navigate, safeNext } from "../app/router";
import type { Teacher } from "./useTeacher";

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
  return <SchoolAccountSignIn auth={auth} notTeacher={notTeacher} />;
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

/** One Sign in button and the pupil card. Accounts and joining a class are in the school account (UMS) only; Keycloak resets passwords. */
function SchoolAccountSignIn({ auth, notTeacher }: { auth: Auth; notTeacher: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="ums-signin-h">
        <h1 id="ums-signin-h" ref={heading} tabIndex={-1}>
          Sign in
        </h1>
        {auth.groupChoice ? (
          <GroupPicker auth={auth} groups={auth.groupChoice} />
        ) : notTeacher ? (
          <NotTeacher auth={auth} />
        ) : !auth.modes.school && !auth.user ? (
          <p>School accounts aren't open at the moment.{auth.modes.guest ? " You can play as a guest: no account needed." : ""}</p>
        ) : (
          <p className="hint">
            Teachers and pupils sign in with their school account. Forgotten your password? Use "Forgot password?" on the sign-in page.{auth.modes.guest ? " Pupils don't have to sign in: they can play as guests." : ""}
          </p>
        )}
        {auth.error && (
          <p className="notice" role="alert">
            {auth.error}
          </p>
        )}
        <div className="row">
          {!auth.user && !auth.groupChoice && auth.modes.school && (
            <>
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                {auth.signingIn ? "Opening sign-in…" : "Sign in"}
              </button>
              <button type="button" className="btn ghost" onClick={auth.signInWithCard} disabled={auth.signingIn}>
                Sign in with a pupil card
              </button>
            </>
          )}
          {auth.modes.guest && (
            <Link to="/play" className="btn ghost">
              Play as a guest
            </Link>
          )}
        </div>
        {auth.modes.school && <p className="hint">Teachers get an account from their school.</p>}
      </section>
    </main>
  );
}

