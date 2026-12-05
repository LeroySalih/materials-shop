# Data rules

On 5 Dec 2026 the DINO UMS project left Material-Shop a notice (Leroy's Drive, *Brain / Notice
Board*) with the rules every app on UMS follows. This page says what Material-Shop does about
each one. Keep it true: the privacy notice (`src/app/Legal.tsx`) is written from it.

## The principle

Every part of the site is either **zero personal data** or works **under a school's agreement**.
UMS is for schools only: there is no teacher self sign-up, and pupils exist only in the classes
of schools that UMS has verified.

| Mode | Who | What is kept |
| --- | --- | --- |
| Guest (signed out, no account) | anyone playing; anyone creating or joining a quick class game | nothing that identifies anyone. Game settings in the browser (`materials-shop.v3`, settings only). A quick game, its players (made-up names) and their scores until the game ends. Flags (a fixed reason, no name). |
| School account | teachers and pupils of a verified school, signed in through UMS | classes, pupils' games, homework, class games, keyed on UMS person ids, under the school's agreement (UMS terms and privacy: `https://ums.mr-salih.org/legal/terms`, `/legal/privacy`) |

## What was done (5 Dec 2026)

| Item | What it asked | Done |
| --- | --- | --- |
| M1 | Remove email+password teacher accounts and the mailer; UMS the only mode | `AUTH_PROVIDER`, DINO sign-in, email sign-in, reset links and `server/mailer.mjs` are gone; nodemailer removed (the API has no dependencies). Teachers get an account from their school. |
| M2 | Retire the £20 Teacher plan, per-teacher trials and licence codes | The School Licence (`materials-shop-school`) is the only plan. Trial and checkout go to UMS's `/v1/groups/{grp}/trial` and `/checkout`; anything else gets 400 "retired". Pricing, plan pages, Your account and Admin show only the School Licence. Later on 5 Dec Leroy removed the school free plan too: without the licence (or its trial) a teacher has no classes, and UMS's base plan `free` counts as no licence. |
| M3 | Drop the Paddle tables | Migration 13 drops `billing_events`, `subscriptions`, `codes`, `code_redemptions`, `auth_tokens`, `reset_tokens`. nginx no longer passes `/api/billing/paddle`. |
| M4 | Random names in games | A quick game names each player `colour-material-animal` (`randomName`, server/leaderboard.mjs). Nobody types a name. |
| M5 | Delete quick games when they end | *End the game and delete it* deletes at once; otherwise `purgeOldSessions` (every 5 minutes) deletes a quick game 35 minutes after it closes (at most 3 h 35 min after it starts). |
| M6 | Remove player; host without an account | The board's × and *Remove* delete a player and their games (their token stops working). `/host` starts a quick game with no account; the host token is held in that tab's sessionStorage only. |
| M7 | Fixed flag reasons; clear old comments | Flags take a reason from `FLAG_REASONS` (wrong material, wrong reason, unclear question, other) and never text. Migration 15 empties old comments. |
| M8 | No browser storage for guests | Only the game settings are kept in localStorage. Scores, history and misses last for the visit; *Save my progress to a file* / *Open a progress file* keep them. A pupil's class and game place, a live game in progress (so a refresh resumes it), and a host's token, are in sessionStorage. Queued flags wait in memory. Old keys are removed on load. |
| M9 | Remove legacy guest classes | Migration 15 dropped every old class; classes are UMS classes only. |
| M10 | Off the Cloudflare tunnel; VPS in KSA; callback URL | **Leroy:** give `materials.mr-salih.org` its own DNS record and certificate on the server (as auth and ums), pointing at `127.0.0.1:8081`, then set `VIA_CLOUDFLARE` to false in `src/app/legal.ts`. Confirm the VPS is in KSA. The results callback (`CALLBACK_URL`) is removed. |
| M11 | No IPs in access logs | nginx has `access_log off` and `error_log … crit`; the API logs no addresses. Rate limits keep addresses in memory only. |
| M12 | Privacy page and terms for the two modes | Rewritten, linking to UMS's terms and privacy notice (both drafts on UMS's side). |
| New errors | `no_school`, `app_holds_no_personal_data`, `invitation_required` | Sign-in shows a plain message for each (server/oidc.mjs `KNOWN_REFUSALS`, src/auth/ums.ts). |
| S1 | Delete by school when an agreement ends | Planned, not built: needs UMS to say when a school's agreement ends (a webhook or a list to poll). Then delete the school's classes' games here (by UMS school id in `shop_classes`). |
| S2 | Store ids rather than names | Done (see below): no names are stored; the board reads them from UMS. |
| S3 | Retire DINO sign-in | Done with M1. |
| S4 | "Ask your school to join" instead of "Sign up free" | Superseded: there is no sign-up wording at all now (see below). |
| N1 | Profile shows the two modes | `/profile` says which mode you are in and what each keeps. |
| N2 | e2e tests | The unit and API tests cover the rules; the e2e specs were updated to match. |
| N3 | `ums_sessions.groups` holds names | It holds group and school names (no person's name), and goes with the session (idle sessions are deleted). |

## Sign-in only, no shadow copies (5 Dec 2026, later)

A second dino-ums notice (*sign-in only, no shadow copies*) and Leroy ("only storing game specific
data against UMS provided IDs"; "fine to remove existing data and clean start"):

| Item | Done |
| --- | --- |
| No sign-up in the app | `/signup`, `/join`, *Join your class*, *Ask your school to join*, `/api/auth/signup`, `/api/auth/join` and the shop's own class join codes are gone. `/signin` says "Teachers get an account from their school." |
| `signup_required` | "Your account isn't finished. Ask your teacher." and no redirect. `app_not_enabled` has its own message too. |
| Pupils' classes | Their UMS pupil classes that the school gave Materials Shop (`licensed` not `false`), with no join step ([CLASSES.md](CLASSES.md)). |
| No copies of UMS data | Migration 15 dropped `teachers`, `schools`, `classes`, `class_pupils` and the old game tables, `ums_logins.signup` and old flag comments. What is kept: `shop_classes` (UMS class and school id, settings), `class_plays`, `homework`, class games: all keyed on UMS ids, no names. Names, rosters, plans and covered classes are read live, held in memory for at most `UMS_READ_MEMO_SECONDS` (20 s). |
| Class game names | Read live from UMS for the board (Leroy confirmed 5 Dec); quick games keep made-up names. |
| S2 | Done: no names stored. |

`retire-legacy.mjs` and `map-ums-users.mjs` are gone: there is nothing left to map or clear.
`./scripts/deploy.sh` takes a backup before migration 15 runs.

Later on 5 Dec Leroy removed all pricing information: no `/pricing`, `/refunds`, prices, trials or
buy buttons, and no `/api/billing/*` ([SUBSCRIPTIONS.md](SUBSCRIPTIONS.md)).

Later still on 5 Dec Leroy asked that guests can create a game and share its code:
**Create a game** (`/host`) is on the landing page and the `/play` start screen for signed-out
guests and teachers, with a game-code box for joining. Signed-in pupils get the code box only.

Leroy, 5 Dec: **signed-out visitors are called guests**, on the site and in these docs.
