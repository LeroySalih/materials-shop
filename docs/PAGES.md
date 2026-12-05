# The site's pages

Each page has its own address, so links, bookmarks and the browser's back button work. nginx sends
every path to the app (`deploy/nginx.conf`, `try_files $uri /index.html`); the router is
`src/app/router.tsx` (History API, no library).

| Address | Page | Who |
| --- | --- | --- |
| `/` | Landing page: what the game is, **Play now**, **Host a quick class game**, sign in, *Ask your school to join*, a link to pricing. | Everyone |
| `/play` | The start screen: school sign-in (optional), the pupil's class and its homework, join a game with the code on the board, choose the game, **Open the shop**, and save or open a progress file. | Pupils, guests |
| `/game` | The game itself, then the end-of-game summary. Opened directly it starts a practice game; a live game can't be restarted, so it goes back to `/play`. | Pupils, guests |
| `/host` | Host a quick class game with no account ([LEADERBOARD.md](LEADERBOARD.md)): pick the game, then the board with the code, lobby, Remove, Start and *End the game and delete it*. The host token stays in that tab. | Anyone |
| `/study` | Study the materials. | Everyone |
| `/pricing` | The plans: pupils and quick games free; a school's free plan (1 class of 30 per teacher, live games, no pupil history); the School Licence £100 a year + tax (20 classes, pupil history, homework, shared results, results by material type; *Email us* to pay by invoice, to `QUOTE_EMAIL`). Signed in, the licence shows its trial and buy buttons from UMS (`src/teacher/PlanActions.tsx`, docs/SUBSCRIPTIONS.md). | Everyone |
| `/pricing/pupils`, `/pricing/school-licence` | A full description of each plan (`src/app/PlanPages.tsx`). The old `/pricing/free`, `/pricing/teacher-free` and `/pricing/teacher-paid` go to the School Licence (there is no free school plan since 5 Dec 2026). | Everyone |
| `/terms`, `/privacy`, `/refunds`, `/contact` | Terms of service, privacy notice, refund policy (draft; [LEGAL.md](LEGAL.md)) and how to reach us. | Everyone |
| `/signin` | One **Sign in** button for the school account, *Sign in with a pupil card*, *Join your class*. | Teachers and pupils |
| `/signup` | *Ask your school to join*: there is no public sign-up; teachers are invited by their school once it has joined. Offers a quick class game instead. | Teachers |
| `/join` | A pupil types their teacher's join code (also `?code=`), then makes their account on UMS's join page for that class (`/api/auth/join?code=`), and comes back to `/play`. | Pupils |
| `/profile` | *Your profile* ([PROFILE.md](PROFILE.md)): the two modes, then everything kept about the person: their school account (UMS, read live, not stored), this site's database and this browser. | Anyone (the top bar links it when signed in) |
| `/teacher` | The teacher page: plan, classes, make a class, quick class game (goes to `/host`), account, flagged answers, the admin's teacher list. | Signed-in teachers |
| `/teacher/classes/:id` | One class: join code and link, pupils, every pupil's games (pupil history), live game in the lesson, homework ([HOMEWORK.md](HOMEWORK.md)), results by material type (school licence). Another teacher's class in the school opens read-only. | |
| `/teacher/school` | School licence: every class in the school, and results by material type across it. | |
| `/teacher/classes/:id/games/:code` | The board of a live game started from a class. | |
| `/teacher/account`, `/teacher/admin`, `/teacher/flags` | Account and the school's plan, every teacher (admin), flagged answers. `/teacher/quick-games` goes to `/host`. | |

Any `/teacher` page asked for while signed out goes to `/signin?next=<that page>`, and back there
after signing in. A signed-in pupil who asks for a teacher page is told they aren't a teacher. On
`/signin` or `/signup` while already signed in, a teacher goes to `/teacher` and a pupil to `/play`.

Game links are `https://<host>/play?join=<code>`; older `/?join=<code>` links open `/play` too.
`?seed=<n>` (for tests) is kept between `/play` and `/game`.

Coming back from sign-in: UMS passes the page through the server (`/api/auth/login?return=`). A
sign-in that fails comes back to `/` with the reason shown.

## Static HTML for the public pages (search engines)

The landing page, `/pricing`, the three plan pages, `/terms`, `/privacy`, `/refunds` and `/contact` are built as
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
