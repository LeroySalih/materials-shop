# Homework

A teacher sets a class a game as homework, with a due date. Pupils in the class see it on their
start screen and play it. The class page shows a completion list for each homework: who has done
it, who did it late, who has started, who hasn't, and who is late, with their results.

Homework comes with the **teacher plan** (£20 a year) and the **school licence** (£100 a year):
`homework` in `PLANS` (`server/accounts.mjs`). Leroy chose the teacher plan on 04-12-2026; the
school licence has everything in the teacher plan, so it has homework too. On the free plan the
class page says what homework does and offers the upgrade.

## For the teacher

On a class page (`/teacher/classes/:id`), under **Homework**:

1. Pick the game, as for a live game: a day in the shop or against the clock (and its minutes),
   difficulty, topics, past-paper customers only.
2. **Games to play to the end**: 1 to 5 (the API takes up to 10).
3. **Due**: a date and time. It starts at a week today, 5 pm.
4. **Name** (optional): pupils see it, e.g. "Timbers before Friday's test".
5. **Set the homework.**

Each homework in the list shows its due date, the game and a count ("3 done, 1 done late, 4 started,
6 not started", or after the due date "… 5 late"). **Who has done it** opens the completion list:
every pupil in the class with their status, their best takings and % for that homework, how many of
their games were played to the end, and when they finished. Pupils who need chasing come first; any
column sorts, and **Download as a spreadsheet (CSV)** saves it. **Change due date** moves the date
(the statuses follow); **Delete** removes the homework, and pupils' games stay in their history.

Another teacher's class in the school (school licence) shows its homework and lists read-only.
A paused class (past the plan's number of classes) can't be set homework.

## For pupils

A pupil in the class sees **Your homework** on `/play`: each homework due in the future or in the
last 28 days (at most 20), soonest first, with its name, due date, game, how many games it needs,
their best score for it, and a status: *To do*, *Started*, *Done*, *Done (late)* or *Late*.
**Do your homework** (or **Carry on**, or **Play it again**) starts the teacher's game; **Play
again** at the end plays it again for the same homework, and **Back to the start** ends it. The
end-of-game page says whether the game counted. Homework isn't offered while the pupil is in a class
game.

## When a game counts

A game counts towards homework only when it is played to its end:

- **A day in the shop**: all 8 customers served, or the stars ran out (5 sales lost).
- **Against the clock**: the clock ran out. The server checks that the game's first and last
  reports are at least the game's minutes apart (less 10 seconds for the network); the game's clock
  stops while a pupil reads feedback, so a real game always takes at least that long.

Pressing **End game** early records the game (it is in the pupil's history and shows as *Started*)
but doesn't count. The game must be the one set: the server refuses a homework game whose settings
differ from the homework's.

## Statuses

For each pupil and homework, from their games for it (`pupilStatus`, `server/homework.mjs`):

| Status | Means |
| --- | --- |
| `done` | They played the number of games set to the end, the last of them by the due date |
| `done-late` | As above, after the due date |
| `started` | Not done, the due date hasn't passed, and they have played at least one game for it |
| `not-started` | Not done, the due date hasn't passed, no games for it |
| `late` | Not done and the due date has passed (`started` says whether they began) |

"Done at" is when the game that completed it ended. Best takings is their best game played to the
end, else their best game for it.

## What is stored

Table `homework` (migration 9): class, name, settings, games, when it was set, due date. Deleting a
class deletes its homework. Each class game gains `homework_id` (null when not played as homework;
set to null when the homework is deleted) and `completed` (played to its end). No new pupil data.

## API

Teacher (Bearer teacher token). 402 without homework in the plan; 403 changing another teacher's class.

| Request | Does |
| --- | --- |
| `GET /api/classes/<id>/homework` | `{pupils, homework: [{id, title, settings, games, setAt, dueAt, counts: {done, doneLate, started, notStarted, late}}]}`, latest due first |
| `POST /api/classes/<id>/homework` `{title?, settings, games?, dueAt}` | sets homework; `dueAt` an ISO time in the future, within a year |
| `GET /api/classes/<id>/homework/<hid>` | `{homework, pupils: [{id, name, status, started, games, completed, doneAt, best}]}` |
| `POST /api/classes/<id>/homework/<hid>` `{title?, dueAt?}` | changes the name or due date |
| `DELETE /api/classes/<id>/homework/<hid>` | deletes it |

Pupils: `GET /api/class/<code>/pupils/<pid>` also returns `homework: [{id, title, settings, games,
setAt, dueAt, status, completed, best}]` (empty when the class isn't recording games or the
teacher's plan has no homework). A game played for homework sends `homework: <id>` with each
progress report (`POST /api/class/<code>/pupils/<pid>/plays/<gameId>`), and no class game code.
An unknown or deleted homework id, or a teacher whose plan lapsed, records the game without it.
