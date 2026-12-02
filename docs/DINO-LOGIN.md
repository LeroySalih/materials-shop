# Signing in with DINO

Pupils and teachers can sign in with their DINO account. Signing in is optional: a guest plays
the same game, their progress stays on the device, and nothing is sent anywhere.

The game is an OAuth 2 **public client** using the authorization code flow with **PKCE (S256)**.
It has no client secret, because anything shipped to a browser is public.

## 1. Register the client in DINO (once)

In DINO, go to **/admin/oauth** and add a client:

| Field | Value |
| --- | --- |
| Client id | `materials_shop` (or anything, as long as `DINO_CLIENT_ID` matches) |
| Name | The Materials Shop |
| Type | `public` |
| Roles | `pupil`, `teacher` (who may sign in) |
| Scopes | `profile` |
| Audience | `materials_shop` (goes in the token's `aud`; the results server checks it) |
| Redirect URIs | `https://<your game host>/auth/callback` and, for development, `http://localhost:5173/auth/callback` |

Redirect URIs must match exactly, including the scheme and with no trailing slash.

## 2. Point the game at DINO

On the server, in `.env` next to `compose.yml` (copy `.env.example`):

```bash
DINO_ORIGIN=https://dino.your-school.org   # no trailing slash
DINO_CLIENT_ID=materials_shop
```

Then `docker compose up -d --build`. The container writes these into `/config.json` when it
starts, so changing them needs only a restart (`docker compose up -d`), not a rebuild. Leave
`DINO_ORIGIN` empty to hide the sign-in button.

For local development, edit `public/config.json` instead.

## What happens

1. The pupil presses **Sign in with DINO**. The game makes a PKCE verifier and a `state`, keeps
   them in `sessionStorage`, and sends the browser to `DINO/oauth/authorize`.
2. DINO signs the pupil in and sends them back to `/auth/callback?code=…&state=…`.
3. The game checks `state` and swaps the code at `DINO/oauth/token` for a 15-minute access token
   (an RS256 JWT) and a refresh token. It refreshes the access token a minute before it expires.
4. The game reads the pupil's name from `DINO/oauth/userinfo` to show "Signed in as …".
5. **Sign out** revokes the refresh token at `DINO/oauth/revoke`.

## Privacy on shared devices

- Tokens are kept in `sessionStorage`: closing the tab signs the pupil out.
- The pupil's name is held in memory only and is never saved or sent with a result.
- Results sent to the callback carry the DINO user id (`sub`, inside the token), not the name.

## Teachers

A signed-in user with the `teacher` or `admin` role sees **Teacher settings** on the start
screen, where they can set a callback URL for that device (see [CALLBACK.md](CALLBACK.md)).
