# Terms, privacy and refunds

Three pages, in `src/app/Legal.tsx`, linked from the footer of every page (`src/app/SiteFooter.tsx`),
the pricing page, the sign-up page (both sign-in modes) and the *Upgrade* box in *Your account*,
next to the Paddle *Subscribe* button:

| Address | Page |
| --- | --- |
| `/terms` | Terms of service: the service, pupils and guests, teachers and schools, plans and paying (with Paddle's required Merchant of Record wording), plan end, fair use, liability, law. |
| `/privacy` | Privacy notice: school as controller for pupils' data, what is kept (device, flags, class games, classes, school sign-in, teachers, Paddle, results callback, logs and backups), how long, where (server, Cloudflare, UMS in KSA, Paddle, DINO and Gmail where used), cookies, rights. |
| `/refunds` | Refund policy: full refund within 14 days of a payment or renewal (BILLING-DECISIONS G3, recommended, not yet confirmed), then cancel any time; school licences per quote. |

They are a **draft written from what the code does, not legal advice**: have them checked before
Paddle's website review.

## The owner's details

Filled in 04-12-2026 (Leroy): seller mr-salih.org, a sole trader (no company) in Saudi Arabia, no
postal address shown, contact leroy@mr-salih.org, Saudi law and courts, server in Saudi Arabia,
logs kept 14 days.

### Changing them

Every fact only the owner can give is in `src/app/legal.ts` (`LEGAL`). A value still in
`[square brackets]` is shown highlighted on the pages, and while any is left the pages say
"Draft". Fill in:

- `seller`: the seller's legal name (the person or business Paddle verifies; BILLING-DECISIONS B1)
- `email`: contact email for the service, data requests and refunds
- `law`: governing law and courts (e.g. "the laws of England and Wales and the courts of England")
- `serverCountry`: the country the VPS is in
- `logDays`: how long web server logs (IP addresses) are kept
- `refundDays`: 14 unless you decide otherwise (G3)
- `updated`: the date the version takes effect (DD-MM-YYYY)

## Keep them true

The pages describe what the app does today. When any of these change, change the pages too:
what is stored or for how long (`server/db.mjs`, `KEEP_DAYS`, `TOKEN_DAYS`, reset tokens),
what goes to Paddle (`server/billing.mjs`), sign-in (`AUTH_PROVIDER`), the services listed under
*Where it is kept*, browser storage and cookies, and the plans (`PLANS`, `/pricing`).

Points still open that the privacy page words neutrally: data residency outside KSA (Cloudflare,
the VPS, Paddle; BILLING-DECISIONS B3), and the legal basis wording, which depends on the
governing law.
