// Classes under UMS (AUTH_PROVIDER=ums; docs/CLASSES.md, "With school accounts"). UMS owns the
// class itself, its join code and link, who is waiting to join, the roster and PIN cards; this app
// keeps its own class row (settings, games, homework, live games) tied to it by ums_class_id, and
// each pupil's row here is keyed on their UMS person_id (class_pupils.dino_sub).
//
// Every call to UMS is made with the caller's own context token (the teacher's or the pupil's),
// so UMS checks who may do what. Names come back from UMS and go only to the teacher; nothing
// here logs names, usernames, emails or PINs.

/** What a class made from Materials Shop is filed under in UMS. */
export const UMS_CLASS_SUBJECT = "Design & Technology";

/** UMS's error codes for classes, in words. */
const MESSAGES = {
  forbidden: "Your school account can't do that for this class.",
  not_found: "UMS doesn't know that class any more.",
  class_code_taken: "Your school already has a class with that code.",
  bad_request: "UMS didn't accept that. Check what you typed.",
  school_not_verified: "Your school isn't verified yet, so it can't have classes. Ask the person who runs your school's account to finish verifying it with us.",
};

export function createUmsClasses(h, { umsOrigin, appOrigin, audience }) {
  async function ums(path, token, init = {}) {
    let r;
    try {
      r = await h.fetchImpl(`${umsOrigin}${path}`, {
        ...init,
        headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw Object.assign(new Error("Couldn't reach the school account service. Try again."), { status: 502 });
    }
    const json = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error(`[ums] ${init.method ?? "GET"} ${path.replace(/[0-9a-f-]{36}/g, ":id")}: ${r.status} ${json?.error ?? ""}`);
      throw Object.assign(new Error(MESSAGES[json?.error] ?? "The school account service didn't accept that. Try again."), {
        status: r.status === 404 ? 404 : r.status === 403 ? 403 : r.status === 409 ? 409 : r.status === 400 ? 400 : 502,
        umsError: json?.error,
      });
    }
    return json;
  }

  /** The class link pupils open: UMS's join page, coming back to this site's sign-in, then the game. */
  const joinUrl = (code) =>
    code ? `${umsOrigin}/join/${encodeURIComponent(code)}?${new URLSearchParams({ app: audience, return_to: `${appOrigin}/api/auth/login?return=%2Fplay` })}` : null;

  /** The caller's classes in UMS (live from UMS's roster, not the token's caps). */
  async function myClasses(token) {
    const r = await ums("/v1/me/classes", token);
    return (Array.isArray(r?.classes) ? r.classes : []).filter((c) => typeof c?.id === "string");
  }

  async function createClass(token, name) {
    const r = await ums("/v1/classes", token, { method: "POST", body: { name, subject: UMS_CLASS_SUBJECT } });
    if (typeof r?.class?.id !== "string") throw Object.assign(new Error("The school account service didn't make the class."), { status: 502 });
    return r.class;
  }

  const str = (x) => (typeof x === "string" ? x.trim() : "");
  const person = (p) => ({ personId: str(p.person_id), givenName: str(p.given_name), familyName: str(p.family_name) });

  async function joinRequests(token, umsClassId) {
    const r = await ums(`/v1/classes/${encodeURIComponent(umsClassId)}/join-requests`, token);
    return (Array.isArray(r?.requests) ? r.requests : []).filter((p) => typeof p?.person_id === "string").map((p) => ({ ...person(p), askedAt: str(p.asked_at) || null }));
  }

  const decide = (token, umsClassId, personId, approve) =>
    ums(`/v1/classes/${encodeURIComponent(umsClassId)}/join-requests/${encodeURIComponent(personId)}/${approve ? "approve" : "reject"}`, token, { method: "POST" });

  /** The class's members in UMS: pupils (with a PIN-card username when they have one) and teachers. */
  async function members(token, umsClassId) {
    const r = await ums(`/v1/classes/${encodeURIComponent(umsClassId)}/members`, token);
    return (Array.isArray(r?.members) ? r.members : [])
      .filter((p) => typeof p?.person_id === "string")
      .map((p) => ({ ...person(p), role: str(p.role), pinCard: Boolean(p.pupil_code) }));
  }

  /** PIN cards: makes pupils in UMS and returns each one's sign-in once (never stored here). */
  async function pinCards(token, umsClassId, pupils) {
    const r = await ums(`/v1/classes/${encodeURIComponent(umsClassId)}/pupils`, token, {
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
    const r = await ums(`/v1/persons/${encodeURIComponent(personId)}/pin`, token, { method: "POST" });
    return { username: str(r?.username), pin: str(r?.pin) };
  }

  return { myClasses, createClass, joinRequests, decide, members, pinCards, resetPin, joinUrl };
}
