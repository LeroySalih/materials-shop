// Joining a quick class game from the Play page, against a fake API. The host side is in
// quick-game.spec.ts against the real API.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "starter", pastPapersOnly: false };
const SESSION = { code: "K7QM2X", title: "10D materials", settings: SETTINGS, open: true, live: false, quick: true, startedAt: null, createdAt: "2026-12-02T09:00:00.000Z", closesAt: "2026-12-02T12:00:00.000Z" };

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("a guest joins a quick game with the code, gets a made-up name, plays and sees their place", async ({ page }) => {
  await page.route("**/config.json", (r) => json(r, { leaderboard: true }));
  const reports: { url: string; auth: string | null; body: { served: number; money: number; finished: boolean } }[] = [];
  let joinedWith: unknown = null;
  await page.route("**/api/sessions/**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/sessions/K7QM2X" && req.method() === "GET") return json(r, SESSION);
    if (path === "/api/sessions/K7QM2X/join") {
      joinedWith = req.postDataJSON();
      return json(r, { playerId: "00000000-0000-4000-8000-0000000000aa", playerToken: "player-tok", name: "red-wood-fox", session: SESSION }, 201);
    }
    if (path.startsWith("/api/sessions/K7QM2X/players/00000000-0000-4000-8000-0000000000aa/plays/")) {
      reports.push({ url: path, auth: req.headers()["authorization"] ?? null, body: req.postDataJSON() });
      return json(r, { rank: 2, of: 14 });
    }
    return json(r, { error: "no" }, 404);
  });

  await page.goto("/play?seed=7&join=k7q-m2x");
  await expect(page).not.toHaveURL(/join=/);
  await expect(page.getByLabel("Game code")).toHaveValue("k7q-m2x");
  await expect(page.getByLabel(/Your name/)).toHaveCount(0); // nobody types their name
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText(/You're on the leaderboard as red-wood-fox/)).toBeVisible();
  await expect(page.getByText(/Everyone plays: A day in the shop · Starter · All topics/)).toBeVisible();
  await expect(page.getByRole("group", { name: "Difficulty" })).toHaveCount(0); // the teacher's settings, not the pupil's
  expect(joinedWith).toEqual({});
  await noA11y(page);

  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page.locator(".reason")).toHaveCount(0);
  await page.locator(".mat").first().click();
  await expect(page.locator(".reason")).toHaveCount(4); // starter: 4 reasons
  await page.locator(".reason").first().click();
  await page.getByRole("button", { name: "End game" }).click();
  await expect(page.getByText("You're 2nd of 14 on the leaderboard.")).toBeVisible();

  const last = reports.at(-1)!;
  expect(last.auth).toBe("Bearer player-tok");
  expect(last.body).toMatchObject({ served: 1, finished: true });
  expect(reports.map((x) => x.url).every((u) => u === reports[0]!.url)).toBe(true); // one game, one id

  // The place survives a reload in this tab; leaving forgets it.
  await page.getByRole("button", { name: "Back to the start" }).click();
  await page.reload();
  await expect(page.getByText(/You're on the leaderboard as/)).toBeVisible();
  await page.getByRole("button", { name: "Leave the class game" }).click();
  await expect(page.getByLabel("Game code")).toBeVisible();
});

test("class games are hidden when the deployment has no leaderboard", async ({ page }) => {
  await page.route("**/config.json", (r) => json(r, {}));
  await page.goto("/play?join=K7QM2X");
  await expect(page.getByRole("button", { name: "Open the shop" })).toBeVisible();
  await expect(page.getByLabel("Game code")).toHaveCount(0);
});
