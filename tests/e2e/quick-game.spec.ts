// Quick class games against the real API (server/, started by playwright.config.ts with a fresh
// database): anyone hosts one with no account, players join with the code and get a made-up name,
// and ending the game deletes it (docs/DATA-RULES.md).
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const config = (page: Page) =>
  page.route("**/config.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ leaderboard: true }) }));

const MADE_UP = /^[a-z]+-[a-z]+-[a-z]+$/;

async function joinAsPlayer(page: Page, code: string) {
  await config(page);
  await page.goto("/play");
  await page.getByLabel("Game code").fill(code);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText(/You're in as/)).toBeVisible();
  const name = (await page.locator(".classgame.lobby p b").nth(1).textContent())!.trim();
  expect(name).toMatch(MADE_UP);
  return name;
}

test("anyone hosts a live quick game: players join with made-up names, the host starts it, then ends and deletes it", async ({ page, browser }) => {
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.2.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
  await config(page);
  await page.goto("/host");
  await expect(page.getByRole("heading", { name: "Create a game" })).toBeVisible();
  await noA11y(page);
  await page.getByLabel("Against the clock").check();
  await expect(page.getByLabel(/Show scores and places/)).not.toBeChecked(); // off unless the host wants them
  await page.getByLabel(/Show scores and places/).check();
  await page.getByRole("button", { name: "Open the lobby" }).click();
  const code = (await page.locator(".code.big").textContent())!.replace("-", "");
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  await expect(page.getByText("Waiting for players to join…")).toBeVisible();

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const nameA = await joinAsPlayer(a, code);
  const nameB = await joinAsPlayer(b, code);
  await noA11y(a);

  await expect(page.getByRole("heading", { name: "Lobby: 2 players waiting" })).toBeVisible();
  await expect(page.locator(".lobby-names")).toContainText(nameA);

  // The host removes a player; that player is sent back to the code box.
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: `Remove ${nameA}` }).click();
  await expect(page.getByRole("heading", { name: "Lobby: 1 player waiting" })).toBeVisible();
  await expect(a.getByLabel("Game code")).toBeVisible({ timeout: 15_000 });

  // Starting the game starts it for everyone in the lobby.
  await page.getByRole("button", { name: "Start the game for everyone" }).click();
  await expect(b.locator(".mat").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("row", { name: new RegExp(nameB) })).toBeVisible();

  // One shared clock: it counts down on the board and on the player's screen, between customers too.
  const board = page.getByRole("timer");
  await expect(board).toHaveAttribute("aria-label", /Time left \d+:\d\d/);
  const first = await b.getByRole("timer").getAttribute("aria-label");
  await expect(b.getByRole("timer")).not.toHaveAttribute("aria-label", first!, { timeout: 5_000 });

  // A refresh mid-game picks up the same game, on the same clock.
  await b.reload();
  await expect(b).toHaveURL(/\/game/);
  await expect(b.locator(".mat").first()).toBeVisible({ timeout: 15_000 });
  await expect(b.getByRole("timer")).toHaveAttribute("aria-label", /Time left [0-4]:\d\d/);

  // A browser that lost its copy of the game (an update, a crash) gets back in with Rejoin game,
  // carrying on the same game with the score the board has.
  await b.locator(".mat").first().click();
  await b.locator(".reason").first().click();
  const takings = (await b.getByText(/^Takings: £\d+$/).textContent())!;
  await expect(page.getByRole("row", { name: new RegExp(nameB) })).toContainText(takings.replace("Takings: ", ""));
  await b.evaluate(() => sessionStorage.removeItem("materials-shop.live-play"));
  await b.goto("/play");
  await expect(b.getByText("Your game is still going.")).toBeVisible();
  await b.getByRole("button", { name: "Rejoin game" }).click();
  await expect(b).toHaveURL(/\/game/);
  await expect(b.getByText("Served: 1")).toBeVisible();
  await expect(b.getByText(takings, { exact: true })).toBeVisible();

  // Ending the game deletes it: the board says so and the code no longer works.
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "End the game and delete it" }).click();
  await expect(page.getByText("The game has ended, and everything in it has been deleted.")).toBeVisible();
  expect((await page.request.get(`/api/sessions/${code}`)).status()).toBe(404);
  await ctxA.close();
  await ctxB.close();
});

test("a code that isn't a game says so", async ({ page }) => {
  await config(page);
  await page.goto("/play");
  await page.getByLabel("Game code").fill("ZZZ-ZZZ");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("There's no game with that code");
});

test("without the tick, the board shows who is playing and no scores", async ({ page, browser }) => {
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.3.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
  await config(page);
  await page.goto("/host");
  await page.getByRole("button", { name: "Open the lobby" }).click();
  const code = (await page.locator(".code.big").textContent())!.replace("-", "");
  const ctx = await browser.newContext();
  const name = await joinAsPlayer(await ctx.newPage(), code);
  await page.getByRole("button", { name: "Start the game for everyone" }).click();
  await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  await expect(page.getByText(/Scores and places are off/)).toBeVisible();
  await expect(page.getByRole("table")).not.toContainText(/£|%/);
  await noA11y(page);
  await ctx.close();
});
