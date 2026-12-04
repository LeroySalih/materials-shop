// Teacher accounts and licences (docs/SUBSCRIPTIONS.md).
//
// A teacher is either a DINO teacher (signed in with DINO; a row is made on first sight) or has an
// email and password here. With AUTH_PROVIDER=ums every teacher signs in with their school account
// instead (a UMS teacher capacity; the row is found by person id in dino_sub, made on first sight),
// and the email sign-in, sign-up and password reset below are switched off: Keycloak resets passwords.
//
// Plans (PLANS, docs/SUBSCRIPTIONS.md): every teacher is on the free plan (1 class of up to 30
// pupils, live games and their leaderboards, no pupil history) for good. A licence code Leroy
// issues or their own yearly subscription puts them on the teacher plan (up to 5 classes of 30,
// with each pupil's history); a school licence (bought online or made by the admin for a school
// paying by invoice) covers 20 classes across the school, and its teachers can see every class's
// results and the results by material type. When a licence ends the teacher drops back to the free
// plan: they keep all their classes and results, but only their first (oldest) classes, as many as
// the plan allows, take pupils and record games.
//
//   POST /api/teacher/signup      {email, password, name}      -> {token, me}
//   POST /api/teacher/signin      {email, password}            -> {token, me}
//   POST /api/teacher/signout     (Bearer ms_ token)
//   POST /api/teacher/forgot      {email}                      -> always the same reply
//   POST /api/teacher/reset       {token, password}
//   GET  /api/teacher/me          the teacher, their licence and their school
//   POST /api/teacher/redeem      {code}                       a licence code
//   POST /api/teacher/school      {code} joins a school licence, {leave: true} leaves it
//   POST /api/teacher/school/members/<id>/remove               the school's buyer removes a teacher
//   GET  /api/admin/codes, POST /api/admin/codes {count, days | months, uses, note, redeemBy, code}
//   POST /api/admin/codes/<id>/revoke
//   GET  /api/admin/teachers                                  every teacher and their licence
//   GET  /api/admin/schools, POST /api/admin/schools {name, until}  school licences sold by quote
import { createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
/**
 * What each plan allows. `classes` is per teacher, or across the whole school when `perSchool`.
 * `history`: each pupil's games and totals. `schoolResults`: every class in the school, read-only.
 * `analysis`: results by material type. `homework`: setting homework with a due date and seeing who has done it.
 */
export const PLANS = {
  free: { classes: 1, perSchool: false, pupilsPerClass: 30, history: false, schoolResults: false, analysis: false, homework: false },
  teacher: { classes: 5, perSchool: false, pupilsPerClass: 30, history: true, schoolResults: false, analysis: false, homework: true },
  school: { classes: 20, perSchool: true, pupilsPerClass: 30, history: true, schoolResults: true, analysis: true, homework: true },
};
export const TOKEN_DAYS = 60; // a sign-in lasts this long after it was last used
export const RESET_MINUTES = 60;
export const TRIAL_DAYS = 7; // a free trial of Teacher Paid or the School Licence, no card
export const GRACE_DAYS = 3; // a subscription stays active this long past its period, while the renewal comes through
export const MIN_PASSWORD = 8;
const DAY = 86_400_000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
const ID = /^[0-9a-f-]{32,36}$/;

export const hashToken = (s) => createHash("sha256").update(s).digest("hex");
const iso = (ms) => new Date(ms).toISOString();
const later = (...dates) => dates.filter(Boolean).sort().at(-1) ?? null;

export function randomCode(length) {
  let s = "";
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Random licence codes look like "K7QM-2XPA-9HTR"; teachers may type them any way. */
export const formatLicenceCode = (c) => `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
/** How a code is shown: a campaign code as the admin chose it, a random one in groups of four. */
const showCode = (row) => (row.campaign ? row.code : formatLicenceCode(row.code));

/**
 * A code as typed to redeem it: a random licence code ("K7QM-2XPA-9HTR") or a campaign code
 * ("Welcome-10"). Case, spaces and dashes don't matter.
 */
export function normaliseRedeemCode(raw) {
  const c = String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{4,20}$/.test(c) ? c : null;
}

/** `months` calendar months after `fromIso` (UTC), kept to the month's last day: 31 Jan + 1 is 28/29 Feb. */
export function addMonths(fromIso, months) {
  const d = new Date(fromIso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/** School codes look like "SCH-K7QM2X"; the prefix is optional when typed. */
export function normaliseSchoolCode(raw) {
  const c = String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^SCH/, "");
  return new RegExp(`^[${ALPHABET}]{6}$`).test(c) ? c : null;
}

export function cleanEmail(raw) {
  const e = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return EMAIL.test(e) && e.length <= 254 ? e : null;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize("NFC"), salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function checkPassword(password, stored) {
  const [kind, salt, key] = String(stored ?? "").split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await scryptAsync(String(password).normalize("NFC"), Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(want, got);
}

export function passwordProblem(p) {
  if (typeof p !== "string" || p.length < MIN_PASSWORD) return `Use a password of at least ${MIN_PASSWORD} characters.`;
  if (p.length > 200) return "That password is too long.";
  return null;
}

/** When a subscription's licence ends: its paid period, or earlier if it was cancelled or paused. */
export function subscriptionUntil(sub) {
  if (!sub.paid_until) return sub.status === "active" || sub.status === "trialing" ? null : sub.cancel_at;
  if (["active", "trialing", "past_due"].includes(sub.status)) return sub.paid_until;
  return sub.cancel_at && sub.cancel_at < sub.paid_until ? sub.cancel_at : sub.paid_until;
}

/**
 * A teacher's licence from its sources. `subs` are the teacher's own subscriptions and their
 * school's; `codeEnd` is the latest end of a code they redeemed. With none live, the free plan.
 */
export function computeLicence({ codeEnd, subs, school }, nowMs) {
  const sources = [];
  if (codeEnd) sources.push({ source: "code", until: codeEnd });
  for (const s of subs) {
    const until = subscriptionUntil(s);
    if (!until) continue;
    const graceful = ["active", "trialing", "past_due"].includes(s.status) ? iso(Date.parse(until) + GRACE_DAYS * DAY) : until;
    sources.push({
      source: s.plan === "school" ? "school" : "teacher",
      until,
      activeUntil: graceful,
      renews: ["active", "trialing", "past_due"].includes(s.status) && !s.cancel_at,
      status: s.status,
      trial: s.provider === "trial",
    });
  }
  const now = iso(nowMs);
  const live = sources.filter((s) => (s.activeUntil ?? s.until) > now);
  // A school licence is shown before a paid one, and a paid one before a code, when several are live.
  const order = { school: 3, teacher: 2, code: 1 };
  const pick = live.sort((a, b) => order[b.source] - order[a.source] || b.until.localeCompare(a.until))[0];
  const plan = !pick ? "free" : pick.source === "school" ? "school" : "teacher";
  const lastEnded = sources.filter((s) => !live.includes(s)).sort((a, b) => b.until.localeCompare(a.until))[0];
  return {
    /** A licence (code, subscription or school) is live; false on the free plan. */
    active: Boolean(pick),
    plan,
    source: pick ? pick.source : "free",
    until: pick ? later(...live.filter((s) => (s.source === "school") === (plan === "school")).map((s) => s.until)) : null,
    renews: Boolean(pick?.renews),
    /** The live licence is a free trial (no card): it ends at `until` and doesn't renew. */
    trial: Boolean(pick?.trial),
    limits: PLANS[plan],
    /** On the free plan after a licence: when it ended. */
    endedAt: !pick && lastEnded ? lastEnded.until : null,
    school: school ? { name: school.name } : null,
  };
}

/** `h`: send, readBody, dinoUser, limited, now, address, mailer, appOrigin, adminEmails. */
export function createAccounts(db, h) {
  const q = {
    byId: db.prepare("SELECT * FROM teachers WHERE id = ?"),
    byEmail: db.prepare("SELECT * FROM teachers WHERE email = ?"),
    byDino: db.prepare("SELECT * FROM teachers WHERE dino_sub = ?"),
    insert: db.prepare(
      `INSERT INTO teachers (id, email, password_hash, dino_sub, name, created_at, trial_ends_at, last_seen_at)
       VALUES (:id, :email, :passwordHash, :dinoSub, :name, :createdAt, :trialEndsAt, :createdAt)`,
    ),
    seen: db.prepare("UPDATE teachers SET last_seen_at = ?, name = CASE WHEN ? <> '' THEN ? ELSE name END WHERE id = ?"),
    setPassword: db.prepare("UPDATE teachers SET password_hash = ? WHERE id = ?"),
    setSchool: db.prepare("UPDATE teachers SET school_id = ? WHERE id = ?"),
    setPendingSchool: db.prepare("UPDATE teachers SET pending_school_name = ? WHERE id = ?"),
    insertToken: db.prepare("INSERT INTO auth_tokens (token_hash, teacher_id, created_at, expires_at) VALUES (?, ?, ?, ?)"),
    token: db.prepare("SELECT * FROM auth_tokens WHERE token_hash = ? AND expires_at > ?"),
    extendToken: db.prepare("UPDATE auth_tokens SET expires_at = ? WHERE token_hash = ?"),
    dropToken: db.prepare("DELETE FROM auth_tokens WHERE token_hash = ?"),
    dropTokens: db.prepare("DELETE FROM auth_tokens WHERE teacher_id = ?"),
    oldTokens: db.prepare("DELETE FROM auth_tokens WHERE expires_at < ?"),
    insertReset: db.prepare("INSERT INTO reset_tokens (token_hash, teacher_id, address, created_at, expires_at) VALUES (?, ?, ?, ?, ?)"),
    reset: db.prepare("SELECT * FROM reset_tokens WHERE token_hash = ?"),
    useReset: db.prepare("UPDATE reset_tokens SET used_at = ? WHERE teacher_id = ? AND used_at IS NULL"),
    oldResets: db.prepare("DELETE FROM reset_tokens WHERE created_at < ?"),
    codeEnd: db.prepare("SELECT max(ends_at) AS e FROM code_redemptions WHERE teacher_id = ?"),
    subsOf: db.prepare("SELECT * FROM subscriptions WHERE teacher_id = ? AND plan = 'teacher'"),
    schoolSubs: db.prepare("SELECT * FROM subscriptions WHERE school_id = ? AND plan = 'school'"),
    school: db.prepare("SELECT * FROM schools WHERE id = ?"),
    schoolByCode: db.prepare("SELECT * FROM schools WHERE join_code = ?"),
    members: db.prepare("SELECT id, name, email, created_at AS createdAt FROM teachers WHERE school_id = ? ORDER BY name, email"),
    codeByCode: db.prepare("SELECT * FROM codes WHERE code = ?"),
    uses: db.prepare("SELECT count(*) AS n FROM code_redemptions WHERE code_id = ?"),
    redeemed: db.prepare("SELECT 1 FROM code_redemptions WHERE code_id = ? AND teacher_id = ?"),
    redeem: db.prepare("INSERT INTO code_redemptions (code_id, teacher_id, at, ends_at) VALUES (?, ?, ?, ?)"),
    insertCode: db.prepare(
      `INSERT INTO codes (id, code, days, months, max_uses, note, redeem_by, campaign, created_at, created_by)
       VALUES (:id, :code, :days, :months, :maxUses, :note, :redeemBy, :campaign, :createdAt, :createdBy)`,
    ),
    codes: db.prepare(
      `SELECT c.*, (SELECT count(*) FROM code_redemptions r WHERE r.code_id = c.id) AS uses
       FROM codes c ORDER BY c.created_at DESC LIMIT 1000`,
    ),
    redemptions: db.prepare(
      `SELECT r.code_id, r.at, r.ends_at, coalesce(nullif(t.email, ''), nullif(t.name, ''), 'DINO teacher') AS who
       FROM code_redemptions r JOIN teachers t ON t.id = r.teacher_id
       WHERE r.code_id IN (SELECT id FROM codes ORDER BY created_at DESC LIMIT 1000) ORDER BY r.at`,
    ),
    revoke: db.prepare("UPDATE codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL"),
    allTeachers: db.prepare("SELECT * FROM teachers ORDER BY created_at DESC LIMIT 2000"),
    classIds: db.prepare("SELECT id FROM classes WHERE teacher_id = ? ORDER BY created_at, rowid"),
    schoolClassIds: db.prepare("SELECT c.id FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.school_id = ? ORDER BY c.created_at, c.rowid"),
    insertSchool: db.prepare("INSERT INTO schools (id, name, join_code, owner_id, created_at) VALUES (?, ?, ?, NULL, ?)"),
    insertQuoted: db.prepare(
      `INSERT INTO subscriptions (id, provider, plan, teacher_id, school_id, customer_id, status, paid_until, cancel_at, event_at, created_at, updated_at)
       VALUES (?, 'quote', 'school', NULL, ?, NULL, 'quoted', ?, NULL, ?, ?, ?)`,
    ),
    quotedSchools: db.prepare(
      `SELECT s.id, s.name, s.join_code, s.created_at, max(b.paid_until) AS until,
              (SELECT count(*) FROM teachers t WHERE t.school_id = s.id) AS teachers
       FROM schools s JOIN subscriptions b ON b.school_id = s.id AND b.provider = 'quote'
       GROUP BY s.id ORDER BY s.created_at DESC LIMIT 500`,
    ),
    // Free trials (provider 'trial', no card): one of each plan per teacher, ever.
    hadTeacherPlan: db.prepare("SELECT 1 FROM subscriptions WHERE teacher_id = ? AND plan = 'teacher' LIMIT 1"),
    hadSchoolPlan: db.prepare(
      "SELECT 1 FROM subscriptions WHERE plan = 'school' AND (teacher_id = ? OR school_id IN (SELECT id FROM schools WHERE owner_id = ?)) LIMIT 1",
    ),
    insertTrial: db.prepare(
      `INSERT INTO subscriptions (id, provider, plan, teacher_id, school_id, customer_id, status, paid_until, cancel_at, event_at, created_at, updated_at)
       VALUES (?, 'trial', ?, ?, ?, NULL, 'trial', ?, NULL, ?, ?, ?)`,
    ),
    insertOwnedSchool: db.prepare("INSERT INTO schools (id, name, join_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)"),
    extendQuoted: db.prepare("UPDATE subscriptions SET paid_until = ?, updated_at = ? WHERE school_id = ? AND provider = 'quote'"),
  };

  const nowMs = () => h.now().getTime();
  const nowIso = () => h.now().toISOString();
  const adminEmails = new Set((h.adminEmails ?? []).map((e) => e.toLowerCase()));
  const umsOnly = h.provider === "ums";
  const EMAIL_PATHS = new Set(["/api/teacher/signup", "/api/teacher/signin", "/api/teacher/forgot", "/api/teacher/reset"]);

  function licenceOf(t) {
    const school = t.school_id ? q.school.get(t.school_id) : null;
    const subs = [...q.subsOf.all(t.id), ...(school ? q.schoolSubs.all(school.id) : [])];
    return computeLicence({ codeEnd: q.codeEnd.get(t.id).e, subs, school }, nowMs());
  }

  function newTeacher({ email = null, passwordHash = null, dinoSub = null, name = "" }) {
    const createdAt = nowIso();
    // trial_ends_at is from the old 30-day trial; the free plan replaced it.
    const row = { id: randomUUID(), email, passwordHash, dinoSub, name, createdAt, trialEndsAt: createdAt };
    q.insert.run(row);
    return q.byId.get(row.id);
  }

  function issueToken(teacherId) {
    const token = `ms_${randomBytes(32).toString("base64url")}`;
    q.insertToken.run(hashToken(token), teacherId, nowIso(), iso(nowMs() + TOKEN_DAYS * DAY));
    return token;
  }

  /**
   * The teacher behind a request: a Material-Shop token ("ms_…"), or a DINO teacher's token (their
   * row is made on first sight, on the free plan). Returns { row, admin, via } or null.
   */
  async function teacher(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
    if (!m) return null;
    if (m[1].startsWith("ms_")) {
      if (umsOnly) return null; // email sign-ins from before the switch no longer count
      const tok = q.token.get(hashToken(m[1]), nowIso());
      const row = tok ? q.byId.get(tok.teacher_id) : null;
      if (!row) return null;
      // Rolling: each day it is used, the sign-in lasts another TOKEN_DAYS.
      if (Date.parse(tok.expires_at) - nowMs() < (TOKEN_DAYS - 1) * DAY) {
        q.extendToken.run(iso(nowMs() + TOKEN_DAYS * DAY), tok.token_hash);
        q.seen.run(nowIso(), "", "", row.id);
      }
      return { row, admin: Boolean(row.email && adminEmails.has(row.email)), via: "email", token: m[1] };
    }
    const u = await h.dinoUser(req);
    if (!u?.staff) return null;
    let row = q.byDino.get(u.sub);
    if (!row) {
      try {
        row = newTeacher({ dinoSub: u.sub, name: u.name });
      } catch (e) {
        if (!/UNIQUE/.test(String(e))) throw e;
        row = q.byDino.get(u.sub); // two first requests at once
      }
    } else if (!row.last_seen_at || nowMs() - Date.parse(row.last_seen_at) > 3_600_000) {
      q.seen.run(nowIso(), u.name, u.name, row.id);
    }
    return { row, admin: Boolean(u.admin), via: umsOnly ? "ums" : "dino" };
  }

  /** Which free trials the teacher can still start: each plan once, and only to move up a plan. */
  function trialsOf(row, licence = licenceOf(row)) {
    return {
      teacher: licence.plan === "free" && !q.hadTeacherPlan.get(row.id),
      school: licence.plan !== "school" && !q.hadSchoolPlan.get(row.id, row.id),
    };
  }

  function me(t) {
    const { row } = t;
    const licence = licenceOf(row);
    const school = row.school_id ? q.school.get(row.school_id) : null;
    const owner = school && school.owner_id === row.id;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      via: t.via,
      admin: t.admin,
      createdAt: row.created_at,
      licence,
      trials: trialsOf(row, licence),
      days: { trial: TRIAL_DAYS },
      school: school
        ? { name: school.name, owner, code: owner ? `SCH-${school.join_code}` : null, members: owner ? q.members.all(school.id).map((r) => ({ ...r })) : undefined }
        : null,
    };
  }

  /** Throws a 401 when the request has no teacher. */
  async function requireTeacher(req) {
    const t = await teacher(req);
    if (!t) throw Object.assign(new Error("Sign in as a teacher."), { status: 401 });
    return t;
  }

  /**
   * The ids of the teacher's classes that take pupils and record games: their oldest classes, as
   * many as their plan allows. Classes past the limit (after a licence ends) can still be seen.
   */
  function activeClassIds(row) {
    const l = licenceOf(row);
    const max = l.limits.classes;
    if (l.limits.perSchool && row.school_id) {
      // A school licence: the school's oldest classes, whoever made them.
      const mine = new Set(q.classIds.all(row.id).map((r) => r.id));
      return new Set(
        q.schoolClassIds
          .all(row.school_id)
          .slice(0, max)
          .map((r) => r.id)
          .filter((id) => mine.has(id)),
      );
    }
    const ids = q.classIds.all(row.id).map((r) => r.id);
    return new Set(max === null ? ids : ids.slice(0, max));
  }

  /** How many classes count towards the plan's limit: the teacher's own, or the whole school's. */
  function classesCounted(row) {
    const l = licenceOf(row);
    return l.limits.perSchool && row.school_id ? q.schoolClassIds.all(row.school_id).length : q.classIds.all(row.id).length;
  }

  /** Every class in the teacher's school, when their plan lets them see the school's results. */
  function schoolClassIds(row) {
    const l = licenceOf(row);
    return l.limits.schoolResults && row.school_id ? q.schoolClassIds.all(row.school_id).map((r) => r.id) : [];
  }

  /** Throws a 402 unless the class is one the teacher's plan covers. */
  function requireActiveClass(t, classId, doing = "do that") {
    if (activeClassIds(t.row).has(classId)) return;
    const l = licenceOf(t.row);
    const n = l.limits.classes;
    throw Object.assign(
      new Error(
        `Your ${l.plan === "free" ? "free plan" : l.plan === "school" ? "school licence" : "plan"} covers ${n} class${n === 1 ? "" : "es"}${l.limits.perSchool ? " across the school" : ""}, so you can't ${doing} in this one. ${l.plan === "school" ? "Delete a class the school no longer uses." : "Upgrade in Your account, or delete a class you no longer use."}`,
      ),
      { status: 402 },
    );
  }

  async function sendReset(row, address) {
    const token = randomBytes(32).toString("base64url");
    q.insertReset.run(hashToken(token), row?.id ?? null, address, nowIso(), iso(nowMs() + RESET_MINUTES * 60_000));
    if (!row) return; // unknown address: a row (for the limit), no email
    const link = `${h.appOrigin}/reset-password?token=${token}`;
    try {
      await h.mailer.send({
        to: row.email,
        subject: "Reset your Materials Shop password",
        text: `Someone asked to reset the password for your Materials Shop teacher account.\n\nTo choose a new password, open this link within ${RESET_MINUTES} minutes:\n${link}\n\nIf it wasn't you, ignore this email; your password stays the same.\n`,
      });
    } catch (e) {
      console.error(`[email] reset for teacher ${row.id} not sent: ${e instanceof Error ? e.message : e}`);
    }
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;
    const address = h.address(req);

    if (umsOnly && EMAIL_PATHS.has(path)) {
      return send(res, 410, { error: "Teachers sign in with their school account now. Use Sign in; a forgotten password is reset on that page." });
    }

    if (path === "/api/teacher/signup" && req.method === "POST") {
      if (h.limited(`signup:${address}`, 10)) return send(res, 429, { error: "Too many new accounts from here. Try again later." });
      const body = await readBody(req);
      const email = cleanEmail(body?.email);
      if (!email) return send(res, 400, { error: "Type your email address." });
      const problem = passwordProblem(body?.password);
      if (problem) return send(res, 400, { error: problem });
      const name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      if (!name) return send(res, 400, { error: "Type your name." });
      if (q.byEmail.get(email)) return send(res, 409, { error: "There's already an account with that email. Sign in, or reset your password." });
      const row = newTeacher({ email, passwordHash: await hashPassword(body.password), name });
      const t = { row, admin: adminEmails.has(email), via: "email" };
      return send(res, 201, { token: issueToken(row.id), me: me(t) });
    }

    if (path === "/api/teacher/signin" && req.method === "POST") {
      const body = await readBody(req);
      const email = cleanEmail(body?.email);
      if (h.limited(`signin:${address}`, 30) || (email && h.limited(`signin:${email}`, 10)))
        return send(res, 429, { error: "Too many tries. Wait a while, or reset your password." });
      const row = email ? q.byEmail.get(email) : null;
      const ok = row?.password_hash ? await checkPassword(body?.password ?? "", row.password_hash) : (await hashPassword("x"), false);
      if (!ok) return send(res, 401, { error: "That email and password don't match." });
      q.seen.run(nowIso(), "", "", row.id);
      return send(res, 200, { token: issueToken(row.id), me: me({ row, admin: adminEmails.has(email), via: "email" }) });
    }

    if (path === "/api/teacher/signout" && req.method === "POST") {
      const m = /^Bearer (ms_.+)$/.exec(req.headers.authorization ?? "");
      if (m) q.dropToken.run(hashToken(m[1]));
      return send(res, 204);
    }

    if (path === "/api/teacher/forgot" && req.method === "POST") {
      const body = await readBody(req);
      const email = cleanEmail(body?.email);
      const reply = { message: "If there's a teacher account with that email, we've sent it a link to reset the password. Check your junk folder too." };
      if (!email) return send(res, 400, { error: "Type your email address." });
      if (h.limited(`forgot:${address}`, 10) || h.limited(`forgot:${email}`, 3)) return send(res, 200, reply);
      void sendReset(q.byEmail.get(email) ?? null, address); // not awaited: the reply's timing tells nothing
      return send(res, 200, reply);
    }

    if (path === "/api/teacher/reset" && req.method === "POST") {
      if (h.limited(`reset:${address}`, 20)) return send(res, 429, { error: "Too many tries. Try again later." });
      const body = await readBody(req);
      const problem = passwordProblem(body?.password);
      if (problem) return send(res, 400, { error: problem });
      const r = typeof body?.token === "string" ? q.reset.get(hashToken(body.token)) : null;
      if (!r || !r.teacher_id || r.used_at || r.expires_at < nowIso()) return send(res, 400, { error: "That reset link has expired or been used. Ask for a new one." });
      const hashed = await hashPassword(body.password);
      db.exec("BEGIN");
      try {
        q.setPassword.run(hashed, r.teacher_id);
        q.useReset.run(nowIso(), r.teacher_id);
        q.dropTokens.run(r.teacher_id);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return send(res, 200, { ok: true });
    }

    if (path === "/api/teacher/me" && req.method === "GET") {
      const t = await requireTeacher(req);
      return send(res, 200, me(t));
    }

    if (path === "/api/teacher/redeem" && req.method === "POST") {
      const t = await requireTeacher(req);
      if (h.limited(`redeem:${t.row.id}`, 10)) return send(res, 429, { error: "Too many tries. Try again later." });
      const body = await readBody(req);
      const code = normaliseRedeemCode(body?.code);
      const c = code ? q.codeByCode.get(code) : null;
      if (!c || c.revoked_at) return send(res, 404, { error: "That code isn't right. Check it and try again." });
      if (c.redeem_by && c.redeem_by < nowIso()) return send(res, 410, { error: c.campaign ? "That offer has ended." : "That code has expired." });
      if (q.redeemed.get(c.id, t.row.id)) return send(res, 409, { error: "You've already used that code." });
      if (c.campaign) {
        // An offer is for teachers who aren't paying: it shouldn't take a place from someone else.
        const l = licenceOf(t.row);
        if (l.source === "teacher" || l.source === "school") return send(res, 409, { error: "You're already on a paid plan, so you don't need this offer." });
      }
      // First come, first served: nothing awaits between this count and the insert, so two teachers can't both take the last place.
      if (q.uses.get(c.id).n >= c.max_uses)
        return send(res, 410, { error: c.campaign ? "Sorry, all the places in that offer have gone." : "That code has already been used." });
      // A code adds its time after an earlier code, so nothing is lost by redeeming early.
      const from = later(nowIso(), q.codeEnd.get(t.row.id).e);
      q.redeem.run(c.id, t.row.id, nowIso(), c.months ? addMonths(from, c.months) : iso(Date.parse(from) + c.days * DAY));
      return send(res, 200, me(t));
    }

    if (path === "/api/teacher/trial" && req.method === "POST") {
      const t = await requireTeacher(req);
      if (h.limited(`trial:${t.row.id}`, 10)) return send(res, 429, { error: "Too many tries. Try again later." });
      const body = await readBody(req);
      const plan = body?.plan === "school" ? "school" : "teacher";
      const can = trialsOf(t.row);
      const now = nowIso();
      const ends = iso(nowMs() + TRIAL_DAYS * DAY);
      if (plan === "teacher") {
        if (!can.teacher) {
          return send(res, 409, {
            error: licenceOf(t.row).plan === "free" ? "You've already had the Teacher Paid trial or plan." : "You're already on a plan with pupil history.",
          });
        }
        q.insertTrial.run(randomUUID(), "teacher", t.row.id, null, ends, now, now, now);
        return send(res, 200, me(t));
      }
      if (!can.school) {
        return send(res, 409, {
          error: licenceOf(t.row).plan === "school" ? "You're already in a school licence." : "You've already had a School Licence trial or licence.",
        });
      }
      const name = typeof body?.schoolName === "string" ? body.schoolName.replace(/\s+/g, " ").trim().slice(0, 100) : "";
      if (!name) return send(res, 400, { error: "Type your school's name." });
      const schoolId = randomUUID();
      for (let tries = 0; ; tries++) {
        try {
          q.insertOwnedSchool.run(schoolId, name, randomCode(6), t.row.id, now);
          break;
        } catch (e) {
          if (!/UNIQUE/.test(String(e)) || tries > 10) throw e;
        }
      }
      // teacher_id marks who started it, so it is one per teacher; the licence comes from school_id.
      q.insertTrial.run(randomUUID(), "school", t.row.id, schoolId, ends, now, now, now);
      q.setSchool.run(schoolId, t.row.id);
      return send(res, 200, me({ ...t, row: q.byId.get(t.row.id) }));
    }

    if (path === "/api/teacher/school" && req.method === "POST") {
      const t = await requireTeacher(req);
      const body = await readBody(req);
      if (body?.leave === true) {
        const s = t.row.school_id ? q.school.get(t.row.school_id) : null;
        if (s && s.owner_id === t.row.id) {
          return send(res, 409, {
            error: licenceOf(t.row).trial
              ? "You started this school's trial, so you can't leave it. It ends by itself after the trial."
              : "You bought this school licence, so you can't leave it. Cancel it in Manage subscription.",
          });
        }
        q.setSchool.run(null, t.row.id);
        return send(res, 200, me({ ...t, row: q.byId.get(t.row.id) }));
      }
      if (h.limited(`school:${t.row.id}`, 10)) return send(res, 429, { error: "Too many tries. Try again later." });
      const code = normaliseSchoolCode(body?.code);
      const s = code ? q.schoolByCode.get(code) : null;
      if (!s) return send(res, 404, { error: "There's no school licence with that code. Check it with whoever bought it." });
      q.setSchool.run(s.id, t.row.id);
      return send(res, 200, me({ ...t, row: q.byId.get(t.row.id) }));
    }

    const rm = /^\/api\/teacher\/school\/members\/([0-9a-f-]{32,36})\/remove$/.exec(path);
    if (rm && req.method === "POST") {
      const t = await requireTeacher(req);
      const s = t.row.school_id ? q.school.get(t.row.school_id) : null;
      if (!s || s.owner_id !== t.row.id) return send(res, 403, { error: "Only the teacher who bought the school licence can remove teachers." });
      const member = q.byId.get(rm[1]);
      if (!member || member.school_id !== s.id || member.id === t.row.id) return send(res, 404, { error: "No such teacher in your school." });
      q.setSchool.run(null, member.id);
      return send(res, 200, me(t));
    }

    if (path.startsWith("/api/admin/")) {
      const t = await requireTeacher(req);
      if (!t.admin) return send(res, 403, { error: "Only the site's admin can do that." });

      if (path === "/api/admin/codes" && req.method === "GET") {
        const byCode = new Map();
        for (const r of q.redemptions.all()) {
          if (!byCode.has(r.code_id)) byCode.set(r.code_id, []);
          byCode.get(r.code_id).push({ who: r.who, at: r.at, endsAt: r.ends_at });
        }
        return send(res, 200, {
          codes: q.codes.all().map((c) => ({
            id: c.id,
            code: showCode(c),
            campaign: Boolean(c.campaign),
            days: c.months ? null : c.days,
            months: c.months ?? null,
            maxUses: c.max_uses,
            uses: c.uses,
            left: Math.max(0, c.max_uses - c.uses),
            redemptions: byCode.get(c.id) ?? [],
            usedBy: (byCode.get(c.id) ?? []).map((r) => r.who).join(", "),
            note: c.note,
            redeemBy: c.redeem_by,
            createdAt: c.created_at,
            revoked: Boolean(c.revoked_at),
          })),
        });
      }
      if (path === "/api/admin/codes" && req.method === "POST") {
        const body = await readBody(req);
        const count = body?.count ?? 1;
        const months = body?.months ?? null;
        const days = months === null ? (body?.days ?? 365) : 0;
        const uses = body?.uses ?? 1;
        const own = body?.code ? normaliseRedeemCode(body.code) : null;
        if (body?.code && !own) return send(res, 400, { error: "A code of your own is 4 to 20 letters and digits." });
        if (!Number.isInteger(count) || count < 1 || count > 200) return send(res, 400, { error: "Make between 1 and 200 codes at a time." });
        if (own && count !== 1) return send(res, 400, { error: "A code of your own is one code: set how many teachers can use it instead." });
        if (months !== null && (!Number.isInteger(months) || months < 1 || months > 120)) return send(res, 400, { error: "A code gives between 1 and 120 months." });
        if (months === null && (!Number.isInteger(days) || days < 1 || days > 3650)) return send(res, 400, { error: "A code gives between 1 and 3650 days." });
        if (!Number.isInteger(uses) || uses < 1 || uses > 1000) return send(res, 400, { error: "A code can be used by 1 to 1000 teachers." });
        const note = typeof body?.note === "string" ? body.note.trim().slice(0, 200) : "";
        let redeemBy = null;
        if (body?.redeemBy) {
          const d = Date.parse(String(body.redeemBy));
          if (!Number.isFinite(d)) return send(res, 400, { error: "Bad use-by date." });
          redeemBy = iso(d + DAY - 1); // the end of that day
        }
        const row = { days, months, maxUses: uses, note, redeemBy, createdBy: t.row.id };
        if (own) {
          if (q.codeByCode.get(own)) return send(res, 409, { error: "That code is already taken. Choose another." });
          q.insertCode.run({ ...row, id: randomUUID(), code: own, campaign: 1, createdAt: nowIso() });
          return send(res, 201, { codes: [own] });
        }
        const made = [];
        for (let i = 0; i < count; i++) {
          for (let tries = 0; tries < 10; tries++) {
            const code = randomCode(12);
            try {
              q.insertCode.run({ ...row, id: randomUUID(), code, campaign: 0, createdAt: nowIso() });
              made.push(formatLicenceCode(code));
              break;
            } catch (e) {
              if (!/UNIQUE/.test(String(e))) throw e;
            }
          }
        }
        return send(res, 201, { codes: made });
      }
      const rv = /^\/api\/admin\/codes\/([0-9a-f-]{36})\/revoke$/.exec(path);
      if (rv && req.method === "POST") {
        if (!q.revoke.run(nowIso(), rv[1]).changes) return send(res, 404, { error: "No such code, or it's already revoked." });
        return send(res, 200, { ok: true });
      }
      if (path === "/api/admin/teachers" && req.method === "GET") {
        return send(res, 200, {
          teachers: q.allTeachers.all().map((r) => ({
            id: r.id,
            name: r.name,
            email: r.email,
            dino: Boolean(r.dino_sub),
            createdAt: r.created_at,
            lastSeenAt: r.last_seen_at,
            school: r.school_id ? (q.school.get(r.school_id)?.name ?? null) : null,
            licence: licenceOf(r),
          })),
        });
      }
      if (path === "/api/admin/schools" && req.method === "GET") {
        return send(res, 200, {
          schools: q.quotedSchools
            .all()
            .map((r) => ({ id: r.id, name: r.name, code: `SCH-${r.join_code}`, until: r.until, teachers: r.teachers, createdAt: r.created_at })),
        });
      }
      if (path === "/api/admin/schools" && req.method === "POST") {
        const body = await readBody(req);
        const d = Date.parse(String(body?.until ?? ""));
        if (!Number.isFinite(d) || d <= nowMs() || d > nowMs() + 3660 * DAY) return send(res, 400, { error: "Give an end date in the next ten years." });
        const until = iso(d + DAY - 1); // the end of that day
        if (typeof body?.id === "string") {
          // Renewing a quoted school licence: a new end date, same school code.
          if (!q.extendQuoted.run(until, nowIso(), body.id).changes) return send(res, 404, { error: "No such school licence." });
          return send(res, 200, { ok: true });
        }
        const name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 100) : "";
        if (!name) return send(res, 400, { error: "Type the school's name." });
        const id = randomUUID();
        for (let tries = 0; ; tries++) {
          const code = randomCode(6);
          try {
            db.exec("BEGIN");
            q.insertSchool.run(id, name, code, nowIso());
            q.insertQuoted.run(randomUUID(), id, until, nowIso(), nowIso(), nowIso());
            db.exec("COMMIT");
            return send(res, 201, { id, name, code: `SCH-${code}`, until });
          } catch (e) {
            db.exec("ROLLBACK");
            if (!/UNIQUE/.test(String(e)) || tries > 10) throw e;
          }
        }
      }
      return send(res, 404, { error: "Not found." });
    }

    return null;
  }

  /** Deletes expired sign-in and reset tokens. */
  function purge() {
    q.oldTokens.run(nowIso());
    q.oldResets.run(iso(nowMs() - 7 * DAY));
  }

  return {
    handle,
    teacher,
    requireTeacher,
    requireActiveClass,
    activeClassIds,
    classesCounted,
    schoolClassIds,
    licenceOf,
    me,
    purge,
    setPendingSchoolName: (id, name) => q.setPendingSchool.run(name, id),
  };
}

export { ID as TEACHER_ID };
