// Runtime settings for a deployment, read from /config.json so one build runs anywhere.
// On the VPS, mount your own config.json over the default (see compose.yml).

export interface AppConfig {
  /** Who signs people in: "legacy" (DINO, and teachers' own email accounts) or "ums" (the school account). */
  authProvider: "legacy" | "ums";
  /** DINO's origin, e.g. "https://dino.example.org". Empty turns DINO sign-in off. */
  dinoOrigin: string;
  /** The OAuth client registered in DINO at /admin/oauth. */
  dinoClientId: string;
  /** Where finished games are sent. Empty turns the callback off. A teacher can override it per device. */
  callbackUrl: string;
  /** Where schools ask for a licence quote (the pricing page). Empty: the page just says to ask. */
  quoteEmail: string;
  /** Whether this deployment runs the flags service at /api/flags (pupils can flag answers). */
  flags: boolean;
  /** Whether this deployment runs the class leaderboard at /api/sessions (join codes, the teacher's board). */
  leaderboard: boolean;
}

export const DEFAULT_CONFIG: AppConfig = { authProvider: "legacy", dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: "", quoteEmail: "", flags: false, leaderboard: false };

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function parseConfig(raw: unknown): AppConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: "dinoOrigin" | "dinoClientId" | "callbackUrl" | "quoteEmail") => (typeof r[k] === "string" ? (r[k] as string).trim() : DEFAULT_CONFIG[k]);
  return { authProvider: r.authProvider === "ums" ? "ums" : "legacy", dinoOrigin: trimSlash(str("dinoOrigin")), dinoClientId: str("dinoClientId") || DEFAULT_CONFIG.dinoClientId, callbackUrl: str("callbackUrl"), quoteEmail: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(str("quoteEmail")) ? str("quoteEmail") : "", flags: r.flags === true, leaderboard: r.leaderboard === true };
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    return res.ok ? parseConfig(await res.json()) : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG; // offline: play as guest
  }
}

/** Callback URLs must be https, or http on this computer for testing. */
export function isAllowedCallbackUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.username || u.password || u.hash) return false;
    return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
  } catch {
    return false;
  }
}
