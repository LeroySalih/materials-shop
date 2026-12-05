# Checkout and billing: decisions to make

**Superseded 05-12-2026 (Leroy): "remove all pricing information".** The site sells nothing and
shows no prices; paying is UMS's alone. Kept as a record only.

**Superseded 04-12-2026 (Leroy): billing moved to UMS.** UMS owns the plans, the 7-day no-card
trials, the Paddle catalog, checkout and webhooks; this app reads the plan from UMS and has no
Paddle code or settings (`docs/SUBSCRIPTIONS.md`; UMS's `docs/design/07-billing.md`). Prices are
annual, tax added on top at checkout, 14-day full refund. Licence codes and the admin's `SCH-`
school licences work only without UMS; under UMS the admin sets a group's plan in UMS. The
decisions below are kept as the record of how we got here.

Prepared 04-12-2026 for Leroy to review. Nothing here is built yet; it is the list of choices the
checkout page and billing system depend on. Each question has the options, what each leads to,
and a recommendation (**Rec.**). Mark each one *Agree* or write your choice.

**Starting point.** Pricing set 04-12-2026: pupils free; a teacher is free for 1 class of 30
pupils; **£20 a year** for up to 5 classes of 30; school licences by quote. What exists today
(`docs/SUBSCRIPTIONS.md`): Paddle Billing checkout and webhook, 30-day trial, admin licence codes,
a £10 teacher / £30 school subscription with a shared `SCH-` code, and "view only for 12 months"
after a licence ends. Sign-in is moving to UMS (`AUTH_PROVIDER=ums`), where people are keyed on
their UMS person_id and act inside a UMS group. UMS already has **plans per group**
(`free`, `school`, with per-app features such as `dino.max_classes`) and an admin call
`set_group_plan(group, plan, ends_at, billing_ref)`.

**Update 04-12-2026 (commit 39aef0d, the pricing page work).** Some of these are now built;
each is marked **Built** below with what was built. Plans are in `PLANS` (`server/accounts.mjs`):
free 1 class × 30, teacher (£20) 5 classes × 30, school licence no class limit × 30 per class.
Paddle sells only the £20 teacher plan; schools use *Ask for a quote* on `/pricing`, which emails
`QUOTE_EMAIL`. `docs/SUBSCRIPTIONS.md` describes what is built. You can still overrule any of it.

**Update 04-12-2026 (later): new plans from Leroy.** Pupils free. *Teacher free*: 1 class of up
to 30 pupils, live games with a game leaderboard, **no pupil history**. *Teacher paid* (£20 a
year): 5 classes, everything in free plus **pupil history**. *School licence*, **£100 (a year)**:
20 classes (counted **across the school**), plus **shared pupil results** (every teacher in the
licence sees every class, read-only) and **results by material type** (per class, per pupil and
across the school, from each answer pupils' games now record). The school licence is now **sold
online through Paddle** (`PADDLE_PRICE_SCHOOL`); a school that pays by invoice writes to
`QUOTE_EMAIL` (*Email us* on `/pricing`) and the admin makes its `SCH-` licence as before. This
answers C1, D1 and D3 below (marked **Decided**). Built: see `docs/SUBSCRIPTIONS.md` and
`docs/CLASSES.md`.

## The five to settle first

1. **Where entitlement lives** (A1): Material Shop's own database, or UMS group plans.
2. **Who the seller is and whether Paddle stays** (B1, B2): Paddle needs a verified business, and
   its checkout is outside KSA.
3. **What a school licence is** (D1, D2): what a quote buys, and how it is switched on.
4. **What happens over the free limit** (H1, H2): built one way (oldest classes keep working);
   confirm or change.

---

## A. Where billing and entitlement live

**A1. Which system says what a teacher or school is allowed?**

| Option | Leads to |
| --- | --- |
| a. Material Shop keeps it (today's `subscriptions`, `computeLicence`) | Works now; no UMS change. Entitlement is per *teacher*, so a school licence needs its own code system. Two places to look when a school asks "what have we paid for?" (DINO in UMS, Material Shop here). |
| b. UMS keeps it: add `material-shop.*` features to UMS plans (e.g. `material-shop.max_classes`, `material-shop.max_pupils_per_class`); Paddle's webhook (or the admin) calls `set_group_plan` | One record of every school's plans across DINO and Material Shop; a school licence is just "this group is on plan X". But UMS plans are **per group**, not per teacher: a lone teacher paying £20 needs their own group (UMS's "standalone school is a group of one" pattern) or a per-person entitlement UMS doesn't have yet. Needs UMS changes (in `dino-ums`). |
| c. Split: teacher plans in Material Shop, school licences in UMS | Uses each where it fits; the licence rule reads both. More code paths, but the £20 plan can ship without waiting for UMS. |

**Rec.** c now, moving towards b. Ship the £20 teacher plan on Material Shop's own tables (they
exist), and grant school licences as a UMS group plan with `material-shop.*` features, since those
are quoted, invoiced and set by you anyway. Revisit full b once UMS has per-person entitlements.

**A2. Is the free tier (1 class × 30) tracked anywhere?**
a. Implicit: everyone without a paid plan gets it (no rows). b. An explicit "free" plan row.
**Rec.** a. Nothing to store; the limit is a constant in the licence rule.

## B. Payment provider and seller

**B1. Who is the seller of record?**
Paddle (and Stripe) must verify a business: name, country, bank account, and a website with
pricing, terms, privacy and refund pages. Options: you as an individual / sole trader (UK or KSA),
a company you own, or the school. This decides tax registration, payouts and what appears on
receipts. **Only you can answer this.** **Rec.** decide before setting up the live Paddle
account; the sandbox can be used meanwhile.

**B2. Which provider takes card payments?**

| Option | Leads to |
| --- | --- |
| a. Paddle (built) | Merchant of record: it charges and remits VAT/sales tax worldwide (incl. KSA 15% VAT, UK 20%), sends receipts and invoices, handles refunds and chargebacks. About 5% + 50¢ per payment: roughly £1.40 on £20 (7%). Checkout and buyer data are outside KSA. |
| b. Stripe | Cheaper per payment (~1.5–3% + fixed), but you are the seller: you register for and file VAT/sales tax yourself (Stripe Tax helps, at extra cost). Needs a rewrite of `server/billing.mjs`. |
| c. A KSA gateway (e.g. Moyasar, HyperPay, Tap) | Keeps payment data in the region; you are the seller (ZATCA e-invoicing applies); needs a KSA business; new integration. |
| d. No online payment: invoice everyone | No provider at all; doesn't suit single teachers paying £20. |

**Rec.** a, Paddle, for the £20 teacher plan: at this price the tax handling is worth the fee.
Revisit c only if the residency rule (B3) forbids a foreign checkout.

**B3. Data residency: is Paddle's checkout allowed?**
Your rule is that data stays in KSA. Paddle's checkout runs on Paddle's servers and the payer types
their email and card there. Today, under UMS, Material Shop sends Paddle only an internal teacher
id, never an email or name. Options: a. accept it: the payer gives Paddle their own details, as on
any shop; b. allow Paddle only for teachers outside KSA; c. no foreign provider (B2 c or d).
**Rec.** a, stated in the privacy page: no pupil data and no UMS data go to Paddle, only an opaque
id. **Only you can answer this.**

## C. Plans, limits and what counts

**Decided 04-12-2026:** the free tier has live games and their leaderboards but no pupil
history; games are still recorded, so they show when the teacher upgrades.

**C1. What exactly does the free tier allow?** 1 class, 30 pupils in it. Also: quick class games
(no class) and the class leaderboard? Recording pupils' games? **Rec.** free includes everything
for its one class (class page, live games, recorded games, leaderboard), and quick class games
with no class. The paid plan only raises the limits, so there is one product, not two.

**C2. What is a "pupil" for the 30 limit?** a. Members of the class (joined with the code or from
UMS); b. anyone who played in its games, guests included. **Rec.** a. Guests in a live game don't
count; they aren't recorded against the class.

**C3. Keep the 30-day free trial?** a. Drop it: the free tier is the trial; b. keep a 30-day trial
of the £20 plan (5 classes) from first sign-in. **Rec.** a. Simpler to explain; a teacher who
needs a second class can pay. **Built:** trial dropped; existing trials moved to the free plan at
once rather than running out. **Changed 04-12-2026 (Leroy):** a 7-day free trial of Teacher Paid
and of the School Licence, no card, run by UMS (a teacher's own trial, and a school's trial started
by its admin), once per group, school domain or teacher account. Paddle prices have no trial.

**C4. Keep admin licence codes?** a. Keep, as "£20 plan for N days" (promotions, your own
school, schools paying by invoice before UMS licences exist); b. drop. **Rec.** a, unchanged. **Built:** codes kept; they grant the teacher plan.

**C6. Promotions (decided 04-12-2026).** Two kinds, kept apart:
- *Free time*, e.g. "the first 10 teachers get the £20 plan free for 3 months": an **offer code**,
  a licence code the admin names (`WELCOME10`) with a cap on teachers (first come, first served),
  a length in months or days counted from each teacher's redemption, and an optional use-by date.
  One redemption per teacher; teachers already paying (or in a school licence) can't use one.
  No card, no Paddle. When the time ends the teacher drops to the free plan as in H1 (oldest class
  stays active, the others paused) and can then subscribe. **Built** (admin page, *Codes* tab,
  which shows each code's uses, places left and who redeemed it until when).
- *Money off*, e.g. "50% off the first year": a **Paddle discount code**, made in the Paddle
  dashboard (usage limit, expiry, restricted to the teacher price, recurring for a set number of
  renewals) and marked *enabled for checkout*. The teacher types it in Paddle's checkout (*Add
  discount*), which our checkout leaves on. **Built:** nothing more in Material Shop.

**C5. Old £10 teacher / £30 school prices.** If anyone has paid (live, not sandbox): a. honour them
until they end, then renew at the new price; b. move them now. **Rec.** a. If only sandbox, just
replace the prices.

## D. School licences by quote

**Decided 04-12-2026:** £100 a year, 20 classes across the school (up to 30 pupils each), any
number of teachers, shared results and results by material type.

**D1. What does a school licence include?** Options: unlimited teachers and classes at one school;
a number of teachers; a number of pupils. **Rec.** unlimited teachers and classes for one UMS
school (or group), priced by pupil numbers bands in the quote. **Only you can answer the price
bands.**

**D2. How is a paid quote switched on?**
a. A school code (`SCH-…`, today) teachers type in; b. the UMS group's plan (`set_group_plan` with
an end date and the invoice number as `billing_ref`), so every teacher in that school's UMS group
gets it with nothing to type; c. a multi-use admin licence code.
**Rec.** b under UMS (it ties to A1 c); c for schools not on UMS, or until b is built.
**Built:** a. The admin makes a school's `SCH-` code in the *School licences* tab with an end date
(and renews it there); not tied to UMS yet. b remains the open question.

**Decided 04-12-2026:** schools buy online through Paddle at £100; schools that need an invoice
email `QUOTE_EMAIL` and the admin makes their licence once paid.

**D3. How is a quote raised and paid?**
a. Paddle invoices (Paddle issues the invoice, takes card or bank transfer, handles tax); b. your
own invoice and bank transfer; c. a request form on the pricing page that emails you, then a or b.
**Built (partly):** *Ask for a quote* on `/pricing` emails `QUOTE_EMAIL`; Paddle refuses a
school checkout. Not built: storing requests for the admin page. **Rec.** c then a: a "Get a quote" form (school, country, approximate pupils, contact) stored on
the server and shown in the admin page, then a Paddle invoice. Schools often need a PO number and
30-day terms; Paddle invoices allow both.

**D4. What happens if a school's invoice is unpaid?** a. Switch on at once, switch off if unpaid
after 30 days; b. switch on only once paid. **Rec.** a, schools pay late but pay.

## E. Currency, tax and price display

**E1. Currency.** a. GBP only; b. GBP plus local prices (SAR, USD, EUR) that Paddle shows by
country. **Rec.** b for the checkout (Paddle sets local prices from one product), GBP on the
pricing page with "or local equivalent".

**E2. Does £20 include VAT?** a. Inclusive: everyone pays £20 and you receive less where VAT is
higher; b. exclusive: £20 + VAT (UK £24, KSA £23). **Rec.** a for teachers (they pay personally,
"£20" should mean £20); quotes to schools exclusive of VAT, as schools expect.

**E3. Tax ids.** Let schools and businesses enter a VAT number for reverse charge (Paddle supports
it). **Rec.** yes, it's a checkout setting.

## F. The checkout page

**F1. Must a teacher sign in before paying?** **Rec.** yes (as today): the payment must attach to
a UMS person, and it keeps the teacher id the only thing sent to Paddle.

**F2. Where does checkout happen?** a. Paddle's overlay on our page (today); b. Paddle's inline
frame inside our own checkout page; c. a Paddle hosted checkout link. **Rec.** b: our page shows
what they get (5 classes × 30, renews yearly, cancel any time), the price and terms, with Paddle's
frame beside it; on success it returns to the teacher page, which waits for the webhook.

**F3. Upgrade path.** Show *Upgrade* where the limit is hit (making a 2nd class, a 31st pupil), not
only on the pricing page. **Rec.** yes.

**F4. Who sees the price?** Under UMS a teacher at a school with a school licence should never be
asked to pay. **Rec.** hide *Upgrade* when the teacher's group has a school licence; tell them
their school covers it.

## G. Renewals, cancellation and refunds

**G1. Auto-renew.** a. Renew yearly until cancelled (today); b. one year, no renewal. **Rec.** a,
with a reminder before renewal (G4).

**G2. Cancelling.** Cancel at the end of the paid year (keeps access until then), from *Manage
subscription* (Paddle's portal). **Rec.** as today.

**G3. Refunds.** Paddle requires a refund policy on the site; EU/UK buyers have a 14-day right to
cancel. Options: 14 days no questions; 30 days; none after 14 days. **Rec.** 14 days, full refund,
done from the Paddle dashboard; the licence ends when Paddle reports the refund.

**G4. Renewal reminder.** Paddle sends receipts but not by default a reminder before a yearly
renewal (which UK/EU rules increasingly expect). a. Turn on Paddle's renewal reminder emails if
available on the account; b. send our own (needs SMTP and an email address, which Material Shop
doesn't hold under UMS). **Rec.** a.

**G5. Failed renewal payment.** Today: 3 days' grace while Paddle retries. **Rec.** 14 days,
which is about how long Paddle keeps retrying a card.

## H. Going over the limits, and downgrades

**H1. A paid teacher's plan ends with 3 classes (free allows 1).**

| Option | Leads to |
| --- | --- |
| a. All classes become view-only; they pick one to keep active | Clear and fair; needs a "choose your free class" step. |
| b. The oldest (or most recent) class stays active, others view-only | No step; may keep the wrong class. |
| c. Everything view-only until they pay (today's rule) | Harsh now there is a free tier. |

**Rec.** a, defaulting to the most recently used class until they choose.
**Built:** b, with the **oldest** classes kept (as many as the plan allows); the rest are paused
(visible, no joins, no recording) and nothing is deleted (the 12-month delete is gone). Confirm
this, or ask for a "choose which class stays" step.

**H2. The 31st pupil tries to join a class.** a. Refused with "this class is full, ask your
teacher"; b. allowed, teacher warned and asked to upgrade. **Rec.** a for free and £20 classes;
the teacher sees the upgrade or "remove a pupil" option.

**H3. Live games over the limit.** **Rec.** live and quick games stay open to any number of
players (they aren't recorded against a class), so a lesson never breaks mid-game.

## I. Receipts and emails

**I1. Receipts and invoices.** Paddle sends them (it is the seller). **Rec.** rely on Paddle; no
receipts of our own.

**I2. Our own emails** (plan ending, school licence ending, quote received). Under UMS Material
Shop has no email addresses and no SMTP. a. None: show notices in the app; b. send through UMS or
DINO's mailer; c. Gmail SMTP from Material Shop (data leaves KSA). **Rec.** a for teachers (banner
on the teacher page 30 and 7 days before the end); email only you about quotes and school
renewals.

## J. Admin tooling

What you will need on the admin page, in order:

1. **Teachers and plans**: who is free, paid, by code, by school; plan end; classes and pupils used.
2. **Grant or extend** a plan by hand (code or direct), with a note.
3. **Quote requests** (D3) with a status (new, quoted, invoiced, paid).
4. **School licences**: school, plan, end date, invoice number; *Switch on* (UMS `set_group_plan`
   or a code).
5. **Payments**: link to the Paddle dashboard for refunds and invoices (don't rebuild them).

**Rec.** 1, 2 and 5 with the £20 plan; 3 and 4 with school licences.

## K. Legal pages

Paddle's website approval needs, on the live site: pricing (being built), **terms of service**,
**privacy policy** (what goes to Paddle, UMS, Cloudflare; pupils' data), **refund policy** (G3),
and the seller's name and contact. **Rec.** draft them once B1 and G3 are decided.
**Built (draft, 04-12-2026):** `/terms`, `/privacy`, `/refunds`, with placeholders for the
seller, address, contact, law, server country and log retention, and G3's 14 days ([LEGAL.md](LEGAL.md)).

---

## Your answers

| # | Question | Rec. | Your choice |
| --- | --- | --- | --- |
| A1 | Where entitlement lives | Teachers here, school licences in UMS | |
| A2 | Free tier stored? | No, implicit | |
| B1 | Seller of record | Your call | |
| B2 | Provider | Paddle | |
| B3 | Paddle checkout outside KSA OK? | Yes, opaque id only | |
| C1 | Free tier features | Everything, for 1 class | Decided: live games, no pupil history |
| C2 | What counts as a pupil | Class members | |
| C3 | 30-day trial | Drop | Built: dropped; 7-day no-card trials of both paid plans, run by UMS (04-12-2026) |
| C4 | Licence codes | Keep | Built: kept, grant teacher plan |
| C6 | Promotions | Offer codes for free time; Paddle discounts for money off | Agreed and built |
| C5 | Old £10/£30 subscribers | Honour to end | |
| D1 | School licence covers | Unlimited teachers, priced by pupils | Decided: £100/yr, 20 classes across the school, shared results, results by material type |
| D2 | Switch-on | UMS group plan; code otherwise | Built: SCH- code (UMS open) |
| D3 | Quote and invoice | Quote form, then Paddle invoice | Decided: Paddle checkout; invoice schools by email |
| D4 | Unpaid invoice | On at once, off after 30 days | |
| E1 | Currency | Local prices at checkout | |
| E2 | VAT | Inclusive for teachers, exclusive in quotes | |
| E3 | VAT numbers | Yes | |
| F1 | Sign in before paying | Yes | |
| F2 | Checkout style | Our page with Paddle inline | |
| F3 | Upgrade at the limit | Yes | |
| F4 | Hide price for licensed schools | Yes | |
| G1 | Auto-renew | Yes | |
| G2 | Cancelling | End of paid year | |
| G3 | Refunds | 14 days | |
| G4 | Renewal reminder | Paddle's | |
| G5 | Failed payment grace | 14 days | |
| H1 | Plan ends over the limit | Pick one class to keep | Built: oldest kept, rest paused; confirm |
| H2 | 31st pupil | Refused | |
| H3 | Live games | Unlimited | |
| I1 | Receipts | Paddle | |
| I2 | Our own emails | In-app notices | |
| J | Admin tooling | 1, 2, 5 first | |
| K | Legal pages | After B1, G3 | Built: draft with placeholders |
