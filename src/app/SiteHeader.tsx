// The bar across the top of every page except the game itself: the name (back to the landing page),
// Play, Pricing, and when signed in the teacher's page, Your profile and Sign out; else the Sign in menu.
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "./router";

/**
 * The Sign in menu. Accounts come from schools only (docs/DATA-RULES.md): there is no public sign-up,
 * so beside Sign in a pupil joins their class with their teacher's code, anyone hosts a quick game
 * with no account, and a teacher without an account asks their school to join.
 */
const ACCOUNT_LINKS = [
  { to: "/signin", label: "Sign in" },
  { to: "/join", label: "Join your class" },
  { to: "/host", label: "Host a quick class game" },
  { to: "/signup", label: "Ask your school to join" },
];

/** A disclosure button with a list of links: Escape, a click outside or picking a link closes it. */
function AccountMenu({ path, onSignIn }: { path: string; onSignIn?: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="accountmenu" ref={box}>
      <button ref={button} type="button" className="cta" aria-expanded={open} aria-controls={`${id}-menu`} onClick={() => setOpen((o) => !o)}>
        Sign in or join <span aria-hidden="true">▾</span>
      </button>
      <ul id={`${id}-menu`} hidden={!open}>
        {ACCOUNT_LINKS.map((l) => (
          <li key={l.to}>
            {onSignIn && l.to === "/signin" ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSignIn();
                }}
              >
                {l.label}
              </button>
            ) : (
              <Link to={l.to} aria-current={path === l.to ? "page" : undefined} onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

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
          <AccountMenu path={path} onSignIn={onSignIn} />
        )}
      </nav>
    </header>
  );
}
