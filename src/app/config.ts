// Runtime settings for a deployment, read from /config.json so one build runs anywhere.
// On the VPS, mount your own config.json over the default (see compose.yml).

export interface AppConfig {
  /** DINO's origin, e.g. "https://dino.example.org". Empty turns DINO sign-in off. */
  dinoOrigin: string;
  /** The OAuth client registered in DINO at /admin/oauth. */
  dinoClientId: string;
  /** Where finished games are sent. Empty turns the callback off. A teacher can override it per device. */
  callbackUrl: string;
}

export const DEFAULT_CONFIG: AppConfig = { dinoOrigin: "", dinoClientId: "material-shop", callbackUrl: "" };

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export function parseConfig(raw: unknown): AppConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (k: keyof AppConfig) => (typeof r[k] === "string" ? (r[k] as string).trim() : DEFAULT_CONFIG[k]);
  return { dinoOrigin: trimSlash(str("dinoOrigin")), dinoClientId: str("dinoClientId") || DEFAULT_CONFIG.dinoClientId, callbackUrl: str("callbackUrl") };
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
