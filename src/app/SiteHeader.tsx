// The bar across the top of every page except the game itself: the name (back to the landing page),
// Play, and the teacher's page or the Sign In / Up menu.
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "./router";

/** The Sign In / Up menu, in Leroy's order (4 Dec 2026): sign-in, then each account's own page, which has its sign-up. Pupils have no account of their own here, so theirs is the pupils' page. */
const ACCOUNT_LINKS = [
  { to: "/signin", label: "Sign In" },
  { to: "/pricing/pupils", label: "Create Pupil Account" },
  { to: "/pricing/teacher-free", label: "Create Free Teacher Account" },
  { to: "/pricing/teacher-paid", label: "Create Teacher Paid Account" },
  { to: "/pricing/school-licence", label: "Create School Licence" },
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
        Sign In / Up <span aria-hidden="true">▾</span>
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

/** `onSignIn`, when given (school accounts), makes Sign In go straight to the sign-in service instead of the /signin page. */
export function SiteHeader({
  path,
  teacherName,
  signedIn,
  onSignIn,
}: {
  path: string;
  teacherName: string | null;
  signedIn: boolean;
  onSignIn?: () => void;
}) {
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
        ) : signedIn ? (
          <Link to="/signup" className="cta" aria-current={here("/signup")}>
            Sign up free
          </Link>
        ) : (
          <AccountMenu path={path} onSignIn={onSignIn} />
        )}
      </nav>
    </header>
  );
}
