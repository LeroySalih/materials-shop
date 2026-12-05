// The facts the terms, privacy and refund pages (/terms, /privacy, /refunds) need that only the owner
// can give. A value in [square brackets] is still a placeholder: the pages show it highlighted and
// carry a "draft" notice until every one is filled in. See docs/LEGAL.md.

export const LEGAL = {
  /** Who runs the site and sells the plan: a sole trader, not a company (Leroy, 04-12-2026). */
  seller: "mr-salih.org",
  /** Where people write about the service, their data or a refund. */
  email: "leroy@mr-salih.org",
  /** The law that governs the terms, and its courts, e.g. "the laws of England and Wales". */
  law: "the laws of the Kingdom of Saudi Arabia, and its courts",
  /** The country the server (the VPS holding the database) is in. */
  serverCountry: "Saudi Arabia",
  /** How long the servers' own logs (errors and start-up lines; no IP addresses) are kept. */
  logDays: "14 days",
  /** When these versions take effect (DD-MM-YYYY). */
  updated: "05-12-2026",
  /** Days after a payment (first or renewal) in which a refund is given in full (BILLING-DECISIONS G3). */
  refundDays: 14,
};

export type LegalKey = Exclude<keyof typeof LEGAL, "refundDays">;

export const isPlaceholder = (v: string) => v.startsWith("[");

/** The placeholders still to fill in, by key. Empty when the pages are ready to publish. */
export function missingLegal(): LegalKey[] {
  return (Object.keys(LEGAL) as (keyof typeof LEGAL)[]).filter((k): k is LegalKey => k !== "refundDays" && isPlaceholder(String(LEGAL[k])));
}

/** The school account service's own terms and privacy notice, which schools agree to (drafts as of 05-12-2026). */
export const UMS_LEGAL = {
  terms: "https://ums.mr-salih.org/legal/terms",
  privacy: "https://ums.mr-salih.org/legal/privacy",
};

/**
 * True while the site is reached through Cloudflare's tunnel (TLS ends at Cloudflare). Set it to false
 * once the site has its own DNS record and certificate on the server, as auth and ums do
 * (docs/DATA-RULES.md, M10): the privacy notice then stops listing Cloudflare.
 */
export const VIA_CLOUDFLARE = true;
