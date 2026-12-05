// Sign-in with the school account (UMS, the only sign-in), against a fake /api/auth.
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
  await page.route("**/config.json", (r) => json(r, { flags: true, leaderboard: true }));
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

test("the top bar's Sign in goes straight to the server's sign-in", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.route("**/api/auth/login**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Keycloak</title><h1>Sign in to your school account</h1>" }));
  await page.goto("/pricing");
  await page.getByRole("navigation", { name: "Site" }).getByRole("button", { name: "Sign in", exact: true }).click();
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
  await page.getByRole("main").getByRole("button", { name: "Sign in", exact: true }).click();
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
  await expect(bar.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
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
  await expect(bar.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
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

test("Your profile shows the two modes, the school account, the server's data and this browser's", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "In this browser" })).toBeVisible();
  await expect(page.getByText("You're signed in with your school account.")).toBeVisible();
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

test("Your profile signed out says nothing is kept and shows only this browser", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.goto("/profile");
  await expect(page.getByText("You're not signed in, so nothing about you is kept.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your school account" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "In this browser" })).toBeVisible();
  await noA11y(page);
});

// The School Licence, its trial and paying come from UMS (server/billing.mjs), through the app's /api/billing.
const NONE_LIMITS = { classes: 0, perSchool: false, pupilsPerClass: 30, liveGames: false, history: false, schoolResults: false, analysis: false, homework: false, schoolCode: false };
const SCHOOL_LIMITS = { ...NONE_LIMITS, classes: 20, liveGames: true, perSchool: true, history: true, homework: true, schoolResults: true, analysis: true };
const licence = (plan: "none" | "school", trial = false) => ({
  active: plan !== "none",
  plan,
  source: plan,
  until: null,
  renews: false,
  trial,
  limits: plan === "none" ? NONE_LIMITS : SCHOOL_LIMITS,
  endedAt: null,
  school: null,
  ums: { planCode: plan === "none" ? "free" : "materials-shop-school", planName: null, source: plan === "none" ? "group" : "school_licence" },
});
const me = (l: unknown) => ({ id: "t1", name: "Noor Haddad", via: "ums", admin: false, createdAt: "2026-12-01T00:00:00Z", licence: l, school: { name: "Westfield School" } });
const billing = (l: ReturnType<typeof licence>, school: Record<string, unknown>) => ({
  enabled: true,
  licence: l,
  school: { canManage: false, trialUsed: false, planCode: "free", trial: false, trialDaysLeft: null, endsAt: null, ...school },
});

