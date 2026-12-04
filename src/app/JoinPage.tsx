// /join: a pupil types the join code their teacher gave them. Under school accounts (UMS) the code
// goes to UMS's join page for that class, where the pupil makes their account (first name, family
// name, username or email, password); after their teacher lets them in they come back here signed in.
// Nothing the pupil types here except the code is sent anywhere; the account details are typed on UMS.
import { useId, useState } from "react";
import type { Auth } from "../auth/useAuth";
import { Link } from "./router";

/** A join code as teachers write it: letters and digits only, upper case. */
export function cleanJoinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

export function JoinPage({ auth }: { auth: Auth }) {
  const id = useId();
  const [code, setCode] = useState(() => cleanJoinCode(new URLSearchParams(window.location.search).get("code") ?? ""));
  const ums = auth.provider === "ums";
  const ok = code.length >= 4;

  return (
    <main className="wrap">
      <h1>Join your class</h1>
      {ums ? (
        <>
          <p>Type the join code your teacher gave you. Next you make your account: your first name, family name, a username or email, and a password.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (ok) auth.joinClassUms("/play", code);
            }}
          >
            <label htmlFor={`${id}-code`}>Join code</label>
            <div className="row">
              <input
                id={`${id}-code`}
                value={code}
                onChange={(e) => setCode(cleanJoinCode(e.target.value))}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                required
              />
              <button type="submit" className="btn" disabled={!ok || auth.signingIn}>
                Join
              </button>
            </div>
          </form>
          <p className="hint">
            Your teacher lets you in, then your games are kept for them. Already have an account? <button type="button" className="linkbtn" onClick={auth.signIn}>Sign in</button>{" "}
            or <button type="button" className="linkbtn" onClick={auth.signInWithCard}>sign in with a pupil card</button>.
          </p>
        </>
      ) : (
        <p>
          Type your teacher's class code on the <Link to="/play">play page</Link>.
        </p>
      )}
    </main>
  );
}
