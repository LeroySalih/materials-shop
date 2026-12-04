# Flagged answers

After every answer, a pupil can press **Flag this answer** and, if they like, say why. Use it to
catch content you disagree with: a material marked wrong that should be right, a missing reason,
odd wording.

## Where flags go

Every flag from every device goes to the game's **API** (`server/api.mjs`), a small Node
container in this compose project that stores it in the SQLite database (see [DATABASE.md](DATABASE.md)). The game posts to `/api/flags` on its own address, and nginx
passes that to the container, so there is nothing extra to put on the tunnel.

A flag holds the customer (job id), the material and reason the pupil picked, how it scored, the
content version, the time and the pupil's comment. It holds **no name and no DINO id**, so
pupils can flag as guests and flags never count as pupil data.

Flags are rows in the `flags` table of `materials-shop.db`; a "checked" flag has `checked_at` set.

A device that is offline keeps its flags and sends them when it is back online. Each address can
send at most 30 flags an hour.

## Seeing them

Sign in with DINO (or the school account) as a teacher. The teacher page has a
**Flagged answers** button (`/teacher/flags`). The list groups the same answer to the same customer, most-flagged
first, with the pupils' comments and the job's current best answers and needs. **Mark as checked**
hides a group once you've dealt with it (tick **Show checked** to see them again).

The service checks each teacher's token with DINO's `/oauth/userinfo` and needs the `teacher` or
`admin` role, so `DINO_ORIGIN` must be set.

Without DINO you can query the database on the server:

```bash
docker compose exec api node query.mjs "SELECT at, job_id, mat_id, prop_id, comment FROM flags ORDER BY at DESC"
```

## Turning it off

Set `FLAGS=off` in `.env` and run `docker compose up -d`. The button disappears.

## Local development

`npm run api` runs the API on port 3000 with its database in `.data/`; `npm run dev`
forwards `/api` to it.
