// Sign-in with the school account (AUTH_PROVIDER=ums), against a fake /api/auth.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const GROUPS = [
  { group_id: "g-school", name: "Westfield School", schools: ["Westfield School"] },
  { group_id: "g-home", name: "Noor's own classes", schools: [] },
];
const signedIn = (grp: string) => ({
  state: "signed_in",
  token: "ctx-token",
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  user: { sub: "noor-w", grp, caps: [{ r: "teacher", school: "s1", classes: ["7A"] }], name: "Noor Haddad", group: GROUPS.find((g) => g.group_id === grp)!.name },
  groups: GROUPS,
});

async function ums(page: Page, session: unknown) {
  await page.route("**/config.json", (r) => json(r, { authProvider: "ums", dinoOrigin: "", callbackUrl: "", flags: true, leaderboard: true }));
  await page.route("**/api/auth/session", (r) => json(r, session));
}

test("someone in several groups picks one, then can switch", async ({ page }) => {
  await ums(page, { state: "pick_group", groups: GROUPS });
  let picked = "";
  await page.route("**/api/auth/group", async (r) => {
    picked = JSON.parse(r.request().postData() ?? "{}").group_id;
    return json(r, signedIn(picked));
  });
  await page.goto("/play");
  await expect(page.getByText("Which school or group are you playing for?")).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Westfield School" }).click();
  await expect(page.getByText(/Signed in with your school account as Noor Haddad/)).toBeVisible();
  expect(picked).toBe("g-school");
  await page.getByRole("combobox", { name: "Group" }).selectOption("g-home");
  await expect.poll(() => picked).toBe("g-home");
  await noA11y(page);
});

test("the top bar's Sign In goes straight to the server's sign-in", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.route("**/api/auth/login**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Keycloak</title><h1>Sign in to your school account</h1>" }));
  await page.goto("/pricing");
  await page.getByRole("button", { name: "Sign In / Up" }).click();
  await page.getByRole("navigation", { name: "Site" }).getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to your school account" })).toBeVisible();
  const url = new URL(page.url());
  expect(url.pathname).toBe("/api/auth/login");
  expect(url.searchParams.get("return")).toBe("/pricing");
});

test("Sign in goes to the server's sign-in, and there is no email or password form", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.route("**/api/auth/login**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Keycloak</title><h1>Sign in to your school account</h1>" }));
  await page.goto("/signin");
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await expect(page.getByText(/Forgot password\?/)).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to your school account" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/api/auth/login");
});

test("a sign-in that came back with an error says so", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.goto("/?signin_error=cancelled");
  await expect(page.getByRole("alert")).toHaveText(/Sign-in was cancelled/);
  expect(new URL(page.url()).search).toBe("");
});

test("sign-out asks the server, then goes where it says (Keycloak's end_session)", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  await page.route("**/api/auth/logout", (r) => json(r, { redirect: "/api/fake-keycloak/logout" }));
  await page.route("**/api/fake-keycloak/logout", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Out</title><h1>Signed out</h1>" }));
  await page.goto("/play");
  await page.locator(".account").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
});

