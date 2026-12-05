# Classes

Since 5 Dec 2026 **UMS is the only source** of schools, classes, pupils, names, plans and which
classes the School Licence covers (Leroy: "only storing game specific data against UMS provided
IDs"; dino-ums notice *sign-in only, no shadow copies*). Materials Shop keeps the game's own data,
keyed on UMS ids, and reads everything else from UMS when a page needs it. If UMS is down, class
pages and class games don't work (Leroy accepted this); quick class games and guest play still do.

This site **only signs in**. Accounts, joining a class and class lists are UMS's: a pupil joins
a class in UMS (the teacher's UMS code or link, then the teacher lets them in), and there is no
join step, join code or sign-up page here.

## Which classes are in Materials Shop

A UMS class is a Materials Shop class when either:

- the school admin ticked it for Materials Shop in UMS (`licensed: true` in `/v1/me/classes`),
  which adds it here automatically the first time its teacher or a pupil opens the site, or
- the school hasn't chosen yet (`licensed: null`) and a teacher added it from *Your classes*
  (an existing UMS class, or a new one, which is made in UMS first).

A class switched off in UMS (`licensed: false`) is not given to its pupils, and its games aren't
recorded.

A signed-in pupil's classes are simply their UMS pupil classes that are Materials Shop classes
(`GET /api/my-classes`). The start screen picks the first that records games.

## Which classes the licence covers

- The school has chosen in UMS: the ticked classes (UMS's `licensed` flag).
- Not chosen: the school's Materials Shop classes in the order they were added, up to the
  licence's class limit. A new class past the limit isn't added.

Covered classes record games, live games and homework. Others are read-only.

## For the teacher

*Your classes* lists the teacher's UMS classes in Materials Shop and the UMS classes they could
add. A class page shows (read live from UMS): its UMS join code, link and QR code to share,
pupils waiting to be let in (*Let in* / *Turn away*), PIN cards for younger pupils and PIN
resets. These are UMS actions. Then the shop's own parts: game settings, each pupil's games,
results by material type, live games in the lesson and homework ([HOMEWORK.md](HOMEWORK.md)).

*Take this class out of Materials Shop* deletes its games and homework here; the class and its
pupils stay in UMS.

Other teachers in the school see the school's classes read-only on *School results*. UMS gives
class names and rosters only to the class's teachers and the school admin, so other teachers see
"Another teacher's class" and numbered pupils.

## What is stored (server/db.mjs, migration 15)

| Table | Holds |
| --- | --- |
| `shop_classes` | UMS class id, its UMS school id, the teacher's game settings, when it was added |
| `class_plays` | each game: UMS class id, person id, game id, settings, score, answers |
| `homework` | per UMS class |
| `sessions`, `players`, `plays` | class games (UMS class id; players by person id, no name stored) and quick games (made-up names, deleted when they end) |

No teachers, schools, class names, pupil names, rosters or plans. Migration 15 dropped the old
tables (a clean start, Leroy 5 Dec).

UMS answers are held **in memory** for `UMS_READ_MEMO_SECONDS` (default 20; 0 turns it off),
per context token, so a page that asks for the same thing twice calls UMS once. Nothing is
written to disk. A change made here (a class made, a pupil let in) clears it.

## API

Teacher (Bearer context token):

| Route | |
| --- | --- |
| `GET /api/classes` | Materials Shop classes, plus `umsClasses` not added yet |
| `POST /api/classes` | `{umsClassId}` or `{name}` (made in UMS), optional `{settings}` |
| `GET/POST/DELETE /api/classes/<id>` | the class page, settings, take it out |
| `/api/classes/<id>/analysis`, `/games`, `/pupils/<personId>` | results |
| `/api/classes/<id>/waiting/<personId>/let-in`, `/turn-away`, `/pin-cards`, `/pupils/<personId>/pin` | UMS actions |
| `/api/classes/<id>/homework…` | [HOMEWORK.md](HOMEWORK.md) |
| `GET /api/school`, `/api/school/analysis` | the school's classes (School Licence) |

Pupil (their own UMS context token):

| Route | |
| --- | --- |
| `GET /api/my-classes` | their Materials Shop classes |
| `GET /api/my-classes/<id>` | settings, whether games are recorded, open live game, homework |
| `POST /api/my-classes/<id>/plays/<gameId>` | a game's progress |

## Live games in a lesson

On the class page, *Live game in the lesson* opens a lobby. Pupils in the class see **Join the
live game** on their start screen within a few seconds; they join with their school sign-in,
named on the board as UMS names them (read live, not stored). *Start the game for everyone*
starts every pupil's game with the same customers.

A quick class game, for anyone and with no class, is at `/host`; players get made-up names and
it is deleted when it ends ([LEADERBOARD.md](LEADERBOARD.md)).
