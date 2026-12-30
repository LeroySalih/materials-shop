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
- `scripts/release-test.sh`: everything a change must pass (below); the "Tests" check runs it.
- `scripts/reset-preview-data.sh`: wipes the preview's database and seeds it again (Leroy runs it on coding; see README).
- `scripts/deploy.sh`: the live deploy (build, checks; a failed check rolls back to the previous images). In the UK the dashboard makes the backups, so it takes none; elsewhere it backs up first and rolls back to that database too.

## How work moves in this repo (Leroy's rules, 17-12-2026)

The same four steps as every one of Leroy's repos:

1. **Work on a branch.** Commit to your `claude/<topic>` branch (or the one your thread was given),
   started from a fresh `origin/main`, and push. **Every push to a `claude/*` branch shows on the
   preview, materials-preview.mr-salih.uk, within about 2 minutes** (the most recently pushed
   `claude/*` branch, with the standard made-up data from `scripts/seed.mjs`; `scripts/preview.sh`).
   **Push first, test after** (Leroy, 29-12-2026): push a change as soon as it is written, tell Leroy it is on its way to
   the preview and the tests are still to run, then write the missing tests, run them, and push again if one fails.
   Tests must still pass before a merge, release or live deploy. No secrets or real people's data on a preview, and don't
   replace another thread's unreleased work there.
   Tell Leroy: "On the preview: `<branch>` at `<short sha>`".
2. **Open a pull request into `main`.** The "Tests" check (`.github/workflows/tests.yml`) runs
   `scripts/release-test.sh` on it. Fix it until it is green.
3. **Merge only on Leroy's word.** When Leroy says "merge the PR" (or the same in other words) in your
   thread, merge it with a merge commit:
   `gh api -X PUT repos/LeroySalih/materials-shop/pulls/<n>/merge -f merge_method=merge`.
   Never merge a red PR, never merge without his words, and never push `main` directly. If GitHub
   refuses the merge, stop and ask Leroy to press Merge on the PR; don't get round it.
4. **Leroy approves on the dashboard.** Live (materials.mr-salih.uk) follows `main`; the UK dashboard holds each deploy
   as **Needs approval** until Leroy approves with his passkey, and allows that only once the "Tests" run
   on that commit in `main` passed. `scripts/deploy.sh` rolls back to
   the previous images if the new version fails its checks. After the merge, tell
   Leroy: "Merged PR <n> into main at `<short sha>`; it is waiting for your Approve on the dashboard."
   If the tests on `main` fail, fix it on a new branch and PR.

- **Add or update tests with every change.** New behaviour gets a test, a fix gets a test that failed before it, and a changed behaviour updates its test: unit and API tests in `src/**/*.test.ts` and `tests/*.test.ts`, browser behaviour in `tests/e2e/`. A new table or column also gets its rows in `scripts/seed.mjs` (made-up data, fixed ids) and a check in `tests/seed.test.ts`.
- Work is not finished until it is committed and pushed. Never end a turn with uncommitted changes; if you can't finish, push what you have and say so.
- If your branch falls behind main, merge `origin/main` into it (no rebase) and push, so the preview and the PR test what will really ship.
- Keep `scripts/release-test.sh` passing: run it (or at least `npm run check` and `npm run e2e`) before you tell Leroy something is ready, and say which you ran.
- Never commit secrets: `.env` files, keys, tokens, passwords.

## Branch rules

1. **One working branch at a time.** Before you start, check for an open PR or a `claude/*` branch not
   yet merged into `main`. If there is one, carry on on it if it is your thread's or the work belongs
   together; otherwise ask Leroy (or the coordinator) whether to wait, build on it, or have it closed first.
2. **Always branch from a fresh `main`** (`git fetch origin main`, start from `origin/main`).
3. **Merged branches are deleted automatically**; don't recreate one, start the next work from `main`.
4. **Old branches show on the dashboard** (older than about a week with no merge): finish them, or tell
   Leroy so he can close them.
- Branch names `claude/<topic>`: 2 to 5 lowercase hyphenated words. Commit messages: one plain summary
  line saying what changes for users (about 70 characters, no full stop), a blank line, then why and
  which tests you ran.
- If a push is refused (rulesets, hooks), stop and tell Leroy what was refused. Never get round it.

The guides for agents are at https://dashboard.mr-salih.org/public/ (no sign-in needed); this file
wins where they differ.

## The release test

`scripts/release-test.sh` builds the Docker images, starts the stack on a fresh, empty database
with the seed loaded, runs `npm run check`, a curl smoke test (site up, key pages, API, the seed,
the sign-in redirect) and `npm run e2e` against the running containers, then tears everything
down; any failure exits non-zero. It runs as its own compose project
(`scripts/release-test/compose.yml`: its own names, image tags, port 18081 and volume) so it can
run on the server beside the live stack, and a fake Keycloak discovery document stands in for the
real one, so it needs no secrets and nobody can sign in. `KEEP_STACK=1` leaves it up to look at a
failure. On GitHub Actions it first sets up what the bare runner lacks (Node 22 if needed, `npm ci`,
Playwright's Chromium), because `tests.yml` is the same in every repo and has no setup steps.

## Rules the app must keep (docs/UMS-LOGIN.md, last section)

- UMS alone switches guests and school accounts on and off: never add a switch here, and check on the server, not only on the page.
- Leaderboards stay off unless the school (or a quick game's host) turns them on. The Childline notice keeps its exact words.
- Work of signed-in people never goes in browser storage. A request a page sends by itself never counts as use (2-hour sign-out).
- A new table about people, classes or schools must be added to `server/removals.mjs`. Each country's legal details are in `src/app/place.ts`.

## Data rules that tests and seeds must keep

- No real people anywhere: not in the seed, fixtures or tests. Use made-up UMS-style ids
  (`5eed0000-…` in the seed) and made-up names.
- Don't store copies of UMS data (names, classes, rosters, plans): read them live.
- Don't add pricing, plans, trials or billing pages back: the licence is arranged in UMS only.
- Dates in the UI are DD-MM-YYYY.
