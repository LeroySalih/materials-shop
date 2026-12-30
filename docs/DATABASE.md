# The database

The game's API (`server/`) keeps everything shared between devices in one **SQLite** database:
the flagged answers ([FLAGS.md](FLAGS.md)), class games (kept 30 days) and quick class games
(deleted when they end; [LEADERBOARD.md](LEADERBOARD.md)), teachers and their schools with the plan
UMS gave them ([SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)), classes with their pupils, games and homework
([CLASSES.md](CLASSES.md)), and UMS sign-ins (`ums_sessions`, with Keycloak's tokens encrypted;
[UMS-LOGIN.md](UMS-LOGIN.md)). What it may keep follows [DATA-RULES.md](DATA-RULES.md); migration 13
dropped the Paddle, licence-code and email sign-in tables. It uses Node's built-in `node:sqlite`
and has no dependencies.

| What | Where |
| --- | --- |
| Database file | `/data/materials-shop.db` inside the `materials-shop-api` container |
| On the server | the `api-data` Docker volume (survives rebuilds and `docker compose down`) |
| Schema | `server/db.mjs`: numbered migrations, applied automatically when the API starts |

Only the `web` container can reach the API (at `/api/` on the game's own address); the database
is never exposed to the internet or the tunnel.

## Day to day

```bash
# Look at data (read-only)
docker compose exec api node query.mjs "SELECT count(*) AS flags FROM flags"
docker compose exec api node query.mjs "SELECT code, title, created_at FROM sessions ORDER BY created_at DESC LIMIT 10"

# Back up: writes /data/backup-<date-time>.db, a consistent copy even while the game runs
docker compose exec api node backup.mjs

# Back up to a file of your choice (used by scripts/deploy.sh)
docker compose exec api node backup.mjs /data/my-backup.db

# Copy a backup off the container
docker compose cp api:/data/backup-2026-12-02-17-00-00.db ./
```

`scripts/deploy.sh` takes a backup before every deploy and keeps it outside Docker, in
`backups/materials-shop-<date-time>.db` in the repo folder on the server (git-ignored; the newest
14 are kept). Each backup is checked with `PRAGMA integrity_check` before it is kept.

**Not in the UK** (`APP_ORIGIN` ends in `.mr-salih.uk`): there the dashboard makes, tests and restores every backup
(company design rules 9 and 31), so a deploy copies nothing, deletes the copies older deploys left once they are 14 days
old, and a failed deploy goes back to the previous images only. So a migration must leave a database that the version
before it can still use: add tables and columns, and drop or rename one only in a later release.

To restore, stop the API (`docker compose stop api`), copy the backup over
`/data/materials-shop.db` (for example with `docker compose cp` into a stopped container),
and start it again.

**Do not** run `docker compose down -v`: `-v` deletes the volume, and the database with it.

## Changing the schema

Add a new entry to the end of `MIGRATIONS` in `server/db.mjs`. Never edit one that has already
shipped: the database records how many have run (`PRAGMA user_version`) and only runs new ones.
`tests/api-server.test.ts` opens a fresh database with every migration on each test run.

## Local development

`npm run api` runs the API on port 3000 with its database in `.data/` (git-ignored), and
`npm run dev` forwards `/api` to it.
