# Flagged answers

After every answer, a player can press **Flag this answer** and pick what's wrong from a fixed list
(`FLAG_REASONS` in `src/results/flags.ts` and `server/api.mjs`): the material should have scored
differently, the reason given is wrong, the customer's job isn't clear, or something else. There is
no box to type in (docs/DATA-RULES.md, M7). Use it to catch content you disagree with.

## Where flags go

Every flag goes to the game's **API** (`server/api.mjs`), which stores it in the SQLite database
([DATABASE.md](DATABASE.md)) at `POST /api/flags` on the game's own address.

A flag holds the customer (job id), the material and reason the player picked, how it scored, the
content version, the time and the flag reason. It holds **no name, no account id and no typed
text**, so anyone can flag and flags are not personal data. Flags made before 5 Dec 2026 may hold a
typed `comment`; they are shown until `retire-legacy.mjs --apply --clear-flag-comments` clears them.

A flag that can't be sent waits in memory and is sent again while the page is open (nothing is
written to the browser's storage). Each address can send at most 30 flags an hour (counted in
memory).

## Seeing them

Sign in with your school account as a teacher. The teacher page has a **Flagged answers** button
(`/teacher/flags`). The list groups the same answer to the same customer, most-flagged first, with
how many picked each reason and the job's current best answers and needs. **Mark as checked** hides
a group once you've dealt with it (tick **Show checked** to see them again).

On the server:

```bash
docker compose exec api node query.mjs "SELECT at, job_id, mat_id, prop_id, reason FROM flags ORDER BY at DESC"
```

## Turning it off

Set `FLAGS=off` in `.env` and run `docker compose up -d`. The button disappears.

## Local development

`npm run api` runs the API on port 3000 with its database in `.data/`; `npm run dev` forwards
`/api` to it.
