import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function noA11yViolations(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

/** Serves the current customer with the first material on the shelf and the first reason. */
async function serveOne(page: Page) {
  await page.locator(".mat").first().click();
  await page.locator(".reason").first().click();
  await expect(page.getByRole("status")).toBeVisible();
}

test("a full day in the shop", async ({ page }) => {
  await page.goto("/play?seed=7");
  await noA11yViolations(page);
  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page.getByText("Customer 1 of 8")).toBeVisible();
  await noA11yViolations(page);

  for (let i = 0; i < 8; i++) {
    await serveOne(page);
    if (i === 0) await noA11yViolations(page);
    const next = page.getByRole("button", { name: /Next customer|Close the shop/ });
    if ((await next.textContent())?.includes("Close")) {
      await next.click();
      break;
    }
    await next.click();
  }
  await expect(page.getByRole("heading", { name: /End of the day|closed early/ })).toBeVisible();
  await noA11yViolations(page);
  await page.getByRole("button", { name: "Back to the start" }).click();
  await expect(page.getByRole("heading", { name: "Get ready to open the shop", level: 1 })).toBeVisible();
});

test("a timed game ends when the clock runs out", async ({ page }) => {
  await page.clock.install();
  await page.goto("/play?seed=7");
  await page.getByLabel(/Against the clock/).check();
  await page.getByRole("button", { name: "3" }).click();
  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page.getByRole("timer")).toHaveText(/3:00/);
  await serveOne(page);
  await page.clock.runFor(60_000);
  await expect(page.getByRole("timer")).toHaveText(/3:00/); // paused on feedback
  await page.getByRole("button", { name: "Next customer" }).click();
  await page.clock.runFor(3 * 60_000 + 1000);
  await expect(page.getByRole("heading", { name: "Time's up!" })).toBeVisible();
  await expect(page.getByText("Customers served")).toBeVisible();
});

test("category tabs work with the arrow keys", async ({ page }) => {
  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  const selected = page.getByRole("tab", { selected: true });
  const before = await selected.textContent();
  await selected.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { selected: true })).not.toHaveText(before ?? "");
  await expect(page.getByRole("tab", { selected: true })).toBeFocused();
});

test("study mode lists materials and properties", async ({ page }) => {
  await page.goto("/play");
  await page.getByRole("button", { name: "Study the materials" }).click();
  await expect(page.getByRole("heading", { name: "Study the materials" })).toBeVisible();
  await noA11yViolations(page);
  await page.getByRole("tab", { name: "Metals" }).click();
  await expect(page.getByText("Stainless steel")).toBeVisible();
  await page.getByRole("button", { name: "By property" }).click();
  await expect(page.locator("dt", { hasText: "Electrical insulation" })).toBeVisible();
  await noA11yViolations(page);
});

test("settings are remembered on this device", async ({ page }) => {
  await page.goto("/play");
  await page.getByLabel("Expert").check();
  await page.reload();
  await expect(page.getByLabel("Expert")).toBeChecked();
});

test("the app can be installed and works offline", async ({ page, context }) => {
  await page.goto("/play");
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifest).toBeTruthy();
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === "activated");
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/play");
  await expect(page.getByRole("button", { name: "Open the shop" })).toBeVisible();
});

test("dark mode has readable contrast", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/play?seed=7");
  await noA11yViolations(page);
  await page.getByRole("button", { name: "Open the shop" }).click();
  await serveOne(page);
  await noA11yViolations(page);
  await page.goto("/play");
  await page.getByRole("button", { name: "Study the materials" }).click();
  await page.getByRole("button", { name: "By property" }).click();
  await noA11yViolations(page);
});
