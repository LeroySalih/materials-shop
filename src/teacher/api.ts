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
  /** A free trial. */
  trial: boolean;
  /** Under UMS: the plan UMS gave, and where it comes from (the group's plan, the teacher's own, or their school's licence). */
  ums: { planCode: string | null; planName: string | null; source: "group" | "personal" | "school_licence" | null } | null;
  /** What the plan allows. `classes: null` is no limit. */
  limits: {
    /** Per teacher, or across the school when `perSchool`; null is no limit. */
    classes: number | null;
    perSchool: boolean;
    pupilsPerClass: number;
    /** Live games in lessons. */
    liveGames: boolean;
    /** Each pupil's games and totals. */
    history: boolean;
    /** Every class in the school, read-only. */
    schoolResults: boolean;
    /** Results by material type. */
    analysis: boolean;
    /** Homework with due dates and completion lists. */
    homework: boolean;
    schoolCode: boolean;
  };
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
  /** The teacher's own class; false for another class in their school (read-only). */
  mine?: boolean;
  /** Whose class it is, when it isn't the teacher's own. */
  teacher?: string | null;
  /** Under UMS: the class is also a class in UMS, which pupils join with their school account. */
  ums?: boolean;
  /** Just made (or tied) in UMS: renew the sign-in so it is in the token. */
  renew?: boolean;
}

/** A class the teacher has in UMS (made in DINO or by the school) that isn't in Materials Shop yet. */
export interface UmsClass {
  id: string;
  name: string;
  code: string | null;
  school: string | null;
}

/** UMS's side of a class page: its join code and link, and pupils waiting to be let in. */
export interface UmsClassSide {
  joinCode?: string | null;
  joinUrl?: string | null;
  waiting?: { personId: string; name: string; askedAt: string | null }[];
  /** UMS couldn't be asked just now. */
  error?: string;
}

/** A pupil's sign-in for a PIN card, shown once. */
export interface PinCard {
  name: string;
  schoolCode: string;
  pupilId: string;
  username: string;
  pin: string;
}

/** A pupil in a class; the totals come with pupil history (the teacher plan and up). */
export interface PupilRow {
  id: string;
  name: string;
  joinedAt: string;
  dino: boolean;
  games?: number;
  served?: number;
  full?: number;
  /** Takings from all their games. */
  money?: number;
  bestDay?: number | null;
  lastPlayed?: string | null;
  /** Under UMS: on the class's roster in UMS, and whether they sign in with a PIN card. */
  inUms?: boolean;
  pinCard?: boolean;
}

/** Answers counted by outcome. */
export interface Tally {
  answers: number;
  full: number;
  partial: number;
  lost: number;
  fullPercent: number | null;
  lostPercent: number | null;
}

/** Results by material type (the job's material category): the school licence. */
export interface Analysis extends Tally {
  categories: (Tally & { id: string; hardestJobs: (Tally & { id: string })[]; wrongChoices: { id: string; times: number }[] })[];
  /** A class's analysis: each pupil's results per material type. */
  pupils?: { id: string; name: string; categories: Record<string, Tally> }[];
}