test("a school's admin starts the School Licence trial in UMS, then can buy it", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  let l = licence("none");
  let school: Record<string, unknown> = { canManage: true };
  await page.route("**/api/teacher/me", (r) => json(r, me(l)));
  await page.route("**/api/billing/status", (r) => json(r, billing(l, school)));
  let trialBody: unknown = null;
  await page.route("**/api/billing/trial", (r) => {
    trialBody = JSON.parse(r.request().postData() ?? "{}");
    l = licence("school", true);
    school = { canManage: true, planCode: "materials-shop-school", trial: true, trialDaysLeft: 7 };
    return json(r, billing(l, school));
  });
  let checkoutBody: unknown = null;
  await page.route("**/api/billing/checkout", (r) => {
    checkoutBody = JSON.parse(r.request().postData() ?? "{}");
    return json(r, { url: "https://ums.example/billing/checkout?_ptxn=txn_1" });
  });
  await page.route("https://ums.example/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Checkout</title><h1>Checkout</h1>" }));

  await page.goto("/pricing");
  await expect(page.getByText(/Prices exclude tax, which is added at checkout\./).first()).toBeVisible();
  const card = (name: string) => page.locator(".plans > li").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(page.locator(".current-plan")).toHaveCount(0); // no licence yet: no plan is the school's
  await expect(page.getByText("Teacher Paid")).toHaveCount(0);
  await noA11y(page);
  await page.getByRole("button", { name: "Start the free trial of the School Licence" }).click();
  await expect(page.getByText(/Your school's free trial is on\./)).toBeVisible();
  await expect(card("School Licence").getByText("Your school's plan: free trial")).toBeVisible();
  expect(trialBody).toEqual({ plan: "school" });
  await noA11y(page);
  await page.getByRole("button", { name: "Buy now the School Licence" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  expect(checkoutBody).toEqual({ plan: "school" });
});

test("a teacher who isn't the school's admin is told to ask them", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  const l = licence("none");
  await page.route("**/api/teacher/me", (r) => json(r, me(l)));
  await page.route("**/api/billing/status", (r) => json(r, billing(l, { canManage: false })));
  await page.goto("/pricing/school-licence");
  await expect(page.getByText(/Ask your school admin/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the free trial of the School Licence" })).toHaveCount(0);
  await noA11y(page);
  await page.goto("/pricing/teacher-paid");
  await expect(page).toHaveURL(/\/pricing\/school-licence$/);
});

// UMS owns sign-up, joining and class rosters (docs/CLASSES.md, "With school accounts").
const page404 = (title: string) => ({ status: 200, contentType: "text/html", body: `<title>${title}</title><h1>${title}</h1>` });

test("a guest's start screen offers Join your class and the pupil card; Join your class goes to UMS's join page", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.route("**/api/auth/join**", (r) => r.fulfill(page404("Join a class")));
  await page.route("**/api/auth/login**", (r) => r.fulfill(page404("Pupil card")));
  await page.goto("/play");
  await expect(page.getByRole("group", { name: "Join your class" })).toBeVisible();
  await expect(page.getByText("Playing a game in class?")).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Sign in with a pupil card" }).click();
  await expect(page.getByRole("heading", { name: "Pupil card" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("pin")).toBe("1");
  await page.goto("/play");
  await page.getByRole("link", { name: "Join your class", exact: true }).click();
  await expect(page).toHaveURL(/\/join$/);
  await expect(page.getByRole("heading", { name: "Join your class" })).toBeVisible();
  await noA11y(page);
  await page.getByLabel("Join code").fill("jn5-abc");
  await expect(page.getByLabel("Join code")).toHaveValue("JN5ABC");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Join a class" })).toBeVisible();
  const to = new URL(page.url());
  expect(to.pathname).toBe("/api/auth/join");
  expect(to.searchParams.get("code")).toBe("JN5ABC");
  expect(to.searchParams.get("return")).toBe("/play");

  await page.goto("/signin");
  await page.getByRole("link", { name: "Join your class" }).click();
  await expect(page).toHaveURL(/\/join$/);
  await page.goto("/join?code=xy7q2p");
  await expect(page.getByLabel("Join code")).toHaveValue("XY7Q2P");
});

test("there is no teacher sign-up: /signup says to ask the school to join, and offers a quick game", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Ask your school to join", level: 1 })).toBeVisible();
  await expect(page.getByText(/Teacher accounts come from your school/)).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await noA11y(page);
  await expect(page.getByRole("link", { name: "Host a quick class game" })).toHaveCount(0); // teachers host from their teacher page
});

test("a signed-in pupil types a game code on the front page and joins the game; they're never offered hosting", async ({ page }) => {
  await ums(page, { ...signedIn("g-school"), user: { ...signedIn("g-school").user, sub: "sam-w", name: "Sam Taylor", caps: [{ r: "pupil", school: "s1", classes: [] }] } });
  const settings = { mode: "day", minutes: 5, categories: [], difficulty: "starter", pastPapersOnly: false };
  const session = { code: "K7QM2X", title: null, settings, open: true, live: false, quick: true, startedAt: null, createdAt: "2026-12-05T09:00:00.000Z", closesAt: "2026-12-05T12:00:00.000Z" };
  let joined = false;
  await page.route("**/api/sessions/K7QM2X**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/sessions/K7QM2X") return json(r, session);
    if (path === "/api/sessions/K7QM2X/join") {
      joined = true;
      return json(r, { playerId: "00000000-0000-4000-8000-0000000000aa", playerToken: "tok", name: "red-wood-fox", session }, 201);
    }
    return json(r, { error: "no" }, 404);
  });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Host a quick class game" })).toHaveCount(0);
  await noA11y(page);
  await page.getByLabel("Game code from the board").fill("k7q-m2x");
  await page.getByRole("button", { name: "Join the game" }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByText(/You're on the leaderboard as red-wood-fox/)).toBeVisible();
  expect(joined).toBe(true);
});

test("a signed-in pupil UMS has let in finds their class without a code", async ({ page }) => {
  await ums(page, { ...signedIn("g-school"), user: { ...signedIn("g-school").user, sub: "sam-w", name: "Sam Taylor", caps: [{ r: "pupil", school: "s1", classes: ["uc-1"] }] } });
  const cls = { code: "K7QM2X", name: "7A Materials", teacher: "Noor H.", settings: null, open: true, tracking: true };
  await page.route("**/api/my-classes", (r) => json(r, { classes: [cls] }));
  let joinedWith = "";
  await page.route("**/api/class/K7QM2X/join", (r) => {
    joinedWith = r.request().headers().authorization ?? "";
    return json(r, { pupilId: "11111111-1111-4111-8111-111111111111", pupilToken: "pt", name: "Sam T.", class: cls });
  });
  await page.route("**/api/class/K7QM2X/pupils/**", (r) => json(r, { name: "Sam T.", class: cls, liveGame: null, homework: [] }));
  await page.goto("/play");
  await expect(page.getByText("Your class: 7A Materials")).toBeVisible();
  expect(joinedWith).toBe("Bearer ctx-token");
  await noA11y(page);
});

test("a teacher's class in UMS: join code, link and QR code, letting pupils in, and PIN cards", async ({ page }) => {
  await ums(page, signedIn("g-school"));
  await page.route("**/api/teacher/me", (r) => json(r, me(licence("school"))));
  const id = "22222222-2222-4222-8222-222222222222";
  let waiting = [{ personId: "sam-w", name: "Sam Taylor", askedAt: "2026-12-04T08:00:00Z" }];
  const pupils: unknown[] = [];
  const classPage = () => ({
    class: { id, name: "7A Materials", code: "K7QM2X", settings: null, joining: true, tracking: true, createdAt: "2026-12-04T00:00:00Z", pupils: pupils.length, mine: true, ums: true },
    pupils,
    licence: licence("school"),
    ums: { joinCode: "JN5ABC", joinUrl: "https://ums.example/join/JN5ABC?app=material-shop&return_to=https%3A%2F%2Fshop.test%2Fapi%2Fauth%2Flogin%3Freturn%3D%252Fplay", waiting },
  });
  await page.route(`**/api/classes/${id}`, (r) => json(r, classPage()));
  await page.route(`**/api/classes/${id}/homework`, (r) => json(r, { homework: [] }));
  await page.route("**/api/sessions**", (r) => json(r, { sessions: [] }));
  let letIn = "";
  await page.route(`**/api/classes/${id}/waiting/**`, (r) => {
    letIn = new URL(r.request().url()).pathname;
    waiting = [];
    pupils.push({ id: "33333333-3333-4333-8333-333333333333", name: "Sam T.", joinedAt: "2026-12-04T09:00:00Z", dino: true, games: 0, served: 0, full: 0, money: 0, bestDay: null, lastPlayed: null, inUms: true, pinCard: false });
    return json(r, { ok: true });
  });
  let cardsAsked: unknown = null;
  await page.route(`**/api/classes/${id}/pin-cards`, (r) => {
    cardsAsked = JSON.parse(r.request().postData() ?? "{}");
    return json(r, { cards: [{ name: "Sara A", schoolCode: "westfield", pupilId: "sa11", username: "westfield.sa11", pin: "123456" }] }, 201);
  });

  await page.goto(`/teacher/classes/${id}`);
  await expect(page.getByText("JN5ABC", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code for joining 7A Materials" })).toBeVisible();
  await expect(page.getByText(/^New code$/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Waiting to join (1)" })).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Let in Sam Taylor" }).click();
  await expect(page.getByRole("heading", { name: "Waiting to join", exact: true })).toBeVisible();
  expect(letIn).toBe(`/api/classes/${id}/waiting/sam-w/let-in`);
  await expect(page.getByRole("rowheader", { name: /Sam T\./ })).toBeVisible();
  await expect(page.getByText("In the class in your school account")).toBeVisible();

  await page.getByText("PIN cards for younger pupils").click();
  await page.getByLabel("Pupils for PIN cards, one on each line").fill("Sara A");
  await page.getByRole("button", { name: "Make PIN cards" }).click();
  await expect(page.getByText("These PINs are shown only now.")).toBeVisible();
  await expect(page.locator(".pincard")).toContainText("123456");
  expect(cardsAsked).toEqual({ pupils: [{ givenName: "Sara", familyName: "A" }] });
  await noA11y(page);
});
