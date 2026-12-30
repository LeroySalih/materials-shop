// The site's pages: landing, sign in, "ask your school to join", teacher (needs sign-in), Play (the
// start screen), hosting a quick game, and the game, each at its own address, with the browser's
// back button working between them.
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const config = (page: Page) =>
  page.route("**/config.json", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ flags: true, leaderboard: true }) }),
  );

test("the landing page leads to the game; signed out, the top bar has only Sign in, and there is no hosting link", async ({ page }) => {
  await config(page);
  await page.route("**/api/auth/session", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ state: "signed_out" }) }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The Materials Shop", level: 1 })).toBeVisible();
  await expect(page.getByText(/Sign up free/)).toHaveCount(0);
  await noA11y(page);

  await page.getByRole("link", { name: "Play now" }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect(page.getByRole("heading", { name: "Get ready to open the shop" })).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("heading", { name: "The Materials Shop", level: 1 })).toBeVisible();
  const site = page.getByRole("navigation", { name: "Site" });
  await expect(site.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  for (const name of ["Join your class", "Host a quick class game", "Ask your school to join", "Sign up"]) await expect(site.getByRole("link", { name })).toHaveCount(0);

  await expect(page.getByRole("heading", { name: "Built on the specification" })).toHaveCount(0);
  // Signed out, anyone can join a game with its code, or create one (Leroy, 5 Dec 2026).
  await expect(page.getByLabel("Game code from the board")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Create a game" }).click();
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByRole("heading", { name: "Create a game", level: 1 })).toBeVisible();
});

test("the teacher page needs a sign-in", async ({ page }) => {
  await config(page);
  await page.route("**/api/auth/session", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ state: "signed_out" }) }));
  await page.goto("/teacher/account");
  await expect(page).toHaveURL(/\/signin\?next=%2Fteacher%2Faccount$/);
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await noA11y(page);
});

test("the game has its own page: back goes to the start screen, and opening it directly starts a game", async ({ page }) => {
  await config(page);
  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page).toHaveURL(/\/game\?seed=7$/);
  await expect(page.getByText("Customer 1 of 8")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Get ready to open the shop" })).toBeVisible();

  await page.goto("/game");
  await expect(page.getByText("Customer 1 of 8")).toBeVisible();
});

test("an unknown address says so", async ({ page }) => {
  await config(page);
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "There's no page here" })).toBeVisible();
});

test("the terms, privacy and contact pages open from the footer", async ({ page }) => {
  await config(page);
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  // The build time, DD-MM-YYYY like every date in the UI.
  await expect(footer.getByText(/^Version \d\d-\d\d-\d{4} \d\d:\d\d UTC$/)).toBeVisible();
  await footer.getByRole("link", { name: "Terms of service" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "Terms of service", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The School Licence" })).toBeVisible();
  await noA11y(page);

  await footer.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy notice", level: 1 })).toBeVisible();
  await noA11y(page);

  await expect(footer.getByRole("link", { name: /Refund|Pricing/ })).toHaveCount(0);
  await footer.getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole("heading", { name: "Contact", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "leroy@mr-salih.org" }).first()).toHaveAttribute("href", "mailto:leroy@mr-salih.org");
  await noA11y(page);
  await footer.getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/contact$/);

  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "privacy notice" }).first()).toHaveAttribute("href", "https://ums.mr-salih.org/legal/privacy");
  await expect(page.getByText(/As a guest, nothing you do in the game is kept\./)).toBeVisible();
});

test("the public pages are built as HTML with their own title and description, and the app takes over in the browser", async ({ browser }) => {
  // nginx serves dist/_pages/<page>.html for these addresses (deploy/nginx.conf); vite preview doesn't, so serve them here.
  // Against the real containers (E2E_BASE_URL, scripts/release-test.sh) nginx itself is tested.
  const serve = async (ctx: BrowserContext) =>
    !process.env.E2E_BASE_URL &&
    ctx.route(/\/(terms|privacy|contact)?$/, (r) => {
      const path = new URL(r.request().url()).pathname;
      return r.fulfill({ contentType: "text/html", body: readFileSync(`dist/_pages/${path === "/" ? "index" : path.slice(1)}.html`, "utf8") });
    });
  // Without JavaScript (as a crawler sees it): the content, title, description and canonical address.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  await serve(plain);
  const page = await plain.newPage();
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy notice", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/Privacy/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /What the Materials Shop stores/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/privacy$/);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The Materials Shop", level: 1 })).toBeVisible();
  await plain.close();

  // With JavaScript the app replaces the page (one header, not two) and links work in place.
  const live = await browser.newContext();
  await serve(live);
  const app = await live.newPage();
  await app.goto("/terms");
  await expect(app.locator("header.sitebar")).toHaveCount(1);
  await app.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await expect(app).toHaveURL(/\/privacy$/);
  await expect(app.getByRole("heading", { name: "Privacy notice", level: 1 })).toBeVisible();
  await noA11y(app);
  await live.close();
});