test("the top bar has Your profile and Sign out when signed in; Sign out ends the school sign-in", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  let loggedOut = false;
  await page.route("**/api/auth/logout", (r) => {
    loggedOut = true;
    return json(r, { redirect: "/api/fake-keycloak/logout" });
  });
  await page.route("**/api/fake-keycloak/logout", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Out</title><h1>Signed out</h1>" }));
  await page.goto("/pricing");
  const bar = page.getByRole("navigation", { name: "Site" });
  await expect(bar.getByRole("link", { name: "Your profile" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Sign In / Up" })).toHaveCount(0);
  await noA11y(page);
  await bar.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
  expect(loggedOut).toBe(true);
});

test("any page: a sign-in waiting for a group shows the picker and Sign out; an ended sign-in says so", async ({ page }) => {
  await ums(page, { state: "pick_group", groups: GROUPS });
  await page.route("**/api/auth/group", (r) => json(r, signedIn("g-school")));
  await page.goto("/pricing");
  const bar = page.getByRole("navigation", { name: "Site" });
  await expect(bar.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByText("Which school or group are you playing for?")).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Westfield School" }).click();
  await expect(bar.getByRole("link", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText("Which school or group are you playing for?")).toHaveCount(0);

  await page.unroute("**/api/auth/session");
  await page.route("**/api/auth/session", (r) => json(r, { state: "signed_out", ended: true }));
  await page.goto("/pricing");
  await expect(page.getByRole("alert")).toContainText("Your sign-in has ended. Sign in again.");
  await expect(page.getByRole("button", { name: "Sign in again" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Sign In / Up" })).toBeVisible();
});

const PROFILE = {
  account: { email: "sam@school.test", username: "sam.t", displayName: "Sam", locale: "en", status: "active" },
  person: { id: "sam-w", givenName: "Sam", familyName: "Taylor", group: "Westfield School" },
  groups: [{ name: "Westfield School", kind: "school", current: true, schools: ["Westfield School"], roles: ["pupil"] }],
  classes: [{ name: "7A Design", code: "7A-DT", subject: "D&T", yearGroup: "7", academicYear: "2026-27", role: "pupil", school: "Westfield School" }],
};
const DATA = {
  id: "sam-w",
  provider: "ums",
  teacher: null,
  signIns: [{ createdAt: "2026-12-04T08:00:00Z", lastUsedAt: "2026-12-04T09:00:00Z" }],
  classes: [
    {
      className: "7A",
      teacher: "Noor Haddad",
      nameShown: "Sam T.",
      joinedAt: "2026-12-01T08:00:00Z",
      games: [
        {
          startedAt: "2026-12-03T08:00:00Z",
          updatedAt: "2026-12-03T08:10:00Z",
          settings: { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false },
          money: 300,
          served: 8,
          full: 4,
          finished: true,
          completed: true,
          liveGame: null,
          homework: "Woods",
          answers: 8,
        },
      ],
      homework: [{ title: "Woods", games: 2, setAt: "2026-12-01T08:00:00Z", dueAt: "2026-12-08T15:00:00Z", done: 1 }],
    },
  ],
  classGames: [{ code: "K7QM2X", title: "Friday quiz", createdAt: "2026-12-02T08:00:00Z", live: true, nameShown: "Sam T.", joinedAt: "2026-12-02T08:01:00Z", removedByTeacher: false, plays: [] }],
};

test("Your profile shows the school account, the server's data and this device's", async ({ page }) => {
  await ums(page, { ...signedIn("g-school"), user: { ...signedIn("g-school").user, sub: "sam-w", name: "Sam Taylor", caps: [{ r: "pupil", school: "s1", classes: ["7A"] }] } });
  await page.route("**/api/auth/profile", (r) => json(r, PROFILE));
  let auth = "";
  await page.route("**/api/me/data", (r) => {
    auth = r.request().headers().authorization ?? "";
    return json(r, DATA);
  });
  await page.goto("/play");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Your profile" }).click();
  await expect(page.getByRole("heading", { name: "Your profile", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your school account" })).toBeVisible();
  await expect(page.getByText("sam@school.test")).toBeVisible();
  await expect(page.getByRole("cell", { name: "7A Design" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "On this site's server" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Homework: Woods" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Friday quiz" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "On this device" })).toBeVisible();
  expect(auth).toBe("Bearer ctx-token");
  await noA11y(page);
});

test("Your profile never blanks the page on data it doesn't expect", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  await page.route("**/api/auth/profile", (r) => json(r, PROFILE));
  const odd = {
    ...DATA,
    teacher: { name: "Noor Haddad", email: null, createdAt: "2026-12-01T00:00:00Z", trialEndsAt: "2026-12-08T00:00:00Z", lastSeenAt: null, school: null, pendingSchoolName: null,
      plan: { plan_code: "free", plan_name: "Free" }, planCheckedAt: null, linkedToSchoolAccountAt: null, codes: [], classes: [], games: [] },
    classes: [{ ...DATA.classes[0], games: [{ ...DATA.classes[0]!.games[0]!, settings: { mode: "day", minutes: 5, categories: [], difficulty: "unknown", pastPapersOnly: false } }] }],
  };
  await page.route("**/api/me/data", (r) => json(r, odd));
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Your teacher account" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Site" })).toBeVisible();
});

test("Your profile signed out shows only this device", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.goto("/profile");
  await expect(page.getByText(/You're not signed in/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your school account" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "On this device" })).toBeVisible();
  await noA11y(page);
});

// Plans, trials and paying come from UMS (server/billing.mjs), through the app's /api/billing.
const FREE_LIMITS = { classes: 1, perSchool: false, pupilsPerClass: 30, liveGames: true, history: false, schoolResults: false, analysis: false, homework: false, schoolCode: false };
const TEACHER_LIMITS = { ...FREE_LIMITS, classes: 5, history: true, homework: true };
const licence = (plan: "free" | "teacher", trial = false) => ({
  active: plan !== "free",
  plan,
  source: plan,
  until: null,
  renews: false,
  trial,
  limits: plan === "free" ? FREE_LIMITS : TEACHER_LIMITS,
  endedAt: null,
  school: null,
  ums: { planCode: plan === "free" ? "free" : "materials-shop-teacher-paid", planName: null, source: plan === "free" ? "group" : "personal" },
});
const me = (l: unknown) => ({ id: "t1", name: "Noor Haddad", email: null, via: "ums", admin: false, createdAt: "2026-12-01T00:00:00Z", licence: l, school: null });
const billing = (l: ReturnType<typeof licence>, school: Record<string, unknown>) => ({
  enabled: true,
  licence: l,
  teacher: { coveredBySchool: false, trialUsed: false, planCode: l.plan === "teacher" ? "materials-shop-teacher-paid" : null, trial: l.trial },
  school: { canManage: false, trialUsed: false, planCode: "free", trial: false, trialDaysLeft: null, endsAt: null, ...school },
});

test("the pricing page starts a teacher's free trial in UMS, then offers to buy; a teacher who isn't the school's admin is told to ask", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  let l = licence("free");
  await page.route("**/api/teacher/me", (r) => json(r, me(l)));
  await page.route("**/api/billing/status", (r) => json(r, billing(l, {})));
  let trialBody: unknown = null;
  await page.route("**/api/billing/trial", (r) => {
    trialBody = JSON.parse(r.request().postData() ?? "{}");
    l = licence("teacher", true);
    return json(r, billing(l, {}));
  });
  await page.route("**/api/billing/checkout", (r) => json(r, { url: "https://ums.example/billing/checkout?_ptxn=txn_1" }));
  await page.route("https://ums.example/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Checkout</title><h1>Checkout</h1>" }));

  await page.goto("/pricing");
  await expect(page.getByText(/Prices exclude tax, which is added at checkout\. Payments are handled by Paddle, our merchant of record\. 7-day free trial, no card needed\. 14-day full refund\./).first()).toBeVisible();
  await expect(page.getByText(/Ask your school admin/)).toBeVisible();
  const card = (name: string) => page.locator(".plans > li").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(card("Teacher Free").getByText("Your plan", { exact: true })).toBeVisible();
  await expect(page.locator(".current-plan")).toHaveCount(1);
  await noA11y(page);
  await page.getByRole("button", { name: "Start the free trial of Teacher Paid" }).click();
  await expect(page.getByText("Your free trial is on.")).toBeVisible();
  await expect(card("Teacher Paid").getByText("Your plan: free trial")).toBeVisible();
  await expect(page.locator(".current-plan")).toHaveCount(1);
  expect(trialBody).toEqual({ plan: "teacher" });
  await expect(page.getByRole("button", { name: "Start the free trial of Teacher Paid" })).toHaveCount(0);
  await noA11y(page);
  await page.getByRole("button", { name: "Buy now Teacher Paid" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
});

test("a school's admin sees the School Licence trial; a teacher covered by the school's licence is told so", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  const l = licence("free");
  await page.route("**/api/teacher/me", (r) => json(r, me(l)));
  let status = billing(l, { canManage: true });
  await page.route("**/api/billing/status", (r) => json(r, status));
  await page.goto("/pricing/school-licence");
  await expect(page.getByRole("button", { name: "Start the free trial of the School Licence" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy for your school the School Licence" })).toBeVisible();
  await noA11y(page);

  status = { ...billing(l, { canManage: false }), teacher: { coveredBySchool: true, trialUsed: false, planCode: null, trial: false } };
  await page.goto("/pricing/teacher-paid");
  await expect(page.getByText("Covered by your school")).toBeVisible();
});
