// Teachers, licences and classes, against the real API (server/, started by playwright.config.ts
// with a fresh database). Paddle is off here: paying is covered by tests/subscriptions-api.test.ts.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const config = (page: Page) =>
  page.route("**/config.json", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: "", leaderboard: true }) }),
  );

async function signUp(page: Page, email: string, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teacher sign-in" }).click();
  await page.getByRole("button", { name: "New teacher? Start a free trial" }).click();
  await page.getByLabel(/Your name/).fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/Password/).fill("a good password");
  await page.getByRole("button", { name: "Start my free trial" }).click();
  await expect(page.getByRole("heading", { name: `Teacher area: ${name}` })).toBeVisible();
}

test("a teacher starts a trial, makes a class, and sees a pupil who joined and played", async ({ page, browser }, info) => {
  await config(page);
  const email = `kim-${info.project.name}-${Date.now()}@e2e.test`;
  await signUp(page, email, "Kim Lee");
  await expect(page.getByText(/Free trial: 30 days left/)).toBeVisible();
  await noA11y(page);

  await page.getByLabel(/Class name/).fill("10D materials");
  await page.getByRole("button", { name: "Make the class" }).click();
  await expect(page.getByRole("heading", { name: "10D materials" })).toBeVisible();
  const code = (await page.locator(".bigcode").textContent())!.replace("-", "");
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await noA11y(page);

  // A pupil, on their own device, joins with the class link as a guest and plays two customers.
  const pupilCtx = await browser.newContext();
  const pupil = await pupilCtx.newPage();
  await config(pupil);
  await pupil.goto(`/?seed=7&join=${code}`);
  await pupil.getByLabel("Your name", { exact: true }).fill("Ana");
  await pupil.getByRole("button", { name: "Join", exact: true }).click();
  await expect(pupil.getByText(/Your class: 10D materials/)).toBeVisible();
  await expect(pupil.getByText(/Kim L\./)).toBeVisible();
  await noA11y(pupil);
  await pupil.reload(); // the class is kept on the device
  await expect(pupil.getByText(/Your class: 10D materials/)).toBeVisible();
  await pupil.getByRole("button", { name: "Open the shop" }).click();
  for (let i = 0; i < 2; i++) {
    await pupil.locator(".mat").first().click();
    // Each customer served is reported to the class; wait for it before going on.
    const reported = pupil.waitForResponse((r) => /\/api\/class\/.+\/plays\//.test(r.url()) && r.request().postDataJSON()?.served === i + 1);
    await pupil.locator(".reason").first().click();
    expect((await reported).status()).toBe(200);
    await pupil.getByRole("button", { name: "Next customer" }).click();
  }
  await expect(pupil.getByText("Customer 3 of 8")).toBeVisible();
  await pupilCtx.close();

  await page.reload(); // still signed in on this device
  await page.getByRole("button", { name: "Teacher area" }).click();
  await page.getByRole("button", { name: "Open 10D materials" }).click();
  const row = page.getByRole("row", { name: /Ana/ });
  await expect(row).toContainText("1"); // one game
  await row.getByRole("button", { name: "Ana", exact: true }).click();
  await expect(page.getByText(/from 2 customers/)).toBeVisible();
  await noA11y(page);

  // Signing out and back in.
  await page.getByRole("button", { name: "Back to your classes" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await expect(page.getByText(/Paying online isn't set up yet/)).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Teacher sign-in" })).toBeVisible();
  await page.getByLabel("Email").fill(email.toUpperCase());
  await page.getByLabel("Password").fill("a good password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Teacher area: Kim Lee" })).toBeVisible({ timeout: 10_000 });
});

test("the admin makes a licence code and a teacher uses it", async ({ page }, info) => {
  await config(page);
  const stamp = `${info.project.name}-${Date.now()}`;
  // ADMIN_EMAILS (playwright.config.ts) names one admin per project; the database is new each run.
  await signUp(page, `admin-${info.project.name}@e2e.test`, "Admin");
  await page.getByRole("button", { name: "Licence codes (admin)" }).click();
  await page.getByLabel(/Note/).fill(`For Lee ${stamp}`);
  await page.getByRole("button", { name: "Make 1 code" }).click();
  const code = (await page.locator("pre.codes").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await expect(page.getByRole("row", { name: new RegExp(code) })).toContainText("0 of 1");
  await noA11y(page);
  await page.getByRole("button", { name: "Back to the teacher area" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await page.getByRole("button", { name: "New teacher? Start a free trial" }).click();
  await page.getByLabel(/Your name/).fill("Lee Park");
  await page.getByLabel("Email").fill(`lee-${stamp}@e2e.test`);
  await page.getByLabel(/Password/).fill("a good password");
  await page.getByRole("button", { name: "Start my free trial" }).click();
  await expect(page.getByRole("button", { name: "Licence codes (admin)" })).toHaveCount(0);
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByLabel("Code", { exact: true }).fill(code.toLowerCase());
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("Code accepted.")).toBeVisible();
  await expect(page.getByText(/Licensed with a code until/)).toBeVisible();
});

test("pupils see a clear message for a code that isn't a class", async ({ page }) => {
  await config(page);
  await page.goto("/");
  await page.getByLabel("Class code").fill("ZZZ-ZZZ");
  await page.getByLabel("Your name", { exact: true }).fill("Ana");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(/no class or class game with that code/);
});
