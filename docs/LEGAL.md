# Terms and privacy

**5 Dec 2026 (Leroy): no pricing information on the site.** `/refunds` is gone (it goes to `/`),
and the terms, privacy and contact pages no longer mention prices, trials, paying, Paddle or
refunds: the School Licence and its terms are the school's, in UMS. The text below is older.

Three pages, in `src/app/Legal.tsx`, linked from the footer of every page (`src/app/SiteFooter.tsx`),
the pricing page and *Your account*. Rewritten 5 Dec 2026 for the site's two modes
([DATA-RULES.md](DATA-RULES.md), M12): no account and nothing kept, or a school account under the
school's agreement, which is UMS's terms and privacy notice (`umsPages` in `src/app/place.ts`:
`/legal/terms`, `/legal/privacy` and `/legal/pupils` on the country's UMS).

| Address | Page |
| --- | --- |
| `/terms` | Terms of service: the service, the two modes, teachers and schools, the free plan and the School Licence (with Paddle's required Merchant of Record wording), licence end, fair use, liability, law. |
| `/privacy` | Privacy notice: the two modes; without an account (settings only in the browser, progress files, quick games deleted when they end, flags with a fixed reason); with a school account (school as controller, sign-in, classes, class games, teachers, Paddle through UMS); logs with no IP addresses and backups; where (server, UMS in KSA, Cloudflare on the Saudi site, Paddle); cookies and browser storage; rights. |
| `/refunds` | Refund policy: full refund within 14 days of a payment or renewal (BILLING-DECISIONS G3, recommended, not yet confirmed), then cancel any time; school licences per quote. |

They are a **draft written from what the code does, not legal advice**: have them checked before
Paddle's website review.

## Each country's details

Every fact only the owner can give is in `src/app/place.ts`, once per country; `*.mr-salih.uk` shows the UK's and every other
address Saudi Arabia's. The public pages are built with one of them: `compose.yml` passes `APP_ORIGIN` to the image as
`SITE_ORIGIN`.

- **UK**: MR-SALIH LTD, its registered address, company and ICO numbers, privacy@mr-salih.org, the law of England and Wales,
  ums.mr-salih.uk. The server's front door (Caddy) can note a visitor's IP address, as when a request fails, and those
  lines go within 30 days (`deploy/uk/limit-logs.sh` in dino-ums, which an admin runs once on the server), like the containers' own messages; backups are kept 14 days, with an encrypted copy at Amazon in London.
- **Saudi Arabia**: mr-salih.org, a sole trader (Leroy, 04-12-2026), Saudi law, ums.mr-salih.org.

Change `updated` with any of them. They must say the same as the company's GDPR documents.

## Keep them true

The pages describe what the app does today. When any of these change, change the pages too:
what is stored or for how long (`server/db.mjs`, `KEEP_DAYS`, `TOKEN_DAYS`, reset tokens),
what goes to Paddle (through UMS; `server/billing.mjs`), sign-in (`AUTH_PROVIDER`), the services listed under
*Where it is kept*, browser storage and cookies, and the plans (`PLANS`, `/pricing`).

Points still open that the privacy page words neutrally: data residency outside KSA (Cloudflare,
the VPS, Paddle; BILLING-DECISIONS B3), and the legal basis wording, which depends on the
governing law.

## Logs: no IP addresses, 14 days

nginx keeps no access log and logs errors at `crit` only, and the API logs no addresses (M11), so
the logs hold no IP addresses. The privacy page says the servers' own error messages are kept 14
days. Docker keeps the containers' output with no age limit, so:

- `compose.yml` sets the `json-file` log driver for both containers, at most 5 files of 20 MB each;
- `scripts/prune-logs.sh` deletes log lines older than 14 days (`KEEP_DAYS`) from both containers'
  logs. It must run as root. Install the daily run (03:30) once on the server:

  ```bash
  sudo ./scripts/prune-logs.sh --install-cron   # adds it to root's crontab, only once
  sudo ./scripts/prune-logs.sh                  # run it now
  ```

  With cron, its output goes to `/var/log/materials-shop-prune-logs.log`. A server with no `crontab`
  gets a systemd timer instead (`materials-shop-prune-logs.timer`; output in
  `journalctl -u materials-shop-prune-logs`). With neither, it says to install cron.

Only this project's containers are covered. While the site is still behind the tunnel, the
`cloudflared` container belongs to the DINO compose project; at its default log level it logs
tunnel connections, not each visitor. Once the site has its own DNS and certificate (M10),
take the Cloudflare line out of `src/app/Legal.tsx`.
