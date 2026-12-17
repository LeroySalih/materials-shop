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
- `scripts/reset-preview-data.sh`: wipes the preview's database and seeds it again (Leroy runs it on coding; see README).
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
