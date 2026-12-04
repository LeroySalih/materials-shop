// Paying for a licence with Paddle Billing (docs/SUBSCRIPTIONS.md). Paddle is the merchant of
// record: it takes the payment, charges VAT and sends receipts and invoices. The game opens
// Paddle's checkout in the browser (Paddle.js) with the teacher's id in custom_data; Paddle then
// calls the webhook here for every change to the subscription, and that is what grants the licence.
//
//   GET  /api/billing/config                       anyone: whether paying is on, Paddle's client token, prices
//   POST /api/billing/checkout {plan: "teacher"} or {plan: "school", schoolName}
//                                                  a teacher: what Paddle.js needs to open the checkout
//   POST /api/billing/portal                       a teacher: a link to Paddle's page to manage or cancel
//   POST /api/billing/paddle                       Paddle's webhook (signed with PADDLE_WEBHOOK_SECRET)
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { randomCode } from "./accounts.mjs";

export const MAX_WEBHOOK_BODY = 256 * 1024;
const SIGNATURE_TOLERANCE_S = 300;

/** Checks Paddle's `Paddle-Signature: ts=…;h1=…` header: an HMAC-SHA256 of "<ts>:<raw body>". */
export function verifyPaddleSignature(header, rawBody, secret, nowMs = Date.now()) {
  if (!secret || typeof header !== "string") return false;
  let ts = null;
  const h1 = [];
  for (const kv of header.split(";")) {
    const [k, v] = kv.split("=");
    if (k === "ts") ts = v;
    if (k === "h1" && v) h1.push(v);
  }
  if (!ts || !/^\d+$/.test(ts) || !h1.length) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > SIGNATURE_TOLERANCE_S) return false;
  const want = createHmac("sha256", secret).update(`${ts}:`).update(rawBody).digest();
  return h1.some((sig) => {
    const got = Buffer.from(sig, "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}

/** `cfg`: { environment: "sandbox"|"production", clientToken, apiKey, webhookSecret, prices: {teacher, school}, labels: {teacher, school} }. */
export function createBilling(db, h, accounts, cfg) {
  const q = {
    sub: db.prepare("SELECT * FROM subscriptions WHERE id = ?"),
    insertSub: db.prepare(
      `INSERT INTO subscriptions (id, provider, plan, teacher_id, school_id, customer_id, status, paid_until, cancel_at, event_at, created_at, updated_at)
       VALUES (:id, 'paddle', :plan, :teacherId, :schoolId, :customerId, :status, :paidUntil, :cancelAt, :eventAt, :now, :now)`,
    ),
    updateSub: db.prepare(
      `UPDATE subscriptions SET status = :status, paid_until = coalesce(:paidUntil, paid_until), cancel_at = :cancelAt,
              customer_id = coalesce(:customerId, customer_id), event_at = :eventAt, updated_at = :now WHERE id = :id`,
    ),
    teacher: db.prepare("SELECT * FROM teachers WHERE id = ?"),
    insertSchool: db.prepare("INSERT INTO schools (id, name, join_code, owner_id, created_at) VALUES (?, ?, ?, ?, ?)"),
    setSchool: db.prepare("UPDATE teachers SET school_id = ? WHERE id = ?"),
    clearPending: db.prepare("UPDATE teachers SET pending_school_name = NULL WHERE id = ?"),
    trialSchool: db.prepare(
      `SELECT s.* FROM schools s JOIN subscriptions b ON b.school_id = s.id AND b.provider = 'trial'
       WHERE s.owner_id = ? ORDER BY s.created_at DESC LIMIT 1`,
    ),
    renameSchool: db.prepare("UPDATE schools SET name = ? WHERE id = ?"),
    event: db.prepare("SELECT 1 FROM billing_events WHERE id = ?"),
    insertEvent: db.prepare("INSERT INTO billing_events (id, type, received_at, body) VALUES (?, ?, ?, ?)"),
    subsOf: db.prepare(
      `SELECT * FROM subscriptions WHERE provider = 'paddle' AND customer_id IS NOT NULL
         AND (teacher_id = ? OR school_id IN (SELECT id FROM schools WHERE owner_id = ?)) ORDER BY updated_at DESC`,
    ),
  };
  const enabled = Boolean(cfg.clientToken && cfg.webhookSecret && cfg.prices.teacher);
  const apiBase = cfg.environment === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";
  const nowIso = () => h.now().toISOString();

  function publicConfig() {
    return {
      enabled,
      environment: cfg.environment,
      clientToken: enabled ? cfg.clientToken : "",
      plans: {
        teacher: enabled ? { label: cfg.labels.teacher } : null,
        school: enabled && cfg.prices.school ? { label: cfg.labels.school } : null,
      },
    };
  }

  /** Applies one subscription.* event. Older events than the one already applied are ignored. */
  function applySubscription(data, occurredAt) {
    const custom = data.custom_data && typeof data.custom_data === "object" ? data.custom_data : {};
    const priceIds = (data.items ?? []).map((i) => i?.price?.id).filter(Boolean);
    const plan = priceIds.includes(cfg.prices.school) ? "school" : priceIds.includes(cfg.prices.teacher) ? "teacher" : custom.plan === "school" ? "school" : "teacher";
    const paidUntil = data.current_billing_period?.ends_at ? new Date(data.current_billing_period.ends_at).toISOString() : null;
    const scheduledCancel = data.scheduled_change?.action === "cancel" ? data.scheduled_change.effective_at : null;
    const cancelAt = data.canceled_at ?? data.paused_at ?? scheduledCancel ?? null;
    const row = {
      id: data.id,
      plan,
      status: String(data.status ?? "active"),
      paidUntil,
      cancelAt: cancelAt ? new Date(cancelAt).toISOString() : null,
      customerId: data.customer_id ?? null,
      eventAt: occurredAt,
      now: nowIso(),
    };
    const old = q.sub.get(data.id);
    if (old) {
      if (old.event_at > occurredAt) return "older";
      const { plan: _plan, ...update } = row;
      q.updateSub.run(update);
      return "updated";
    }
    const teacher = typeof custom.teacher_id === "string" ? q.teacher.get(custom.teacher_id) : null;
    let schoolId = null;
    if (plan === "school") {
      // The name the buyer typed is kept here (pending_school_name), not sent to Paddle.
      const typed = teacher?.pending_school_name || (typeof custom.school_name === "string" ? custom.school_name : "");
      const name = typed.trim().slice(0, 100) || "Your school";
      // After a free trial the buyer's trial school carries on, with its classes, colleagues and code.
      const trialSchool = teacher ? q.trialSchool.get(teacher.id) : null;
      if (trialSchool) {
        schoolId = trialSchool.id;
        if (typed.trim()) q.renameSchool.run(name, schoolId);
      } else schoolId = randomUUID();
      for (let tries = 0; !trialSchool; tries++) {
        try {
          q.insertSchool.run(schoolId, name, randomCode(6), teacher?.id ?? null, nowIso());
          break;
        } catch (e) {
          if (!/UNIQUE/.test(String(e)) || tries > 10) throw e;
        }
      }
      if (teacher) q.setSchool.run(schoolId, teacher.id);
      if (teacher) q.clearPending.run(teacher.id);
    }
    q.insertSub.run({ ...row, teacherId: plan === "teacher" ? (teacher?.id ?? null) : null, schoolId });
    if (!teacher) console.error(`[billing] subscription ${data.id} has no known teacher_id in custom_data; link it by hand`);
    return "created";
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/billing/config" && req.method === "GET") return send(res, 200, publicConfig());

    if (path === "/api/billing/checkout" && req.method === "POST") {
      const t = await accounts.requireTeacher(req);
      if (!enabled) return send(res, 503, { error: "Paying online isn't set up yet." });
      const body = await readBody(req);
      const plan = body?.plan === "school" ? "school" : "teacher";
      const priceId = cfg.prices[plan];
      if (!priceId) return send(res, 400, { error: "That licence isn't on sale." });
      if (plan === "school") {
        const schoolName = typeof body?.schoolName === "string" ? body.schoolName.replace(/\s+/g, " ").trim().slice(0, 100) : "";
        if (!schoolName) return send(res, 400, { error: "Type your school's name." });
        const l = accounts.licenceOf(t.row);
        // The teacher who started a school's free trial can buy the licence for it; anyone else in a licence can't.
        if (t.row.school_id && l.plan === "school" && !(l.trial && q.trialSchool.get(t.row.id)?.id === t.row.school_id)) {
          return send(res, 409, { error: "You're already in a school licence." });
        }
        accounts.setPendingSchoolName(t.row.id, schoolName);
      }
      return send(res, 200, {
        priceId,
        // Under UMS no user data from here goes to Paddle (outside KSA): the payer types it into Paddle themselves.
        email: h.provider === "ums" ? null : (t.row.email ?? null),
        customData: { teacher_id: t.row.id, plan },
      });
    }

    if (path === "/api/billing/portal" && req.method === "POST") {
      const t = await accounts.requireTeacher(req);
      if (!cfg.apiKey) return send(res, 503, { error: "Managing a subscription online isn't set up yet. Use the link in your Paddle receipt email." });
      const subs = q.subsOf.all(t.row.id, t.row.id);
      if (!subs.length) return send(res, 404, { error: "You don't have a subscription to manage." });
      const r = await h.fetchImpl(`${apiBase}/customers/${encodeURIComponent(subs[0].customer_id)}/portal-sessions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ subscription_ids: subs.filter((s) => s.customer_id === subs[0].customer_id).map((s) => s.id) }),
      });
      const json = await r.json().catch(() => ({}));
      const url = json?.data?.urls?.general?.overview;
      if (!r.ok || typeof url !== "string") {
        console.error(`[billing] portal session failed: ${r.status} ${JSON.stringify(json?.error ?? json).slice(0, 300)}`);
        return send(res, 502, { error: "Couldn't open Paddle just now. Try again, or use the link in your receipt email." });
      }
      return send(res, 200, { url });
    }

    if (path === "/api/billing/paddle" && req.method === "POST") {
      const raw = await h.readRaw(req, MAX_WEBHOOK_BODY);
      if (!verifyPaddleSignature(req.headers["paddle-signature"], raw, cfg.webhookSecret, h.now().getTime())) {
        return send(res, 401, { error: "Bad signature." });
      }
      let event;
      try {
        event = JSON.parse(raw.toString("utf8"));
      } catch {
        return send(res, 400, { error: "Expected JSON." });
      }
      const id = String(event?.notification_id ?? event?.event_id ?? "");
      const type = String(event?.event_type ?? "");
      if (!id || !type) return send(res, 400, { error: "Not a Paddle event." });
      if (q.event.get(id)) return send(res, 200, { ok: true, duplicate: true });
      let result = "ignored";
      db.exec("BEGIN");
      try {
        if (type.startsWith("subscription.") && typeof event.data?.id === "string") {
          result = applySubscription(event.data, new Date(event.occurred_at ?? nowIso()).toISOString());
        }
        q.insertEvent.run(id, type, nowIso(), raw.toString("utf8").slice(0, 100_000));
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return send(res, 200, { ok: true, result });
    }

    return null;
  }

  return { handle, publicConfig, enabled };
}
