# Teacher accounts, plans and paying

Pupils always play free, signed in or as guests. **Teachers** are on a plan (04-12-2026). The
pricing page is `/pricing` (`src/app/Pricing.tsx`), with a page per plan (`src/app/PlanPages.tsx`).

**Plans, their 7-day free trials and paying belong to UMS** (https://ums.mr-salih.org; its design
is `LeroySalih/dino-ums`, `docs/design/07-billing.md`). This app never calls Paddle and holds no
Paddle settings: UMS owns the catalog, the trials, the checkout and Paddle's webhooks. Annual
prices in GBP; tax is added on top at checkout.

| Plan | UMS plan code | Price | Classes | What else | Who gets it |
| --- | --- | --- | --- | --- | --- |
| Teacher Free | `free` | £0 | 1 of 30 pupils | Live class games with their leaderboards; the class's pupils by name. **No pupil history.** | Every group starts on it |
| Teacher Paid | `materials-shop-teacher-paid` | £20 a year + tax | up to 5 of 30 | **Pupil history** (each pupil's games and totals, every game, the spreadsheet download) and **homework** ([HOMEWORK.md](HOMEWORK.md)) | A teacher, for themselves |
| School Licence | `materials-shop-school` | £100 a year + tax | 20 **across the school** of 30 | Everything in Teacher Paid, **shared results** (every teacher in the school sees every class, read-only) and **results by material type** | A school's admin, for the whole school (its UMS group) |

## Plans from UMS (AUTH_PROVIDER=ums)

`server/billing.mjs` asks UMS, with the teacher's own UMS context token, and never trusts a plan
the browser sends.

- `GET /v1/me/entitlements?app=material-shop` says what the person gets, wherever it comes from
  (`plan.source`: `group`, `personal` or `school_licence`) and its `features`, which every check
  uses: `max_classes`, `max_classes_scope` (`"school"`: counted across the school),
  `max_pupils_per_class`, `live_games`, `pupil_history`, `homework`, `shared_results`,
  `results_by_material`, `school_code`. `licenceFromUms` turns them into the licence the rest of
  the app reads (`limits.classes`, `perSchool`, `pupilsPerClass`, `liveGames`, `history`,
  `homework`, `schoolResults`, `analysis`, `schoolCode`). The plan is never worked out from prices.
- The answer is kept on the teacher's row (`teachers.ums_plan`, migration 10) and asked again when
  the context token's `ent` claim changes (UMS changes it with the plan), after 10 minutes, and
  whenever the teacher opens the plans (`/api/billing/status`). A class's pupils are counted
  against the teacher's last answer while the teacher isn't signed in. If UMS can't be reached
  the last answer stands.
- **A school** is the teacher's UMS group (the token's `grp`): a `schools` row with
  `ums_group_id`, named from UMS, made the first time a school-wide plan is seen there. Teachers in
  the same group share its classes, results and the 20-class limit. School codes are not used.
- `GET /v1/groups/{grp}/subscription?app=material-shop` gives the group's plan, `is_trial`,
  `trial_days_left`, `can_manage_billing` and `trial.used`, which choose the School Licence buttons.
- **Trials**: Teacher Paid, `POST /v1/me/trial` `{plan_code: "materials-shop-teacher-paid"}`;
  School Licence, `POST /v1/groups/{grp}/trial` `{plan_code: "materials-shop-school"}`, shown only
  when `can_manage_billing`, else *Ask your school admin*. 409 `trial_used`: the buy button shows
  instead (and for Teacher Paid, `teachers.ums_teacher_trial_used` remembers it).
- **Buying**: `POST /v1/me/checkout` or `/v1/groups/{grp}/checkout` with the same body returns a
  `checkout_url`, UMS's own page that opens Paddle's checkout; the browser goes there. 409
  `covered_by_school_licence`: *Covered by your school*. After paying, UMS updates the plan within
  a minute; coming back, the page reads the plan again every 10 seconds for two minutes.
- **Cancelling, invoices, a new card**: the link in Paddle's receipt email (UMS has no customer
  portal link yet).
- Licence codes and the admin's school licences are off (410), so a plan can't come from here.

| Request | Does |
| --- | --- |
| `GET /api/billing/status` | the teacher's plan from UMS (asked afresh), and `teacher` (`coveredBySchool`, `trialUsed`, `planCode`, `trial`) and `school` (`canManage`, `trialUsed`, `planCode`, `trial`, `trialDaysLeft`, `endsAt`) for the buttons; `{enabled: false}` without UMS |
| `POST /api/billing/trial` `{plan: "teacher" \| "school"}` | starts the trial in UMS; returns the new status. Errors carry UMS's `code` |
| `POST /api/billing/checkout` `{plan}` | `{url}`: UMS's checkout page |

