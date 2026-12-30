// The ways in UMS has open, the Childline notice, the 2-hour limit and what a tab keeps (design rules
// 17, 27, 33, 35, 37), with UMS's answers faked in the browser.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const modes = (page: Page, m: object) => page.route("**/api/modes", (r) => json(r, { guest: true, school: true, answering: true, notice: false, quick: true, ...m }));
const session = (page: Page, s: unknown) => page.route("**/api/auth/session", (r) => json(r, s));
const pupil = (over: object = {}) => ({
  state: "signed_in",
  token: "ctx",
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  user: { sub: "sam-w", grp: "g", caps: [{ r: "pupil", school: "s1", classes: ["7A"] }], name: "Sam Taylor", group: "Westfield School" },
  groups: [],
  ...over,
});
async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}
const NOTICE = "Answers may not be monitored by humans. If you are worried or do not feel safe, talk to an adult you trust or contact Childline.";
const notice = (page: Page) => page.getByText(NOTICE);

test("with guests off, nothing offers to play without an account, and the game asks for a sign-in", async ({ page }) => {
  await modes(page, { guest: false });
  await session(page, { state: "signed_out" });
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("link", { name: "Sign in to play" })).toBeInViewport();
  await expect(page.getByRole("link", { name: "Play now" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create a game" })).toHaveCount(0);
  await expect(page.getByText(/Play as a guest/)).toHaveCount(0);
  for (const p of ["/play", "/game", "/host"]) {
    await page.goto(p);
    await expect(page.getByRole("heading", { name: "Sign in to play" })).toBeInViewport();
    await expect(page.getByRole("main").getByRole("button", { name: "Sign in", exact: true })).toBeInViewport();
  }
  await noA11y(page);
});

test("when UMS doesn't answer, nobody new gets in and the page says so", async ({ page }) => {
  await page.route("**/api/modes", (r) => json(r, {}, 503));
  await session(page, { state: "signed_out" });
  await page.goto("/play");
  await expect(page.getByText("The Materials Shop isn't open at the moment. Please try again later.")).toBeInViewport();
});

test("a guest sees the notice before playing, and is told that nothing is kept", async ({ page }) => {
  await modes(page, { notice: true });
  await session(page, { state: "signed_out" });
  await page.goto("/play");
  await expect(notice(page)).toBeInViewport();
  await expect(page.getByRole("link", { name: "Childline" })).toHaveAttribute("href", "https://www.childline.org.uk");
  await noA11y(page);
  await page.getByRole("button", { name: "OK" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByText(/You are playing as a guest\. Nothing is saved when you close the page/)).toBeVisible();
  await page.reload();
  await expect(notice(page)).toBeVisible();
});

test("a pupil who has just signed in sees the notice on whatever page they land on, once", async ({ page }) => {
  await modes(page, { notice: true });
  let seen = false;
  await page.route("**/api/auth/session", (r) => json(r, pupil({ notice: !seen })));
  await page.route("**/api/auth/notice", (r) => {
    seen = true;
    return json(r, { ok: true });
  });
  await page.goto("/profile");
  await expect(notice(page)).toBeInViewport();
  await page.getByRole("button", { name: "OK" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(() => seen).toBe(true);
  await page.goto("/play");
  await expect(page.getByText(/Signed in with your school account as Sam Taylor/)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByText(/You are playing as a guest/)).toHaveCount(0);
});

test("a signed-in page nobody uses warns, then goes to the front page and says why", async ({ page }) => {
  await page.clock.install();
  await modes(page, {});
  let out = false;
  let left = 240;
  let told = 0;
  await page.route("**/api/auth/session", (r) => json(r, out ? { state: "signed_out" } : pupil()));
  await page.route("**/api/auth/left", (r) => json(r, out ? { left_s: 0, ended: "idle" } : { left_s: left }));
  await page.route("**/api/auth/used", (r) => {
    told++;
    left = 7200;
    return json(r, { ok: true });
  });
  await page.goto("/play");
  await expect(page.getByText(/Signed in with your school account/)).toBeVisible();
  await page.clock.fastForward("01:56:00");
  await expect(page.getByText(/Are you still there\?/)).toBeInViewport();
  expect(told).toBe(0); // nothing the page does by itself counts
  await noA11y(page);
  await page.getByRole("button", { name: "I'm still here" }).click();
  await expect(page.getByText(/Are you still there\?/)).toHaveCount(0);
  await expect.poll(() => told).toBe(1);
  await page.evaluate(() => sessionStorage.setItem("materials-shop.class", "{}"));
  out = true;
  await page.clock.fastForward("02:01:00");
  await expect(page.getByRole("alert")).toContainText("You were signed out because you did not use the Materials Shop for 2 hours.");
  expect(await page.evaluate(() => sessionStorage.getItem("materials-shop.class"))).toBeNull();
});

test("a tab brought back later has lost what the last person left in it; a refresh has not", async ({ page }) => {
  await modes(page, {});
  await session(page, { state: "signed_out" });
  await page.goto("/terms");
  await page.evaluate(() => sessionStorage.setItem("materials-shop.host", "x"));
  await page.reload();
  expect(await page.evaluate(() => sessionStorage.getItem("materials-shop.host"))).toBe("x");
  await page.addInitScript(() => sessionStorage.setItem("materials-shop.left", String(Date.now() - 60_000)));
  await page.reload();
  expect(await page.evaluate(() => sessionStorage.getItem("materials-shop.host"))).toBeNull();
});

test("every page links to UMS's page for reporting a concern", async ({ page }) => {
  await page.goto("/terms");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Report a concern" })).toHaveAttribute("href", "https://ums.mr-salih.org/concern");
});

// Leroy's version 1: guest play on, school accounts off, no quick class games (30-12-2026).
const GUESTS_ONLY = { school: false, notice: true, quick: false };

test("guests only: no page offers a sign-in or a class game", async ({ page }) => {
  await modes(page, GUESTS_ONLY);
  await session(page, { state: "signed_out" });
  const signIn = page.getByRole("button", { name: /Sign in/ }).or(page.getByRole("link", { name: /Sign in/i }));
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Play now" })).toBeInViewport();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Play as a guest"]);
  await expect(page.getByText(/school account/i)).toHaveCount(0);
  await expect(signIn).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create a game" })).toHaveCount(0);
  await expect(page.getByLabel("Game code from the board")).toHaveCount(0);
  await noA11y(page);
  await page.getByRole("link", { name: "Play now" }).click();
  await expect(notice(page)).toBeInViewport();
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.getByText(/Nothing is saved when you close the page\. If you want to keep your scores, save them to a file below\./)).toBeVisible();
  await expect(signIn).toHaveCount(0);
  await expect(page.getByText(/Play together|In a class\?|Playing a game in class\?/)).toHaveCount(0);
  await noA11y(page);
  await page.goto("/signin");
  await expect(page.getByText("School accounts aren't open at the moment.")).toBeVisible();
  await expect(signIn).toHaveCount(0);
  await page.goto("/profile");
  await expect(page.getByText(/You're a guest \(not signed in\)/)).toBeVisible();
  await expect(signIn).toHaveCount(0);
  await page.goto("/host");
  await expect(page.getByText("Class games aren't switched on for this site.")).toBeVisible();
});

test("the front page has one card for each sign-in flow that is on", async ({ page }) => {
  const cards = page.getByRole("list", { name: "Ways to play" }).getByRole("heading", { level: 2 });
  await session(page, { state: "signed_out" });
  await modes(page, { guest: true, school: true });
  await page.goto("/");
  await expect(cards).toHaveText(["Play as a guest", "Use your school account"]);
  await expect(page.getByRole("list", { name: "Ways to play" }).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin");
  await noA11y(page);
  await modes(page, { guest: false, school: true });
  await page.reload();
  await expect(cards).toHaveText(["Use your school account"]);
  await modes(page, { guest: false, school: false });
  await page.reload();
  await expect(page.getByRole("heading", { name: "The Materials Shop", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Play now" })).toHaveCount(0);
  await expect(cards).toHaveCount(0);
});

test("guests only: a game sends nothing about the player and leaves only the settings behind", async ({ page, context }) => {
  await modes(page, GUESTS_ONLY);
  await session(page, { state: "signed_out" });
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") sent.push(`${r.method()} ${r.url()}`);
  });
  await page.goto("/play?seed=7");
  await page.getByRole("button", { name: "OK" }).click();
  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page).toHaveURL(/\/game/);
  await expect(page.getByRole("heading").first()).toBeVisible();
  expect(sent).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["materials-shop.v3"]);
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k !== "materials-shop.left"))).toEqual([]);
});

test("a guest's open game may be finished while UMS is silent, and stops when UMS switches guests off", async ({ page }) => {
  await page.clock.install();
  let now: object = { ...GUESTS_ONLY, notice: false };
  await page.route("**/api/modes", (r) => json(r, { guest: true, answering: true, ...now }));
  await session(page, { state: "signed_out" });
  await page.goto("/play");
  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page).toHaveURL(/\/game/);
  const closed = page.getByText("The Materials Shop isn't open at the moment. Please try again later.");
  const asked = async () => {
    const answer = page.waitForResponse("**/api/modes");
    await page.clock.fastForward(61_000);
    await answer;
  };
  now = { guest: false, school: false, answering: false };
  await asked();
  await expect(closed).toHaveCount(0);
  now = { guest: false, school: false, answering: true };
  await asked();
  await expect(closed).toBeInViewport();
});
