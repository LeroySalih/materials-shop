// The public pages, rendered to HTML at build time (scripts/prerender.mjs), so search engines and
// link previews get each page's content and its own title, description and canonical address
// without running JavaScript. The browser then starts the app over it as usual (main.tsx).
// The game, sign-in and teacher pages stay in the app only.
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { Auth } from "./auth/useAuth";
import { CLOSED } from "./app/config";
import { Landing } from "./app/Landing";
import { Contact, Privacy, Terms } from "./app/Legal";
import { PAGE_META } from "./app/pageMeta";
import { SiteFooter } from "./app/SiteFooter";
import { SiteHeader } from "./app/SiteHeader";

/** Nobody is signed in at build time. */
// Which ways in are open is UMS's to say when the page opens, so the static pages offer none.
const SIGNED_OUT = { error: null, user: null, config: { flags: true, leaderboard: true }, modes: CLOSED } as unknown as Auth;

export interface StaticPage {
  path: string;
  title: string;
  description: string;
  page: () => ReactNode;
}

export const STATIC_PAGES: StaticPage[] = [
  {
    path: "/",
    ...PAGE_META["/"]!,
    page: () => <Landing auth={SIGNED_OUT} teacherName={null} />,
  },
  { path: "/terms", ...PAGE_META["/terms"]!, page: () => <Terms /> },
  { path: "/privacy", ...PAGE_META["/privacy"]!, page: () => <Privacy /> },
  { path: "/contact", ...PAGE_META["/contact"]!, page: () => <Contact /> },
];

/** One page's body, as the app shows it to a guest (signed out). */
export function renderPage(p: StaticPage): string {
  return renderToString(
    <>
      <SiteHeader path={p.path} teacherName={null} signedIn={false} onSignIn={null} />
      {p.page()}
      <SiteFooter />
    </>,
  );
}
