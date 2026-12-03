# Teacher accounts, licences and paying

Pupils always play free, signed in or as guests. **Teachers** need a licence for the things that
track pupils: making classes, recording pupils' games, and starting class leaderboards.

| Licence | How a teacher gets it |
| --- | --- |
| Free trial | 30 days from their first sign-in as a teacher (`TRIAL_DAYS`). No card. |
| Licence code | A code the admin makes and gives them (for example `K7QM-2XPA-9HTR`). It adds its days after the trial or an earlier code. |
| Teacher licence | £10 a year through Paddle, renewing each year until they cancel. |
| School licence | £30 a year through Paddle. The buyer gets a school code (`SCH-K7QM2X`); any teacher who enters it shares the licence. |

When a licence ends, the teacher can still **see** their classes, pupils and results for 12
months, but can't make classes, change them, record pupils' games, or start or reopen class
leaderboards. Pupils still play; their games just aren't recorded. Twelve months after the
licence ended, that teacher's classes are deleted. A teacher who renews within the 12 months
carries on where they left off.

## Signing in

- **Email and password**: any teacher. *Teacher sign-in* at the bottom of the start screen, then
  *New teacher? Start a free trial*. Passwords are stored as scrypt hashes; a sign-in lasts 60
  days from when it was last used, on that device.
- **DINO**: teachers and admins at a DINO school. Signing in with DINO and opening the teacher
  area makes their account (and starts their trial) the first time.
- **Forgot password**: an emailed link that works once, for 60 minutes. It needs the SMTP
  settings; without them no email is sent. The reply never says whether an address has an account.

## The admin (licence codes)

Anyone whose email is in `ADMIN_EMAILS`, or who signs in with DINO as an `admin`, sees
**Licence codes (admin)** in the teacher area. There you can:

- make 1 to 200 codes at once: how many days each gives (default 365), how many teachers can use
  each (default 1), an optional use-by date, and a note for yourself (who it's for);
- see every code, how many times it's been used and by whom, and revoke one (no one new can use
  it; teachers who already did keep their time);
- see every teacher and their licence.

A school that must pay by invoice: send it an invoice from the Paddle dashboard, and when it's
paid, make one code with as many uses as it has teachers.

## Setting up Paddle

Paddle is the *merchant of record*: it takes the payment, charges the right VAT or sales tax,
sends receipts and invoices, and pays you out. Start in Paddle's **sandbox** (no real money), then
repeat the steps in the live account.

1. **Accounts.** Sign up at [sandbox-login.paddle.com](https://sandbox-login.paddle.com/signup)
   for testing, and at [paddle.com](https://www.paddle.com) for the live account (Paddle checks
   your business and website before you can take real payments).
2. **Products and prices** (*Catalog → Products*): make *Materials Shop teacher licence* with a
   recurring price of £10.00 GBP every 1 year, and *Materials Shop school licence* with £30.00 GBP
   every 1 year. Choose whether the price includes tax. Copy each price's id (`pri_…`).
3. **Website** (*Checkout → Checkout settings*): set the default payment link to
   `https://materials.mr-salih.org/`. In the live account, add the domain under *Website approval*.
4. **Keys** (*Developer tools → Authentication*): make a **client-side token** (`test_…` in the
   sandbox, `live_…` in the live account) and an **API key** with permission to create customer
   portal sessions (it lets teachers manage their subscription, card and invoices).
5. **Webhook** (*Developer tools → Notifications → New destination*): URL
   `https://materials.mr-salih.org/api/billing/paddle`, type webhook, events
   `subscription.created`, `subscription.updated`, `subscription.activated`,
   `subscription.canceled`, `subscription.past_due`, `subscription.paused`,
   `subscription.resumed`. Copy its **secret key** (`pdl_ntfset_…`).
6. **On the server**, in `.env`:

   ```bash
   APP_ORIGIN=https://materials.mr-salih.org
   ADMIN_EMAILS=you@example.org          # optional if you're a DINO admin
   PADDLE_ENV=sandbox                     # "production" with the live account's values
   PADDLE_CLIENT_TOKEN=test_…
   PADDLE_API_KEY=pdl_sdbx_apikey_…
   PADDLE_WEBHOOK_SECRET=pdl_ntfset_…
   PADDLE_PRICE_TEACHER=pri_…
   PADDLE_PRICE_SCHOOL=pri_…
   SMTP_USER=you@gmail.com                # for password-reset emails, as in DINO
   SMTP_PASSWORD=your app password
   ```

   then `git pull && docker compose up -d --build`. The API's log line says
   `Paddle sandbox` (or `production`) when paying is on.
7. **Try it**: sign up as a teacher, open *Your account and licence*, press *Subscribe*, and pay
   with Paddle's test card `4242 4242 4242 4242`, any future expiry date, CVC `100`. The licence
   shows within a few seconds. In the sandbox you can cancel in *Manage subscription*.

Until steps 1 to 6 are done, *Subscribe* says paying online isn't set up, and everything else
(trials, codes, classes) works.

## How it works

- `server/accounts.mjs`: teachers, sign-in tokens, password reset, licence codes, school
  licences, and the licence rule (`computeLicence`).
- `server/billing.mjs`: `/api/billing/checkout` gives Paddle.js the price and the teacher's id
  (`custom_data.teacher_id`); Paddle's signed webhook (`Paddle-Signature`, HMAC-SHA256, 5-minute
  window) records the subscription. Each notification is stored once in `billing_events`; an
  event older than the one already applied is ignored. A subscription counts until the end of its
  paid period, plus 3 days while a renewal comes through; a cancelled one ends when Paddle says.
  A school subscription makes the school and its code on its first event.
- `src/teacher/`: the teacher screens; `paddle.ts` loads Paddle.js from Paddle only when a
  teacher presses Subscribe.

| Request | Who | Does |
| --- | --- | --- |
| `POST /api/teacher/signup` `{email, password, name}` | anyone | makes an account, starts the trial |
| `POST /api/teacher/signin` `{email, password}` | anyone | returns a sign-in token (`ms_…`) |
| `POST /api/teacher/forgot` `{email}`, `POST /api/teacher/reset` `{token, password}` | anyone | password reset |
| `GET /api/teacher/me` | teacher | the teacher, their licence and school |
| `POST /api/teacher/redeem` `{code}` | teacher | uses a licence code |
| `POST /api/teacher/school` `{code}` or `{leave: true}` | teacher | joins or leaves a school licence |
| `GET /api/billing/config` | anyone | whether paying is on, and the prices |
| `POST /api/billing/checkout` `{plan, schoolName}` | teacher | what the checkout needs |
| `POST /api/billing/portal` | teacher who pays | a link to Paddle's subscription page |
| `POST /api/billing/paddle` | Paddle | the webhook |
| `GET/POST /api/admin/codes`, `POST /api/admin/codes/<id>/revoke`, `GET /api/admin/teachers` | admin | licence codes and teachers |

Look at the data on the server:

```bash
docker compose exec api node query.mjs "SELECT email, name, created_at, trial_ends_at FROM teachers ORDER BY created_at DESC LIMIT 20"
docker compose exec api node query.mjs "SELECT id, plan, status, paid_until, cancel_at FROM subscriptions"
```

A teacher who paid but whose licence doesn't show (for example the webhook wasn't set up yet):
resend the notification from Paddle (*Developer tools → Notifications*, the event, *Replay*), or
make them a code.
