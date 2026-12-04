// The public pages, rendered to HTML at build time (scripts/prerender.mjs), so search engines and
// link previews get each page's content and its own title, description and canonical address
// without running JavaScript. The browser then starts the app over it as usual (main.tsx).
// The game, sign-in and teacher pages stay in the app only.
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { Auth } from "./auth/useAuth";
import { Landing } from "./app/Landing";
import { Contact, Privacy, Refunds, Terms } from "./app/Legal";
import { PupilsPlan, SchoolLicencePlan, TeacherFreePlan, TeacherPaidPlan } from "./app/PlanPages";
import { PAGE_META } from "./app/pageMeta";
import { Pricing } from "./app/Pricing";
import { SiteFooter } from "./app/SiteFooter";
import { SiteHeader } from "./app/SiteHeader";

/** Nobody is signed in at build time. */
const SIGNED_OUT = { error: null, user: null, providerName: "" } as unknown as Auth;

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
  {
    path: "/pricing",
    ...PAGE_META["/pricing"]!,
    page: () => <Pricing quoteEmail="" signedIn={false} />,
  },
  {
    path: "/pricing/pupils",
    ...PAGE_META["/pricing/pupils"]!,
    page: () => <PupilsPlan />,
  },
  {
    path: "/pricing/teacher-free",
    ...PAGE_META["/pricing/teacher-free"]!,
    page: () => <TeacherFreePlan signedIn={false} />,
  },
  {
    path: "/pricing/teacher-paid",
    ...PAGE_META["/pricing/teacher-paid"]!,
    page: () => <TeacherPaidPlan signedIn={false} />,
  },
  {
    path: "/pricing/school-licence",
    ...PAGE_META["/pricing/school-licence"]!,
    page: () => <SchoolLicencePlan signedIn={false} quoteEmail="" />,
  },
  { path: "/terms", ...PAGE_META["/terms"]!, page: () => <Terms /> },
  { path: "/privacy", ...PAGE_META["/privacy"]!, page: () => <Privacy /> },
  { path: "/refunds", ...PAGE_META["/refunds"]!, page: () => <Refunds /> },
  { path: "/contact", ...PAGE_META["/contact"]!, page: () => <Contact /> },
];

/** One page's body, as the app shows it to someone signed out. */
export function renderPage(p: StaticPage): string {
  return renderToString(
    <>
      <SiteHeader path={p.path} teacherName={null} signedIn={false} />
      {p.page()}
      <SiteFooter />
    </>,
  );
}
