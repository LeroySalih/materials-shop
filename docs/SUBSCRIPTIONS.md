# Teacher accounts, plans and paying

Pupils always play free, signed in or as guests. **Teachers** are on a plan (04-12-2026). The
pricing page is `/pricing` (`src/app/Pricing.tsx`).

| Plan | Price | Classes | Pupils per class | What else | How a teacher gets it |
| --- | --- | --- | --- | --- | --- |
| Free | £0 | 1 | 30 | Live class games with their leaderboards; the class's pupils by name. **No pupil history.** | Every teacher, from their first sign-in, for good. No card. |
| Teacher plan | £20 a year | up to 5 | 30 | Everything in free, plus **pupil history** (each pupil's games and totals, every game, the spreadsheet download) and **homework** with due dates and completion lists ([HOMEWORK.md](HOMEWORK.md)). | Their own yearly subscription through Paddle, or a licence code from the admin. |
| School licence | £100 a year | 20 **across the school** | 30 | Everything in the teacher plan, plus **shared results** (every teacher in the licence sees every class, read-only) and **results by material type** (each class and the whole school). | A teacher buys it through Paddle for the school and shares its school code (`SCH-K7QM2X`); or, for a school paying by invoice, the admin makes it and sends the code. Each teacher enters the code in *Your account*. |

Quick class games are in every plan. The limits and features live in `PLANS`
(`server/accounts.mjs`: `classes`, `perSchool`, `pupilsPerClass`, `history`, `schoolResults`,
`analysis`, `homework`); the pricing page says the same.

- **More classes than the plan allows** can't be made (402, "Your free plan has 1 class…"; on a
  school licence, "covers 20 classes across the school"). On a school licence the school's oldest
  20 classes, whoever made them, are the ones that take pupils.
- **Pupil history on the free plan**: `GET /api/classes/<id>` lists the pupils without their
  totals, and the games lists answer 402. Games are still recorded, so they show on upgrading.
- **A full class** (30 pupils) refuses new pupils ("This class is full (30 pupils)").
- **When a licence ends** the teacher goes back to the free plan. Nothing is deleted: every class
  and result is kept, and pupil history shows again on upgrading. Their oldest classes, as many as the plan allows, carry on; the
  others are *paused*: no one new can join, games aren't recorded, and they can't have live games
  or be changed. Deleting a class lets the next one carry on; renewing un-pauses them all.
- **7-day free trials** (04-12-2026) of the teacher plan and of the school licence, started in
  *Your account* (`POST /api/teacher/trial`). No card, and nothing in Paddle: the trial is a
  `subscriptions` row with `provider = 'trial'`, `status = 'trial'`, `paid_until` 7 days on
  (`TRIAL_DAYS`), with no grace days and no renewal. Each teacher can try each plan once, ever:
  the teacher plan only from the free plan and only if they never had a teacher subscription;
  the school licence only if they aren't in a live one and never had one (`trialsOf`, shown as
  `me.trials`). A school trial makes a school with the name they type, them as its owner, and a
  school code their colleagues can join. `licence.trial` is true while a trial is the live
  licence. When it ends they go back to the free plan as above. Buying the school licence during
  or after the trial (`checkout` allows its owner) reuses the trial school, so its classes,
  colleagues and code carry on; buying starts the paid year that day. The old 30-day trial from
  first sign-in is gone (`teachers.trial_ends_at` is unused).

## Signing in

- **Email and password**: any teacher. *Sign up free* (`/signup`), or *Sign in* (`/signin`). Passwords are stored as scrypt hashes; a sign-in lasts 60
  days from when it was last used, on that device.
- **DINO**: teachers and admins at a DINO school. Signing in with DINO and opening the teacher
  area makes their account (on the free plan) the first time.
- **Forgot password**: an emailed link that works once, for 60 minutes. It needs the SMTP
  settings; without them no email is sent. The reply never says whether an address has an account.

## The admin (licence codes and school licences)

Anyone whose email is in `ADMIN_EMAILS`, or who signs in with DINO as an `admin`, sees
**Licence codes (admin)** in the teacher area. There you can:

- make 1 to 200 random codes at once (each gives the teacher plan): how long each gives, in days
  (default 365) or calendar months, how many teachers can use each (default 1), an optional use-by
  date, and a note for yourself (who it's for);
- make an **offer code** (a promotion): type a code of your own, 4 to 20 letters and digits (e.g.
  `WELCOME10`; teachers may type it in any case, with spaces or dashes), with the same settings.
  "The first 10 teachers get 3 months free" is 3 months, 10 teachers, and a use-by date if the
  offer closes. Places go first come, first served; each teacher can use a code once; teachers
  already on a paid plan or a school licence are refused, so they don't take a place. The time
  counts from each teacher's redemption (added after any earlier code). When it ends the teacher
  is on the free plan: their oldest class keeps working, the others pause, nothing is deleted,
  and they can subscribe;
- see every code, how long it gives, how many times it's been used, how many places are left, who
  used it and until when, and revoke one (no one new can use it; teachers who already did keep
  their time);
- see every teacher and their licence.

- **School licences** (tab *School licences*): for a school paying by invoice, once it has paid
  (an invoice from the Paddle dashboard, or however you bill it), make its licence: the school's
  name and the end date. You get its school code (`SCH-…`) to send to the school. Change the end date
  there when the school renews. The list shows each school, its code, end date and teachers.

**Money off** (e.g. 50% off the first year) is not a code here: make a discount in the Paddle
dashboard (*Catalog → Discounts*: amount, usage limit, expiry, restrict it to the teacher price,
recurring for a number of renewals) and tick *enabled for checkout*. Teachers type it under *Add
discount* in Paddle's checkout (`showAddDiscounts` is on in `src/teacher/paddle.ts`).

Schools that want to pay by invoice use *Email us* on the pricing page, an email to `QUOTE_EMAIL`
(set it in `.env`; without it the link isn't shown). Schools paying by card buy the licence
themselves in *Your account*.

## Setting up Paddle

Paddle is the *merchant of record*: it takes the payment, charges the right VAT or sales tax,
sends receipts and invoices, and pays you out. Start in Paddle's **sandbox** (no real money), then
repeat the steps in the live account.

1. **Accounts.** Sign up at [sandbox-login.paddle.com](https://sandbox-login.paddle.com/signup)
   for testing, and at [paddle.com](https://www.paddle.com) for the live account (Paddle checks
   your business and website before you can take real payments).
2. **Products and prices** (*Catalog → Products*): make *Materials Shop teacher plan* with a
   recurring price of £20.00 GBP every 1 year, and *Materials Shop school licence* with a
   recurring price of £100.00 GBP every 1 year. **Don't add a trial period to either price**: the
   7-day free trial is the site's own, with no card, and a Paddle trial on the price would give a
   second one. Choose whether the prices include tax. Copy each
   price's id (`pri_…`). If you made £10 or £30 prices before, archive them and use the new ids.
   Without a school price, schools can't buy online (the admin still makes invoice licences).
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
   PADDLE_PRICE_TEACHER=pri_…             # the £20 a year price
   PADDLE_PRICE_SCHOOL=pri_…              # the £100 a year school licence
   QUOTE_EMAIL=you@example.org            # where schools paying by invoice write
   SMTP_USER=you@gmail.com                # for password-reset emails, as in DINO
   SMTP_PASSWORD=your app password
   ```

   then `git pull && docker compose up -d --build`. The API's log line says
   `Paddle sandbox` (or `production`) when paying is on.
7. **Try it**: sign up as a teacher, open *Your account and licence*, press *Subscribe*, and pay
   with Paddle's test card `4242 4242 4242 4242`, any future expiry date, CVC `100`. The licence
   shows within a few seconds. In the sandbox you can cancel in *Manage subscription*.

Until steps 1 to 6 are done, *Subscribe* says paying online isn't set up, and everything else
(the free plan, codes, school licences, classes) works.

## How it works

- `server/accounts.mjs`: teachers, sign-in tokens, password reset, licence codes, school
  licences, the plans (`PLANS`), the licence rule (`computeLicence`) and which classes a plan
  covers (`activeClassIds`).
- `server/billing.mjs`: `/api/billing/checkout` gives Paddle.js the price and the teacher's id
  (`custom_data.teacher_id`); Paddle's signed webhook (`Paddle-Signature`, HMAC-SHA256, 5-minute
  window) records the subscription. Each notification is stored once in `billing_events`; an
  event older than the one already applied is ignored. A subscription counts until the end of its
  paid period, plus 3 days while a renewal comes through; a cancelled one ends when Paddle says.
  A school checkout (`plan: "school"`) needs the school's name, which is kept here
  (`teachers.pending_school_name`) and not sent to Paddle; it is refused (409) for a teacher
  already in a live school licence. The webhook makes the school with that name and the buyer as
  its owner (they see the school code and can remove teachers).
- `src/teacher/`: the teacher screens; `paddle.ts` loads Paddle.js from Paddle only when a
  teacher presses Subscribe.

| Request | Who | Does |
| --- | --- | --- |
| `POST /api/teacher/signup` `{email, password, name}` | anyone | makes an account, on the free plan |
| `POST /api/teacher/signin` `{email, password}` | anyone | returns a sign-in token (`ms_…`) |
| `POST /api/teacher/forgot` `{email}`, `POST /api/teacher/reset` `{token, password}` | anyone | password reset |
| `GET /api/teacher/me` | teacher | the teacher, their licence and school |
| `POST /api/teacher/redeem` `{code}` | teacher | uses a licence code or offer code |
| `POST /api/teacher/school` `{code}` or `{leave: true}` | teacher | joins or leaves a school licence |
| `POST /api/teacher/trial` `{plan: "teacher"}` or `{plan: "school", schoolName}` | teacher | starts a 7-day free trial (409 if they've had it) |
| `GET /api/billing/config` | anyone | whether paying is on, and the prices |
| `POST /api/billing/checkout` `{plan: "teacher"}` or `{plan: "school", schoolName}` | teacher | what the checkout needs |
| `POST /api/billing/portal` | teacher who pays | a link to Paddle's subscription page |
| `POST /api/billing/paddle` | Paddle | the webhook |
| `GET/POST /api/admin/codes` (`{count, days or months, uses, note, redeemBy, code?}`), `POST /api/admin/codes/<id>/revoke`, `GET /api/admin/teachers` | admin | licence and offer codes and teachers |
| `GET /api/admin/schools`, `POST /api/admin/schools` `{name, until}` or `{id, until}` | admin | school licences paid by invoice: make one, or change its end date |
| `GET /api/school`, `GET /api/school/analysis`, `GET /api/classes/<id>/analysis` | teacher on a school licence | every class in the school; results by material type (docs/CLASSES.md) |

Look at the data on the server:

```bash
docker compose exec api node query.mjs "SELECT email, name, created_at, school_id FROM teachers ORDER BY created_at DESC LIMIT 20"
docker compose exec api node query.mjs "SELECT id, plan, status, paid_until, cancel_at FROM subscriptions"
```

A teacher who paid but whose licence doesn't show (for example the webhook wasn't set up yet):
resend the notification from Paddle (*Developer tools → Notifications*, the event, *Replay*), or
make them a code.
