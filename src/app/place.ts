// What differs between the countries the Materials Shop runs in (each has its own server, database and
// UMS; design rule 36), for the terms, privacy and contact pages and the links to UMS's own pages.
// The facts only the owner can give are here: change them here, and `updated` with them (docs/LEGAL.md).

export interface Place {
  uk: boolean;
  /** Who runs the site, and how the pages describe them. */
  seller: string;
  about: string;
  address: string;
  /** Where people write about the service, or their data. */
  email: string;
  /** The law that governs the terms, and its courts. */
  law: string;
  /** The country the server and the school account service are in. */
  country: string;
  /** The school account service there. */
  ums: string;
  /** What the server keeps of a guest's visit, said wherever the site says that nothing about guests is kept. */
  visitLog: string;
  /** Whether guests can create quick class games (the server decides the same way: quickGamesAt in server/leaderboard.mjs). */
  quickGames: boolean;
  /** How long the servers' own error messages are kept. */
  logDays: string;
  /** When these versions take effect (DD-MM-YYYY). */
  updated: string;
}

const UK: Place = {
  uk: true,
  seller: "MR-SALIH LTD",
  about: "a company registered in England and Wales (company number 17645595), and with the Information Commissioner's Office (number ZC334682)",
  address: "43 Mount Pleasant, Swansea, SA1 6EQ, United Kingdom",
  email: "privacy@mr-salih.org",
  law: "the law of England and Wales, and its courts hear any dispute",
  country: "the United Kingdom",
  ums: "https://ums.mr-salih.uk",
  visitLog: "The server's log can note a visitor's IP address, to keep the site secure and working, and is deleted within 30 days.",
  quickGames: false,
  logDays: "30 days",
  updated: "30-12-2026",
};

const SAUDI: Place = {
  uk: false,
  seller: "mr-salih.org",
  about: "a sole trader in Saudi Arabia",
  address: "Saudi Arabia",
  email: "leroy@mr-salih.org",
  law: "the laws of the Kingdom of Saudi Arabia, and its courts",
  country: "Saudi Arabia",
  ums: "https://ums.mr-salih.org",
  visitLog: "",
  quickGames: true,
  logDays: "14 days",
  updated: "30-12-2026",
};

/** By the site's address: *.mr-salih.uk is the UK, all else Saudi Arabia. */
export const placeFor = (hostname: string): Place => (hostname.endsWith(".mr-salih.uk") ? UK : SAUDI);

/** This page's country. While the public pages are built (scripts/prerender.mjs), SITE_ORIGIN's. */
export function place(): Place {
  if (typeof window !== "undefined") return placeFor(window.location.hostname);
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  return placeFor(env.SITE_ORIGIN ? new URL(env.SITE_ORIGIN).hostname : "");
}

/** UMS's own pages, open to anyone. */
export const umsPages = () => {
  const { ums } = place();
  return { terms: `${ums}/legal/terms`, privacy: `${ums}/legal/privacy`, pupils: `${ums}/legal/pupils`, concern: `${ums}/concern` };
};
