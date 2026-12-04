// Sign-in with DINO and the completion callback, against a fake DINO and a fake results server.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const DINO = "https://dino.test";
const RESULTS = "https://results.test/materials-shop";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const b64url = (s: string) => Buffer.from(s).toString("base64url");
function fakeJwt(roles: string[]): string {
  const claims = { sub: "pupil-123", roles, exp: Math.floor(Date.now() / 1000) + 900, aud: "materials_shop", token_use: "user" };
  return `${b64url(JSON.stringify({ alg: "RS256", typ: "at+jwt" }))}.${b64url(JSON.stringify(claims))}.sig`;
}

async function json(route: Route, body: unknown, status = 200) {
  if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
  return route.fulfill({ status, headers: { ...CORS, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/** Serves config.json and a fake results endpoint; returns the posts the endpoint received. */
async function fakeServers(page: Page, config: Record<string, string | boolean>) {
  const posts: { auth: string | null; body: Record<string, unknown> }[] = [];
  await page.route("**/config.json", (r) => json(r, config));
  await page.route(`${RESULTS}**`, async (r) => {
    if (r.request().method() === "POST") posts.push({ auth: r.request().headers()["authorization"] ?? null, body: r.request().postDataJSON() });
    return json(r, { ok: true });
  });
  return posts;
}

async function fakeDino(page: Page, roles: string[]) {
  const token = fakeJwt(roles);
  const seen: { tokenForm?: URLSearchParams; authorize?: URL } = {};
  await page.route(`${DINO}/oauth/authorize**`, (r) => {
    const u = new URL(r.request().url());
    seen.authorize = u;
    const back = new URL(u.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "code-1");
    back.searchParams.set("state", u.searchParams.get("state")!);
    return r.fulfill({ status: 302, headers: { Location: back.toString() } });
  });
  await page.route(`${DINO}/oauth/token`, (r) => {
    if (r.request().method() === "POST") seen.tokenForm = new URLSearchParams(r.request().postData() ?? "");
    return json(r, { access_token: token, refresh_token: "refresh-1", expires_in: 900, token_type: "Bearer" });
  });
  await page.route(`${DINO}/oauth/userinfo`, (r) => json(r, { sub: "pupil-123", roles, name: "Sam" }));
  await page.route(`${DINO}/oauth/revoke`, (r) => json(r, {}));
  await page.route(`${DINO}/oauth/jwks`, (r) => json(r, { keys: [] }));
  return { token, seen };
}

/** A DINO teacher's account on this site (the teacher page needs one). */
async function fakeTeacherAccount(page: Page) {
  const licence = { active: false, plan: "free", source: "free", until: null, renews: false, limits: { classes: 1, perSchool: false, pupilsPerClass: 30, history: false, schoolResults: false, analysis: false }, endedAt: null, school: null };
  await page.route("**/api/teacher/me", (r) => json(r, { id: "t", name: "Sam", email: null, via: "dino", admin: false, createdAt: "2026-12-03T09:00:00.000Z", licence, school: null }));
  await page.route("**/api/classes", (r) => json(r, { classes: [], licence }));
}

async function playDay(page: Page) {
  await page.getByRole("button", { name: "Open the shop" }).click();
  for (let i = 0; i < 8; i++) {
    await page.locator(".mat").first().click();
    await page.locator(".reason").first().click();
    const next = page.getByRole("button", { name: /Next customer|Close the shop/ });
    const closing = (await next.textContent())?.includes("Close");
    await next.click();
    if (closing) break;
  }
  await expect(page.getByRole("heading", { name: /End of the day|closed early/ })).toBeVisible();
}

test("a pupil signs in with DINO and the result is sent with their token", async ({ page }) => {
  const posts = await fakeServers(page, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: RESULTS });
  const { token, seen } = await fakeDino(page, ["pupil"]);

  await page.goto(`/signin?next=${encodeURIComponent("/play?seed=7")}`);
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page.getByText("Signed in with DINO as Sam.")).toBeVisible();
  await expect(page).toHaveURL(/\/play\?seed=7$/); // a pupil goes on to the game
  expect(seen.authorize?.searchParams.get("code_challenge_method")).toBe("S256");
  expect(seen.tokenForm?.get("grant_type")).toBe("authorization_code");
  expect(seen.tokenForm?.get("code")).toBe("code-1");
  expect(seen.tokenForm?.get("code_verifier")?.length).toBeGreaterThan(42);
  await expect(page.getByRole("group", { name: /Teacher settings/ })).toHaveCount(0);

  await playDay(page);
  await expect(page.getByText("Your result has been sent to your teacher.")).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]?.auth).toBe(`Bearer ${token}`);
  expect(posts[0]?.body).toMatchObject({ schema: "materials-shop/result@1", mode: "day", served: expect.any(Number) });
  expect(JSON.stringify(posts[0]?.body)).not.toContain("Sam");
});

test("a guest's result stays on the device", async ({ page }) => {
  const posts = await fakeServers(page, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: RESULTS });
  await page.goto("/play?seed=7");
  await expect(page.getByRole("button", { name: "Sign In / Up" })).toBeVisible();
  await expect(page.getByText(/play as a guest/)).toHaveCount(0); // the top bar's Sign in is the only one
  await playDay(page);
  await expect(page.locator(".sent")).toHaveCount(0);
  expect(posts).toHaveLength(0);
});

