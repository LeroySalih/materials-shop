// Without an account nothing about the player is kept (docs/DATA-RULES.md): flags take a fixed
// reason, scores last for the visit and can be saved to and opened from a file, and only the game
// settings stay in the browser's storage.
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function config(page: Page, cfg: Record<string, unknown>, session: unknown = { state: "signed_out" }) {
  await page.route("**/config.json", (r) => json(r, cfg));
  await page.route("**/api/auth/session", (r) => json(r, session));
}

const teacherSession = {
  state: "signed_in",
  token: "ctx-token",
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  user: { sub: "noor-w", grp: "g-school", caps: [{ r: "teacher", school: "s1", classes: [] }], name: "Noor Haddad", group: "Westfield School" },
  groups: [],
};
const freeLicence = { active: false, plan: "none", source: "none", until: null, renews: false, trial: false, limits: { classes: 0, perSchool: false, pupilsPerClass: 30, liveGames: false, history: false, schoolResults: false, analysis: false, homework: false, schoolCode: false }, endedAt: null, school: null };

test("a player flags an answer with a reason from a list, and a teacher sees and checks it", async ({ page }) => {
  await config(page, { flags: true, leaderboard: true });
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
    if (req.headers()["authorization"] !== "Bearer ctx-token") return json(r, { error: "no" }, 401);
    return json(r, { flags: stored });
  });

  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await page.getByRole("button", { name: "Flag this answer" }).click();
  await expect(page.getByRole("textbox")).toHaveCount(0); // nothing to type
  await expect(page.getByRole("button", { name: "Send flag" })).toBeDisabled();
  await page.getByLabel("The reason given for this material is wrong").check();
  await noA11y(page);
  await page.getByRole("button", { name: "Send flag" }).click();
  await expect(page.getByText(/You flagged this answer/)).toBeVisible();
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ reason: "wrong-reason", contentVersion: expect.any(String) });
  expect(stored[0]).not.toHaveProperty("comment");

  // A teacher, signed in with their school account, sees it.
  await page.unroute("**/api/auth/session");
  await page.route("**/api/auth/session", (r) => json(r, teacherSession));
  await page.route("**/api/teacher/me", (r) => json(r, { id: "t", name: "Noor Haddad", via: "ums", admin: false, createdAt: "2026-12-03T09:00:00.000Z", licence: freeLicence, school: null }));
  await page.route("**/api/classes", (r) => json(r, { classes: [], licence: freeLicence }));
  await page.route("**/api/teacher/ums-classes", (r) => json(r, { classes: [] }));
  await page.goto("/teacher/flags");
  await expect(page.getByText("1 flag waiting to be checked.")).toBeVisible();
  await expect(page.getByText("The reason given for this material is wrong: 1")).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Mark as checked" }).click();
  await expect(page.getByText("Nothing waiting to be checked.")).toBeVisible();
  expect(checked).toEqual(["/api/flags/00000000-0000-4000-8000-000000000001/checked"]);
});

test("the flag button is hidden when the deployment has no flags service", async ({ page }) => {
  await config(page, { flags: false });
  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await expect(page.getByRole("button", { name: "Next customer" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Flag this answer" })).toHaveCount(0);
});

test("a guest's scores last for the visit, are saved to a file and opened again; only settings stay in the browser", async ({ page }) => {
  await config(page, { flags: false });
  await page.goto("/play?seed=7");
  await expect(page.getByRole("button", { name: "Save my progress to a file" })).toBeDisabled();
  await page.getByRole("button", { name: "Open the shop" }).click();
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await page.getByRole("button", { name: "End game" }).click();
  await page.getByRole("button", { name: "Back to the start" }).click();

  // The browser's storage holds the settings and nothing else.
  const stored = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
  expect(Object.keys(stored)).toEqual(["materials-shop.v3"]);
  expect(Object.keys(JSON.parse(stored["materials-shop.v3"]!))).toEqual(["settings"]);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save my progress to a file" }).click();
  const file = await (await download).path();
  const saved = JSON.parse(readFileSync(file, "utf8"));
  expect(saved.kind).toBe("materials-shop-progress");
  expect(saved.history).toHaveLength(1);

  // A new visit starts empty; opening the file brings the progress back.
  await page.reload();
  await page.goto("/profile");
  await expect(page.getByText("No games this visit yet.")).toBeVisible();
  await page.goto("/play");
  await page.getByLabel("Progress file").setInputFiles(file);
  await expect(page.getByText("Your progress is back.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save my progress to a file" })).toBeEnabled();
  await noA11y(page);

  await page.getByLabel("Progress file").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(page.getByRole("alert")).toContainText("isn't a Materials Shop progress file");
});