/** A class in the teacher's school (school licence). */
export interface SchoolClass {
  id: string;
  name: string;
  teacher: string;
  mine: boolean;
  pupils: number;
  games: number;
  fullPercent: number | null;
  lastPlayed: string | null;
  tracking: boolean;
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

/** Homework set for a class (server/homework.mjs). */
export interface Homework {
  id: string;
  title: string;
  settings: Settings;
  /** How many games to play to the end. */
  games: number;
  setAt: string;
  dueAt: string;
}

/**
 * A pupil's standing on a homework: done by the due date, done after it, started (not done, not yet
 * due), not started (not yet due), or late (due date passed and not done).
 */
export type HomeworkStatus = "done" | "done-late" | "started" | "not-started" | "late";

export interface HomeworkCounts {
  done: number;
  doneLate: number;
  started: number;
  notStarted: number;
  late: number;
}

export interface HomeworkPupil {
  id: string;
  name: string;
  status: HomeworkStatus;
  started: boolean;
  /** Games played for it, and how many of those were played to the end. */
  games: number;
  completed: number;
  /** When the last game it needed ended. */
  doneAt: string | null;
  best: { money: number; served: number; full: number; percent: number | null; completed: boolean; at: string } | null;
}

/** A game in the list of every game a class has played. */
export interface ClassGame extends PupilGame {
  pupilId: string;
  pupil: string;
}

export type BillingStatus =
  | { enabled: false }
  | {
      enabled: true;
      licence: Licence;
      /** The teacher's own plan (Teacher). */
      teacher: { coveredBySchool: boolean; trialUsed: boolean; planCode: string | null; trial: boolean };
      /** Their school's (UMS group's) plan; null when UMS couldn't say. */
      school: { canManage: boolean; trialUsed: boolean; planCode: string | null; trial: boolean; trialDaysLeft: number | null; endsAt: string | null } | null;
    };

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
    /** A machine-readable reason, when the server gives one (e.g. "trial_used"). */
    readonly code?: string,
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
  let body: { error?: string; code?: string } = {};
  try {
    body = text ? (JSON.parse(text) as { error?: string; code?: string }) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError(body.error ?? `Something went wrong (${res.status}).`, res.status, body.code);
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

export const listClasses = (token: string) =>
  api<{ classes: ClassInfo[]; licence: Licence; counted?: number; umsClasses?: UmsClass[] | null }>("/api/classes", { token });
export const createClass = (token: string, name: string, settings: Settings | null) => api<ClassInfo>("/api/classes", { token, body: { name, settings } });
/** Uses one of the teacher's UMS classes in Materials Shop too. */
export const addUmsClass = (token: string, umsClassId: string, settings: Settings | null) => api<ClassInfo>("/api/classes", { token, body: { umsClassId, settings } });
export const getClass = (token: string, id: string) => api<{ class: ClassInfo; pupils: PupilRow[]; licence: Licence; ums?: UmsClassSide }>(`/api/classes/${id}`, { token });
/** An older class: made in UMS too, so pupils join it with their school account. */
export const moveClassToUms = (token: string, id: string) => api<ClassInfo>(`/api/classes/${id}/ums`, { token, method: "POST" });
export const letPupilIn = (token: string, id: string, personId: string, yes: boolean) =>
  api<unknown>(`/api/classes/${id}/waiting/${encodeURIComponent(personId)}/${yes ? "let-in" : "turn-away"}`, { token, method: "POST" });
export const makePinCards = (token: string, id: string, pupils: { givenName: string; familyName: string }[]) =>
  api<{ cards: PinCard[] }>(`/api/classes/${id}/pin-cards`, { token, body: { pupils } });
export const resetPupilPin = (token: string, id: string, pupilId: string) => api<{ name: string; username: string; pin: string }>(`/api/classes/${id}/pupils/${pupilId}/pin`, { token, method: "POST" });
export const updateClass = (token: string, id: string, change: { name?: string; settings?: Settings | null; joining?: boolean }) =>
  api<ClassInfo>(`/api/classes/${id}`, { token, body: change });
export const newClassCode = (token: string, id: string) => api<ClassInfo>(`/api/classes/${id}/code`, { token, method: "POST" });
export const deleteClass = (token: string, id: string) => api<unknown>(`/api/classes/${id}`, { token, method: "DELETE" });
export const getPupil = (token: string, classId: string, pupilId: string) =>
  api<{ pupil: { id: string; name: string; joinedAt: string; dino: boolean }; games: PupilGame[] }>(`/api/classes/${classId}/pupils/${pupilId}`, { token });
export const getClassGames = (token: string, classId: string) => api<{ games: ClassGame[] }>(`/api/classes/${classId}/games`, { token });
export const getClassAnalysis = (token: string, classId: string) => api<Analysis>(`/api/classes/${classId}/analysis`, { token });
export const getSchool = (token: string) => api<{ school: { name: string } | null; limit: number | null; classes: SchoolClass[] }>("/api/school", { token });
export const getSchoolAnalysis = (token: string) => api<Analysis>("/api/school/analysis", { token });
export const listHomework = (token: string, classId: string) =>
  api<{ pupils: number; homework: (Homework & { counts: HomeworkCounts })[] }>(`/api/classes/${classId}/homework`, { token });
export const setHomework = (token: string, classId: string, hw: { title: string; settings: Settings; games: number; dueAt: string }) =>
  api<Homework>(`/api/classes/${classId}/homework`, { token, body: hw });
export const getHomework = (token: string, classId: string, id: string) =>
  api<{ homework: Homework; pupils: HomeworkPupil[] }>(`/api/classes/${classId}/homework/${id}`, { token });
export const changeHomework = (token: string, classId: string, id: string, change: { title?: string; dueAt?: string }) =>
  api<Homework>(`/api/classes/${classId}/homework/${id}`, { token, body: change });
export const deleteHomework = (token: string, classId: string, id: string) => api<unknown>(`/api/classes/${classId}/homework/${id}`, { token, method: "DELETE" });
export const renamePupil = (token: string, classId: string, pupilId: string, name: string) => api<{ name: string }>(`/api/classes/${classId}/pupils/${pupilId}`, { token, body: { name } });
export const removePupil = (token: string, classId: string, pupilId: string) => api<unknown>(`/api/classes/${classId}/pupils/${pupilId}`, { token, method: "DELETE" });

/** Plans, trials and paying come from UMS (server/billing.mjs); `enabled` is false without UMS sign-in. */
export const billingStatus = (token: string) => api<BillingStatus>("/api/billing/status", { token });
export const startTrial = (token: string, plan: "teacher" | "school") => api<BillingStatus>("/api/billing/trial", { token, body: { plan } });
export const startCheckout = (token: string, plan: "teacher" | "school") => api<{ url: string }>("/api/billing/checkout", { token, body: { plan } });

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

/** "1 class, up to 30 pupils in each, no pupil history", "up to 20 classes across the school, …" */
export function describeLimits(l: Licence["limits"]): string {
  const classes = l.classes === null ? "as many classes as you need" : l.classes === 1 ? "1 class" : `up to ${l.classes} classes${l.perSchool ? " across the school" : ""}`;
  const extras = l.analysis
    ? ", homework, every class's results and results by material type"
    : l.history
      ? `, with each pupil's history${l.homework ? " and homework" : ""}`
      : "";
  return `${classes}, up to ${l.pupilsPerClass} pupils in each${extras}`;
}

/** "Free plan: 1 class, …", "Licensed by your school until 03-12-2027", … */
export function describeLicence(l: Licence): string {
  const limits = describeLimits(l.limits);
  if (l.plan === "free") {
    return `Free plan: ${limits}.${l.endedAt ? ` Your licence ended on ${fmtDate(l.endedAt)}; your other classes and results are still here to see.` : ""}`;
  }
  const until = l.until ? fmtDate(l.until) : "";
  if (l.ums) {
    const name = l.plan === "school" ? `the School Licence${l.school ? ` for ${l.school.name}` : ""}` : "the Teacher plan";
    return `${l.trial ? `Free trial of ${name}` : l.ums.source === "school_licence" ? "Covered by your school's licence" : `On ${name}`}: ${limits}.`;
  }
  if (l.source === "code") return `Teacher plan with a code until ${until}: ${limits}.`;
  if (l.source === "school") return `Licensed by ${l.school?.name ?? "your school"} until ${until}${l.renews ? ", renewing each year" : ""}: ${limits}.`;
  return `Teacher plan until ${until}${l.renews ? ", renewing each year" : ", not renewing"}: ${limits}.`;
}
