import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeLicence } from "../server/accounts.mjs";
import { verifyPaddleSignature } from "../server/billing.mjs";
import { createApiServer } from "../server/api.mjs";
import { openDb } from "../server/db.mjs";

const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };
const DAY = 86_400_000;
const SECRET = "pdl_ntfset_test";
const BILLING = {
  environment: "sandbox" as const,
  clientToken: "test_client",
  apiKey: "pdl_key",
  webhookSecret: SECRET,
  prices: { teacher: "pri_teacher", school: "pri_school" },
  labels: { teacher: "£20 a year", school: "£100 a year" },
};

const USERS: Record<string, { sub: string; roles: string[]; name: string }> = {
  dinoteacher: { sub: "t1", roles: ["teacher"], name: "Dina Teacher" },
  dinoadmin: { sub: "a1", roles: ["teacher", "admin"], name: "Leroy Salih" },
  sam: { sub: "p1", roles: ["pupil"], name: "Sam Taylor" },
};
const portalCalls: { url: string; body: string }[] = [];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  if (url.includes("paddle.com")) {
    portalCalls.push({ url, body: String(init?.body) });
    return Response.json({ data: { urls: { general: { overview: "https://portal.example/abc" } } } });
  }
  const auth = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
  const u = USERS[auth];
  return u ? Response.json(u) : new Response(null, { status: 401 });
}) as typeof fetch;

let db: DatabaseSync;
let base: string;
let close: () => void;
let clock: number;
let mails: { to: string; subject: string; text: string }[];

