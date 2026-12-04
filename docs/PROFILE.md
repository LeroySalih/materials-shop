# Your profile and Sign out

## Sign out (top bar)

Signed in (a pupil or a teacher), the top bar shows **Your profile** and **Sign out** instead of the
*Sign In / Up* menu (a teacher also keeps *Teacher page*). *Sign out* ends every sign-in on the device
(`signOutEverywhere` in `src/app/App.tsx`):

- **UMS** (`AUTH_PROVIDER=ums`): `POST /api/auth/logout` ends the Keycloak session from the server,
  deletes the app session and its cookie, then the browser goes to Keycloak's `end_session_endpoint`,
  which sends it back to `https://materials.mr-salih.org/` ([UMS-LOGIN.md](UMS-LOGIN.md)).
- **Legacy**: DINO tokens are revoked and dropped, an email teacher's token is revoked, then the
  landing page.

The signed-in "Sign up free" link in the top bar went to make room.

## Your profile (`/profile`)

Read-only. Each part says where the data is kept (`src/app/Profile.tsx`):

1. **Your school account** (UMS only): `GET /api/auth/profile` (session cookie). The API asks UMS, in
   KSA, with the person's own tokens, and passes the answer on; nothing is stored or logged:
   - `GET /v1/me` (Keycloak token): email, username, display name, language, account status
   - `GET /v1/me/groups` (Keycloak token): every group with its schools and the person's roles
   - `GET /v1/me/person` and `GET /v1/me/classes` (context token): names, person id, the UMS classes
     with subject, year, school and role.
   Under legacy, the DINO name, id and roles the browser already has.
2. **On this site's server**: `GET /api/me/data` (Bearer, either sign-in; `server/profile.mjs`), found
   by the person's id (`dino_sub` columns, `ums_sessions.person_id`): sign-ins (times only), classes
   joined (teacher, name shown, every game with its settings and result, homework and how much is
   done, how many answers are kept), class games and leaderboards (name on the board, best takings,
   whether the teacher removed them), and a teacher's account (plan, trial, school, codes, classes,
   class games). No tokens or hashes are returned. Flagged answers hold no id, so they can't be
   listed; the page says what a flag keeps.
3. **On this device**: localStorage (settings, best scores, materials to practise, the last 20 games,
   the class or class game joined, results and flags waiting to send, a teacher's results address,
   whether an email teacher sign-in is kept).

A pupil who joined a class as a guest (no sign-in) has no id on the server, so only the device part
shows. Tests: `tests/ums-auth.test.ts` (*Your profile*).
