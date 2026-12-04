// A small router over the History API: the site's pages have their own addresses (/, /play,
// /game, /signin, /signup, /teacher …), and the browser's back and forward buttons work. nginx
// serves index.html for every path (deploy/nginx.conf), so any address can be opened directly.
import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";

const CHANGED = "ms:route";

/** Goes to `to` (a path on this site, with any ?query) without reloading the page. */
export function navigate(to: string, { replace = false }: { replace?: boolean } = {}): void {
  const here = window.location.pathname + window.location.search;
  if (to !== here) window.history[replace ? "replaceState" : "pushState"](null, "", to);
  window.dispatchEvent(new Event(CHANGED));
  if (!replace) window.scrollTo(0, 0);
}

/** The current path, kept up to date as the person moves around the site. */
export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const changed = () => setPath(window.location.pathname);
    window.addEventListener("popstate", changed);
    window.addEventListener(CHANGED, changed);
    return () => {
      window.removeEventListener("popstate", changed);
      window.removeEventListener(CHANGED, changed);
    };
  }, []);
  return path;
}

/** Matches `/teacher/classes/:id` against a path; returns the named parts, or null. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const got = path.replace(/\/+$/, "").split("/").filter(Boolean);
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (want[i]!.startsWith(":")) params[want[i]!.slice(1)] = decodeURIComponent(got[i]!);
    else if (want[i] !== got[i]) return null;
  }
  return params;
}

/** A path on this site that is safe to go back to after signing in: starts with one slash. */
export function safeNext(next: string | null | undefined): string | null {
  return next && /^\/(?!\/)/.test(next) && !next.startsWith("/api/") ? next : null;
}

/** A link to a page of this site: an ordinary link (open in a new tab works), followed in place. */
export function Link({ to, onClick, ...rest }: { to: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
