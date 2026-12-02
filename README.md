# The Materials Shop

A GCSE Design and Technology (Edexcel 1DT0) game: customers describe a job, the pupil picks a
material and says why. Two ways to play (a day of 8 customers, or against the clock), three
difficulty levels, a topic picker and a study mode. Works offline and installs on phones and
Chromebooks. Progress is saved on the device only.

## Layout

| Path | What it is |
| --- | --- |
| `content/*.json` | All game content: categories, properties, materials, customer jobs. Edit these to change the game. |
| `src/content/` | Content schemas (`schema.ts`) and the cross-checks (`validate.ts`). |
| `src/engine/` | Pure game logic: scoring, reason choices, job picking (`index.ts`) and the game state machine (`game.ts`). No React, no storage. |
| `src/app/` | The React app: screens, shop scene, device storage. |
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

## Deploying (VPS behind a Cloudflare Tunnel)

```bash
git pull
docker compose up -d --build
```

The container listens on `127.0.0.1:8080` only; point the tunnel's public hostname at
`http://localhost:8080`. `/healthz` returns `ok`.

The app is a PWA: after the first visit it works offline, and a new deploy is picked up on the
next visit. Regenerate the PNG icons from `public/icon.svg` with `node scripts/make-icons.cjs`.
