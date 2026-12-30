# Sign-in with the school account (UMS)

Everyone who signs in to Material-Shop uses their school account in **UMS**, the school identity
service (`https://ums.mr-salih.org`). Design: `LeroySalih/dino-ums`,
`docs/design/02-auth-and-tokens.md` and `03-api.md`.

Since 5 Dec 2026 UMS is the only sign-in ([DATA-RULES.md](DATA-RULES.md)): the `AUTH_PROVIDER`
switch, DINO sign-in, the app's own email-and-password teacher accounts, reset emails and the
`/api/auth/signup` route are gone. Accounts exist only for schools UMS has verified. Sign-in shows
a plain message for UMS's `no_school`, `app_holds_no_personal_data` and `invitation_required`
refusals. Guests and pupils who don't sign in play as before, and nothing about them is kept.

Parts of this page written before 5 Dec still mention the legacy mode or teacher sign-up; where
they do, they describe what was removed.

## How it works

1. **Sign in** sends the browser to `/api/auth/login` on this site. The API (`server/oidc.mjs`)
   starts an OIDC authorization code + PKCE sign-in against Keycloak
   (issuer `https://auth.mr-salih.org/realms/mrsalih`, client `material-shop`, scope `openid`)
   as a **confidential client**: the client secret and Keycloak's tokens stay on the server.
2. Keycloak returns to **`https://materials.mr-salih.org/api/auth/callback`**. The API swaps the
   code for tokens and calls `GET /v1/me/groups` on UMS.
3. One group: it is used. Several: the start screen shows a picker (and, once signed in, a
   *Group* menu to switch). Switching needs no new Keycloak sign-in.
4. The API calls `POST /v1/context {"group_id": …}` and gets a 15-minute **context token**
   (RS256 JWT, `aud` `material-shop`). It checks it against
   `https://ums.mr-salih.org/.well-known/jwks.json` (signature, `iss`, `aud`, `exp`, `nbf`, 30 s
   clock leeway; `server/ums.mjs`).
5. The browser asks `/api/auth/session` for the current context token, keeps it **in memory
   only**, and sends it as `Authorization: Bearer` to the rest of the API, which checks it the
   same way. About two minutes before it ends the server renews it with the Keycloak refresh
   token and `POST /v1/context`. If Keycloak refuses (the session ended, the account was
   suspended), the app session ends too.
6. **Sign out** (`POST /api/auth/logout`) ends the Keycloak session from the server
   (`end_session_endpoint` with the refresh token), deletes the app session and its cookie, then
   sends the browser to Keycloak's `end_session_endpoint` (with `id_token_hint`) so Keycloak's
   own cookie goes too, which matters on shared school devices. Keycloak sends it back to
   `https://materials.mr-salih.org/`.

The browser's only sign-in state is an HttpOnly, Secure, SameSite=Lax cookie (`ms_session`,
path `/api/auth`) that lasts until the browser closes. The session row
(`ums_sessions`, migration 6) keeps Keycloak's tokens encrypted with AES-256-GCM under a key derived
from `MATERIAL_SHOP_OIDC_SECRET`; changing the secret simply signs everyone out.

**Passwords**: Keycloak's own *Forgot password?* link resets them; Material-Shop has no reset
flow (the old `/api/teacher/signup|signin|forgot|reset` routes are gone). Pupils without email use Keycloak's *pupil card* page (school code, pupil ID,
PIN); nothing here is different for them.

## Creating an account and joining a class

Accounts and joining are in UMS only (dino-ums notice, 5 Dec 2026): this site **only signs in**.
There is no `/signup`, no `/join`, no *Join your class*, no `/api/auth/signup` or `/api/auth/join`,
and no class join codes of its own.

- Teachers get an account from their school (the school admin invites them in UMS).
- Pupils join a class in UMS with the teacher's UMS code or link; the teacher lets them in (from
  the class page here, or in UMS). Then their class is simply there when they sign in here:
  their UMS pupil classes that the school gave Materials Shop ([CLASSES.md](CLASSES.md)).
- **Sign in with a pupil card** adds `pupil_login=pin` to the Keycloak sign-in (school code,
  pupil ID, PIN from a card the teacher printed).
- Schools join UMS; the School Licence's trial and purchase are the school admin's, in UMS.

### When UMS refuses

