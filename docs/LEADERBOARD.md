# Class leaderboard

A teacher starts a **class game** and gets a six-character join code. Pupils who join with the
code all play the teacher's game settings, and the teacher's **leaderboard** ranks everyone's
best game, live, ready to put on the classroom screen.

## For the teacher

1. Sign in as a teacher (DINO, or an email account: see [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md);
   every plan can start one, and a live game for a class needs a class the plan covers). On the start screen, set up the game you want
   (mode, minutes, topics, difficulty) as if you were going to play it.
2. On the **teacher page**, press **Class leaderboard**, give the game a name if you like (pupils
   see it, for example "10D materials") and choose how pupils start:
   - **Live game** (the default): press **Open the lobby**. Pupils who join wait in a lobby, and the
     board shows their names. Press **Start the game for everyone** and every pupil's game starts
     at once, with the same settings and the same customers in the same order (one shared seed;
     pupils' own past misses don't change the customers). Each pupil plays **one** game. Pupils
     who join after the start begin straight away, with the same customers.
   - **Pupils start when they're ready**: press **Start and show the leaderboard**. Pupils play as
     many games as they like.
3. Put the board on the classroom screen (**Full screen** helps). It shows the code in large type
   and refreshes every 3 seconds.

On the board:

- Each pupil's **best** game counts: most takings first; equal takings, fewer customers first;
  still equal, whoever got there first. Pupils can play as many games as they like.
- Columns: **Best day** (or **Best game** for timed games) is the best game's takings; **%** is
  those takings as a share of the money on offer, £50 for every customer served (a full day of 8
  is out of £400, so £300 is 75%); **Total sales** (not in live games) adds up all their games.
  Click any column heading to sort by it (name, best day, %, total sales, customers); click
  again to reverse. The ranks (#) stay by takings.
- *Playing* means a game has reported in the last 3 minutes; *Joined* means no game yet.
- **Remove** takes a pupil off the board (a silly nickname, a test entry). They can still play;
  **Removed from the board** at the bottom puts them back.
- **Stop new games** closes the code: no one new can join and no new games start, but games
  already under way can finish (up to 35 minutes). **Reopen for 3 hours** opens it again.
- A code takes new players for 3 hours, then closes by itself.

**Class leaderboard** also lists your class games from the last 30 days, so you can show an
earlier board again. Only the teacher who started a class game can see its board.

## For pupils

On the start screen, type the code under **Playing in class?** and press **Join**. A pupil signed
in with DINO appears as their first name and initial ("Sam T."); a guest types a name (letters,
numbers, spaces, at most 20 characters). The game settings are then the teacher's, shown on the
start screen. Every customer served updates the board, and the end screen says
"You're 3rd of 24 on the class leaderboard." **Leave the class game** goes back to normal play.

A teacher can also share a link that fills in the code: `https://<host>/play?join=K7QM2X`.

The place in a class game is kept for the browser tab (like DINO sign-in): closing the tab leaves
the game. A DINO pupil who joins again, on any device, is the same entry on the board; a guest who
joins again is a new entry.

## What is stored, and for how long

In the API's SQLite database ([DATABASE.md](DATABASE.md)): the class game (code, name, settings,
the teacher's DINO user id), each player (the name shown on the board, and for DINO pupils their
DINO user id) and each game's takings, customers served, full sales and whether it finished.
No full names, emails or answers. Everything is deleted 30 days after the class game started.

## How it is checked

- Starting a class game, the board and its buttons need a teacher: an email account's token, or a
  DINO teacher or admin token checked with DINO's `/oauth/userinfo`. Starting or reopening one
  for a class needs a class the teacher's plan covers; the teacher can always see their boards. The board is
  only for the teacher who started it.
- Joining gives the pupil a random player token; only that token can report that player's games.
- The server checks every report against the game's rules: £50 a full sale, £25 a smaller one,
  8 customers in a day, scores only go up, a finished game stays finished, and no faster than about
  one customer every 1.5 seconds. A determined pupil could still send made-up scores that fit the
  rules: it is a classroom game, and the teacher can remove anyone.
- Joins and code look-ups are limited to 300 an hour per address (a whole class shares one school
  address), which stops anyone guessing codes.

## API

All on the game's own address, passed to the `api` container by nginx (`server/leaderboard.mjs`).

| Request | Who | Does |
| --- | --- | --- |
| `POST /api/sessions` `{settings, title}` | teacher | starts a class game, returns its code |
| `GET /api/sessions` | teacher | their class games from the last 30 days |
| `GET /api/sessions/<code>` | anyone | name, settings, whether it is open |
| `POST /api/sessions/<code>/join` `{name}` | anyone (DINO token optional) | returns `playerId`, `playerToken` |
| `POST /api/sessions/<code>/players/<id>/plays/<gameId>` `{money, served, full, finished}` | the player | records progress, returns `{rank, of}` |
| `GET /api/sessions/<code>/board` | its teacher | the ranked players |
| `POST /api/sessions/<code>/open` `{open}` | its teacher | stops or reopens new games |
| `POST /api/sessions/<code>/players/<id>/hidden` `{hidden}` | its teacher | removes or puts back a pupil |

Look at the data on the server:

```bash
docker compose exec api node query.mjs "SELECT code, title, created_at, closed_at FROM sessions ORDER BY created_at DESC LIMIT 10"
```

## Turning it off

Set `LEADERBOARD=off` in `.env` and run `docker compose up -d`. The join box (for class games and
classes) disappears from the start screen.
