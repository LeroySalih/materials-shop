# Classes

A teacher with a licence ([SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)) makes **classes**. Each class
has a six-character code. A pupil joins once, and from then on every game they play on that
device is recorded for the teacher. This is different from a **class game**
([LEADERBOARD.md](LEADERBOARD.md)), which is a live leaderboard for one lesson.

## For the teacher

1. Sign in (`/signin`, or `/signup` to sign up free) to reach the teacher page (`/teacher`),
   then **Make a class**: a name, and either *Pupils choose their own game* or *Everyone plays the
   same game* (chosen right there).
2. Show the code, or share `https://<host>/play?join=<code>`.
3. Open the class to see each pupil: games played, customers served, the share of full sales,
   their best day's takings and when they last played. Press a pupil's name for their games.

You can rename or remove a pupil (removing deletes their games, and their device leaves the
class), stop new pupils joining, make a new code (the old one stops working; pupils already in
stay in), switch between a set game and pupils' choice, rename the class, or delete it.
A class holds up to 60 pupils; a teacher can have up to 60 classes.

## For pupils

On the start screen, type the code under **Join your class** (signed in with DINO, they appear as
"Sam T."; as a guest they type a name). The start screen then shows **Your class**. If the
teacher set the game, it's the one they play. **Leave the class** stops their games being
recorded. A pupil can also join a class game while in a class; that game's settings win, and the
game is recorded in the class too.

The place in a class is kept in the browser's storage on that device (it survives closing the
tab). A DINO pupil who joins again on another device is the same pupil in the class.

## How many classes, and when a licence ends

The free plan has 1 class, the teacher plan 5, a school licence any number; every class takes up
to 30 pupils (see [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)). When a licence ends, the teacher's oldest
classes, as many as the free plan allows, carry on and the rest are *paused*: still visible, but no
one new can join and pupils' games aren't recorded (pupils see "Your class isn't recording games at
the moment"). Nothing is deleted.

## What is stored

The class (name, code, settings), each pupil's name in the class (and a DINO pupil's DINO user id),
and for each game: its settings, takings, customers served, full sales, and when it started and
last reported. No answers, emails or full names. The same checks as the class leaderboard stop
impossible scores.

## API

| Request | Who | Does |
| --- | --- | --- |
| `GET /api/classes`, `POST /api/classes` `{name, settings}` | teacher | their classes; make one |
| `GET /api/classes/<id>`, `POST /api/classes/<id>` `{name?, settings?, joining?}`, `DELETE` | its teacher | the class and pupils; change; delete |
| `POST /api/classes/<id>/code` | its teacher | a new code |
| `GET/POST/DELETE /api/classes/<id>/pupils/<pid>` | its teacher | a pupil's games; rename `{name}`; remove |
| `GET /api/class/<code>` | anyone | name, teacher, settings, whether it takes pupils |
| `POST /api/class/<code>/join` `{name}` | anyone (DINO token optional) | returns `pupilId`, `pupilToken` |
| `GET /api/class/<code>/pupils/<pid>` | the pupil | still in the class? |
| `POST /api/class/<code>/pupils/<pid>/plays/<gameId>` `{settings, money, served, full, finished}` | the pupil | records a game's progress |

## Seeing every game

The class page's pupil table sorts by any column: pupil name, games, **sales** (takings from all
their games), **best day** (best finished day of 8 customers), full sales and last played. Click a
pupil's name for every game they've played, newest first: takings, % of the money on offer,
customers, full sales, when, the settings, and where it was played (on their own, a class game or
a live game). **Every pupil's games** lists the whole class's games in one list, and **Download as
a spreadsheet (CSV)** saves it. Games are recorded for pupils who have joined the class; a game in a
class game or live game is recorded in the pupil's class too.

## Live games in a lesson

On a class page, **Live game in the lesson** sets up a game for that class: pick the game (a day in
the shop or against the clock, minutes, difficulty, topics, past-paper customers only), give it a
name if you like, and press **Open the lobby**. The board opens on the lobby.

Pupils in the class see **Join the live game** on their start screen within a few seconds (it
checks every 5 seconds); no second code. One tap puts them in the lobby, named as they are in the
class. Press **Start the game for everyone** and every pupil's game starts at once with the same
customers; each plays one game, which is recorded with their other games as a live game. **Stop
new pupils joining** on the board ends the offer. **This class's live games** on the class page
lists earlier ones, to show their results again.

Out of lessons nothing changes: pupils press **Open the shop** and practise on their own, and those
games are recorded too.

A live game for anyone, not tied to a class, is still on the teacher page under **Quick class game
(no class needed)**; pupils join that with its code ([LEADERBOARD.md](LEADERBOARD.md)).
