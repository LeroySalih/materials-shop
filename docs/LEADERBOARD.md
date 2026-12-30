# Class games and quick class games

Two kinds of game put a live **leaderboard** on the classroom screen (`server/leaderboard.mjs`,
`src/app/ClassGames.tsx`, `src/app/Host.tsx`). Both follow the data rules
([DATA-RULES.md](DATA-RULES.md)).

| | Quick class game | Class game |
| --- | --- | --- |
| Who starts it | anyone, with no account, at `/host` | a teacher, signed in with their school account, from a class page |
| Who joins | anyone with the code | only that class's pupils (signed in, from their start screen) |
| Names on the board | made up by the game: `colour-material-animal` ("red-wood-fox"); nobody types one | the pupil's name from UMS, read live for the board and never stored |
| How long it is kept | until it ends: the host ends it (deleted at once), or 35 minutes after it closes (3 hours after it starts unless stopped), deleted by the next 5-minute tidy | 30 days; the games stay in the class's results |
| The host's key | a host token, kept only in that browser tab (sessionStorage) | the teacher's sign-in |


**Scores and places are off by default** (design rules 5 and 8, 30-12-2026). A class game shows them only when the class's school has
turned on leaderboards (and rankings, for places) in UMS; the board asks UMS again each time it loads. For a quick game, which has made-up names only,
the host ticks *Show scores and places*. Off, the board lists who is playing by name, and the API sends no scores.

## Hosting a quick game

1. Press **Create a game** (`/host`; on the landing page and the start screen for guests
   and teachers). Pick the game (mode, minutes, topics, difficulty) and how players start:
   - **Live game** (the default): players wait in a lobby; **Start the game for everyone** starts
     every game at once with the same customers (one shared seed). Each player plays one game;
     anyone who joins later starts straight away.
   - **Players start when they're ready**: as many games as they like; the board shows each best.
2. Put the board on the classroom screen (**Full screen** helps). It shows the code in large type
   and refreshes every 3 seconds. Run the game from that tab: closing it leaves the game to end by
   itself, with no way back to the board.
3. **End the game and delete it** deletes the game, its players and their games now.

At most 60 players per game; at most 20 quick games an hour from one address (counted in memory).

## On the board

- Each player's **best** game counts: most takings first; equal takings, fewer customers first.
- **%** is the takings as a share of the money on offer, £50 for every customer served.
- **×** (lobby) and **Remove** take a player out of the game with their games; their token stops
  working. **Hide** only takes them off the screen (*Hidden from the board* puts them back).
- **Stop new games** closes the code; games under way can finish. **Reopen for 3 hours** opens it
  again.

## For players

On `/play`, type the code under **Playing a game in class?** and press **Join**. A quick game
gives the player a made-up name; a class game is joined from the pupil's class box (*Join the live
game*) or with its code by a pupil in that class. The place in a game is kept for the browser tab.
A link that fills in the code: `https://<host>/play?join=K7QM2X`.

## What is stored

A quick game: its code, settings, the hash of the host token, each player's made-up name and the
hash of their player token, and each game's takings, customers served, full sales and whether it
finished. No account, no typed name, no address. All of it is deleted when the game ends.

A class game: the same, plus the class and the teacher's id, and each player's UMS person id.

## How it is checked

- Every report is checked against the game's rules (£50 a full sale, £25 a smaller one, 8 customers
  in a day, scores only go up, about one customer every 1.5 seconds at most).
- Joins and code look-ups are limited to 300 an hour per address (in memory), which stops anyone
  guessing codes.
- The board and its buttons need the host token (quick game) or the class's teacher (class game).

## API

| Request | Who | Does |
| --- | --- | --- |
| `POST /api/sessions` `{settings, live}` | anyone | starts a quick game; returns its code and `hostToken` |
| `POST /api/sessions` `{settings, live, classId, title}` | the class's teacher | starts a class game |
| `GET /api/sessions` | teacher | their class games from the last 30 days |
| `GET /api/sessions/<code>` | anyone | settings, whether it is open, whether it is quick |
| `POST /api/sessions/<code>/join` `{}` or `{classPupilId, classPupilToken}` | anyone (quick) or the class's pupils | returns `playerId`, `playerToken`, `name` |
| `GET /api/sessions/<code>/players/<id>` | the player | has the live game started? |
| `POST /api/sessions/<code>/players/<id>/plays/<gameId>` | the player | records progress, returns `{rank, of}` |
| `GET /api/sessions/<code>/board` | the host | the ranked players |
| `POST /api/sessions/<code>/open` `{open}` | the host | stops or reopens new games |
| `POST /api/sessions/<code>/start` | the host | starts a live game |
| `POST /api/sessions/<code>/end` | the host of a quick game | ends it and deletes everything in it |
| `POST /api/sessions/<code>/players/<id>/hidden` `{hidden}` | the host | hides or shows a player |
| `POST /api/sessions/<code>/players/<id>/remove` | the host | removes a player and their games |

## Turning it off

Set `LEADERBOARD=off` in `.env` and run `docker compose up -d`.

## The shared clock and refreshing (5 Dec 2026)

A live game against the clock runs on **one shared clock** from the moment the host presses
*Start the game for everyone*: every player's timer and the board's countdown show the same time,
and it keeps running between customers. A player who joins late gets the time that is left.

A player who refreshes the page mid-game picks up the same game where they were (same customers,
takings and game, on the same clock). The game in progress is kept in that tab's sessionStorage
(`materials-shop.live-play`: the game's own state, nothing about the player) and removed when the
game ends or they leave.

**Rejoin game.** The `/play` live game panel (and the front page, while the tab is in a live game)
shows *Rejoin game* whenever the player's game is still running: this tab still holds it, or the
server says the game takes scores, the player's game hasn't finished and (against the clock) the
shared time hasn't run out. `GET /api/sessions/:code/players/:id` gives the player's last score
(`play: {gameId, money, served, full, finished}`) and `takesScores`. If the tab lost its copy (a new
version of the site took over, another tab, a crash), Rejoin carries on the **same game id** from
that score (`continueGame` in `src/engine/game.ts`: the same customers from the shared seed, the next
one after those served, the takings so far; `GameState.before` counts the earlier customers in the
totals). A day game carries on with the stars it started with, since stars lost before aren't kept,
and a class pupil's per-answer list (results by material type) holds only the answers after it.
With no score yet, Rejoin starts their one game.

The footer shows when the site was built (*Version YYYY-MM-DD HH:MM UTC*). The site works offline,
so after a deploy the first load can still run the old version; the next load runs the new one.
