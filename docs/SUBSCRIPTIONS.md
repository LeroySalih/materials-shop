# Plans

**5 Dec 2026 (Leroy): "remove all pricing information".** The site shows no prices, plans to buy,
trials or checkout, and has no `/pricing`, `/refunds` or `/api/billing/*`. The School Licence is
the school's, arranged in UMS by its admin. The site only reads what UMS says a teacher may do
(`GET /v1/me/entitlements?app=material-shop`, `licenceFromUms` in `server/billing.mjs`, asked
afresh on each request) and gates classes, pupil history, homework and shared results on it.
Without the licence a teacher has no classes; quick class games need no account. What follows is
the record of the earlier design.

# Plans and paying

Pupils always play free, and anyone can host a quick class game with no account. **Accounts are
for schools only** ([DATA-RULES.md](DATA-RULES.md)): a teacher has an account only as a member of a
school that has joined UMS and that we have checked. There is no teacher sign-up, no teacher plan,
no per-teacher trial and no licence code (all retired 5 Dec 2026).

**Plans, the trial and paying belong to UMS** (https://ums.mr-salih.org; design in
`LeroySalih/dino-ums`, `docs/design/07-billing.md`). This app never calls Paddle and holds no Paddle
settings or records (migration 13 dropped the old tables).

| Plan | UMS plan code | Price | Classes | What else |
| --- | --- | --- | --- | --- |
| Free | `free` | £0 | 1 of 30 pupils per teacher | Live class games with their leaderboards; the class's pupils by name. **No pupil history.** |
| School Licence | `materials-shop-school` | £100 a year + tax | 20 **across the school**, of 30 | **Pupil history**, **homework** ([HOMEWORK.md](HOMEWORK.md)), **shared results** (every teacher in the school sees every class, read-only) and **results by material type** |

The pricing page is `/pricing` (`src/app/Pricing.tsx`), with a page per plan
(`src/app/PlanPages.tsx`): `/pricing/pupils`, `/pricing/free`, `/pricing/school-licence`.

## How the plan is read

`server/billing.mjs` asks UMS, with the teacher's own UMS context token, and never trusts a plan
the browser sends.

- `GET /v1/me/entitlements?app=material-shop` gives the plan's `features`, which every check uses:
  `max_classes`, `max_classes_scope` (`"school"`), `max_pupils_per_class`, `live_games`,
  `pupil_history`, `homework`, `shared_results`, `results_by_material`. `licenceFromUms` turns them
  into the licence the app reads. The plan is `school` when any paid feature is present, else
  `free`. The answer is kept on the teacher's row (`teachers.ums_plan`) and asked again when the
  context token's `ent` claim changes, after 10 minutes, and on `/api/billing/status`.
- **A school** is the teacher's UMS group (the token's `grp`): a `schools` row with `ums_group_id`.
  Teachers in the same group share its classes, results and the 20-class limit.
- `GET /v1/groups/{grp}/subscription?app=material-shop` gives the group's plan, `is_trial`,
  `trial_days_left`, `can_manage_billing` and `trial.used`, which choose the buttons.
- **Trial**: `POST /v1/groups/{grp}/trial` `{plan_code: "materials-shop-school"}`, shown only when
  `can_manage_billing` (else *Ask your school admin*). Only a verified school can start it: UMS
  answers `school_not_verified` otherwise, and the app says so.
- **Buying**: `POST /v1/groups/{grp}/checkout` with the same body returns a `checkout_url`, UMS's
  own page that opens Paddle's checkout. Coming back, the page reads the plan again every 10
  seconds for two minutes.

| Request | Does |
| --- | --- |
| `GET /api/billing/status` | the plan from UMS (asked afresh) and `school` (`canManage`, `trialUsed`, `planCode`, `trial`, `trialDaysLeft`, `endsAt`) |
| `POST /api/billing/trial` `{plan: "school"}` | starts the trial in UMS; returns the new status. Any other plan: 400, retired |
| `POST /api/billing/checkout` `{plan: "school"}` | `{url}`: UMS's checkout page |

## The rules

- **Which classes a School Licence covers**: the ones the school admin ticked on UMS's school page
  (`GET /v1/me/licensed-classes`, stored per school, see [CLASSES.md](CLASSES.md)); until they
  choose, the school's oldest 20. Until then, more classes than the plan allows can't be made
  (402); once chosen, a new class can be made but isn't covered until it is ticked.
- **No free plan** (Leroy, 5 Dec 2026): without the School Licence or its trial a teacher can't
  make classes, and old classes are paused (402). UMS's base plan `free` counts as no licence.
- **A full class** (30 pupils) refuses new pupils.
- **When the licence ends** the school's classes are paused (no new pupils, no games recorded).
  Nothing is deleted while the agreement lasts.
- **When the school's agreement ends** its data should be deleted here: planned (S1 in
  [DATA-RULES.md](DATA-RULES.md)), waiting on UMS to say when.

## The admin

UMS person ids in `ADMIN_PERSON_IDS` see **Teachers (admin)**: every teacher who has signed in and
their plan (`GET /api/admin/teachers`). Schools, their verification, invitations, plans and an
invoice-paid licence (`set_group_plan`) are managed in UMS. Schools that want to pay by invoice use
*Email us* on the pricing page (`QUOTE_EMAIL`).

```bash
docker compose exec api node query.mjs "SELECT name, created_at, school_id, json_extract(ums_plan, '$.plan.plan_code') AS plan FROM teachers ORDER BY created_at DESC LIMIT 20"
```
