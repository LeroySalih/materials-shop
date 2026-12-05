// The bar across the top of every page except the game itself: the name (back to the landing page),
// Play, Pricing, and when signed in the teacher's page, Your profile and Sign out; else just Sign in
// (Leroy, 5 Dec 2026: no join, host or ask-your-school links in the bar for someone signed out).
import { useEffect, useState } from "react";
import { Link } from "./router";

/**
 * `onSignIn`, when given (school accounts), makes Sign In go straight to the sign-in service instead of the /signin page.
 * `onSignOut` ends every sign-in on this device (the school account's Keycloak session too).
 */
export function SiteHeader({
  path,
  teacherName,
  signedIn,
  onSignIn,
  onSignOut,
}: {
  path: string;
  teacherName: string | null;
  signedIn: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!signedIn && !teacherName) setLeaving(false);
  }, [signedIn, teacherName]);
  const here = (to: string) => (path === to || (to !== "/" && path.startsWith(`${to}/`)) ? "page" : undefined);
  return (
    <header className="sitebar">
      <Link to="/" className="brand" aria-current={here("/")}>
        The Materials Shop
      </Link>
      <nav aria-label="Site">
        <Link to="/play" aria-current={here("/play")}>
          Play
        </Link>
        <Link to="/pricing" aria-current={here("/pricing")}>
          Pricing
        </Link>
        {teacherName && (
          <Link to="/teacher" aria-current={here("/teacher")}>
            Teacher page
          </Link>
        )}
        {signedIn || teacherName ? (
          <>
            <Link to="/profile" aria-current={here("/profile")}>
              Your profile
            </Link>
            <button
              type="button"
              className="signout"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                onSignOut?.();
              }}
            >
              {leaving ? "Signing out…" : "Sign out"}
            </button>
          </>
        ) : (
          onSignIn ? (
            <button type="button" className="cta" onClick={onSignIn}>
              Sign in
            </button>
          ) : (
            <Link to="/signin" className="cta" aria-current={here("/signin")}>
              Sign in
            </Link>
          )
        )}
      </nav>
    </header>
  );
}
