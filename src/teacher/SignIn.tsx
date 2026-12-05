// Everyone signs in with their school account (UMS): one Sign in button, and Keycloak's page has
// "Forgot password?". There is no public teacher sign-up (docs/DATA-RULES.md): teachers get an
// account when their school, verified by us, invites them. /signup explains that, and offers a
// quick class game, which needs no account.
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
  return <SchoolAccountSignIn auth={auth} notTeacher={notTeacher} signUp={false} />;
}

/** /signup: there is no public sign-up; how a teacher gets an account, and what needs none. */
export function SignUpPage({ auth, teacher }: { auth: Auth; teacher: Teacher }) {
  const { notTeacher } = useSignedInRedirect(auth, teacher);
  return <SchoolAccountSignIn auth={auth} notTeacher={notTeacher} signUp />;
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

/** One Sign in button; on /signup, how teachers get an account (their school invites them). Keycloak resets passwords. */
function SchoolAccountSignIn({ auth, notTeacher, signUp }: { auth: Auth; notTeacher: boolean; signUp: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <main className="wrap">
      <section className="panel" aria-labelledby="ums-signin-h">
        <h1 id="ums-signin-h" ref={heading} tabIndex={-1}>
          {signUp ? "Ask your school to join" : "Sign in"}
        </h1>
        {auth.groupChoice ? (
          <GroupPicker auth={auth} groups={auth.groupChoice} />
        ) : notTeacher ? (
          <NotTeacher auth={auth} />
        ) : signUp ? (
          <>
            <p>
              Teacher accounts come from your school. Once your school has joined and we have checked it, the person who runs your school's account invites
              you, and you sign in here with that account: your classes, pupils' results and homework are kept under your school's agreement with us.
            </p>
            <p>
              <b>No account?</b> You can still <Link to="/host">host a quick class game</Link>: pupils join with a code and get a made-up name like
              "red-wood-fox", nobody signs in, and everything is deleted when the game ends.
            </p>
            <p className="hint">
              Want your school to join? Ask your school's admin to <Link to="/pricing/school-licence">read about the School Licence</Link>. Pupils don't make an
              account here: they play free as guests, or join their class with the code or link their teacher gives them.
            </p>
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
              <button type="button" className="btn" onClick={auth.signIn} disabled={auth.signingIn}>
                {auth.signingIn ? "Opening sign-in…" : "Sign in"}
              </button>
              <Link to="/host" className="btn ghost">
                Host a quick class game
              </Link>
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
              Already invited? <Link to="/signin">Sign in</Link>
            </>
          ) : (
            <>
              A teacher without an account? <Link to="/signup">How teachers get one</Link>, or <Link to="/host">host a quick class game</Link>.
            </>
          )}
        </p>
      </section>
    </main>
  );
}

