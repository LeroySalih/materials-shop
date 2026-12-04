// The bar across the top of every page except the game itself: the name (back to the landing page),
// Play, and the teacher's page or sign-in and sign-up.
import { Link } from "./router";

export function SiteHeader({ path, teacherName, signedIn }: { path: string; teacherName: string | null; signedIn: boolean }) {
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
        {teacherName ? (
          <Link to="/teacher" aria-current={here("/teacher")}>
            Teacher page
          </Link>
        ) : (
          <>
            {!signedIn && (
              <Link to="/signin" aria-current={here("/signin")}>
                Sign in
              </Link>
            )}
            <Link to="/signup" className="cta" aria-current={here("/signup")}>
              Sign up free
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
