# The Materials Shop

A GCSE Design and Technology (Edexcel 1DT0) game: customers describe a job, the pupil picks a
material and says why. Two ways to play (a day of 8 customers, or against the clock), three
difficulty levels, a topic picker and a study mode. Works offline and installs on phones and
Chromebooks.

The site works in two modes ([docs/DATA-RULES.md](docs/DATA-RULES.md)):

- **No account, nothing kept.** Anyone plays, and anyone hosts a quick class game at `/host`:
  players get made-up names ("red-wood-fox"), and the game is deleted when it ends
  ([docs/LEADERBOARD.md](docs/LEADERBOARD.md)). Only the game settings stay in the browser;
  scores can be saved to and opened from a file.
- **School accounts, under the school's agreement.** Teachers and pupils of a school that has
  joined (and that we have checked) sign in with their school account through UMS and Keycloak
  ([docs/UMS-LOGIN.md](docs/UMS-LOGIN.md)). Classes record pupils' games, run live games and
  homework ([docs/CLASSES.md](docs/CLASSES.md)). A school is on the free plan (1 class per
  teacher, live games, no pupil history) or the School Licence (£100 a year through UMS: 20
  classes, pupil history, homework, shared results, results by material type;
  [docs/SUBSCRIPTIONS.md](docs/SUBSCRIPTIONS.md)).

Players can flag an answer they think is wrong, with a reason from a list
([docs/FLAGS.md](docs/FLAGS.md)). Pages: see [docs/PAGES.md](docs/PAGES.md).

## Layout

| Path | What it is |
| --- | --- |
| `content/*.json` | All game content: categories, properties, materials, customer jobs. Edit these to change the game. |
| `src/content/` | Content schemas (`schema.ts`) and the cross-checks (`validate.ts`). |
| `src/engine/` | Pure game logic: scoring, reason choices, job picking (`index.ts`) and the game state machine (`game.ts`). No React, no storage. |
| `src/app/` | The React app: pages and router (`router.tsx`, [docs/PAGES.md](docs/PAGES.md)), shop scene, settings storage and the progress file, runtime config. |
| `src/auth/` | Sign-in in the browser with the school account (`ums.ts`; the server side is `server/oidc.mjs` and `server/ums.mjs`). |
| `src/results/` | Class games and quick games, a pupil's class, flags. |
| `server/` | The game's API and its SQLite database: flagged answers and the game's own data (games, homework, class and quick games) keyed on UMS ids; schools, classes, pupils and plans are read live from UMS (`ums-api.mjs`). Plain Node, no dependencies. |
| `src/teacher/` | The teacher page: sign-in, classes, homework, account and the School Licence's trial and checkout (through UMS). |
| `docs/` | The data rules, school sign-in, flagged answers, class games, classes, plans, the database. |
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
npm run seed       # the standard made-up dataset into .data/ (safe to run again)
npm run release-test   # Docker images, fresh seeded database, smoke + e2e tests, then tear down
```

Work happens on `claude/*` branches, each going into `main` by pull request. The **Tests** check
(`.github/workflows/tests.yml`) runs `scripts/release-test.sh` on every pull request and on `main`;
Leroy says when to merge, and the live site follows `main` once he approves each deploy on the
dashboard (see `CLAUDE.md`).

**Resetting the preview's data.** The preview (materials-preview.mr-salih.org, on the coding
server) keeps its data between pushes. To wipe it and load the standard made-up data again, run
`scripts/reset-preview-data.sh` there. From a Mac:

```bash
ssh -t coding 'cd /srv/preview/materials-shop && sudo -u deploy bash scripts/reset-preview-data.sh'
```

It asks you to type `yes` first (`--yes` skips that), rebuilds the branch the preview is showing,
wipes only the preview's own volume and seeds it again. It never touches the live site or its data.

Add `?seed=123` to the URL to make games repeatable (used by the tests).

## Editing content

Change a file in `content/`, run `npm run validate`, and bump `contentVersion` in
`content/meta.json` when the meaning of a job or material changes. Ids are lowercase words
joined by hyphens. A job's `good` materials must each have at least one of its `needs`,
or no reason can score. `paper` names the Paper 1D past paper a job is based on.

## Deploying

The server already runs DINO's compose project, which owns the external `dino-app` network and,
for now, the `cloudflared` tunnel container, which reaches this stack as
`http://materials-shop-web:8080`. Under the data rules the site moves off the tunnel to its own
DNS record and certificate on the server, as `auth.mr-salih.org` and `ums.mr-salih.org` already
are (docs/DATA-RULES.md, M10): point the TLS proxy that serves those at `127.0.0.1:8081`.

**The UK copy** (materials.mr-salih.uk, on prod-uk) is set up by the UK dashboard's Add repo from
`deploy/dino-app.json` (`installations.uk`): its folder, settings, sign-in secret, address and sign-in.
It also follows `main`, with its own Approve. The steps below are for the Saudi copy.

First time:

```bash
git clone https://github.com/LeroySalih/materials-shop.git && cd materials-shop
cp .env.example .env   # set MATERIAL_SHOP_OIDC_SECRET, ADMIN_PERSON_IDS, APP_ORIGIN
docker compose up -d --build
curl -s http://127.0.0.1:8081/healthz   # ok
curl -s http://127.0.0.1:8081/api/health   # {"ok":true} (the API and its database)
```

Updates: run `./scripts/deploy.sh`. It backs up the database to `./backups/` (a checked,
consistent copy; the newest 14 are kept, `KEEP_BACKUPS=n` to change; not in the UK, where only the dashboard makes
backups), runs `git pull --ff-only`,
rebuilds and restarts both containers, waits until the game and the API answer on port 8081, then
removes every image no container uses, then the build cache, to free disk space (volumes are never touched;
`SKIP_PRUNE=1` skips the prune). It stops at the first failure, so a failed backup means nothing
is pulled or rebuilt. The prune is host-wide: DINO's next build also starts without a cache, and an image for a
stopped container is kept but one with no container at all is deleted (it is pulled or rebuilt
when next needed).
The manual equivalent is `git pull && docker compose up -d --build`. `.env` is read when the container starts and
written into `/config.json`, so a config change needs only `docker compose up -d`.

The stack has two containers: `materials-shop-web` (nginx: the game, and `/api/` passed on; no
access log) and `materials-shop-api` (Node + SQLite: flags, class games and quick games, teachers,
classes). The database schema upgrades itself when the API starts. The database lives in the
`api-data` volume; see [docs/DATABASE.md](docs/DATABASE.md) for backups. Never use
`docker compose down -v`.

The app is a PWA: after the first visit it works offline, and a new deploy is picked up on the
next visit. Regenerate the PNG icons from `public/icon.svg` with `node scripts/make-icons.cjs`.
