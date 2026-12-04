// Teacher accounts, licences, classes and paying, against this site's own API (server/accounts.mjs,
// server/classes.mjs, server/billing.mjs; docs/SUBSCRIPTIONS.md and docs/CLASSES.md).
// A teacher with an email account keeps their sign-in in localStorage (their own device); a DINO
// teacher uses their DINO token instead, and under UMS every teacher uses their UMS context token.
import type { Settings } from "../engine/game";

export type Plan = "free" | "teacher" | "school";

export interface Licence {
  /** A licence (code, subscription or school) is live; false on the free plan. */
  active: boolean;
  plan: Plan;
  source: "free" | "code" | "teacher" | "school";
  /** When the licence ends; null on the free plan. */
  until: string | null;
  renews: boolean;
  /** What the plan allows. `classes: null` is no limit. */
  limits: { classes: number | null; pupilsPerClass: number };
  /** On the free plan after a licence: when it ended. */
  endedAt: string | null;
  school: { name: string } | null;
}

export interface AdminSchool {
  id: string;
  name: string;
  code: string;
  until: string;
  teachers: number;
  createdAt: string;
}

export interface Me {
  id: string;
  name: string;
  email: string | null;
  via: "email" | "dino" | "ums";
  admin: boolean;
  createdAt: string;
  licence: Licence;
  school: { name: string; owner: boolean; code: string | null; members?: { id: string; name: string; email: string | null }[] } | null;
}

export interface ClassInfo {
  id: string;
  name: string;
  code: string;
  settings: Settings | null;
  joining: boolean;
  tracking: boolean;
  createdAt: string;
  pupils: number;
  lastPlayed?: string | null;
}

export interface PupilRow {
  id: string;
  name: string;
  joinedAt: string;
  dino: boolean;
  games: number;
  served: number;
  full: number;
  /** Takings from all their games. */
  money: number;
  bestDay: number | null;
  lastPlayed: string | null;
}

export interface PupilGame {
  gameId: string;
  settings: Settings;
  startedAt: string;
  updatedAt: string;
  money: number;
  served: number;
  full: number;
  finished: boolean;
  /** Takings as a share of the money on offer (percentOf). */
  percent: number | null;
  /** The class game it was played in, if any. */
  sessionCode: string | null;
  sessionTitle: string | null;
  sessionLive: boolean | null;
}

/** A game in the list of every game a class has played. */
export interface ClassGame extends PupilGame {
  pupilId: string;
  pupil: string;
}

export interface BillingConfig {
  enabled: boolean;
  environment: "sandbox" | "production";
  clientToken: string;
  plans: { teacher: { label: string } | null; school: { label: string } | null };
}

export interface AdminCode {
  id: string;
  code: string;
  /** Chosen by the admin and shared, e.g. "WELCOME10", rather than random. */
  campaign: boolean;
  /** What each redemption gives: `months` calendar months, or `days`. */
  days: number | null;
  months: number | null;
  maxUses: number;
  uses: number;
  left: number;
  redemptions: { who: string; at: string; endsAt: string }[];
  usedBy: string;
  note: string;
  redeemBy: string | null;
  createdAt: string;
  revoked: boolean;
}

export interface AdminTeacher {
  id: string;
  name: string;
  email: string | null;
  dino: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  school: string | null;
  licence: Licence;
}

const TOKEN = "materials-shop.teacher";

export function loadTeacherToken(): string | null {
  try {
    const t = localStorage.getItem(TOKEN);
    return t && t.startsWith("ms_") ? t : null;
  } catch {
    return null;
  }
}

