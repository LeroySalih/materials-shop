# Classes

> **Since 5 Dec 2026** ([DATA-RULES.md](DATA-RULES.md)): every class is a UMS class in a verified
> school. Pupils join through UMS with their teacher's code and are keyed on their UMS person id;
> nobody joins with a typed name, and a teacher can't rename a pupil (names come from UMS). A
> class made before school accounts takes no pupils or games until moved to UMS, and
> `retire-legacy.mjs` deletes it. A pupil's place in a class is kept for the browser tab and found
> again from their school account at the next sign-in. Where the text below mentions guests,
> DINO, sign-up or the teacher plan, it describes what was removed; pupil history and homework now
> come with the School Licence.

A teacher with a licence ([SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)) makes **classes**. Each class
has a six-character code. A pupil joins once, and from then on every game they play on that
device is recorded for the teacher. This is different from a **class game**
([LEADERBOARD.md](LEADERBOARD.md)), which is a live leaderboard for one lesson.

## For the teacher

1. Sign in (`/signin`, or `/signup` to sign up free) to reach the teacher page (`/teacher`),
   then **Make a class**: a name, and either *Pupils choose their own game* or *Everyone plays the
   same game* (chosen right there).
2. Show the code, or share `https://<host>/play?join=<code>`.
3. Open the class to see its pupils. With pupil history (the teacher plan and the school
   licence): games played, customers served, the share of full sales, their best day's takings and
   when they last played; press a pupil's name for their games. On the free plan: their names and
   when they joined, and each live game's leaderboard; their games are still recorded, and show
   on upgrading.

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

Classes need the School Licence (or its 7-day trial): 20 classes across the whole school, each of
up to 30 pupils (see [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)). There is no free plan.

