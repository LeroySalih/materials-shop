# The Materials Shop

A GCSE Design and Technology (Edexcel 1DT0) game: customers describe a job, the pupil picks a
material and says why. The rebuild plan is in the project's plan doc; this repo is Phase 1.

## Layout

| Path | What it is |
| --- | --- |
| `content/*.json` | All game content: categories, properties, materials, customer jobs. Edit these to change the game. |
| `src/content/` | Content schemas (`schema.ts`) and the cross-checks (`validate.ts`). |
| `src/engine/` | Pure game logic: scoring, reason choices, job picking. No React, no storage. |
| `src/app/` | The React app. |
| `tests/parity.test.ts` | Proves the engine and content give the prototype's exact results. |
| `prototype/materials-shop.html` | The original single-file prototype, kept for reference. |
| `deploy/`, `Dockerfile`, `compose.yml` | Production image: nginx serving the static build on port 8080. |

## Working on it

```bash
npm install
npm run dev        # local dev server
npm run validate   # check content/*.json (errors fail; warnings are for review)
npm run check      # validate + typecheck + tests
npm run build      # production build in dist/
```

Work goes straight to `main`. Every push runs the checks in GitHub Actions.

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