beforeEach(async () => {
  clock = Date.parse("2026-12-03T09:00:00Z");
  mails = [];
  portalCalls.length = 0;
  db = openDb(":memory:");
  const server = createApiServer({
    db,
    dinoOrigin: "https://dino.test",
    fetchImpl: fakeFetch,
    now: () => new Date(clock),
    billing: BILLING,
    mailer: { configured: true, send: async (m: { to: string; subject: string; text: string }) => void mails.push(m) },
    appOrigin: "https://shop.test",
    adminEmails: ["boss@school.test"],
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    server.close();
    db.close();
  };
});
afterEach(() => close());

async function call(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
const days = (n: number) => (clock += n * DAY);

async function signup(email = "kim@school.test", name = "Kim Lee") {
  const r = await call("POST", "/api/teacher/signup", { email, password: "correct horse", name });
  expect(r.status).toBe(201);
  return r.body.token as string;
}

function paddle(event: object, secret = SECRET) {
  const raw = JSON.stringify(event);
  const ts = Math.floor(clock / 1000);
  const h1 = createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex");
  return call("POST", "/api/billing/paddle", raw, undefined, { "Paddle-Signature": `ts=${ts};h1=${h1}` });
}
let eventNo = 0;
const subEvent = (type: string, data: object) => ({
  notification_id: `ntf_${++eventNo}`,
  event_id: `evt_${eventNo}`,
  event_type: type,
  occurred_at: new Date(clock).toISOString(),
  data,
});

describe("teacher accounts", () => {
  it("signs up, signs in and out, on the free plan", async () => {
    const token = await signup();
    expect(token).toMatch(/^ms_/);
    const me = await call("GET", "/api/teacher/me", undefined, token);
    expect(me.body).toMatchObject({
      name: "Kim Lee",
      email: "kim@school.test",
      via: "email",
      admin: false,
      licence: { active: false, plan: "free", source: "free", until: null, limits: { classes: 1, pupilsPerClass: 30 } },
    });

    expect((await call("POST", "/api/teacher/signup", { email: "KIM@school.test", password: "another one", name: "K" })).status).toBe(409);
    expect((await call("POST", "/api/teacher/signup", { email: "x@y.test", password: "short", name: "X" })).status).toBe(400);
    expect((await call("POST", "/api/teacher/signin", { email: "kim@school.test", password: "wrong password" })).status).toBe(401);
    const again = await call("POST", "/api/teacher/signin", { email: " Kim@School.test ", password: "correct horse" });
    expect(again.status).toBe(200);
    await call("POST", "/api/teacher/signout", undefined, again.body.token);
    expect((await call("GET", "/api/teacher/me", undefined, again.body.token)).status).toBe(401);
    expect((await call("GET", "/api/teacher/me", undefined, token)).status).toBe(200);
  });

  it("makes a teacher row for a DINO teacher on first sight, not for pupils", async () => {
    expect((await call("GET", "/api/teacher/me", undefined, "sam")).status).toBe(401);
    const me = await call("GET", "/api/teacher/me", undefined, "dinoteacher");
    expect(me.body).toMatchObject({ name: "Dina Teacher", via: "dino", email: null, licence: { plan: "free" } });
    await call("GET", "/api/teacher/me", undefined, "dinoteacher");
    expect(db.prepare("SELECT count(*) AS n FROM teachers").get()).toEqual({ n: 1 });
    expect((await call("GET", "/api/teacher/me", undefined, "dinoadmin")).body.admin).toBe(true);
  });

  it("resets a forgotten password by email, once, and signs out everywhere", async () => {
    const token = await signup();
    const unknown = await call("POST", "/api/teacher/forgot", { email: "nobody@school.test" });
    const known = await call("POST", "/api/teacher/forgot", { email: "kim@school.test" });
    expect(unknown.body).toEqual(known.body); // the reply never says whether the address has an account
    await new Promise((r) => setTimeout(r, 50));
    expect(mails).toHaveLength(1);
    const link = /https:\/\/shop\.test\/reset-password\?token=(\S+)/.exec(mails[0]!.text);
    expect(link).toBeTruthy();
    expect((await call("POST", "/api/teacher/reset", { token: link![1], password: "new password 1" })).status).toBe(200);
    expect((await call("POST", "/api/teacher/reset", { token: link![1], password: "new password 2" })).status).toBe(400);
    expect((await call("GET", "/api/teacher/me", undefined, token)).status).toBe(401);
    expect((await call("POST", "/api/teacher/signin", { email: "kim@school.test", password: "new password 1" })).status).toBe(200);
  });
});

describe("licences", () => {
  it("free: one class of 30 pupils; more classes with a plan, and only the first when it ends", async () => {
    const token = await signup();
    const cls = await call("POST", "/api/classes", { name: "10D", settings: null }, token);
    expect(cls.status).toBe(201);
    expect((await call("POST", "/api/sessions", { settings: SETTINGS, live: true, classId: cls.body.id }, token)).status).toBe(201);
    expect((await call("POST", "/api/sessions", { settings: SETTINGS }, token)).status).toBe(201); // a quick class game
    const second = await call("POST", "/api/classes", { name: "11A" }, token);
    expect(second.status).toBe(402);
    expect(second.body.error).toMatch(/free plan has 1 class/);
    // 30 pupils, then the class is full.
    for (let i = 0; i < 30; i++) expect((await call("POST", `/api/class/${cls.body.code}/join`, { name: `Pupil ${i}` })).status).toBe(201);
    const full = await call("POST", `/api/class/${cls.body.code}/join`, { name: "Late" });
    expect(full.status).toBe(409);
    expect(full.body.error).toMatch(/full \(30 pupils\)/);

    // A code: the teacher plan, five classes.
    const boss = await signup("boss@school.test", "Boss");
    const code = (await call("POST", "/api/admin/codes", { count: 1, days: 30 }, boss)).body.codes[0];
    expect((await call("POST", "/api/teacher/redeem", { code }, token)).body.licence).toMatchObject({ plan: "teacher", limits: { classes: 5 } });
    const made = [];
    for (let i = 0; i < 4; i++) made.push((await call("POST", "/api/classes", { name: `C${i}` }, token)).body);
    expect((await call("POST", "/api/classes", { name: "C5" }, token)).status).toBe(402);

    // The code ends: back to free. The oldest class carries on; the others are kept but paused.
    days(31);
    const me = await call("GET", "/api/teacher/me", undefined, token);
    expect(me.body.licence).toMatchObject({ active: false, plan: "free", endedAt: expect.any(String) });
    const list = await call("GET", "/api/classes", undefined, token);
    expect(list.body.classes.find((c: { name: string }) => c.name === "10D")).toMatchObject({ tracking: true });
    expect(list.body.classes.filter((c: { tracking: boolean }) => !c.tracking)).toHaveLength(4);
    const paused = made[0];
    expect((await call("GET", `/api/class/${paused.code}`)).body).toMatchObject({ open: false, tracking: false });
    expect((await call("POST", `/api/class/${paused.code}/join`, { name: "Ana" })).status).toBe(410);
    const refused = await call("POST", "/api/sessions", { settings: SETTINGS, live: true, classId: paused.id }, token);
    expect(refused.status).toBe(402);
    expect(refused.body.error).toMatch(/free plan covers 1 class/);
    expect((await call("GET", `/api/classes/${paused.id}`, undefined, token)).status).toBe(200); // still visible
    // Deleting the first class lets the next one carry on.
    expect((await call("DELETE", `/api/classes/${cls.body.id}`, undefined, token)).status).toBe(204);
    expect((await call("GET", `/api/class/${paused.code}`)).body).toMatchObject({ tracking: true });
  });

  it("lets the admin make school licences for schools paying by invoice", async () => {
    const boss = await signup("boss@school.test", "Boss");
    const kim = await signup();
    expect((await call("POST", "/api/admin/schools", { name: "Hill School", until: "2027-08-31" }, kim)).status).toBe(403);
    const made = await call("POST", "/api/admin/schools", { name: "Hill School", until: "2027-08-31" }, boss);
    expect(made.status).toBe(201);
    expect(made.body.code).toMatch(/^SCH-[A-Z2-9]{6}$/);
    const joined = await call("POST", "/api/teacher/school", { code: made.body.code }, kim);
    expect(joined.body.licence).toMatchObject({
      active: true,
      plan: "school",
      source: "school",
      until: "2027-08-31T23:59:59.999Z",
      renews: false,
      limits: { classes: 20, perSchool: true, history: true, schoolResults: true, analysis: true },
    });
    for (let i = 0; i < 7; i++) expect((await call("POST", "/api/classes", { name: `C${i}` }, kim)).status).toBe(201);
    const list = await call("GET", "/api/admin/schools", undefined, boss);
    expect(list.body.schools).toEqual([expect.objectContaining({ name: "Hill School", code: made.body.code, teachers: 1 })]);
    expect((await call("POST", "/api/admin/schools", { id: made.body.id, until: "2028-08-31" }, boss)).status).toBe(200);
    const licenceAfter = async (n: number) => {
      days(n);
      const t = (await call("POST", "/api/teacher/signin", { email: "kim@school.test", password: "correct horse" })).body.token;
      return (await call("GET", "/api/teacher/me", undefined, t)).body.licence;
    };
    expect(await licenceAfter(300)).toMatchObject({ plan: "school", until: "2028-08-31T23:59:59.999Z" });
    expect(await licenceAfter(400)).toMatchObject({ plan: "free" });
  });

  it("lets the admin make codes that teachers redeem once", async () => {
    const kim = await signup();
    expect((await call("POST", "/api/admin/codes", { count: 1 }, kim)).status).toBe(403);
    const boss = await signup("boss@school.test", "Boss");
    const made = await call("POST", "/api/admin/codes", { count: 2, days: 365, note: "Trial school" }, boss);
    expect(made.status).toBe(201);
    expect(made.body.codes).toHaveLength(2);
    expect(made.body.codes[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    days(10);
    const r = await call("POST", "/api/teacher/redeem", { code: made.body.codes[0].toLowerCase().replace(/-/g, " ") }, kim);
    expect(r.status).toBe(200);
    expect(r.body.licence).toMatchObject({ active: true, plan: "teacher", source: "code", until: "2027-12-13T09:00:00.000Z" });
    expect((await call("POST", "/api/teacher/redeem", { code: made.body.codes[0] }, kim)).status).toBe(409);
    const other = await signup("lee@school.test", "Lee");
    expect((await call("POST", "/api/teacher/redeem", { code: made.body.codes[0] }, other)).status).toBe(410);
    expect((await call("POST", "/api/teacher/redeem", { code: "AAAA-BBBB-CCCC" }, other)).status).toBe(404);

    const list = await call("GET", "/api/admin/codes", undefined, boss);
    expect(list.body.codes.find((c: { code: string }) => c.code === made.body.codes[0])).toMatchObject({ uses: 1, usedBy: "kim@school.test", note: "Trial school" });
    const second = list.body.codes.find((c: { code: string }) => c.code === made.body.codes[1]);
    expect((await call("POST", `/api/admin/codes/${second.id}/revoke`, undefined, boss)).status).toBe(200);
    expect((await call("POST", "/api/teacher/redeem", { code: made.body.codes[1] }, other)).status).toBe(404);
    const teachers = await call("GET", "/api/admin/teachers", undefined, boss);
    expect(teachers.body.teachers).toHaveLength(3);
  });

  it("runs an offer code: first come first served, months from each redemption, then the free plan", async () => {
    const boss = await signup("boss@school.test", "Boss");
    const made = await call("POST", "/api/admin/codes", { code: "welcome-10", months: 3, uses: 2, redeemBy: "2027-01-31", note: "Launch" }, boss);
    expect(made.status).toBe(201);
    expect(made.body.codes).toEqual(["WELCOME10"]);
    expect((await call("POST", "/api/admin/codes", { code: "WELCOME10", months: 1 }, boss)).status).toBe(409);
    expect((await call("POST", "/api/admin/codes", { code: "WELCOME11", count: 2, months: 1 }, boss)).status).toBe(400);
    expect((await call("POST", "/api/admin/codes", { code: "AB", months: 1 }, boss)).status).toBe(400);
    expect((await call("POST", "/api/admin/codes", { months: 0 }, boss)).status).toBe(400);

    // 2026-12-03 + 3 months, counted from the redemption, typed any way.
    let kim = await signup();
    const r = await call("POST", "/api/teacher/redeem", { code: "Welcome 10" }, kim);
    expect(r.body.licence).toMatchObject({ plan: "teacher", source: "code", until: "2027-03-03T09:00:00.000Z" });
    expect((await call("POST", "/api/teacher/redeem", { code: "WELCOME10" }, kim)).status).toBe(409);
    days(5);
    const lee = await signup("lee@school.test", "Lee");
    expect((await call("POST", "/api/teacher/redeem", { code: "WELCOME10" }, lee)).body.licence.until).toBe("2027-03-08T09:00:00.000Z");
    const late = await signup("ana@school.test", "Ana");
    const full = await call("POST", "/api/teacher/redeem", { code: "WELCOME10" }, late);
    expect(full.status).toBe(410);
    expect(full.body.error).toMatch(/places in that offer have gone/);

    const list = await call("GET", "/api/admin/codes", undefined, boss);
    expect(list.body.codes[0]).toMatchObject({ code: "WELCOME10", campaign: true, months: 3, days: null, maxUses: 2, uses: 2, left: 0, note: "Launch" });
    expect(list.body.codes[0].redemptions).toEqual([
      { who: "kim@school.test", at: "2026-12-03T09:00:00.000Z", endsAt: "2027-03-03T09:00:00.000Z" },
      { who: "lee@school.test", at: "2026-12-08T09:00:00.000Z", endsAt: "2027-03-08T09:00:00.000Z" },
    ]);

    // An offer past its use-by date has ended.
    await call("POST", "/api/admin/codes", { code: "SPRING", months: 1, uses: 100, redeemBy: "2026-12-31" }, boss);
    days(30);
    const ended = await call("POST", "/api/teacher/redeem", { code: "SPRING" }, late);
    expect(ended.status).toBe(410);
    expect(ended.body.error).toMatch(/offer has ended/);

    // When the 3 months are up, Kim is back on the free plan.
    days(60);
    kim = (await call("POST", "/api/teacher/signin", { email: "kim@school.test", password: "correct horse" })).body.token;
    expect((await call("GET", "/api/teacher/me", undefined, kim)).body.licence).toMatchObject({ plan: "free", endedAt: "2027-03-03T09:00:00.000Z" });
  });

  it("doesn't let a teacher already paying take a place in an offer", async () => {
    const boss = await signup("boss@school.test", "Boss");
    await call("POST", "/api/admin/codes", { code: "FREE3", months: 3, uses: 10 }, boss);
    const kim = await signup();
    const checkout = await call("POST", "/api/billing/checkout", { plan: "teacher" }, kim);
    await paddle(
      subEvent("subscription.created", {
        id: "sub_09",
        status: "active",
        customer_id: "ctm_09",
        custom_data: checkout.body.customData,
        items: [{ price: { id: "pri_teacher" } }],
        current_billing_period: { starts_at: "2026-12-03T09:00:00Z", ends_at: "2027-12-03T09:00:00Z" },
        scheduled_change: null,
      }),
    );
    const r = await call("POST", "/api/teacher/redeem", { code: "FREE3" }, kim);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/already on a paid plan/);
    expect((await call("GET", "/api/admin/codes", undefined, boss)).body.codes[0]).toMatchObject({ uses: 0, left: 10 });
  });

  it("grants a teacher licence from Paddle's signed webhook, until the paid year ends", async () => {
    let kim = await signup();
    const me = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    const checkout = await call("POST", "/api/billing/checkout", { plan: "teacher" }, kim);
    expect(checkout.body).toEqual({ priceId: "pri_teacher", email: "kim@school.test", customData: { teacher_id: me.id, plan: "teacher" } });

    const data = {
      id: "sub_01",
      status: "active",
      customer_id: "ctm_01",
      custom_data: checkout.body.customData,
      items: [{ price: { id: "pri_teacher" } }],
      current_billing_period: { starts_at: "2026-12-03T09:00:00Z", ends_at: "2027-12-03T09:00:00Z" },
      scheduled_change: null,
    };
    expect((await paddle(subEvent("subscription.created", data), "wrong secret")).status).toBe(401);
    const ev = subEvent("subscription.created", data);
    expect((await paddle(ev)).body).toMatchObject({ result: "created" });
    expect((await paddle(ev)).body).toMatchObject({ duplicate: true });
    let licence = (await call("GET", "/api/teacher/me", undefined, kim)).body.licence;
    expect(licence).toMatchObject({ active: true, source: "teacher", until: "2027-12-03T09:00:00.000Z", renews: true });

    // Cancelled at the end of the year: still licensed until then, then not.
    await paddle(subEvent("subscription.updated", { ...data, scheduled_change: { action: "cancel", effective_at: "2027-12-03T09:00:00Z" } }));
    licence = (await call("GET", "/api/teacher/me", undefined, kim)).body.licence;
    expect(licence).toMatchObject({ active: true, renews: false });
    days(366);
    kim = (await call("POST", "/api/teacher/signin", { email: "kim@school.test", password: "correct horse" })).body.token;
    await paddle(subEvent("subscription.canceled", { ...data, status: "canceled", canceled_at: "2027-12-03T09:00:00Z", current_billing_period: null }));
    licence = (await call("GET", "/api/teacher/me", undefined, kim)).body.licence;
    expect(licence).toMatchObject({ active: false, plan: "free", endedAt: "2027-12-03T09:00:00.000Z" });

    const portal = await call("POST", "/api/billing/portal", undefined, kim);
    expect(portal.body.url).toBe("https://portal.example/abc");
    expect(portalCalls[0]!.url).toBe("https://sandbox-api.paddle.com/customers/ctm_01/portal-sessions");
  });

  it("sells a school licence online, keeping the school's name here, not in Paddle", async () => {
    const kim = await signup();
    expect((await call("GET", "/api/billing/config")).body.plans).toEqual({ teacher: { label: "£20 a year" }, school: { label: "£100 a year" } });
    expect((await call("POST", "/api/billing/checkout", { plan: "school" }, kim)).status).toBe(400); // no name
    const me = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    const checkout = await call("POST", "/api/billing/checkout", { plan: "school", schoolName: "  Hill   School " }, kim);
    expect(checkout.body).toEqual({ priceId: "pri_school", email: "kim@school.test", customData: { teacher_id: me.id, plan: "school" } });
    const data = {
      id: "sub_sch",
      status: "active",
      customer_id: "ctm_02",
      custom_data: checkout.body.customData,
      items: [{ price: { id: "pri_school" } }],
      current_billing_period: { starts_at: "2026-12-03T09:00:00Z", ends_at: "2027-12-03T09:00:00Z" },
      scheduled_change: null,
    };
    expect((await paddle(subEvent("subscription.created", data))).body).toMatchObject({ result: "created" });
    const after = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    expect(after.licence).toMatchObject({ active: true, plan: "school", limits: { classes: 20, perSchool: true } });
    expect(after.school).toMatchObject({ name: "Hill School", owner: true, code: expect.stringMatching(/^SCH-/) });
    // Already in a school licence: no second one.
    expect((await call("POST", "/api/billing/checkout", { plan: "school", schoolName: "Hill School" }, kim)).status).toBe(409);
  });

  it("gives each teacher one 7-day free trial of Teacher Paid, with no card, then the free plan", async () => {
    const kim = await signup();
    const me = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    expect(me.trials).toEqual({ teacher: true, school: true });
    const started = await call("POST", "/api/teacher/trial", { plan: "teacher" }, kim);
    expect(started.status).toBe(200);
    expect(started.body.licence).toMatchObject({
      active: true,
      plan: "teacher",
      trial: true,
      renews: false,
      until: "2026-12-10T09:00:00.000Z",
      limits: { classes: 5, history: true },
    });
    expect(started.body.trials).toEqual({ teacher: false, school: true });
    expect((await call("POST", "/api/teacher/trial", { plan: "teacher" }, kim)).status).toBe(409);
    for (const name of ["10A", "10B", "10C"]) expect((await call("POST", "/api/classes", { name }, kim)).status).toBe(201);
    // The trial has no grace days: the day after, the free plan, and only the first class carries on.
    days(8);
    const after = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    expect(after.licence).toMatchObject({ active: false, plan: "free", trial: false, endedAt: "2026-12-10T09:00:00.000Z" });
    expect(after.trials).toEqual({ teacher: false, school: true });
    expect((await call("POST", "/api/teacher/trial", { plan: "teacher" }, kim)).status).toBe(409);
    const list = (await call("GET", "/api/classes", undefined, kim)).body;
    expect(list.classes.filter((c: { tracking: boolean }) => c.tracking)).toHaveLength(1);
    // A teacher who has paid for the plan before gets no trial of it.
    const lou = await signup("lou@school.test", "Lou");
    const louId = (await call("GET", "/api/teacher/me", undefined, lou)).body.id;
    const data = {
      id: "sub_lou",
      status: "canceled",
      customer_id: "ctm_lou",
      custom_data: { teacher_id: louId, plan: "teacher" },
      items: [{ price: { id: "pri_teacher" } }],
      current_billing_period: { starts_at: "2025-12-03T09:00:00Z", ends_at: "2026-12-03T09:00:00Z" },
      canceled_at: "2026-12-03T09:00:00Z",
    };
    expect((await paddle(subEvent("subscription.created", data))).body).toMatchObject({ result: "created" });
    expect((await call("GET", "/api/teacher/me", undefined, lou)).body.trials).toEqual({ teacher: false, school: true });
  });

  it("gives a 7-day free trial of the School Licence to the school its teacher names, and buying it keeps that school", async () => {
    const kim = await signup();
    expect((await call("POST", "/api/teacher/trial", { plan: "school" }, kim)).status).toBe(400); // no name
    const started = await call("POST", "/api/teacher/trial", { plan: "school", schoolName: " Hill  School " }, kim);
    expect(started.status).toBe(200);
    expect(started.body.licence).toMatchObject({
      plan: "school",
      trial: true,
      renews: false,
      until: "2026-12-10T09:00:00.000Z",
      limits: { classes: 20, analysis: true },
    });
    expect(started.body.school).toMatchObject({ name: "Hill School", owner: true, code: expect.stringMatching(/^SCH-/) });
    expect(started.body.trials).toEqual({ teacher: false, school: false });
    // A colleague joins with the code, and is on the licence for the trial; they can't start their own school trial while in it.
    const lou = await signup("lou@school.test", "Lou");
    const joined = await call("POST", "/api/teacher/school", { code: started.body.school.code }, lou);
    expect(joined.body.licence).toMatchObject({ plan: "school", trial: true });
    expect(joined.body.trials).toEqual({ teacher: false, school: false });
    expect((await call("POST", "/api/teacher/trial", { plan: "school", schoolName: "Other" }, lou)).status).toBe(409);
    expect((await call("POST", "/api/teacher/school", { leave: true }, kim)).body.error).toMatch(/started this school's trial/);
    const cls = await call("POST", "/api/classes", { name: "10A" }, kim);
    expect(cls.status).toBe(201);
    // Only the trial's teacher can buy it for the school, and the school, its code and colleagues carry on.
    expect((await call("POST", "/api/billing/checkout", { plan: "school", schoolName: "Hill School" }, lou)).status).toBe(409);
    const checkout = await call("POST", "/api/billing/checkout", { plan: "school", schoolName: "Hill School" }, kim);
    expect(checkout.status).toBe(200);
    const data = {
      id: "sub_hill",
      status: "active",
      customer_id: "ctm_hill",
      custom_data: checkout.body.customData,
      items: [{ price: { id: "pri_school" } }],
      current_billing_period: { starts_at: "2026-12-05T09:00:00Z", ends_at: "2027-12-05T09:00:00Z" },
      scheduled_change: null,
    };
    days(2);
    expect((await paddle(subEvent("subscription.created", data))).body).toMatchObject({ result: "created" });
    days(10);
    const kimAfter = (await call("GET", "/api/teacher/me", undefined, kim)).body;
    expect(kimAfter.licence).toMatchObject({ plan: "school", trial: false, renews: true, until: "2027-12-05T09:00:00.000Z" });
    expect(kimAfter.school.code).toBe(started.body.school.code);
    expect(kimAfter.school.members).toHaveLength(2);
    expect((await call("GET", "/api/teacher/me", undefined, lou)).body.licence).toMatchObject({ plan: "school", trial: false });
    expect((await call("GET", "/api/classes", undefined, kim)).body.classes[0].tracking).toBe(true);
  });

  it("ends a School Licence trial that isn't bought: everyone back to the free plan", async () => {
    const kim = await signup();
    const started = (await call("POST", "/api/teacher/trial", { plan: "school", schoolName: "Hill School" }, kim)).body;
    const lou = await signup("lou@school.test", "Lou");
    await call("POST", "/api/teacher/school", { code: started.school.code }, lou);
    days(8);
    for (const t of [kim, lou]) expect((await call("GET", "/api/teacher/me", undefined, t)).body.licence).toMatchObject({ active: false, plan: "free" });
    // Kim had the school trial; Lou can still try it, for a school of their own, and Kim can still try Teacher Paid.
    expect((await call("GET", "/api/teacher/me", undefined, kim)).body.trials).toEqual({ teacher: true, school: false });
    expect((await call("GET", "/api/teacher/me", undefined, lou)).body.trials).toEqual({ teacher: true, school: true });
  });

  it("works the licence out from its sources", () => {
    const now = Date.parse("2026-12-03T00:00:00Z");
    const base = { codeEnd: null, subs: [], school: null };
    expect(computeLicence(base, now)).toMatchObject({ active: false, plan: "free", source: "free", until: null, endedAt: null });
    // A renewal webhook a day late doesn't switch a paying teacher off.
    const sub = { plan: "teacher", status: "active", paid_until: "2026-12-02T00:00:00.000Z", cancel_at: null };
    expect(computeLicence({ ...base, subs: [sub] }, now)).toMatchObject({ active: true, plan: "teacher", source: "teacher", limits: { classes: 5 } });
    expect(computeLicence({ ...base, subs: [{ ...sub, status: "past_due", paid_until: "2026-11-20T00:00:00.000Z" }] }, now).active).toBe(false);
    expect(computeLicence({ ...base, codeEnd: "2027-01-01T00:00:00.000Z" }, now)).toMatchObject({ active: true, source: "code" });
  });

  it("checks Paddle signatures", () => {
    const raw = Buffer.from('{"a":1}');
    const ts = 1_700_000_000;
    const h1 = createHmac("sha256", "s").update(`${ts}:{"a":1}`).digest("hex");
    expect(verifyPaddleSignature(`ts=${ts};h1=${h1}`, raw, "s", ts * 1000)).toBe(true);
    expect(verifyPaddleSignature(`ts=${ts};h1=${h1}`, raw, "s", (ts + 3600) * 1000)).toBe(false); // too old: a replay
    expect(verifyPaddleSignature(`ts=${ts};h1=00${h1.slice(2)}`, raw, "s", ts * 1000)).toBe(false);
    expect(verifyPaddleSignature(`ts=${ts};h1=${h1}`, raw, "", ts * 1000)).toBe(false);
  });
});

describe("classes", () => {
  const G1 = "00000000-0000-4000-8000-000000000001";

  it("a teacher starts a live game for a class, and its pupils join with their place in the class", async () => {
    const kim = await signup();
    const cls = (await call("POST", "/api/classes", { name: "10D", settings: null }, kim)).body;
    const ana = (await call("POST", `/api/class/${cls.code}/join`, { name: "Ana" })).body;
    const status = () => call("GET", `/api/class/${cls.code}/pupils/${ana.pupilId}`, undefined, ana.pupilToken);
    expect((await status()).body.liveGame).toBeNull();

    const other = await signup("lee@school.test", "Lee");
    expect((await call("POST", "/api/sessions", { settings: SETTINGS, title: "", live: true, classId: cls.id }, other)).status).toBe(404);
    const game = (await call("POST", "/api/sessions", { settings: SETTINGS, title: "10D lesson", live: true, classId: cls.id }, kim)).body;
    expect(game).toMatchObject({ classId: cls.id, live: true });
    expect((await status()).body.liveGame).toMatchObject({ code: game.code, title: "10D lesson", startedAt: null });

    // Only the class's pupils can join that way; joining twice is the same player.
    expect((await call("POST", `/api/sessions/${game.code}/join`, { classPupilId: ana.pupilId, classPupilToken: "wrong" })).status).toBe(401);
    const p = await call("POST", `/api/sessions/${game.code}/join`, { classPupilId: ana.pupilId, classPupilToken: ana.pupilToken });
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ name: "Ana", seed: null });
    const again = await call("POST", `/api/sessions/${game.code}/join`, { classPupilId: ana.pupilId, classPupilToken: ana.pupilToken });
    expect(again.body.playerId).toBe(p.body.playerId);

    await call("POST", `/api/sessions/${game.code}/start`, undefined, kim);
    expect((await status()).body.liveGame.startedAt).toBeTruthy();
    await call("POST", `/api/sessions/${game.code}/open`, { open: false }, kim);
    expect((await status()).body.liveGame).toBeNull();
  });

  it("pupils join with the code and the teacher tracks every game", async () => {
    const kim = await signup();
    const cls = (await call("POST", "/api/classes", { name: " 10D  materials ", settings: SETTINGS }, kim)).body;
    expect(cls).toMatchObject({ name: "10D materials", code: expect.stringMatching(/^[A-HJ-NP-Z2-9]{6}$/), joining: true, tracking: true, settings: SETTINGS });
    expect((await call("GET", `/api/class/${cls.code}`)).body).toMatchObject({ name: "10D materials", teacher: "Kim L.", open: true, settings: SETTINGS });

    const ana = (await call("POST", `/api/class/${cls.code}/join`, { name: "Ana" })).body;
    const sam = (await call("POST", `/api/class/${cls.code}/join`, {}, "sam")).body;
    expect(sam.name).toBe("Sam T.");
    expect((await call("POST", `/api/class/${cls.code}/join`, {}, "sam")).body.pupilId).toBe(sam.pupilId);

    const play = (p: { pupilId: string; pupilToken: string }, progress: object) =>
      call("POST", `/api/class/${cls.code}/pupils/${p.pupilId}/plays/${G1}`, { settings: SETTINGS, ...progress }, p.pupilToken);
    expect((await play(ana, { money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
    clock += 60_000;
    expect((await play(ana, { money: 125, served: 3, full: 2, finished: true })).status).toBe(200);
    expect((await play({ ...ana, pupilToken: sam.pupilToken }, { money: 125, served: 3, full: 2, finished: true })).status).toBe(401);

    // The free plan: who's in the class, but no pupil history.
    const free = await call("GET", `/api/classes/${cls.id}`, undefined, kim);
    expect(free.body.pupils).toEqual([
      { id: ana.pupilId, name: "Ana", joinedAt: expect.any(String), dino: false },
      { id: sam.pupilId, name: "Sam T.", joinedAt: expect.any(String), dino: true },
    ]);
    expect((await call("GET", `/api/classes/${cls.id}/games`, undefined, kim)).status).toBe(402);
    const noHistory = await call("GET", `/api/classes/${cls.id}/pupils/${ana.pupilId}`, undefined, kim);
    expect(noHistory.status).toBe(402);
    expect(noHistory.body.error).toMatch(/teacher plan/);
    expect((await call("GET", `/api/classes/${cls.id}/analysis`, undefined, kim)).status).toBe(402);

    // The teacher plan (here from a code): each pupil's history, including the games played before.
    const boss = await signup("boss@school.test", "Boss");
    const code = (await call("POST", "/api/admin/codes", { count: 1, days: 30 }, boss)).body.codes[0];
    expect((await call("POST", "/api/teacher/redeem", { code }, kim)).body.licence).toMatchObject({ plan: "teacher", limits: { history: true, analysis: false } });
    const detail = await call("GET", `/api/classes/${cls.id}`, undefined, kim);
    expect(detail.body.pupils).toEqual([
      expect.objectContaining({ name: "Ana", games: 1, served: 3, full: 2, bestDay: 125, dino: false }),
      expect.objectContaining({ name: "Sam T.", games: 0, served: 0, bestDay: null, dino: true }),
    ]);
    const other = await signup("lee@school.test", "Lee");
    expect((await call("GET", `/api/classes/${cls.id}`, undefined, other)).status).toBe(404);

    // Manage pupils: rename, remove (their device's place stops working), stop joining, new code.
    expect((await call("POST", `/api/classes/${cls.id}/pupils/${ana.pupilId}`, { name: "Ana B" }, kim)).body.name).toBe("Ana B");
    const games = await call("GET", `/api/classes/${cls.id}/pupils/${ana.pupilId}`, undefined, kim);
    expect(games.body.games).toEqual([expect.objectContaining({ money: 125, percent: 83, finished: true, settings: SETTINGS, sessionCode: null })]);
    expect(detail.body.pupils[0].money).toBe(125);
    // A game played in a class game keeps its code, and the class lists every pupil's games.
    const G2 = "00000000-0000-4000-8000-000000000002";
    await call(
      "POST",
      `/api/class/${cls.code}/pupils/${ana.pupilId}/plays/${G2}`,
      { settings: SETTINGS, money: 50, served: 1, full: 1, finished: false, session: "abc-def" },
      ana.pupilToken,
    );
    const all = await call("GET", `/api/classes/${cls.id}/games`, undefined, kim);
    expect(all.body.games).toEqual([
      expect.objectContaining({ pupil: "Ana B", money: 50, sessionCode: "ABCDEF" }),
      expect.objectContaining({ pupil: "Ana B", money: 125, sessionCode: null }),
    ]);
    expect((await call("DELETE", `/api/classes/${cls.id}/pupils/${sam.pupilId}`, undefined, kim)).status).toBe(204);
    expect((await call("GET", `/api/class/${cls.code}/pupils/${sam.pupilId}`, undefined, sam.pupilToken)).status).toBe(401);
    await call("POST", `/api/classes/${cls.id}`, { joining: false }, kim);
    expect((await call("POST", `/api/class/${cls.code}/join`, { name: "Late" })).status).toBe(410);
    const renewed = await call("POST", `/api/classes/${cls.id}/code`, undefined, kim);
    expect(renewed.body.code).not.toBe(cls.code);
    expect((await call("GET", `/api/class/${cls.code}`)).status).toBe(404);

    // The free plan has no end: a year on, the class still records games.
    days(400);
    expect((await call("GET", `/api/class/${renewed.body.code}/pupils/${ana.pupilId}`, undefined, ana.pupilToken)).body.class.tracking).toBe(true);
  });
});

describe("homework", () => {
  const G = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const TIMED = { ...SETTINGS, mode: "timed", minutes: 3 };

  it("is set on the teacher plan, played by pupils and listed by who has done it", async () => {
    const kim = await signup();
    const cls = (await call("POST", "/api/classes", { name: "10D", settings: null }, kim)).body;
    const join = async (name: string) => (await call("POST", `/api/class/${cls.code}/join`, { name })).body as { pupilId: string; pupilToken: string };
    const [ana, ben] = [await join("Ana"), await join("Ben")];
    await join("Cleo");
    const status = (p: { pupilId: string; pupilToken: string }) => call("GET", `/api/class/${cls.code}/pupils/${p.pupilId}`, undefined, p.pupilToken);
    const due = new Date(clock + 3 * DAY).toISOString();

    // The free plan has no homework.
    const free = await call("POST", `/api/classes/${cls.id}/homework`, { settings: SETTINGS, dueAt: due }, kim);
    expect(free.status).toBe(402);
    expect(free.body.error).toMatch(/teacher plan/);
    expect((await status(ana)).body.homework).toEqual([]);

    const boss = await signup("boss@school.test", "Boss");
    const code = (await call("POST", "/api/admin/codes", { count: 1, days: 30 }, boss)).body.codes[0];
    expect((await call("POST", "/api/teacher/redeem", { code }, kim)).body.licence.limits.homework).toBe(true);

    expect((await call("POST", `/api/classes/${cls.id}/homework`, { settings: SETTINGS, dueAt: new Date(clock - 1000).toISOString() }, kim)).status).toBe(400);
    expect((await call("POST", `/api/classes/${cls.id}/homework`, { settings: SETTINGS, dueAt: due, games: 0 }, kim)).status).toBe(400);
    const hw = await call("POST", `/api/classes/${cls.id}/homework`, { title: " Timbers  test ", settings: SETTINGS, dueAt: due }, kim);
    expect(hw.status).toBe(201);
    expect(hw.body).toMatchObject({ title: "Timbers test", settings: SETTINGS, games: 1, dueAt: due });
    const other = await signup("lee@school.test", "Lee");
    expect((await call("GET", `/api/classes/${cls.id}/homework`, undefined, other)).status).toBe(404);

    expect((await status(ana)).body.homework).toEqual([
      expect.objectContaining({ id: hw.body.id, title: "Timbers test", status: "not-started", completed: 0, best: null }),
    ]);

    const play = (p: { pupilId: string; pupilToken: string }, game: number, progress: object, settings: object = SETTINGS) =>
      call("POST", `/api/class/${cls.code}/pupils/${p.pupilId}/plays/${G(game)}`, { settings, homework: hw.body.id, ...progress }, p.pupilToken);
    // The game must be the one set.
    expect((await play(ana, 9, { money: 0, served: 0, full: 0, finished: false }, { ...SETTINGS, difficulty: "hard" })).status).toBe(400);

    // Ana plays the whole day; Ben stops after 3 customers; Cleo does nothing.
    await play(ana, 1, { money: 0, served: 0, full: 0, finished: false });
    await play(ben, 2, { money: 0, served: 0, full: 0, finished: false });
    clock += 120_000;
    expect((await play(ana, 1, { money: 350, served: 8, full: 6, finished: true })).status).toBe(200);
    expect((await play(ben, 2, { money: 100, served: 3, full: 2, finished: true })).status).toBe(200);

    let list = await call("GET", `/api/classes/${cls.id}/homework/${hw.body.id}`, undefined, kim);
    expect(list.body.pupils).toEqual([
      expect.objectContaining({ name: "Ana", status: "done", games: 1, completed: 1, best: expect.objectContaining({ money: 350, percent: 88, completed: true }) }),
      expect.objectContaining({ name: "Ben", status: "started", games: 1, completed: 0, best: expect.objectContaining({ money: 100, completed: false }) }),
      expect.objectContaining({ name: "Cleo", status: "not-started", started: false, best: null }),
    ]);
    expect((await call("GET", `/api/classes/${cls.id}/homework`, undefined, kim)).body).toMatchObject({
      pupils: 3,
      homework: [{ id: hw.body.id, counts: { done: 1, doneLate: 0, started: 1, notStarted: 1, late: 0 } }],
    });
    expect((await status(ana)).body.homework[0]).toMatchObject({ status: "done", completed: 1, best: { money: 350, percent: 88 } });
    // A homework game is still one of the pupil's games, and never a class game's.
    const games = (await call("GET", `/api/classes/${cls.id}/pupils/${ana.pupilId}`, undefined, kim)).body.games;
    expect(games).toEqual([expect.objectContaining({ money: 350, sessionCode: null })]);

    // After the due date: Ben and Cleo are late; Ben finishes a day late.
    days(4);
    list = await call("GET", `/api/classes/${cls.id}/homework/${hw.body.id}`, undefined, kim);
    expect(list.body.pupils.map((p: { status: string; started: boolean }) => [p.status, p.started])).toEqual([
      ["done", true],
      ["late", true],
      ["late", false],
    ]);
    await play(ben, 3, { money: 0, served: 0, full: 0, finished: false });
    clock += 60_000;
    await play(ben, 3, { money: 0, served: 5, full: 0, finished: true }); // out of stars counts as the day's end
    list = await call("GET", `/api/classes/${cls.id}/homework/${hw.body.id}`, undefined, kim);
    expect(list.body.pupils[1]).toMatchObject({ name: "Ben", status: "done-late", games: 2, completed: 1 });

    // The due date can move, and the list follows.
    await call("POST", `/api/classes/${cls.id}/homework/${hw.body.id}`, { dueAt: new Date(clock + DAY).toISOString() }, kim);
    list = await call("GET", `/api/classes/${cls.id}/homework/${hw.body.id}`, undefined, kim);
    expect(list.body.pupils.map((p: { status: string }) => p.status)).toEqual(["done", "done", "not-started"]);

    // Deleting homework keeps the pupils' games.
    expect((await call("DELETE", `/api/classes/${cls.id}/homework/${hw.body.id}`, undefined, kim)).status).toBe(204);
    expect((await call("GET", `/api/classes/${cls.id}/homework`, undefined, kim)).body.homework).toEqual([]);
    expect((await call("GET", `/api/classes/${cls.id}/pupils/${ben.pupilId}`, undefined, kim)).body.games).toHaveLength(2);
  });

  it("counts a game against the clock only when it ran for its minutes, and asks for the number of games set", async () => {
    const kim = await signup();
    const boss = await signup("boss@school.test", "Boss");
    const code = (await call("POST", "/api/admin/codes", { count: 1, days: 30 }, boss)).body.codes[0];
    await call("POST", "/api/teacher/redeem", { code }, kim);
    const cls = (await call("POST", "/api/classes", { name: "11B", settings: null }, kim)).body;
    const ana = (await call("POST", `/api/class/${cls.code}/join`, { name: "Ana" })).body;
    const hw = (await call("POST", `/api/classes/${cls.id}/homework`, { settings: TIMED, games: 2, dueAt: new Date(clock + DAY).toISOString() }, kim)).body;
    const play = (game: number, progress: object) =>
      call("POST", `/api/class/${cls.code}/pupils/${ana.pupilId}/plays/${G(game)}`, { settings: TIMED, homework: hw.id, ...progress }, ana.pupilToken);
    const mine = async () => (await call("GET", `/api/class/${cls.code}/pupils/${ana.pupilId}`, undefined, ana.pupilToken)).body.homework[0];

    // Stopped after a minute: recorded, not counted.
    await play(1, { money: 0, served: 0, full: 0, finished: false });
    clock += 60_000;
    await play(1, { money: 50, served: 1, full: 1, finished: true });
    expect(await mine()).toMatchObject({ status: "started", completed: 0 });
    // Two full games of 3 minutes: done.
    for (const g of [2, 3]) {
      await play(g, { money: 0, served: 0, full: 0, finished: false });
      clock += 3 * 60_000;
      await play(g, { money: 200, served: 5, full: 3, finished: true });
      clock += 1000;
    }
    expect(await mine()).toMatchObject({ status: "done", completed: 2, best: { money: 200 } });
  });
});

describe("school licence", () => {
  const G1 = "00000000-0000-4000-8000-000000000001";
  const G2 = "00000000-0000-4000-8000-000000000002";

  it("covers 20 classes across the school, shares every class's results, and gives results by material type", async () => {
    const boss = await signup("boss@school.test", "Boss");
    const school = (await call("POST", "/api/admin/schools", { name: "Hill School", until: "2027-08-31" }, boss)).body;
    const kim = await signup();
    const lee = await signup("lee@school.test", "Lee Park");
    for (const t of [kim, lee]) expect((await call("POST", "/api/teacher/school", { code: school.code }, t)).status).toBe(200);

    // 20 classes between them, then no more for either.
    const kimClass = (await call("POST", "/api/classes", { name: "10D", settings: null }, kim)).body;
    const leeClass = (await call("POST", "/api/classes", { name: "11A", settings: null }, lee)).body;
    for (let i = 0; i < 9; i++) expect((await call("POST", "/api/classes", { name: `K${i}` }, kim)).status).toBe(201);
    for (let i = 0; i < 9; i++) expect((await call("POST", "/api/classes", { name: `L${i}` }, lee)).status).toBe(201);
    const over = await call("POST", "/api/classes", { name: "One more" }, kim);
    expect(over.status).toBe(402);
    expect(over.body.error).toMatch(/20 classes across the school/);
    expect((await call("GET", "/api/classes", undefined, lee)).body).toMatchObject({ counted: 20 });

    // A pupil's games send their answers; answers that don't match the score are refused.
    const ana = (await call("POST", `/api/class/${leeClass.code}/join`, { name: "Ana" })).body;
    const play = (game: string, body: object) =>
      call("POST", `/api/class/${leeClass.code}/pupils/${ana.pupilId}/plays/${game}`, { settings: SETTINGS, ...body }, ana.pupilToken);
    const answers = [
      { j: "bench", m: "oak", c: "timber", o: "full" },
      { j: "bench", m: "mdf", c: "timber", o: "lost" },
      { j: "pan", m: "copper", c: "metal", o: "partial" },
    ];
    expect((await play(G1, { money: 75, served: 3, full: 1, finished: false, answers: answers.slice(0, 2) })).status).toBe(400);
    expect((await play(G1, { money: 100, served: 3, full: 1, finished: false, answers })).status).toBe(400);
    expect((await play(G1, { money: 75, served: 3, full: 1, finished: false, answers: [...answers.slice(0, 2), { ...answers[2], c: "Metal!" }] })).status).toBe(400);
    expect((await play(G1, { money: 75, served: 3, full: 1, finished: false, answers })).status).toBe(200);
    expect((await play(G2, { money: 0, served: 1, full: 0, finished: false, answers: [{ j: "bench", m: "mdf", c: "timber", o: "lost" }] })).status).toBe(200);
    // Older games without answers still count their totals.
    expect((await play("00000000-0000-4000-8000-000000000003", { money: 50, served: 1, full: 1, finished: false })).status).toBe(200);

    // Kim sees every class in the school, and Lee's class read-only.
    const list = await call("GET", "/api/school", undefined, kim);
    expect(list.body).toMatchObject({ school: { name: "Hill School" }, limit: 20 });
    expect(list.body.classes).toHaveLength(20);
    expect(list.body.classes[1]).toMatchObject({ id: leeClass.id, name: "11A", teacher: "Lee Park", mine: false, pupils: 1, games: 3, fullPercent: 40, tracking: true });
    const view = await call("GET", `/api/classes/${leeClass.id}`, undefined, kim);
    expect(view.body.class).toMatchObject({ name: "11A", mine: false, teacher: "Lee Park" });
    expect(view.body.pupils[0]).toMatchObject({ name: "Ana", games: 3 });
    expect((await call("GET", `/api/classes/${leeClass.id}/games`, undefined, kim)).body.games).toHaveLength(3);
    expect((await call("POST", `/api/classes/${leeClass.id}`, { name: "Mine now" }, kim)).status).toBe(403);
    expect((await call("DELETE", `/api/classes/${leeClass.id}`, undefined, kim)).status).toBe(403);
    expect((await call("DELETE", `/api/classes/${leeClass.id}/pupils/${ana.pupilId}`, undefined, kim)).status).toBe(403);
    expect((await call("GET", `/api/classes/${kimClass.id}`, undefined, lee)).body.class.mine).toBe(false);

    // Results by material type, for the class (with each pupil) and the whole school.
    const analysis = (await call("GET", `/api/classes/${leeClass.id}/analysis`, undefined, kim)).body;
    expect(analysis).toMatchObject({ answers: 4, full: 1, partial: 1, lost: 2, fullPercent: 25 });
    expect(analysis.categories).toEqual([
      {
        id: "timber",
        answers: 3,
        full: 1,
        partial: 0,
        lost: 2,
        fullPercent: 33,
        lostPercent: 67,
        hardestJobs: [{ id: "bench", answers: 3, full: 1, partial: 0, lost: 2, fullPercent: 33, lostPercent: 67 }],
        wrongChoices: [{ id: "mdf", times: 2 }],
      },
      expect.objectContaining({ id: "metal", answers: 1, partial: 1, hardestJobs: [expect.objectContaining({ id: "pan" })], wrongChoices: [] }),
    ]);
    expect(analysis.pupils).toEqual([
      { id: ana.pupilId, name: "Ana", categories: { timber: expect.objectContaining({ answers: 3, full: 1 }), metal: expect.objectContaining({ answers: 1 }) } },
    ]);
    const whole = (await call("GET", "/api/school/analysis", undefined, lee)).body;
    expect(whole).toMatchObject({ answers: 4 });
    expect(whole.pupils).toBeUndefined();

    // A teacher outside the school sees none of it.
    const other = await signup("ola@else.test", "Ola");
    expect((await call("GET", `/api/classes/${leeClass.id}`, undefined, other)).status).toBe(404);
    expect((await call("GET", "/api/school", undefined, other)).status).toBe(402);
  });
});

describe("upgrading an existing database", () => {
  it("gives each DINO teacher who started a class game a teacher row and a trial", () => {
    // A database at schema version 2 (before teachers), with two class games by one DINO teacher.
    const file = `${process.env.TMPDIR ?? "/tmp"}/ms-upgrade-${process.pid}-${Date.now()}.db`;
    const seed = new DatabaseSync(file);
    seed.exec(`CREATE TABLE flags (id TEXT PRIMARY KEY, at TEXT NOT NULL, job_id TEXT NOT NULL, mat_id TEXT NOT NULL, prop_id TEXT NOT NULL,
      outcome TEXT NOT NULL, content_version TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', game_id TEXT, checked_at TEXT);
      CREATE TABLE sessions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, owner_sub TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
        settings TEXT NOT NULL, created_at TEXT NOT NULL, closes_at TEXT NOT NULL, closed_at TEXT);
      CREATE TABLE players (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE, token_hash TEXT NOT NULL,
        dino_sub TEXT, name TEXT NOT NULL, joined_at TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, UNIQUE (session_id, dino_sub));
      CREATE TABLE plays (player_id TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE, game_id TEXT NOT NULL, started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL, money INTEGER NOT NULL DEFAULT 0, served INTEGER NOT NULL DEFAULT 0, full INTEGER NOT NULL DEFAULT 0,
        finished INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player_id, game_id));
      INSERT INTO sessions VALUES ('s1', 'ABCDEF', 'dino-t1', '', '{}', '2026-12-02T10:00:00.000Z', '2026-12-02T13:00:00.000Z', NULL);
      INSERT INTO sessions VALUES ('s2', 'ABCDEG', 'dino-t1', '', '{}', '2026-12-02T11:00:00.000Z', '2026-12-02T14:00:00.000Z', NULL);
      PRAGMA user_version = 2;`);
    seed.close();
    const up = openDb(file);
    const t = up.prepare("SELECT id, dino_sub, created_at, trial_ends_at FROM teachers").all() as {
      id: string;
      dino_sub: string;
      created_at: string;
      trial_ends_at: string;
    }[];
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ dino_sub: "dino-t1", created_at: "2026-12-02T10:00:00.000Z" });
    expect(Date.parse(t[0]!.trial_ends_at)).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(up.prepare("SELECT DISTINCT owner_sub FROM sessions").all()).toEqual([{ owner_sub: t[0]!.id }]);
    up.close();
  });
});
