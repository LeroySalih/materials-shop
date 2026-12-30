// UMS, read live (docs/DATA-RULES.md, "UMS is the source of truth"). Every school, class, pupil,
// name, plan and covered class this app shows comes from here, asked with the caller's own context
// token, so UMS decides who may see what. Nothing it returns is written to the database: the app
// stores only game data keyed on UMS ids. When UMS can't be reached, the request fails (Leroy,
// 5 Dec 2026: the site needs UMS).
//
// A GET's answer is remembered in memory for a few seconds (UMS_READ_MEMO_SECONDS, default 20; 0
// turns it off), per context token, so a class of pupils each reporting a game every few seconds
// doesn't ask UMS the same question each time. It is never stored, and a write through this module
// forgets that token's answers at once. Names, usernames, emails and PINs are never logged.

import { createHash } from "node:crypto";

/** What a class made from Materials Shop is filed under in UMS. */
export const UMS_CLASS_SUBJECT = "Design & Technology";
export const UMS_APP = "material-shop";

/** UMS's error codes, in words. */
const MESSAGES = {
  forbidden: "Your school account can't do that for this class.",
  not_found: "UMS doesn't know that class any more.",
  class_code_taken: "Your school already has a class with that code.",
  bad_request: "UMS didn't accept that. Check what you typed.",
  school_not_verified: "Your school isn't verified yet, so it can't have classes. Ask the person who runs your school's account to finish verifying it with us.",
};

const str = (x) => (typeof x === "string" ? x.trim() : "");
const person = (p) => ({ personId: str(p.person_id), givenName: str(p.given_name), familyName: str(p.family_name) });
const hashOf = (s) => createHash("sha256").update(s).digest("hex").slice(0, 32);

/** UMS's /v1/me/licensed-classes answer, cleaned: [{schoolId, limit, chosen, classIds: Set}]. */
export function parseLicensed(r) {
  return (Array.isArray(r?.schools) ? r.schools : [])
    .filter((s) => s && typeof s === "object" && typeof s.school_id === "string")
    .map((s) => ({
      schoolId: s.school_id,
      limit: Number.isFinite(s.limit) ? s.limit : null,
      chosen: s.chosen === true,
      classIds: new Set(Array.isArray(s.class_ids) ? s.class_ids.filter((id) => typeof id === "string") : []),
    }));
}

/**
 * `h`: fetchImpl, now. `cfg`: umsOrigin, appOrigin, audience, memoSeconds.
 */
