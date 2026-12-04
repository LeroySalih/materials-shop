# The Materials Shop

A GCSE Design and Technology (Edexcel 1DT0) game: customers describe a job, the pupil picks a
material and says why. Two ways to play (a day of 8 customers, or against the clock), three
difficulty levels, a topic picker and a study mode. Works offline and installs on phones and
Chromebooks. Progress is saved on the device only.

Pupils can sign in or play as guests. Sign-in is DINO (`AUTH_PROVIDER=legacy`, the default) or
the school account through UMS and Keycloak (`AUTH_PROVIDER=ums`, being tested). When a game ends
it can be sent to a results server, secured by a token (a startup token in the game link, or with
DINO the pupil's DINO token). See [docs/UMS-LOGIN.md](docs/UMS-LOGIN.md),
[docs/DINO-LOGIN.md](docs/DINO-LOGIN.md) and [docs/CALLBACK.md](docs/CALLBACK.md).
Pupils can flag an answer they think is wrong; teachers see every flag in one list
([docs/FLAGS.md](docs/FLAGS.md)). A teacher can start a class game with a join code and put a live
leaderboard on the classroom screen ([docs/LEADERBOARD.md](docs/LEADERBOARD.md)).
Pupils always play free. Teachers are free for 1 class of up to 30 pupils, with live games but no
pupil history; the teacher plan (£20 a year through Paddle, or a code from the admin) gives up to
5 classes with pupil history; a school licence (£100 a year) gives 20 classes across a school,
shared results and results by material type (`/pricing`). Classes record every pupil's games and run class leaderboards ([docs/SUBSCRIPTIONS.md](docs/SUBSCRIPTIONS.md),
[docs/CLASSES.md](docs/CLASSES.md)).

The site has a landing page (`/`), sign-in (`/signin`), sign-up (`/signup`), pricing (`/pricing`), the teacher page
(`/teacher`), the start screen (`/play`) and the game (`/game`): see [docs/PAGES.md](docs/PAGES.md).

## Layout

| Path | What it is |
| --- | --- |
| `content/*.json` | All game content: categories, properties, materials, customer jobs. Edit these to change the game. |
| `src/content/` | Content schemas (`schema.ts`) and the cross-checks (`validate.ts`). |
| `src/engine/` | Pure game logic: scoring, reason choices, job picking (`index.ts`) and the game state machine (`game.ts`). No React, no storage. |
| `src/app/` | The React app: pages and router (`router.tsx`, [docs/PAGES.md](docs/PAGES.md)), shop scene, device storage, runtime config. |
| `src/auth/` | Sign-in in the browser: DINO (OAuth 2 + PKCE) or UMS (`ums.ts`; the server side is `server/oidc.mjs` and `server/ums.mjs`). |
| `src/results/` | The completion callback, startup token and retry queue. |
| `server/` | The game's API and its SQLite database: flagged answers, the class leaderboard, teacher accounts, licences, Paddle, classes (Node; nodemailer for reset emails). |
| `src/teacher/` | The teacher page: sign-in and sign-up pages, classes, account and licence, Paddle checkout, admin codes. |
| `docs/` | DINO setup, the callback format, flagged answers, the class leaderboard, classes, licences and Paddle, the database. |
| `tests/e2e/` | Playwright end-to-end and accessibility (axe) tests, desktop and phone. |
| `tests/parity.test.ts` | Proves the engine and content give the prototype's exact results. |
| `prototype/materials-shop.html` | The original single-file prototype, kept for reference. |
| `deploy/`, `Dockerfile`, `compose.yml` | Production image: nginx serving the static build on port 8080. |

## Working on it

```bash
npm install
npm run dev        # local dev server
npm run validate   # check content/*.json (errors fail; warnings are for review)
npm run check      # validate + typecheck + unit tests
npm run build      # production build in dist/
npm run e2e        # end-to-end + accessibility tests against a production build
```

Work goes straight to `main`. Every push runs the checks and the end-to-end tests in GitHub Actions.

Add `?seed=123` to the URL to make games repeatable (used by the tests).

## Editing content

Change a file in `content/`, run `npm run validate`, and bump `contentVersion` in
`content/meta.json` when the meaning of a job or material changes. Ids are lowercase words
joined by hyphens. A job's `good` materials must each have at least one of its `needs`,
or no reason can score. `paper` names the Paper 1D past paper a job is based on.

## Deploying (VPS behind the existing Cloudflare Tunnel)

The server already runs DINO's compose project, which owns the external `dino-app` network and
the `cloudflared` tunnel container. This stack joins that network, so no second tunnel is needed.

First time:

```bash
git clone https://github.com/LeroySalih/materials-shop.git && cd materials-shop
cp .env.example .env   # set DINO_ORIGIN, DINO_CLIENT_ID, CALLBACK_URL, APP_ORIGIN (and Paddle: docs/SUBSCRIPTIONS.md)
docker compose up -d --build
curl -s http://127.0.0.1:8081/healthz   # ok
curl -s http://127.0.0.1:8081/api/health   # {"ok":true} (the API and its database)
```

Then, in the Cloudflare Zero Trust dashboard, add a public hostname to the existing tunnel
(for example `materials.mr-salih.org`) with the service `http://materials-shop-web:8080`.
Use that hostname in the DINO redirect URI (`https://<host>/auth/callback`).

Updates: run `./scripts/deploy.sh`. It backs up the database to `./backups/` (a checked,
consistent copy; the newest 14 are kept, `KEEP_BACKUPS=n` to change), runs `git pull --ff-only`,
rebuilds and restarts both containers, waits until the game and the API answer on port 8081, then
removes every image no container uses, then the build cache, to free disk space (volumes are never touched;
`SKIP_PRUNE=1` skips the prune). It stops at the first failure, so a failed backup means nothing
is pulled or rebuilt. The prune is host-wide: DINO's next build also starts without a cache, and an image for a
stopped container is kept but one with no container at all is deleted (it is pulled or rebuilt
when next needed).
The manual equivalent is `git pull && docker compose up -d --build`. `.env` is read when the container starts and
written into `/config.json`, so a config change needs only `docker compose up -d`. Empty values
turn DINO sign-in or the callback off. The DINO compose project must be running first, because
it creates the `dino-app` network.

The stack has two containers: `materials-shop-web` (nginx: the game, and `/api/` passed on) and
`materials-shop-api` (Node + SQLite: flags, class games, teachers and licences, classes; Paddle's webhook). Nothing new goes on the
tunnel for the leaderboard: pupils and the teacher's board reach it through `/api/` on the game's
own hostname. An update that changes `server/` rebuilds both images with the same
`git pull && docker compose up -d --build`; the database schema upgrades itself when the API starts. The database lives in the `api-data` volume; see
[docs/DATABASE.md](docs/DATABASE.md) for backups. Never use `docker compose down -v`.

The app is a PWA: after the first visit it works offline, and a new deploy is picked up on the
next visit. Regenerate the PNG icons from `public/icon.svg` with `node scripts/make-icons.cjs`.