test("a game opened with a startup token sends the result with that token", async ({ page }) => {
  const posts = await fakeServers(page, { dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: RESULTS });
  await page.goto("/play?seed=7#token=class-token-9");
  await expect(page).not.toHaveURL(/token=/);
  await expect(page.getByText(/opened this from your teacher's link/)).toBeVisible();
  await playDay(page);
  await expect(page.getByText("Your result has been sent to your teacher.")).toBeVisible();
  expect(posts[0]?.auth).toBe("Bearer class-token-9");
});

test("a result that can't be sent is queued and sent later", async ({ page }) => {
  let up = false;
  const posts: string[] = [];
  await page.route("**/config.json", (r) => json(r, { dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: RESULTS }));
  await page.route(`${RESULTS}**`, (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS });
    if (!up) return r.fulfill({ status: 503, headers: CORS });
    posts.push(r.request().postData() ?? "");
    return json(r, { ok: true });
  });
  await page.goto("/play?seed=7#token=class-token-9");
  await playDay(page);
  await expect(page.getByText(/saved and will be sent/)).toBeVisible();
  up = true;
  await page.getByRole("button", { name: "Back to the start" }).click();
  await page.reload();
  await expect.poll(() => posts.length).toBe(1);
});

test("a teacher can set this device's callback URL", async ({ page }) => {
  await fakeServers(page, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: "" });
  await fakeDino(page, ["teacher"]);
  await fakeTeacherAccount(page);
  await page.goto("/teacher");
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page).toHaveURL(/\/teacher$/);
  await page.getByText("Settings for this device").click();
  const field = page.getByLabel(/callback URL/);
  await field.fill("http://insecure.example");
  await expect(page.getByText("Use an https:// address.")).toBeVisible();
  await field.fill(RESULTS);
  await field.blur();
  await page.reload();
  await expect(page.getByLabel(/callback URL/)).toHaveValue(RESULTS);
  await page.getByRole("link", { name: "Play" }).click();
  await expect(page.getByText(/Your results go to your teacher/)).toBeVisible();
});

test("a pupil flags an answer, and a teacher sees and checks it", async ({ page }) => {
  await fakeServers(page, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: "", flags: true });
  const stored: Record<string, unknown>[] = [];
  const checked: string[] = [];
  await page.route("**/api/flags**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && path === "/api/flags") {
      stored.push({ ...req.postDataJSON(), id: "00000000-0000-4000-8000-000000000001", at: "2026-12-02T10:00:00.000Z", checkedAt: null });
      return json(r, { id: "x" }, 201);
    }
    if (req.method() === "POST") {
      checked.push(path);
      return json(r, { ok: true });
    }
    if (req.headers()["authorization"] !== `Bearer ${teacherToken}`) return json(r, { error: "no" }, 401);
    return json(r, { flags: stored });
  });
  const { token: teacherToken } = await fakeDino(page, ["teacher"]);
  await fakeTeacherAccount(page);

  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await page.getByRole("button", { name: "Flag this answer" }).click();
  await page.getByLabel(/got this one wrong/).fill("I think this should score full marks");
  await page.getByRole("button", { name: "Send flag" }).click();
  await expect(page.getByText(/You flagged this answer/)).toBeVisible();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ comment: "I think this should score full marks", contentVersion: expect.any(String) });

  await page.getByRole("button", { name: "End game" }).click();
  await page.getByRole("button", { name: "Back to the start" }).click();
  await page.getByRole("button", { name: "Sign In / Up" }).click();
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Sign In", exact: true }).click();
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page).toHaveURL(/\/teacher$/);
  await page.getByRole("button", { name: "Flagged answers" }).click();
  await expect(page.getByText("1 flag waiting to be checked.")).toBeVisible();
  await expect(page.getByText("“I think this should score full marks”")).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page.getByText("Nothing waiting to be checked.")).toBeVisible();
  expect(checked).toEqual(["/api/flags/00000000-0000-4000-8000-000000000001/checked"]);
});

test("the flag button is hidden when the deployment has no flags service", async ({ page }) => {
  await fakeServers(page, { dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: "" });
  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await expect(page.getByRole("button", { name: "Next customer" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Flag this answer" })).toHaveCount(0);
});

test("sign-in explains a wrong DINO address instead of doing nothing", async ({ page, baseURL }) => {
  await fakeServers(page, { dinoOrigin: baseURL!, dinoClientId: "materials_shop", callbackUrl: "" });
  await page.goto("/signin");
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page.getByRole("alert")).toContainText("this game's own address");
  await expect(page).toHaveURL(/\/signin$/);
});

test("sign-in says when DINO can't be reached", async ({ page }) => {
  await fakeServers(page, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: "" });
  await page.route(`${DINO}/**`, (r) => r.abort());
  await page.goto("/signin");
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't reach DINO at https://dino.test");
  await expect(page.getByRole("button", { name: "Sign in with DINO" })).toBeEnabled();
});