export function saveTeacherToken(t: string | null): void {
  try {
    if (t) localStorage.setItem(TOKEN, t);
    else localStorage.removeItem(TOKEN);
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, opts: { method?: string; token?: string | null; body?: unknown } = {}, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(path, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      cache: "no-store",
      headers: { ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError("Couldn't reach the game's server. Check you're online.");
  }
  const text = await res.text();
  let body: { error?: string } = {};
  try {
    body = text ? (JSON.parse(text) as { error?: string }) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError(body.error ?? `Something went wrong (${res.status}).`, res.status);
  return body as T;
}

export const signUp = (email: string, password: string, name: string) => api<{ token: string; me: Me }>("/api/teacher/signup", { body: { email, password, name } });
export const signIn = (email: string, password: string) => api<{ token: string; me: Me }>("/api/teacher/signin", { body: { email, password } });
export const signOutTeacher = (token: string) => api<unknown>("/api/teacher/signout", { method: "POST", token });
export const forgotPassword = (email: string) => api<{ message: string }>("/api/teacher/forgot", { body: { email } });
export const resetPassword = (token: string, password: string) => api<unknown>("/api/teacher/reset", { body: { token, password } });
export const getMe = (token: string) => api<Me>("/api/teacher/me", { token });
export const redeemCode = (token: string, code: string) => api<Me>("/api/teacher/redeem", { token, body: { code } });
export const joinSchool = (token: string, code: string) => api<Me>("/api/teacher/school", { token, body: { code } });
export const leaveSchool = (token: string) => api<Me>("/api/teacher/school", { token, body: { leave: true } });
export const removeSchoolMember = (token: string, id: string) => api<Me>(`/api/teacher/school/members/${id}/remove`, { token, method: "POST" });

export const listClasses = (token: string) => api<{ classes: ClassInfo[]; licence: Licence }>("/api/classes", { token });
export const createClass = (token: string, name: string, settings: Settings | null) => api<ClassInfo>("/api/classes", { token, body: { name, settings } });
export const getClass = (token: string, id: string) => api<{ class: ClassInfo; pupils: PupilRow[]; licence: Licence }>(`/api/classes/${id}`, { token });
export const updateClass = (token: string, id: string, change: { name?: string; settings?: Settings | null; joining?: boolean }) =>
  api<ClassInfo>(`/api/classes/${id}`, { token, body: change });
export const newClassCode = (token: string, id: string) => api<ClassInfo>(`/api/classes/${id}/code`, { token, method: "POST" });
export const deleteClass = (token: string, id: string) => api<unknown>(`/api/classes/${id}`, { token, method: "DELETE" });
export const getPupil = (token: string, classId: string, pupilId: string) =>
  api<{ pupil: { id: string; name: string; joinedAt: string; dino: boolean }; games: PupilGame[] }>(`/api/classes/${classId}/pupils/${pupilId}`, { token });
export const getClassGames = (token: string, classId: string) => api<{ games: ClassGame[] }>(`/api/classes/${classId}/games`, { token });
export const renamePupil = (token: string, classId: string, pupilId: string, name: string) => api<{ name: string }>(`/api/classes/${classId}/pupils/${pupilId}`, { token, body: { name } });
export const removePupil = (token: string, classId: string, pupilId: string) => api<unknown>(`/api/classes/${classId}/pupils/${pupilId}`, { token, method: "DELETE" });

export const billingConfig = () => api<BillingConfig>("/api/billing/config");
export const startCheckout = (token: string, plan: "teacher") =>
  api<{ priceId: string; email: string | null; customData: Record<string, string> }>("/api/billing/checkout", { token, body: { plan } });
export const portalLink = (token: string) => api<{ url: string }>("/api/billing/portal", { token, method: "POST" });

export const adminCodes = (token: string) => api<{ codes: AdminCode[] }>("/api/admin/codes", { token });
export const makeCodes = (
  token: string,
  opts: { count: number; days?: number; months?: number; uses: number; note: string; redeemBy: string | null; code?: string },
) =>
  api<{ codes: string[] }>("/api/admin/codes", { token, body: opts });
export const revokeCode = (token: string, id: string) => api<unknown>(`/api/admin/codes/${id}/revoke`, { token, method: "POST" });
export const adminSchools = (token: string) => api<{ schools: AdminSchool[] }>("/api/admin/schools", { token });
export const makeSchool = (token: string, name: string, until: string) => api<{ code: string }>("/api/admin/schools", { token, body: { name, until } });
export const renewSchool = (token: string, id: string, until: string) => api<unknown>("/api/admin/schools", { token, body: { id, until } });
export const adminTeachers = (token: string) => api<{ teachers: AdminTeacher[] }>("/api/admin/teachers", { token });

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
};
export { fmtDate };

/** "1 class of up to 30 pupils", "up to 5 classes of up to 30 pupils", … */
export function describeLimits(l: Licence["limits"]): string {
  const classes = l.classes === null ? "as many classes as you need" : l.classes === 1 ? "1 class" : `up to ${l.classes} classes`;
  return `${classes}, up to ${l.pupilsPerClass} pupils in each`;
}

/** "Free plan: 1 class, …", "Licensed by your school until 03-12-2027", … */
export function describeLicence(l: Licence): string {
  const limits = describeLimits(l.limits);
  if (l.plan === "free") {
    return `Free plan: ${limits}.${l.endedAt ? ` Your licence ended on ${fmtDate(l.endedAt)}; your other classes and results are still here to see.` : ""}`;
  }
  const until = l.until ? fmtDate(l.until) : "";
  if (l.source === "code") return `Teacher plan with a code until ${until}: ${limits}.`;
  if (l.source === "school") return `Licensed by ${l.school?.name ?? "your school"} until ${until}${l.renews ? ", renewing each year" : ""}: ${limits}.`;
  return `Teacher plan until ${until}${l.renews ? ", renewing each year" : ", not renewing"}: ${limits}.`;
}
