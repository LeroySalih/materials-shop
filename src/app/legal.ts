// The facts the terms, privacy and refund pages (/terms, /privacy, /refunds) need that only the owner
// can give. A value in [square brackets] is still a placeholder: the pages show it highlighted and
// carry a "draft" notice until every one is filled in. See docs/LEGAL.md.

export const LEGAL = {
  /** The seller's legal name: the person or company Paddle verifies (BILLING-DECISIONS B1). */
  seller: "[SELLER LEGAL NAME]",
  /** The seller's postal address. */
  address: "[SELLER POSTAL ADDRESS]",
  /** Where people write about the service, their data or a refund. */
  email: "[CONTACT EMAIL]",
  /** The law that governs the terms, and its courts, e.g. "the laws of England and Wales". */
  law: "[GOVERNING LAW AND COURTS]",
  /** The country the server (the VPS holding the database) is in. */
  serverCountry: "[SERVER COUNTRY]",
  /** How long the web server's logs (which hold IP addresses) are kept. */
  logDays: "[LOG RETENTION, e.g. 14 days]",
  /** When these versions take effect (DD-MM-YYYY). */
  updated: "04-12-2026",
  /** Days after a payment (first or renewal) in which a refund is given in full (BILLING-DECISIONS G3). */
  refundDays: 14,
};

export type LegalKey = Exclude<keyof typeof LEGAL, "refundDays">;

export const isPlaceholder = (v: string) => v.startsWith("[");

/** The placeholders still to fill in, by key. Empty when the pages are ready to publish. */
export function missingLegal(): LegalKey[] {
  return (Object.keys(LEGAL) as (keyof typeof LEGAL)[]).filter((k): k is LegalKey => k !== "refundDays" && isPlaceholder(String(LEGAL[k])));
}
