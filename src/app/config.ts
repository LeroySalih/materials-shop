// Runtime settings for a deployment, read from /config.json (written by deploy/40-config.sh from
// the container's environment), so one build runs anywhere.

export interface AppConfig {
  /** Where a school that pays by invoice writes (the pricing page). Empty: not shown. */
  quoteEmail: string;
  /** Whether this deployment runs the flags service at /api/flags (pupils can flag answers). */
  flags: boolean;
  /** Whether this deployment runs class games at /api/sessions (join codes, the host's board). */
  leaderboard: boolean;
}

export const DEFAULT_CONFIG: AppConfig = { quoteEmail: "", flags: false, leaderboard: false };

export function parseConfig(raw: unknown): AppConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const quote = typeof r.quoteEmail === "string" ? r.quoteEmail.trim() : "";
  return { quoteEmail: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(quote) ? quote : "", flags: r.flags === true, leaderboard: r.leaderboard === true };
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    return res.ok ? parseConfig(await res.json()) : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG; // offline: play as guest
  }
}