**Which classes the licence covers** is the school's choice, made in UMS: the school admin ticks
the covered classes on UMS's school page (`<UMS_ORIGIN>/school/<school id>`), up to the plan's
limit. The app reads that choice from `GET /v1/me/licensed-classes` (billing.mjs
`refreshLicensed`) and keeps the last answer on the school's row (`schools.ums_licensed`, migration
14). It is asked again with the plan (when the token's `ent` changes, or after 10 minutes) and on
every `GET /api/classes`, so pupils' games are checked against it while the teacher is away; if UMS
can't be reached the stored answer stands.

- **Chosen** (`chosen: true`): exactly the classes here whose UMS class is in `class_ids`, whoever
  made them, are covered. Age doesn't matter, and a new class isn't covered until it is ticked.
- **Not chosen yet**: the school's oldest classes, up to the limit, as before.
- A class with no UMS class (from before school accounts) is never covered.

Every other class is *paused*: still visible, but no one new can join and pupils' games aren't
recorded (pupils see "Your class isn't recording games at the moment"). Its class page says "This
class isn't one of the classes your school's licence covers …", with a link to the UMS school page
for a teacher who is a school admin. Nothing is deleted; when the licence ends every class is paused.

## What is stored

The class (name, code, settings), each pupil's name in the class (and a DINO pupil's DINO user id),
and for each game: its settings, takings, customers served, full sales, when it started and last
reported, and each answer (`class_plays.answers`, from 04-12-2026: the job, the material chosen,
the job's material type and the outcome; null for older games). No emails or full names. The same
checks as the class leaderboard stop impossible scores, and the answers must match the score
(one per customer served, the full sales and takings they add up to).

## School licence: every class, and results by material type

On a school licence every teacher in the licence has **Your school's results** (`/teacher/school`):
every class in the school with its teacher, pupils, games, share of full sales and last game. They
can open any of them read-only (another teacher's class can't be changed: 403), with each
pupil's history.

**Results by material type** (on each class page, and across the school on the school's page)
come from the recorded answers. Each answer counts under the material type of the customer's job:
the category of the materials that suit it best (`jobCategory` in `src/content/index.ts`; the
content validator warns when a job's best materials span categories). For each type: answers, and
the share with full marks, part marks and lost; the three jobs lost most often; and the three
materials most often wrongly chosen. A class's results also give each pupil's share of full
marks per type. The server keeps only ids (`server/classes.mjs`, `analyse`); the page names them
from the content.

## With school accounts (UMS)

Under `AUTH_PROVIDER=ums` a class is also a class in UMS, which owns its join code, who is in it
and PIN cards; this app keeps the class's settings, games, homework and live games
(`classes.ums_class_id`, migration 12; `server/ums-classes.mjs`). Every UMS call is made with the
caller's own context token, so UMS decides who may do what.

- **Make a class**: `POST /api/classes {name, settings}` makes it in UMS too (`POST /v1/classes`,
  subject "Design & Technology"), within the plan's classes. The reply has `renew: true`; the page
  then asks `/api/auth/session?renew=1`, so the new class is in the token's `caps`.
- **Classes made elsewhere** (DINO, the school): `GET /api/classes` lists them as `umsClasses`;
  `POST /api/classes {umsClassId, settings}` uses one here (it counts towards the plan).
- **Older classes** (from before school accounts): *Move to school accounts*
  (`POST /api/classes/<id>/ums`) makes the UMS class. Their pupils and games stay; nothing is deleted.
- **Pupils join** on UMS's join page with the join code or link (`/join/<code>?app=material-shop&return_to=…`,
  also shown as a QR code), then wait. The class page lists them under *Waiting to join*: *Let in*
  (`POST /api/classes/<id>/waiting/<person_id>/let-in`, refused when the class is full) or *Turn away*
  (`…/turn-away`). Everyone on the UMS roster gets a place here keyed on their person_id
  (`class_pupils.dino_sub`), shown as "Sara A.".
- **Signed in, a pupil's class is found by itself**: `GET /api/my-classes` (their context token)
  gives the classes here that UMS has let them into; the start screen joins the first, and on any
  device their own sign-in works for the class's pupil calls. A class tied to UMS can't be joined
  with its old code, or as a guest.
- **PIN cards**: `POST /api/classes/<id>/pin-cards {pupils: [{givenName, familyName}]}` makes the
  pupils in UMS and returns each card (school code, pupil ID, PIN) **once**, to print; nothing is
  stored here. *New PIN* (`POST /api/classes/<id>/pupils/<pid>/pin`) gives a pupil a new one.
- A pupil on the UMS roster is removed in UMS (the school's admin), not here.

## API

| Request | Who | Does |
| --- | --- | --- |
| `GET /api/classes`, `POST /api/classes` `{name, settings}` | teacher | their classes; make one |
| `GET /api/classes/<id>`, `POST /api/classes/<id>` `{name?, settings?, joining?}`, `DELETE` | its teacher (GET: any teacher in its school licence) | the class and pupils (totals with pupil history); change; delete |
| `GET /api/classes/<id>/games` | as GET above, with pupil history | every game in the class |
| `GET /api/classes/<id>/analysis` | as GET above, on a school licence | results by material type, and per pupil |
| `GET /api/school`, `GET /api/school/analysis` | a teacher on a school licence | every class in the school; results by material type across it |
| `POST /api/classes/<id>/code` | its teacher | a new code |
| `GET/POST/DELETE /api/classes/<id>/pupils/<pid>` | its teacher | a pupil's games (pupil history); rename `{name}`; remove |
| `GET /api/class/<code>` | anyone | name, teacher, settings, whether it takes pupils |
| `POST /api/class/<code>/join` `{name}` | anyone (DINO token optional) | returns `pupilId`, `pupilToken` |
| `GET /api/class/<code>/pupils/<pid>` | the pupil | still in the class? With the class's open live game and its homework |
| `POST /api/class/<code>/pupils/<pid>/plays/<gameId>` `{settings, money, served, full, finished, session?, answers?, homework?}` | the pupil | records a game's progress; `answers` `[{j, m, c, o}]`; `homework` the homework it is played for |
| `…/api/classes/<id>/homework…` | teacher plan and up | homework with due dates and completion lists: [HOMEWORK.md](HOMEWORK.md) |

## Seeing every game

With pupil history, the class page's pupil table sorts by any column: pupil name, games, **sales** (takings from all
their games), **best day** (best finished day of 8 customers), full sales and last played. Click a
pupil's name for every game they've played, newest first: takings, % of the money on offer,
customers, full sales, when, the settings, and where it was played (on their own, a class game or
a live game). **Every pupil's games** lists the whole class's games in one list, and **Download as
a spreadsheet (CSV)** saves it. Games are recorded for pupils who have joined the class; a game in a
class game or live game is recorded in the pupil's class too.

## Homework

On the teacher plan and the school licence a teacher sets a class a game as homework with a due
date; pupils see it on their start screen, and the class page lists who has done it, who is late
and who hasn't started. See [HOMEWORK.md](HOMEWORK.md).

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
