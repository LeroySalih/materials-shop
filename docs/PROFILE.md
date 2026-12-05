# Your profile and Sign out

## Sign out (top bar)

Signed in (a pupil or a teacher), the top bar shows **Your profile** and **Sign out** instead of the
*Sign in* menu (a teacher also keeps *Teacher page*). *Sign out* (`signOutEverywhere` in
`src/app/App.tsx`) calls `POST /api/auth/logout`, which ends the Keycloak session from the server,
deletes the app session and its cookie; then the browser goes to Keycloak's `end_session_endpoint`,
which sends it back to `https://materials.mr-salih.org/` ([UMS-LOGIN.md](UMS-LOGIN.md)).

## Your profile (`/profile`)

Read-only. It starts by explaining the site's two modes (docs/DATA-RULES.md): signed in with a
school account, data is kept for the school under its agreement; without signing in, nothing about
the person is kept. Then each part says where its data is (`src/app/Profile.tsx`):

1. **Your school account**: `GET /api/auth/profile` (session cookie). The API asks UMS, in KSA, with
   the person's own tokens, and passes the answer on; nothing is stored or logged:
   - `GET /v1/me` (Keycloak token): email, username, display name, language, account status
   - `GET /v1/me/groups` (Keycloak token): every group with its schools and the person's roles
   - `GET /v1/me/person` and `GET /v1/me/classes` (context token): names, person id, the UMS classes
     with subject, year, school and role.
2. **On this site's server**: `GET /api/me/data` (Bearer; `server/profile.mjs`), found by the
   person's id: sign-ins (times only), classes joined (teacher, name shown, every game with its
   settings and result, homework and how much is done, how many answers are kept), class games, and a
   teacher's account (plan, school, classes, class games). No tokens or hashes are returned. Flags
   hold no id, so they can't be listed; the page says what a flag keeps.
3. **In this browser**: the game settings (kept), and for this visit only the best scores, the
   materials to practise, the games played and the class or game joined.

Signed out, only the browser part shows. Tests: `tests/ums-auth.test.ts` (*Your profile*).
