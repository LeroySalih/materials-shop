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

test("Sign in goes to the server's sign-in, and there is no email or password form", async ({ page }) => {
  await ums(page, { state: "signed_out" });
  await page.route("**/api/auth/login**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Keycloak</title><h1>Sign in to your school account</h1>" }));
  await page.goto("/");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Sign in" }).click();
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
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Signed out" })).toBeVisible();
});