| UMS says | Where | What the person sees |
| --- | --- | --- |
| 403 `signup_required` (a Keycloak login that never finished its UMS account) | `/v1/me/groups` or `/v1/context` | "Your account isn't finished. Ask your teacher." (`?signin_error=signup_required`); sent nowhere else |
| 403 `app_not_enabled` | `/v1/context` | "Your school hasn't switched on the Materials Shop for your class." |
| 403 `app_access_pending` / `app_access_revoked` | `/v1/context` | "waiting to be allowed into Materials Shop" / "can no longer use Materials Shop" |
| 409 `group_required` | `/v1/context` | not sent: this app always names the group, after its own picker |

The id_token from the code exchange is checked: RS256 with Keycloak's keys (`jwks_uri` from
discovery), `iss`, `aud` `material-shop`, and the `nonce` this sign-in sent (kept in `ums_logins`).
The scope is `openid profile`. `GET /api/auth/session?renew=1` issues a new context token at once
(after making a class, so it is in the token's `caps`).

## Who may do what

All data is keyed on the token's `sub`, the UMS **person_id**. It is stored in the existing
`dino_sub` columns (`teachers`, `class_pupils`, `players`): DINO user ids became person_ids, so
rows made with DINO sign-in match as they are.

`caps` lists one capacity per entry. Every check takes **one capacity at a time** and uses the
first that allows the action; capacities are never merged (`capacityFor`, `capacityForClass`,
`guardianOf` in `server/ums.mjs`, tests in `tests/ums-auth.test.ts`):

| Action | Capacities tried, in order |
| --- | --- |
| Teacher area (classes, class and live games, licence) | `teacher` |
| Flagged answers | `teacher`, then `school_admin` |
| Licence codes (site admin) | the person ids in `ADMIN_PERSON_IDS` |

A guardian, group admin or pupil capacity never opens the teacher area. Material-Shop's own
classes and licences are unchanged; `capacityForClass` is there for when they are linked to UMS
classes.

The token has no names or emails. The name is fetched from UMS (`GET /v1/me/person`, falling back
to `GET /v1/persons/{id}`) when someone signs in, joins a class or game, or opens the teacher area,
and kept in memory for an hour. As before, boards and classes store pupils as "Sam T.".

## Set-up

On the server's `.env` (see `.env.example`), then `./scripts/deploy.sh`:

```
APP_ORIGIN=https://materials.mr-salih.org
KEYCLOAK_CLIENT_SECRET=…           # from Keycloak, client material-shop, Credentials tab; never commit it
                                   # (MATERIAL_SHOP_OIDC_SECRET, its old name, still works)
ADMIN_PERSON_IDS=…                 # your UMS person_id (comma-separated for more admins)
# Defaults, only if they change:
# OIDC_ISSUER=https://auth.mr-salih.org/realms/mrsalih
# OIDC_CLIENT_ID=material-shop
# UMS_ORIGIN=https://ums.mr-salih.org
# UMS_ISSUER=https://ums.mr-salih.org      (the context token's iss, if it differs from UMS_ORIGIN)
# UMS_AUDIENCE=material-shop
```

In Keycloak (client `material-shop`), tighten:

- **Valid redirect URIs**: `https://materials.mr-salih.org/api/auth/callback` (exactly this)
  (In the UK, `https://materials.mr-salih.uk/auth/callback`: UMS's `add-app.sh` registers it, and
  `SIGN_IN_PATH=/auth` in `deploy/dino-app.json` makes the API use it.)
- **Valid post logout redirect URIs**: `https://materials.mr-salih.org/`
- **Web origins**: none needed (the browser never calls Keycloak's APIs directly)
- Client authentication **on**, standard flow **on**, PKCE method `S256`.

UMS must map the Keycloak client `material-shop` to the app code `material-shop`
(`UMS_APPS` in the testbed) so `/v1/context` issues tokens with that audience.

UMS is the only sign-in: there is nothing to go back to. An old `AUTH_PROVIDER` line in `.env` is ignored.

### When sign-in fails

The API logs which UMS step refused, with UMS's error code (no names, emails or tokens):

```bash
docker compose logs api --since 30m | grep '\[auth\]'
# [auth] UMS refused /v1/me/groups: 403 unknown_client
```

| Log / message | Cause | Fix |
| --- | --- | --- |
| `/v1/me/groups: 403 unknown_client` · "Materials Shop isn't switched on in the school sign-in service yet" | UMS doesn't know the Keycloak client `material-shop` | In UMS's `.env` (dino-ums `deploy/`): `UMS_APPS=dino=dino,material-shop=material-shop`, then `docker compose up -d ums` |
| `/v1/me/groups: 403 no_account` | Keycloak user has no UMS account | Link or import the account in UMS |
| `/v1/me/groups: 403 account_not_active` | UMS account suspended | Reactivate it in UMS |
| "Your account isn't in a school or group …" (no log line) | UMS returned no groups | Give the person an active membership |
| `/v1/context: 403 …` | UMS refused the context token for that group | Check the person's status in that group |
| `code exchange failed` | Wrong client secret or redirect URI | Check `MATERIAL_SHOP_OIDC_SECRET` and the Keycloak client |

## Existing users

There are none to carry over: migration 15 (5 Dec 2026) started clean, with Leroy's agreement.
Everyone signs in with UMS and their classes come from UMS.

## Data residency

Tokens and user data go only to Keycloak and UMS. Under UMS:

- the context token is **not** sent to the results callback URL (`CALLBACK_URL`); only a token the
  game was launched with (`#token=`) is, as before;
- this app sends nothing to Paddle: plans, trials and checkout go through UMS (`server/billing.mjs`,
  with the teacher's context token), and UMS sends Paddle only the group id;
- no reset emails are sent (no SMTP);
- logs carry ids and status codes only, never tokens, names or emails.

See the report in the project thread for the parts outside this code (hosting, Cloudflare, Paddle).

## When sign-in doesn't stick

- Every sign-in writes one `[auth]` line to the API's log, without personal data:
  `docker compose logs api | grep "\[auth\]"`. *signed in (one group)*, *… groups to pick from* and
  *UMS lists no active group* are what UMS said; *UMS refused …* names UMS's error code; *a sign-in
  ended: refresh_refused* means Keycloak ended its session (its idle or maximum time).
- While the page is open and in view, the browser renews the context token about every 13 minutes,
  which also uses the Keycloak refresh token, so Keycloak's *SSO Session Idle* (30 minutes by
  default) doesn't end the sign-in of someone still using it. A tab left in the background still
  times out.
- A sign-in problem or an ended sign-in shows under the top bar on every page; someone in several
  groups gets the group picker there too, and the top bar offers Sign out while they pick.
- A Keycloak login that UMS has no account for (`403 signup_required`) is sent to UMS's sign-up page
  (`details.signup_url`, on UMS only), with `return_to` set to this site's `/api/auth/login`, so
  they come back signed in. For that, UMS's `app.return_urls` for `material-shop` must allow
  `https://materials.mr-salih.org/`.

## Ways in, the notice and the time limit

- **UMS alone decides who may come in** (design rule 37; `server/flows.mjs`). Its Sign In Flows page switches *Guest* (playing
  without an account, quick games) and *School* (school accounts) for this app; the API asks `GET /v1/installation?app=material-shop` every
  30 seconds. There is no switch here. Each check tries up to three times within a few seconds. While UMS doesn't answer, or is too old to say, nobody new gets in, those signed in stay in and a guest's open game may be finished; when it says School is off, they are signed out, and when it says Guest is off, guests' games stop. An open page asks `/api/modes` again every minute. With School off, no page offers a sign-in. An installed copy that is offline still lets a guest play; online with no answer it doesn't.
- **Quick class games are off on the UK site** (`quickGamesAt` in `server/leaderboard.mjs`, `quickGames` in `src/app/place.ts`; keep them the same):
  the company's data protection documents say a guest's work is never saved on the server, and a quick game's scores are, until it ends.
- **The Childline notice** (rule 35; `src/app/SignInNotice.tsx`, exact words): pupils at every sign-in and guests before they play,
  unless UMS says `show_monitoring_notice: false`.
- **2 hours without use signs people out** (rule 17), here and at Keycloak. Only clicks, typing and scrolling count (`src/app/IdleWatch.tsx`
  tells `/api/auth/used`); a request a page sends by itself must not. A warning shows 5 minutes before.
- **What a tab keeps** (rules 27 and 33; `src/app/visit.ts`) is wiped at sign-in, at sign-out and when a closed tab is brought back.
- **Left for school accounts (version 1.1), not in the code yet**: deleting in step with UMS (rules 13 and 31), UMS's export of a school's work,
  what a school can do once its agreement has ended, and the notices, terms and parent sign UMS asks for at sign-in. They were written and
  taken out of version 1 (guests only) on 30-12-2026; commit a4eee3e has them. School must stay off in UMS for a live copy until they are back.
