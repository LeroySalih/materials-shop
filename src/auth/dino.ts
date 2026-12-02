// Sign-in with DINO: OAuth 2 authorization code + PKCE, as a public client (docs/DINO-LOGIN.md).
// Tokens live in sessionStorage, so closing the tab signs the pupil out: right for shared school devices.
// The pupil's name is fetched for display and kept in memory only, never stored.

export interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
}

export interface Claims {
  sub: string;
  roles: string[];
  exp: number;
  aud?: string | string[];
  sid?: string;
}

export interface DinoUser {
  sub: string;
  roles: string[];
  name: string | null;
}

const TOKENS = "materials-shop.dino.tokens";
const PENDING = "materials-shop.dino.pending";
export const CALLBACK_PATH = "/auth/callback";
/** Refresh this long before the access token expires. */
const REFRESH_EARLY_MS = 60_000;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function randomString(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

/** Reads a JWT's claims without checking the signature. Only for display and expiry; servers verify. */
export function decodeClaims(jwt: string): Claims | null {
  try {
    const part = jwt.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    const c = JSON.parse(json) as Partial<Claims>;
    if (typeof c.sub !== "string" || typeof c.exp !== "number") return null;
    return { sub: c.sub, roles: Array.isArray(c.roles) ? c.roles.map(String) : [], exp: c.exp, aud: c.aud, sid: c.sid };
  } catch {
    return null;
  }
}

export const isStaff = (roles: string[]) => roles.includes("teacher") || roles.includes("admin");

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadTokens(): Tokens | null {
  try {
    const t = JSON.parse(store()?.getItem(TOKENS) ?? "null") as Tokens | null;
    return t && typeof t.accessToken === "string" ? t : null;
  } catch {
    return null;
  }
}

function saveTokens(t: Tokens | null) {
  try {
    if (t) store()?.setItem(TOKENS, JSON.stringify(t));
    else store()?.removeItem(TOKENS);
  } catch {
    /* ignore */
  }
}

export function redirectUri(): string {
  return `${window.location.origin}${CALLBACK_PATH}`;
}

/**
 * Why sign-in can't start with this DINO address, or null if it looks right.
 * Catches the usual set-up slips before the pupil is sent anywhere.
 */
export function dinoOriginProblem(origin: string, here: string = window.location.origin): string | null {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return `DINO_ORIGIN "${origin}" is not a web address.`;
  }
  if (u.origin === here) return `DINO_ORIGIN is set to this game's own address (${origin}). Set it to DINO's address.`;
  const local = ["localhost", "127.0.0.1"].includes(u.hostname);
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return `DINO_ORIGIN must start with https:// (it is ${origin}).`;
  return null;
}

/** Checks DINO answers at this address (its public keys need no sign-in and allow any origin). */
async function dinoReachable(origin: string): Promise<boolean> {
  try {
    const res = await fetch(`${origin}/oauth/jwks`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    const body = (await res.json()) as { keys?: unknown };
    return Array.isArray(body.keys);
  } catch {
    return false;
  }
}

/** Sends the browser to DINO to sign in. Throws, with a message to show, when it can't. */
export async function startSignIn(origin: string, clientId: string): Promise<void> {
  const problem = dinoOriginProblem(origin);
  if (problem) throw new Error(problem);
  if (!crypto.subtle) throw new Error("Sign-in needs the game to be opened over https://.");
  if (!(await dinoReachable(origin))) throw new Error(`Couldn't reach DINO at ${origin}. Check the address, or try again when you're online.`);
  const verifier = randomString(48);
  const state = randomString(16);
  store()?.setItem(PENDING, JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri(),
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
    state,
    scope: "profile",
  });
  window.location.assign(`${origin}/oauth/authorize?${q}`);
}

async function tokenRequest(origin: string, body: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${origin}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof json.access_token !== "string") {
    throw new Error(String(json.error_description ?? json.error ?? `Sign-in failed (${res.status})`));
  }
  const t: Tokens = {
    accessToken: json.access_token,
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : null,
    expiresAt: Date.now() + (typeof json.expires_in === "number" ? json.expires_in : 900) * 1000,
  };
  saveTokens(t);
  return t;
}

/**
 * Finishes sign-in on the callback page: checks state, swaps the code for tokens.
 * Returns null when this page load is not a sign-in callback.
 */
export async function finishSignIn(origin: string, clientId: string, url: URL): Promise<Tokens | null> {
  if (url.pathname !== CALLBACK_PATH) return null;
  const pending = JSON.parse(store()?.getItem(PENDING) ?? "null") as { verifier: string; state: string } | null;
  store()?.removeItem(PENDING);
  const error = url.searchParams.get("error");
  if (error) throw new Error(url.searchParams.get("error_description") ?? error);
  const code = url.searchParams.get("code");
  if (!code || !pending || url.searchParams.get("state") !== pending.state) {
    throw new Error("The sign-in could not be completed. Please try again.");
  }
  return tokenRequest(origin, {
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
}

/** A current access token, refreshed if it is about to expire. Null when signed out or the refresh fails. */
export async function currentAccessToken(origin: string, clientId: string): Promise<string | null> {
  const t = loadTokens();
  if (!t) return null;
  if (t.expiresAt - Date.now() > REFRESH_EARLY_MS) return t.accessToken;
  if (!t.refreshToken) return null;
  try {
    return (await tokenRequest(origin, { grant_type: "refresh_token", refresh_token: t.refreshToken, client_id: clientId })).accessToken;
  } catch {
    saveTokens(null);
    return null;
  }
}

export async function fetchUser(origin: string, accessToken: string): Promise<DinoUser | null> {
  const claims = decodeClaims(accessToken);
  try {
    const res = await fetch(`${origin}/oauth/userinfo`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return null;
    const u = (await res.json()) as { sub?: string; roles?: string[]; name?: string };
    return { sub: u.sub ?? claims?.sub ?? "", roles: u.roles ?? claims?.roles ?? [], name: u.name ?? null };
  } catch {
    // Offline: keep going with what the token says.
    return claims ? { sub: claims.sub, roles: claims.roles, name: null } : null;
  }
}

export async function signOut(origin: string, clientId: string): Promise<void> {
  const t = loadTokens();
  saveTokens(null);
  if (!t) return;
  try {
    await fetch(`${origin}/oauth/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: t.refreshToken ?? t.accessToken, client_id: clientId }),
    });
  } catch {
    /* revocation is best effort; the access token expires within 15 minutes anyway */
  }
}
