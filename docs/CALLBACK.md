# The completion callback

When a game ends, the game can POST its result to a URL you choose. This is how a results
server learns that a pupil finished a game and with what score.

## Turning it on

The URL comes from, in order:

1. **Teacher settings** on a device (a teacher signed in with DINO sets it; saved on that device).
2. `CALLBACK_URL` in the server's `.env` (written into `/config.json` at container start).

It must be `https://` (plain `http://` is allowed only for `localhost`). With no URL, nothing is
sent.

A result is sent only when there is a token to send it with (below) and at least one customer
was served. Guests with no startup token send nothing.

## The token

Every request carries `Authorization: Bearer <token>`. The token is one of:

- **A startup token.** Open the game with the token in the URL fragment:
  `https://<game host>/#token=<token>`. The game keeps it for that tab only (`sessionStorage`)
  and removes it from the address bar at once, so it is not bookmarked or shared on. The
  fragment never reaches the game's own server or its logs. Your results server issues these
  tokens and decides what they mean (a class, a lesson, a homework).
- **Otherwise, the pupil's DINO access token**, when they are signed in with DINO
  (`AUTH_PROVIDER=legacy`). With `AUTH_PROVIDER=ums` the pupil's UMS token is **never** sent to the
  callback URL (data residency, [UMS-LOGIN.md](UMS-LOGIN.md)): only a startup token is, and
  without one a signed-in pupil's games are not sent.

A startup token wins when both exist.

### Checking a DINO token on the results server

The DINO token is an RS256 JWT. Check it as you would any access token:

- the signature against DINO's keys at `DINO/oauth/jwks` (pick the key by `kid`);
- header `typ` is `at+jwt`;
- `iss` is DINO's public origin (the same as `DINO_ORIGIN`);
- `aud` is the audience you registered for the client (e.g. `materials_shop`);
- `token_use` is `user`, and `exp` / `nbf` are current.

`sub` is the DINO user id and `roles` the user's roles. The token holds no name or email; if you
need a name, call `DINO/oauth/userinfo` with the token while it is valid.

## The request

```
POST <callback URL>
Content-Type: application/json
Authorization: Bearer <token>
```

```json
{
  "schema": "materials-shop/result@1",
  "gameId": "2f6c0d0e-6c7b-4c4f-9a1e-2b9a0f7d8c11",
  "contentVersion": "1.1.0",
  "mode": "timed",
  "minutes": 5,
  "difficulty": "standard",
  "categories": ["paper", "timber"],
  "pastPapersOnly": false,
  "money": 325,
  "stars": null,
  "served": 9,
  "full": 5,
  "partial": 3,
  "lost": 1,
  "perMinute": 1.8,
  "endedBy": "time",
  "missedMaterials": { "oak": 1, "hips": 2 },
  "answers": [
    { "jobId": "bench", "matId": "oak", "propId": "durability", "outcome": "full", "money": 50 }
  ],
  "startedAt": "2026-12-02T09:14:03.120Z",
  "endedAt": "2026-12-02T09:19:05.871Z"
}
```

| Field | Meaning |
| --- | --- |
| `gameId` | A fresh UUID per game. Retries reuse it, so treat it as an idempotency key. |
| `mode` | `day` (8 customers, 5 stars) or `timed`. `minutes` is set for `timed`. |
| `money` | Takings in £: 50 for a full sale, 25 for a smaller one. |
| `stars` | Stars left at the end (day mode); `null` in timed mode. |
| `perMinute` | Customers served a minute (timed mode); `null` in day mode. |
| `endedBy` | `complete` (the day ended, or the pupil closed the shop early), `stars` (ran out of stars) or `time`. |
| `missedMaterials` | For each material: how often it was the best answer and the pupil didn't get full marks. |
| `answers` | Every answer in order. `outcome` is `full`, `partial` or `lost`. Ids match `content/*.json` at `contentVersion`. |

No pupil name is ever sent.

## Your server's response

| Status | What the game does |
| --- | --- |
| `2xx` | Shows "Your result has been sent to your teacher." |
| `5xx`, `429`, or no connection | Saves the result on the device and retries when the game next opens or the device comes back online (up to 20 waiting results). |
| Any other `4xx` | Gives up (e.g. a bad or expired token) and tells the pupil to ask their teacher. |

Retries use the same token, so a DINO token that has expired by then is rejected with `401` and
the result is dropped. Startup tokens should therefore live at least as long as a lesson plus
some slack.

## CORS

The game runs in the browser, so your server must answer the preflight from the game's origin:

```
OPTIONS <callback URL>
Access-Control-Allow-Origin: https://<game host>
Access-Control-Allow-Methods: POST
Access-Control-Allow-Headers: Authorization, Content-Type
```

and include `Access-Control-Allow-Origin` on the POST response too.
