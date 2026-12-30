// Runtime settings for a deployment, read from /config.json (written by deploy/40-config.sh from
// the container's environment), so one build runs anywhere.

export interface AppConfig {
  /** Whether this deployment runs the flags service at /api/flags (pupils can flag answers). */
  flags: boolean;
  /** Whether this deployment runs class games at /api/sessions (join codes, the host's board). */
  leaderboard: boolean;
}

export const DEFAULT_CONFIG: AppConfig = { flags: false, leaderboard: false };

export function parseConfig(raw: unknown): AppConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { flags: r.flags === true, leaderboard: r.leaderboard === true };
}

/** Which ways in UMS has open (server/flows.mjs), and whether to show the notice before playing. */
export interface Modes {
  guest: boolean;
  school: boolean;
  /** UMS answered. When it doesn't, nobody new gets in, but a game already open may be finished. */
  answering: boolean;
  notice: boolean;
  /** Guests may create and join quick class games here (server/leaderboard.mjs: not on the UK site yet). */
  quick: boolean;
}
export const CLOSED: Modes = { guest: false, school: false, answering: false, notice: true, quick: false };

export async function loadModes(): Promise<Modes> {
  let res: Response;
  try {
    res = await fetch("/api/modes", { cache: "no-store" });
  } catch {
    // Offline, with the game installed: it still plays, and keeps nothing. Online with no answer, nobody new gets in.
    return navigator.onLine === false ? { ...CLOSED, guest: true } : CLOSED;
  }
  const m = (res.ok ? await res.json().catch(() => null) : null) as Partial<Modes> | null;
  return m ? { guest: m.guest === true, school: m.school === true, answering: m.answering === true, notice: m.notice !== false, quick: m.quick === true } : CLOSED;
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    const res = await fetch("/config.json", { cache: "no-store" });
    return res.ok ? parseConfig(await res.json()) : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG; // offline: play as guest
  }
}
