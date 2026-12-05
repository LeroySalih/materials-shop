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

test("the landing page leads to the game, hosting a quick game, sign-in and asking the school to join", async ({ page }) => {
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
  const menu = page.getByRole("button", { name: "Sign in or join" });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  const site = page.getByRole("navigation", { name: "Site" });
  for (const [name, href] of [
    ["Join your class", "/join"],
    ["Host a quick class game", "/host"],
    ["Ask your school to join", "/signup"],
  ] as const) await expect(site.getByRole("link", { name, exact: true })).toHaveAttribute("href", href);
  await expect(site.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await noA11y(page);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await menu.click();
  await site.getByRole("link", { name: "Ask your school to join" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole("heading", { name: "Ask your school to join", level: 1 })).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await noA11y(page);

  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Host a quick class game" }).click();
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByRole("heading", { name: "Host a quick class game", level: 1 })).toBeVisible();
  await noA11y(page);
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

test("the pricing page shows the plans, and schools paying by invoice write by email", async ({ page }) => {
  await page.route("**/config.json", (r) =>
    r.fulfill({ contentType: "application/json", body: JSON.stringify({ quoteEmail: "quotes@school.example", leaderboard: true }) }),
  );
  await page.goto("/");
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Pricing" }).click();
  await expect(page.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Teacher Paid" })).toHaveCount(0);
  await expect(page.getByText("£20")).toHaveCount(0);
  await expect(page.getByText("£100")).toBeVisible();
  await expect(page.getByText("No pupil history")).toBeVisible();
  await expect(page.getByText(/Results by material type/)).toBeVisible();
  await expect(page.getByText("7-day free trial, no card needed", { exact: true })).toHaveCount(1);
  await expect(page.locator(".current-plan")).toHaveCount(0); // signed out: no plan is theirs
  await expect(page.getByText(/Prices exclude tax, which is added at checkout/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to try the School Licence" })).toHaveAttribute("href", "/signin?next=%2Fpricing%2Fschool-licence");
  await expect(page.getByRole("link", { name: "Email us" })).toHaveAttribute("href", /^mailto:quotes@school\.example\?subject=/);
  await noA11y(page);
  await page.getByRole("main").getByRole("link", { name: "Ask your school to join", exact: true }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

test("the terms, privacy and refund pages open from the footer and the pricing page", async ({ page }) => {
  await config(page);
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("link", { name: "Terms of service" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("heading", { name: "Terms of service", level: 1 })).toBeVisible();
  await expect(page.getByText("Paddle.com is the Merchant of Record for all our orders.")).toBeVisible();
  await noA11y(page);

  await footer.getByRole("link", { name: "Privacy" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { name: "Privacy notice", level: 1 })).toBeVisible();
  await noA11y(page);

  await page.goto("/pricing");
  await page.getByRole("navigation", { name: "Policies and contact" }).getByRole("link", { name: "Refund policy" }).click();
  await expect(page).toHaveURL(/\/refunds$/);
  await expect(page.getByRole("heading", { name: "Refund policy", level: 1 })).toBeVisible();
  await noA11y(page);

  await page.goto("/pricing");
  await page.getByRole("navigation", { name: "Policies and contact" }).getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page.getByRole("heading", { name: "Contact", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "leroy@mr-salih.org" }).first()).toHaveAttribute("href", "mailto:leroy@mr-salih.org");
  await noA11y(page);
  await footer.getByRole("link", { name: "Contact" }).click();
  await expect(page).toHaveURL(/\/contact$/);

  await page.goto("/privacy");
  await expect(page.getByRole("link", { name: "privacy notice" }).first()).toHaveAttribute("href", "https://ums.mr-salih.org/legal/privacy");
  await expect(page.getByText(/Without an account, nothing about you is kept\./)).toBeVisible();
});

test("each plan on the pricing page opens a page describing it in full", async ({ page }) => {
  await page.goto("/pricing");
  for (const [plan, url, text] of [
    ["Pupils and quick games", /\/pricing\/pupils$/, /Every game mode/],
    ["School: free plan", /\/pricing\/free$/, /What isn't included/],
    ["School Licence", /\/pricing\/school-licence$/, /Results by material type/],
  ] as const) {
    await page.getByRole("link", { name: `Full details of ${plan}` }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { name: plan, level: 1 })).toBeVisible();
    await expect(page.getByText(text).first()).toBeVisible();
    await noA11y(page);
    await page.getByRole("link", { name: "Compare the plans" }).click();
    await expect(page).toHaveURL(/\/pricing$/);
  }
  await page.getByRole("link", { name: "School Licence", exact: true }).click();
  await expect(page).toHaveURL(/\/pricing\/school-licence$/);
});

test("the public pages are built as HTML with their own title and description, and the app takes over in the browser", async ({ browser }) => {
  // nginx serves dist/_pages/<page>.html for these addresses (deploy/nginx.conf); vite preview doesn't, so serve them here.
  const serve = async (ctx: BrowserContext) =>
    ctx.route(/\/(pricing(\/[a-z-]+)?|terms|privacy|refunds)?$/, (r) => {
      const path = new URL(r.request().url()).pathname;
      return r.fulfill({ contentType: "text/html", body: readFileSync(`dist/_pages/${path === "/" ? "index" : path.slice(1)}.html`, "utf8") });
    });
  // Without JavaScript (as a crawler sees it): the content, title, description and canonical address.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  await serve(plain);
  const page = await plain.newPage();
  await page.goto("/pricing/school-licence");
  await expect(page.getByRole("heading", { name: "School Licence", level: 1 })).toBeVisible();
  await expect(page.getByText(/Results by material type/).first()).toBeVisible();
  await expect(page).toHaveTitle("School Licence: £100 a year | The Materials Shop");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /20 classes across a school/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/pricing\/school-licence$/);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The Materials Shop", level: 1 })).toBeVisible();
  await plain.close();

  // With JavaScript the app replaces the page (one header, not two) and links work in place.
  const live = await browser.newContext();
  await serve(live);
  const app = await live.newPage();
  await app.goto("/pricing");
  await expect(app.locator("header.sitebar")).toHaveCount(1);
  await app.getByRole("link", { name: "Full details of School: free plan" }).click();
  await expect(app).toHaveURL(/\/pricing\/free$/);
  await expect(app).toHaveTitle("School free plan | The Materials Shop");
  await noA11y(app);
  await live.close();
});