**To set in UMS** (not here): the `material-shop` app in `UMS_APPS` (it is the Keycloak client and
the context token's audience); the two plans and their features (they exist: `list_plans`); the
Paddle prices linked to them (`scripts/paddle-catalog.js --map`), with no trial on any price;
Paddle's default payment link set to UMS's `/billing/checkout`; and the webhook to UMS.

## The rules every plan shares

Quick class games are in every plan. Without UMS (AUTH_PROVIDER=legacy) the plans are `PLANS` in
`server/accounts.mjs`, given only by licence codes and the admin's school licences; nothing can
be bought.

- **More classes than the plan allows** can't be made (402, "Your free plan has 1 class…"; on a
  school licence, "covers 20 classes across the school"). On a school licence the school's oldest
  20 classes, whoever made them, are the ones that take pupils.
- **Pupil history on the free plan**: `GET /api/classes/<id>` lists the pupils without their
  totals, and the games lists answer 402. Games are still recorded, so they show on upgrading.
- **A full class** (30 pupils) refuses new pupils ("This class is full (30 pupils)").
- **Live games** need `live_games` (every plan has it today).
- **When a plan ends** (a trial that isn't bought, a cancelled plan) the teacher is back on
  Teacher Free. Nothing is deleted: every class and result is kept, and pupil history shows again
  on upgrading. Their oldest classes, as many as the plan allows, carry on; the others are
  *paused*: no one new can join, games aren't recorded, and they can't have live games or be
  changed. Deleting a class lets the next one carry on; upgrading un-pauses them all.

## Signing in

- **Email and password**: any teacher. *Sign up free* (`/signup`), or *Sign in* (`/signin`). Passwords are stored as scrypt hashes; a sign-in lasts 60
  days from when it was last used, on that device.
- **DINO**: teachers and admins at a DINO school. Signing in with DINO and opening the teacher
  area makes their account (on the free plan) the first time.
- **Forgot password**: an emailed link that works once, for 60 minutes. It needs the SMTP
  settings; without them no email is sent. The reply never says whether an address has an account.

## The admin (licence codes and school licences): AUTH_PROVIDER=legacy only

Under UMS these are off (410): a plan comes only from UMS. The admin gives a school a plan (one
paying by invoice, say) in UMS, with its admin tool `set_group_plan`. Without UMS:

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
  (however you bill it), make its licence: the school's
  name and the end date. You get its school code (`SCH-…`) to send to the school. Change the end date
  there when the school renews. The list shows each school, its code, end date and teachers.

Schools that want to pay by invoice use *Email us* on the pricing page, an email to `QUOTE_EMAIL`
(set it in `.env`; without it the link isn't shown).

## How it works

- `server/billing.mjs`: plans, trials and checkout through UMS (above).
- `server/accounts.mjs`: teachers, sign-in tokens, password reset, licence codes and school
  licences (legacy), the plans (`PLANS`), the licence rule (`licenceOf`: UMS's answer under UMS,
  else `computeLicence`) and which classes a plan covers (`activeClassIds`).
- `src/teacher/PlanActions.tsx`: the trial and buy buttons on the pricing page, the plan pages
  and *Your account*. The static pages show the signed-out links; the buttons come once the app
  has loaded.
- The old Paddle tables (`subscriptions`, `billing_events`) are kept but no longer written, except
  the admin's school licences (legacy).

| Request | Who | Does |
| --- | --- | --- |
| `POST /api/teacher/signup` `{email, password, name}` | anyone (legacy) | makes an account, on the free plan |
| `POST /api/teacher/signin` `{email, password}` | anyone (legacy) | returns a sign-in token (`ms_…`) |
| `POST /api/teacher/forgot` `{email}`, `POST /api/teacher/reset` `{token, password}` | anyone (legacy) | password reset |
| `GET /api/teacher/me` | teacher | the teacher, their licence and school |
| `POST /api/teacher/redeem` `{code}` | teacher (legacy) | uses a licence code or offer code |
| `POST /api/teacher/school` `{code}` or `{leave: true}` | teacher (legacy) | joins or leaves a school licence |
| `/api/billing/…` | teacher (UMS) | see above |
| `GET/POST /api/admin/codes` (`{count, days or months, uses, note, redeemBy, code?}`), `POST /api/admin/codes/<id>/revoke` | admin (legacy) | licence and offer codes |
| `GET /api/admin/teachers` | admin | teachers and their plans |
| `GET /api/admin/schools`, `POST /api/admin/schools` `{name, until}` or `{id, until}` | admin (legacy) | school licences paid by invoice |
| `GET /api/school`, `GET /api/school/analysis`, `GET /api/classes/<id>/analysis` | teacher on a school licence | every class in the school; results by material type (docs/CLASSES.md) |

Look at the data on the server:

```bash
docker compose exec api node query.mjs "SELECT name, created_at, school_id, ums_plan_at, json_extract(ums_plan, '$.plan.plan_code') AS plan FROM teachers ORDER BY created_at DESC LIMIT 20"
```

A teacher whose plan doesn't show after paying: check the group's plan in UMS (`get_group`,
`billing_events`); the teacher sees it at their next page load, or at once on the pricing page.
