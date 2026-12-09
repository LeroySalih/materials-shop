# Working on materials-shop

The Materials Shop: a React + TypeScript + Vite game (`src/`, content in `content/*.json`) served
by nginx, with a small API in `server/` (plain Node, built-in SQLite, no dependencies). Everyone
signs in with their school account through UMS and Keycloak; UMS is the only source of schools,
classes, pupils and names, and the database keeps only the game's own data keyed on UMS ids
(`docs/DATA-RULES.md`). See `README.md` for the layout and `docs/` for each part.

- `npm run check`: content validation, type check, unit and API tests (vitest).
- `npm run e2e`: Playwright end-to-end and accessibility tests (starts a preview and an API itself,
  or runs against `E2E_BASE_URL`).
- `npm run seed`: the standard made-up dataset (`scripts/seed.mjs`) into `.data/`, safe to run again.
- `scripts/release-test.sh`: everything a release must pass (below).
- `scripts/deploy.sh`: the live deploy on dino.ksa (backup, build, checks; a failed check rolls back to the previous images and the pre-deploy database).

## How work moves in this repo (Leroy's rules)

1. **You work on your own branch** `claude/<topic>` (a cloud thread's own `claude/...` branch counts), started from an up-to-date `origin/main`.
2. **Every push to a `claude/*` branch shows on the preview, materials-preview.mr-salih.org, within about 2 minutes** (the most recently pushed `claude/*` branch, with the standard made-up data from `scripts/seed.mjs`; `scripts/preview.sh`). Commit and push often, and after each push tell Leroy it is on the preview, with the branch name and short commit id.
3. **Leroy releases.** When he is happy with the preview he runs the **Release** workflow (Actions tab) with your branch: he approves first, then it merges the branch into main, runs `scripts/release-test.sh`, and if that passes moves `prod`, which goes live. You never push `main` or `prod`, merge into them, or rebase or force-push anything shared.

- **Add or update tests with every change.** New behaviour gets a test, a fix gets a test that failed before it, and a changed behaviour updates its test: unit and API tests in `src/**/*.test.ts` and `tests/*.test.ts`, browser behaviour in `tests/e2e/`. A new table or column also gets its rows in `scripts/seed.mjs` (made-up data, fixed ids) and a check in `tests/seed.test.ts`.
- Work is not finished until it is committed and pushed. Never end a turn with uncommitted changes; if you can't finish, push what you have and say so.
- If your branch falls behind main, merge `origin/main` into it (no rebase) and push, so the preview and the release test what will really ship.
- Keep `scripts/release-test.sh` passing: run it (or at least `npm run check` and `npm run e2e`) before you tell Leroy something is ready, and say which you ran.
- Never commit secrets: `.env` files, keys, tokens, passwords.

## The release test

`scripts/release-test.sh` builds the Docker images, starts the stack on a fresh, empty database
with the seed loaded, runs `npm run check`, a curl smoke test (site up, key pages, API, the seed,
the sign-in redirect) and `npm run e2e` against the running containers, then tears everything
down; any failure exits non-zero. It runs as its own compose project
(`scripts/release-test/compose.yml`: its own names, image tags, port 18081 and volume) so it can
run on the server beside the live stack, and a fake Keycloak discovery document stands in for the
real one, so it needs no secrets and nobody can sign in. `KEEP_STACK=1` leaves it up to look at a
failure.

## Data rules that tests and seeds must keep

- No real people anywhere: not in the seed, fixtures or tests. Use made-up UMS-style ids
  (`5eed0000-…` in the seed) and made-up names.
- Don't store copies of UMS data (names, classes, rosters, plans): read them live.
- Don't add pricing, plans, trials or billing pages back: the licence is arranged in UMS only.
- Dates in the UI are DD-MM-YYYY.

## DINO's dashboard and dino-webhook (how pushes reach the preview and live)

The shared rules for every app on Leroy's release flow are public at
**https://dashboard.mr-salih.org/public/** (no sign-in). Read them when the flow itself is in
question; this file wins where they differ. Read 09-12-2026:

| Doc | What it holds |
| --- | --- |
| `branches.md` | branch names, commits, pushing and reporting, pull request rules, the "never" list |
| `release-flow.md` | how a push reaches the preview and live; the table of apps, repos, previews and live hosts |
| `prompt.md` | the starter prompt for an agent thread on a release-flow app |
| `new-app.md` | the "release kit" a repo needs before the dashboard's **Add repo** page accepts it |
| `app-CLAUDE.md` | the CLAUDE.md every app repo starts from |
| `release.yml` | the shared Release workflow (only its Test step differs per repo) |

What matters for this repo:

- **There is no HTTP webhook for this app to call or receive.** "dino-webhook" is Leroy's
  dashboard/deploy service (its own repo, not on the release flow: changes there go by pull
  request into its `main`). It watches GitHub and drives the servers; this app talks to it only
  through git, scripts and a commit status. No endpoint, payload, signing secret or env var for it
  belongs in this repo. GitHub holds no keys to the servers.
- **Preview** (server `coding`, folder `/srv/preview/materials-shop`, project
  `materials-shop-preview`): after any push to a `claude/*` branch the dashboard agent checks that
  branch out and runs `scripts/preview.sh` (`--reset` wipes and re-seeds). The hostname
  materials-preview.mr-salih.org reaches the container `<app>-preview-web` by name, so the
  preview has no host port. One preview per app; the last push wins. Only Leroy can sign in there.
- **Release**: Leroy runs the **Release** workflow (Actions tab, inputs `branch` and optional
  `sha`; refused if the branch moved past that sha). It merges with the message
  `Release claude/<topic> (abc1234)`, runs `scripts/release-test.sh`, pushes `main`, merges
  `main` into `prod` by pull request and sets the commit status **`dino/release`** (state
  success, `target_url` = the run) on the released `prod` commit. It uses only the built-in
  `github.token`; no repository secrets.
- **Live** (server `dino`, folder `/opt/materials-shop`): the dashboard checks the `dino/release`
  status against the Release run (right workflow, from `main`, approved by Leroy) and only then
  has dino.ksa's agent run `scripts/deploy.sh` (`git pull --ff-only`, build, checks, roll back on
  failure; a non-zero exit is reported as a failed deploy).
- `main` and `prod` refuse direct pushes (GitHub rulesets). Never run the Release workflow,
  approve a release, deploy, or change `release.yml`, rulesets or repo settings unless Leroy asks
  for that exact change.
- **Manifest gap**: `new-app.md` asks for `deploy/dino-app.json` (keys `name`, `repo`,
  `description`, `approvers`, `prod`, `preview`, `keycloak`; `prod`/`preview` each have
  `server`, `dir`, `command`, `hostname`, `service`, `env`, `secrets` (value *names* Leroy types
  on Add repo, never values), `withoutSecrets`; `prod.timeoutMinutes`; optional
  `preview.reset`; `keycloak` lists sign-in addresses Leroy adds by hand). This repo has none
  yet; `LeroySalih/pdf-splitter` is the worked example. Add it only when Leroy asks.

Not the same thing: the game's old results callback (`CALLBACK_URL`) is removed
(`docs/DATA-RULES.md` M10), and sign-in goes through UMS/Keycloak (`docs/UMS-LOGIN.md`).
