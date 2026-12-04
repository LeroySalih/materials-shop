# The site's pages

Each page has its own address, so links, bookmarks and the browser's back button work. nginx sends
every path to the app (`deploy/nginx.conf`, `try_files $uri /index.html`); the router is
`src/app/router.tsx` (History API, no library).

| Address | Page | Who |
| --- | --- | --- |
| `/` | Landing page: what the game is, **Play now**, sign in, sign up free, a link to pricing. | Everyone |
| `/play` | The start screen: pupil sign-in (optional), join a class or class game, the class's homework, choose the game, **Open the shop**. | Pupils, guests |
| `/game` | The game itself, then the end-of-game summary. Opened directly it starts a practice game; a live class game can't be restarted, so it goes back to `/play`. | Pupils, guests |
| `/study` | Study the materials. | Everyone |
| `/pricing` | The plans: pupils free; teachers free for 1 class of 30 with live games, no pupil history; Teacher Paid £20 a year + tax for 5 classes with pupil history and homework; School Licence £100 a year + tax for 20 classes across a school, shared results and results by material type (*Email us* to pay by invoice, to `QUOTE_EMAIL`). Signed in with a school account, each paid plan shows its trial and buy buttons from UMS (`src/teacher/PlanActions.tsx`, docs/SUBSCRIPTIONS.md); the static page shows the signed-out links. | Everyone |
| `/pricing/pupils`, `/pricing/teacher-free`, `/pricing/teacher-paid`, `/pricing/school-licence` | A full description of each plan (`src/app/PlanPages.tsx`), linked from its card on the pricing page. Teacher Paid lists homework. | Everyone |
| `/terms`, `/privacy`, `/refunds`, `/contact` | Terms of service, privacy notice, refund policy (draft; [LEGAL.md](LEGAL.md)) and how to reach us (leroy@mr-salih.org). All four are linked from the pricing page and the footer of every page except the game; the policies also from sign-up and *Your account*. | Everyone |
| `/signin` | Sign in. Legacy: teacher email and password (and *Sign in with DINO*). UMS: one **Sign in** button for the school account. | Teachers (pupils with DINO/UMS too) |
| `/signup` | Legacy: make a free teacher account. UMS: "Create a teacher account" goes to UMS's sign-up page. | Teachers |
| `/join` | UMS: a pupil types their teacher's join code (also `?code=`), then makes their account on UMS's join page for that class (`/api/auth/join?code=`), and comes back to `/play`. Linked from the menu (Create Pupil Account), `/play` and `/signin`. Legacy: points to `/play`. | Pupils |
| `/reset-password?token=…` | Choose a new password from the reset email (legacy only). Old `/?reset=…` links still work. | Teachers |
| `/profile` | *Your profile* ([PROFILE.md](PROFILE.md)): everything kept about the person, in three places: their school account (UMS, read live, not stored), this site's database (`GET /api/me/data`) and this device. Signed out, only this device. | Anyone (the top bar links it when signed in) |
| `/teacher` | The teacher page: licence, classes, make a class (with its own game picker), quick class game, account, flagged answers, admin codes, and this device's callback URL. | Signed-in teachers |
| `/teacher/classes/:id` | One class: join code and link, pupils, every pupil's games (pupil history), live game in the lesson, homework with due dates and completion lists ([HOMEWORK.md](HOMEWORK.md)), results by material type (school licence). Another teacher's class in the school opens read-only. | |
| `/teacher/school` | School licence: every class in the school, and results by material type across it. | |
| `/teacher/classes/:id/games/:code` | The leaderboard of a live game started from a class. | |
| `/teacher/quick-games`, `/teacher/quick-games/:code` | Quick class game (no class needed) and its leaderboard. | |
| `/teacher/account`, `/teacher/admin`, `/teacher/flags` | Account and licence, licence codes (admin), flagged answers. | |

Any `/teacher` page asked for while signed out goes to `/signin?next=<that page>`, and back there
after signing in. A signed-in pupil who asks for a teacher page is told they aren't a teacher. On
`/signin` or `/signup` while already signed in, a teacher goes to `/teacher` and a pupil to `/play`.

Class links are `https://<host>/play?join=<code>`; older `/?join=<code>` links open `/play` too.
`?seed=<n>` (for tests) is kept between `/play` and `/game`.

Coming back from sign-in: UMS passes the page through the server (`/api/auth/login?return=`);
DINO keeps it in `sessionStorage` and returns there from `/auth/callback`. A UMS sign-in that fails
comes back to `/` with the reason shown.

## Static HTML for the public pages (search engines)

The landing page, `/pricing`, the four plan pages, `/terms`, `/privacy`, `/refunds` and `/contact` are built as
HTML at build time (`npm run build` runs `npm run prerender`: `src/prerender.tsx` renders each page
as someone signed out, and `scripts/prerender.mjs` writes `dist/_pages/<page>.html` with the page's
`<title>`, meta description, canonical address and Open Graph tags, plus `dist/sitemap.xml` and
`dist/robots.txt`). nginx serves those files at the pages' addresses (`deploy/nginx.conf`); every
other address (the game, sign-in, the teacher pages) gets the app's shell as before. In the browser
the app starts and draws the same page over the static one, so a signed-in teacher still sees their
own header. Titles and descriptions live in `src/app/pageMeta.ts`, which the app also uses for the
tab title. The service worker still caches only the app's shell, so an installed or offline app is
unchanged and never shows an old static page. `SITE_ORIGIN` (at build time) sets the address in
canonical links and the sitemap; the default is `https://materials.mr-salih.org`. A new public page
needs an entry in `STATIC_PAGES` and `PAGE_META`.
