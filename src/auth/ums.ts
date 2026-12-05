// Sign-in with the school account (UMS), when config.json says authProvider "ums" (docs/UMS-LOGIN.md).
// The server does the Keycloak sign-in and keeps Keycloak's tokens; the browser has an HttpOnly
// cookie and asks /api/auth/session for the current UMS context token, which it keeps in memory only
// and sends as a Bearer token to the game's API. The token has no names or emails.

export interface UmsCap {
  r: string;
  school?: string;
  classes?: string[] | "*";
  pupils?: string[];
}

export interface UmsGroup {
  group_id: string;
  name: string;
  schools: string[];
}

export interface UmsUser {
  sub: string;
  grp: string;
  caps: UmsCap[];
  name: string;
  group: string;
}

export type UmsSession =
  | { state: "signed_out"; ended?: boolean }
  | { state: "no_group" }
  | { state: "pick_group"; groups: UmsGroup[] }
  | { state: "signed_in"; token: string; expiresAt: string; user: UmsUser; groups: UmsGroup[] };

/** Ask for a new token this long before the current one ends (the server renews 2 minutes early). */
const RENEW_EARLY_MS = 90_000;

/** The roles a user holds, one per capacity, for showing the right screens. Checks still go one capacity at a time. */
export const rolesOf = (caps: UmsCap[]) => [...new Set(caps.map((c) => c.r))];

/** Why a sign-in came back to the game, from `?signin_error=`, as a sentence. */
export function signInErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return (
    {
      cancelled: "Sign-in was cancelled.",
      expired: "That sign-in took too long. Please try again.",
      no_account: "Your sign-in worked, but the school sign-in service has no account for you. Ask your teacher.",
      account_not_active: "Your school account is suspended. Ask your teacher.",
      app_not_registered: "Materials Shop isn't switched on in the school sign-in service yet. Ask the site's admin.",
      refused: "The school sign-in service didn't accept this sign-in. Ask the site's admin.",
      context: "Your school account can't use Materials Shop at the moment. Ask your teacher.",
      app_access_pending: "Your account is waiting to be allowed into Materials Shop. Ask your teacher.",
      app_access_revoked: "Your account can no longer use Materials Shop. Ask your teacher.",
      no_school: "Your account isn't in a school that uses Materials Shop. Teachers get an account when their school invites them; you can still host a quick class game without one.",
      app_holds_no_personal_data: "Materials Shop can't use school accounts in this group. Ask your school.",
      invitation_required: "Teacher accounts come from your school's invitation. Ask the person who runs your school's account; you can still host a quick class game without one.",
      unreachable: "Couldn't reach the school sign-in service. Try again when you're online.",
    }[code] ?? "Sign-in didn't work. Please try again."
  );
}

/** Reads `?signin_error=` once and takes it out of the address bar. */
export function takeSignInError(): string | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("signin_error");
  if (code === null) return null;
  url.searchParams.delete("signin_error");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  return signInErrorMessage(code);
}

async function call<T>(path: string, init: RequestInit = {}, f: typeof fetch = fetch): Promise<T> {
  const res = await f(path, { credentials: "same-origin", cache: "no-store", ...init, headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers } });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(json.error ?? `Sign-in service error (${res.status})`), { status: res.status });
  return json;
}

export const fetchSession = (f?: typeof fetch, renew = false) => call<UmsSession>(`/api/auth/session${renew ? "?renew=1" : ""}`, {}, f);
export const chooseGroup = (groupId: string, f?: typeof fetch) => call<UmsSession>("/api/auth/group", { method: "POST", body: JSON.stringify({ group_id: groupId }) }, f);

/** Sends the browser to the school sign-in page (via this site's server). */
export function startUmsSignIn({ pin = false, back }: { pin?: boolean; back?: string } = {}): void {
  const p = new URLSearchParams({ return: back ?? window.location.pathname + window.location.search });
  if (pin) p.set("pin", "1");
  window.location.assign(`/api/auth/login?${p}`);
}

/**
 * UMS's own page, via this site's server: a pupil's "Join your class" (/join, optionally with the
 * teacher's code). UMS sends them back to this site's sign-in, then to `back`. There is no public
 * teacher sign-up: teachers come from their school's invitation.
 */
export function umsPageUrl(page: "join", back: string, code?: string): string {
  const p = new URLSearchParams({ return: back });
  if (code) p.set("code", code);
  return `/api/auth/${page}?${p}`;
}

/** Ends the Keycloak session and this site's, then sends the browser to Keycloak to clear its cookie. */
export async function umsSignOut(f?: typeof fetch): Promise<void> {
  let redirect = "/";
  try {
    redirect = (await call<{ redirect: string }>("/api/auth/logout", { method: "POST", body: "{}" }, f)).redirect || "/";
  } catch {
    /* the session has gone anyway */
  }
  window.location.assign(redirect);
}

/**
 * Keeps the current context token, in memory only, and asks the server for a fresh one shortly
 * before it ends. `onSession` hears about every session the server reports (e.g. it ended).
 */
export function createTokenKeeper(onSession: (s: UmsSession) => void, f?: typeof fetch, now: () => number = Date.now) {
  let current: { token: string; expiresAt: number } | null = null;
  let inflight: Promise<string | null> | null = null;

  const take = (s: UmsSession) => {
    current = s.state === "signed_in" ? { token: s.token, expiresAt: Date.parse(s.expiresAt) } : null;
    onSession(s);
  };

  return {
    take,
    async token(): Promise<string | null> {
      if (current && current.expiresAt - now() > RENEW_EARLY_MS) return current.token;
      if (!inflight) {
        inflight = fetchSession(f)
          .then((s) => (take(s), current?.token ?? null))
          .catch(() => (current && current.expiresAt > now() ? current.token : null))
          .finally(() => (inflight = null));
      }
      return inflight;
    },
    clear() {
      current = null;
    },
  };
}