export function createUmsApi(h, { umsOrigin, appOrigin = "", audience = UMS_APP, memoSeconds = 20 }) {
  const memo = new Map(); // "<token hash>|<path>" -> { until, value: Promise }

  async function call(path, token, init = {}) {
    let r;
    try {
      r = await h.fetchImpl(`${umsOrigin}${path}`, {
        ...init,
        headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw Object.assign(new Error("Couldn't reach the school account service just now. Try again in a minute."), { status: 502, umsError: "unreachable" });
    }
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error(`[ums] ${init.method ?? "GET"} ${path.replace(/[0-9a-f-]{36}/g, ":id").replace(/\?.*$/, "")}: ${r.status} ${json?.error ?? ""}`);
      const status = [400, 401, 403, 404, 409].includes(r.status) ? r.status : 502;
      const said = status === 502 ? "Couldn't reach the school account service just now. Try again in a minute." : (MESSAGES[json?.error] ?? json?.message ?? "The school account service didn't accept that. Try again.");
      throw Object.assign(new Error(said), {
        status,
        umsError: json?.error ?? "error",
      });
    }
    return json;
  }

  /** A GET, remembered for a few seconds per token. A failed answer is not remembered. */
  function get(path, token) {
    const ttl = memoSeconds * 1000;
    if (!ttl) return call(path, token);
    const key = `${hashOf(token)}|${path}`;
    const now = h.now().getTime();
    const hit = memo.get(key);
    if (hit && hit.until > now) return hit.value;
    const value = call(path, token);
    memo.set(key, { until: now + ttl, value });
    value.catch(() => memo.delete(key));
    if (memo.size > 5000) sweep();
    return value;
  }

  /** After a write: this token's remembered answers are out of date. */
  function forget(token) {
    const prefix = `${hashOf(token)}|`;
    for (const k of memo.keys()) if (k.startsWith(prefix)) memo.delete(k);
  }

  /** Answers past their time leave the memory. */
  function sweep() {
    const now = h.now().getTime();
    for (const [k, v] of memo) if (v.until <= now) memo.delete(k);
  }

  async function write(path, token, init) {
    try {
      return await call(path, token, init);
    } finally {
      forget(token);
    }
  }

  /** The class link pupils open: UMS's join page, coming back to this site's sign-in, then the game. */
  const joinUrl = (code) =>
    code ? `${umsOrigin}/join/${encodeURIComponent(code)}?${new URLSearchParams({ app: audience, return_to: `${appOrigin}/api/auth/login?return=%2Fplay` })}` : null;

  /**
   * The caller's classes: [{id, code, name, role, schoolId, schoolName, joinCode, licensed}].
   * `licensed` is whether the school's licence covers the class (null: the school hasn't chosen).
   */
  async function myClasses(token) {
    const r = await get("/v1/me/classes", token);
    return (Array.isArray(r?.classes) ? r.classes : [])
      .filter((c) => typeof c?.id === "string")
      .map((c) => ({
        id: c.id,
        code: str(c.code) || null,
        name: str(c.name) || str(c.code) || "A class",
        role: str(c.role),
        schoolId: str(c.school_id) || null,
        schoolName: str(c.school_name) || null,
        joinCode: str(c.join_code) || null,
        licensed: c.licensed === true ? true : c.licensed === false ? false : null,
      }));
  }

  /** The caller's group's plan for this app: {plan, features}. */
  async function entitlements(token) {
    const e = await get(`/v1/me/entitlements?app=${encodeURIComponent(audience)}`, token);
    return { plan: e?.plan ?? null, features: e?.features && typeof e.features === "object" ? e.features : {} };
  }

  /**
   * What a school lets apps show to pupils: {leaderboards, rankings}, both off unless UMS says the
   * school turned them on (design rules 5 and 8). Off too when UMS can't say.
   */
  async function pupilSettings(token, schoolId) {
    const r = await get("/v1/me/school-settings", token).catch(() => null);
    const s = (Array.isArray(r?.schools) ? r.schools : []).find((x) => (x?.school_id ?? x?.id) === schoolId);
    const leaderboards = s?.pupils?.leaderboards === true;
    return { leaderboards, rankings: leaderboards && s?.pupils?.rankings === true };
  }

  /** Per school of the caller: the licence's limit and the classes the school admin chose. */
  const licensedClasses = async (token) => parseLicensed(await get("/v1/me/licensed-classes", token));

  /** The caller as UMS has them: their name and their group's name. */
  async function me(token) {
    const p = await get("/v1/me/person", token);
    return { givenName: str(p?.given_name), familyName: str(p?.family_name), groupName: str(p?.group_name) || null };
  }

  /** A class's members (the class's teachers and a school admin may ask): its name, and its pupils and teachers. */
  async function members(token, classId) {
    const r = await get(`/v1/classes/${encodeURIComponent(classId)}/members`, token);
    return {
      name: str(r?.class?.name) || str(r?.class?.code) || null,
      code: str(r?.class?.code) || null,
      members: (Array.isArray(r?.members) ? r.members : [])
        .filter((p) => typeof p?.person_id === "string")
        .map((p) => ({ ...person(p), role: str(p.role), pinCard: Boolean(p.pupil_code) })),
    };
  }

  async function joinRequests(token, classId) {
    const r = await get(`/v1/classes/${encodeURIComponent(classId)}/join-requests`, token);
    return (Array.isArray(r?.requests) ? r.requests : []).filter((p) => typeof p?.person_id === "string").map((p) => ({ ...person(p), askedAt: str(p.asked_at) || null }));
  }

  const decide = (token, classId, personId, approve) =>
    write(`/v1/classes/${encodeURIComponent(classId)}/join-requests/${encodeURIComponent(personId)}/${approve ? "approve" : "reject"}`, token, { method: "POST" });

  /** Makes a class in UMS: {id, schoolId, name, code}. */
  async function createClass(token, name) {
    const r = await write("/v1/classes", token, { method: "POST", body: { name, subject: UMS_CLASS_SUBJECT } });
    if (typeof r?.class?.id !== "string") throw Object.assign(new Error("The school account service didn't make the class."), { status: 502 });
    return { id: r.class.id, schoolId: str(r.class.school_id) || null, name: str(r.class.name) || name, code: str(r.class.code) || null };
  }

  /** PIN cards: makes pupils in UMS and returns each one's sign-in once (never stored here). */
  async function pinCards(token, classId, pupils) {
    const r = await write(`/v1/classes/${encodeURIComponent(classId)}/pupils`, token, {
      method: "POST",
      body: pupils.map((p) => ({ given_name: p.givenName, family_name: p.familyName || undefined })),
    });
    return (Array.isArray(r?.pupils) ? r.pupils : []).map((p) => ({
      personId: str(p.person_id),
      schoolCode: str(p.school_code),
      pupilId: str(p.pupil_id),
      username: str(p.username),
      pin: str(p.pin),
    }));
  }

  async function resetPin(token, personId) {
    const r = await write(`/v1/persons/${encodeURIComponent(personId)}/pin`, token, { method: "POST" });
    return { username: str(r?.username), pin: str(r?.pin) };
  }

  return { myClasses, entitlements, licensedClasses, pupilSettings, me, members, joinRequests, decide, createClass, pinCards, resetPin, joinUrl, forget, sweep };
}
