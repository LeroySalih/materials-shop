// The class leaderboard, against a fake API and a fake DINO.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const DINO = "https://dino.test";
const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "starter", pastPapersOnly: false };
const SESSION = { code: "K7QM2X", title: "10D materials", settings: SETTINGS, open: true, live: false, startedAt: null, createdAt: "2026-12-02T09:00:00.000Z", closesAt: "2026-12-02T12:00:00.000Z" };

async function noA11y(page: Page) {
  const r = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" }, body: JSON.stringify(body) });

const b64url = (s: string) => Buffer.from(s).toString("base64url");
const fakeJwt = (roles: string[]) =>
  `${b64url(JSON.stringify({ alg: "RS256" }))}.${b64url(JSON.stringify({ sub: "t1", roles, exp: Math.floor(Date.now() / 1000) + 900 }))}.sig`;

async function fakeDino(page: Page, roles: string[], name: string) {
  const token = fakeJwt(roles);
  await page.route(`${DINO}/oauth/authorize**`, (r) => {
    const u = new URL(r.request().url());
    const back = new URL(u.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "c");
    back.searchParams.set("state", u.searchParams.get("state")!);
    return r.fulfill({ status: 302, headers: { Location: back.toString() } });
  });
  await page.route(`${DINO}/oauth/token`, (r) => json(r, { access_token: token, refresh_token: "r", expires_in: 900 }));
  await page.route(`${DINO}/oauth/userinfo`, (r) => json(r, { sub: "t1", roles, name }));
  await page.route(`${DINO}/oauth/jwks`, (r) => json(r, { keys: [] }));
  return token;
}

test("a guest joins from the game link, plays the teacher's game and sees their place", async ({ page }) => {
  await page.route("**/config.json", (r) => json(r, { dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: "", leaderboard: true }));
  const reports: { url: string; auth: string | null; body: { served: number; money: number; finished: boolean } }[] = [];
  let joinedWith: unknown = null;
  await page.route("**/api/sessions/**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/sessions/K7QM2X" && req.method() === "GET") return json(r, SESSION);
    if (path === "/api/sessions/K7QM2X/join") {
      joinedWith = req.postDataJSON();
      return json(r, { playerId: "00000000-0000-4000-8000-0000000000aa", playerToken: "player-tok", name: "Ace", session: SESSION }, 201);
    }
    if (path.startsWith("/api/sessions/K7QM2X/players/00000000-0000-4000-8000-0000000000aa/plays/")) {
      reports.push({ url: path, auth: req.headers()["authorization"] ?? null, body: req.postDataJSON() });
      return json(r, { rank: 2, of: 14 });
    }
    return json(r, { error: "no" }, 404);
  });

  await page.goto("/play?seed=7&join=k7q-m2x");
  await expect(page).not.toHaveURL(/join=/);
  await expect(page.getByLabel("Class code")).toHaveValue("k7q-m2x");
  await page.getByLabel("Your name", { exact: true }).fill("Ace");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText(/You're on the leaderboard as/)).toBeVisible();
  await expect(page.getByText(/Your teacher has set the game: A day in the shop · Starter · All topics/)).toBeVisible();
  await expect(page.getByRole("group", { name: "Difficulty" })).toHaveCount(0); // the teacher's settings, not the pupil's
  expect(joinedWith).toEqual({ name: "Ace" });
  await noA11y(page);

  await page.getByRole("button", { name: "Open the shop" }).click();
  await expect(page.locator(".reason")).toHaveCount(0);
  await page.locator(".mat").first().click();
  await expect(page.locator(".reason")).toHaveCount(4); // starter: 4 reasons
  await page.locator(".reason").first().click();
  await page.getByRole("button", { name: "End game" }).click();
  await expect(page.getByText("You're 2nd of 14 on the class leaderboard.")).toBeVisible();

  const last = reports.at(-1)!;
  expect(last.auth).toBe("Bearer player-tok");
  expect(last.body).toMatchObject({ served: 1, finished: true });
  expect(reports.map((x) => x.url).every((u) => u === reports[0]!.url)).toBe(true); // one game, one id

  // The place survives a reload in this tab; leaving forgets it.
  await page.getByRole("button", { name: "Back to the start" }).click();
  await page.reload();
  await expect(page.getByText(/You're on the leaderboard as/)).toBeVisible();
  await page.getByRole("button", { name: "Leave the class game" }).click();
  await expect(page.getByLabel("Class code")).toBeVisible();
});

test("a teacher starts a class game and shows the leaderboard", async ({ page }) => {
  await page.route("**/config.json", (r) => json(r, { dinoOrigin: DINO, dinoClientId: "materials_shop", callbackUrl: "", leaderboard: true }));
  const token = await fakeDino(page, ["teacher"], "Leroy Salih");
  let started: { settings: unknown; title: string } | null = null;
  const hidden: string[] = [];
  let open = true;
  const players = [
    { id: "a", name: "Cat", hidden: false, rank: 1, money: 350, served: 8, full: 6, percent: 88, total: 350, games: 1, playing: false, finished: true },
    { id: "b", name: "Sam T.", hidden: false, rank: 2, money: 200, served: 5, full: 3, percent: 80, total: 200, games: 1, playing: true, finished: false },
    { id: "c", name: "Dee", hidden: false, rank: null, money: null, served: null, full: null, percent: null, total: 0, games: 0, playing: false, finished: false },
  ];
  await page.route("**/api/sessions**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (req.headers()["authorization"] !== `Bearer ${token}`) return json(r, { error: "no" }, 401);
    if (path === "/api/sessions" && req.method() === "GET") return json(r, { sessions: [] });
    if (path === "/api/sessions" && req.method() === "POST") {
      started = req.postDataJSON();
      return json(r, { ...SESSION, title: started!.title }, 201);
    }
    if (path === "/api/sessions/K7QM2X/board") {
      return json(r, { session: { ...SESSION, open }, players: players.map((p) => ({ ...p, hidden: hidden.includes(p.id), rank: hidden.includes(p.id) ? null : p.rank })) });
    }
    if (path === "/api/sessions/K7QM2X/players/b/hidden") {
      hidden.push("b");
      return json(r, { id: "b", hidden: true });
    }
    if (path === "/api/sessions/K7QM2X/open") {
      open = req.postDataJSON().open;
      return json(r, { ...SESSION, open });
    }
    return json(r, { error: "no" }, 404);
  });

  const licence = { active: false, plan: "free", source: "free", until: null, renews: false, limits: { classes: 1, perSchool: false, pupilsPerClass: 30, history: false, schoolResults: false, analysis: false }, endedAt: null, school: null };
  await page.route("**/api/teacher/me", (r) => json(r, { id: "t", name: "Leroy Salih", email: null, via: "dino", admin: false, createdAt: "2026-12-03T09:00:00.000Z", licence, school: null }));
  await page.route("**/api/classes", (r) => json(r, { classes: [], licence }));

  await page.goto("/signin");
  await page.getByRole("button", { name: "Sign in with DINO" }).click();
  await expect(page).toHaveURL(/\/teacher$/);
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Play" }).click();
  await page.getByText("Against the clock").click();
  await page.getByRole("link", { name: "Teacher page", exact: true }).click();
  await expect(page.getByText(/Free plan: 1 class/)).toBeVisible();
  await page.getByRole("button", { name: "Quick class game (no class needed)" }).click();
  await expect(page.getByText("A day in the shop")).toHaveCount(0);
  await expect(page.getByText(/Everyone plays: Against the clock, 5 minutes/)).toBeVisible();
  await page.getByLabel(/Name for this game/).fill("10D materials");
  await page.getByText("Pupils start when they're ready.").click();
  await noA11y(page);
  await page.getByRole("button", { name: "Start and show the leaderboard" }).click();
  expect(started).toMatchObject({ title: "10D materials", settings: { mode: "timed", minutes: 5 } });

  await expect(page.getByRole("heading", { name: "10D materials" })).toBeVisible();
  await expect(page.locator(".code.big")).toHaveText("K7Q-M2X");
  await expect(page.getByRole("row", { name: /Cat/ })).toContainText("£350");
  await expect(page.getByRole("row", { name: /Cat/ })).toContainText("88%");
  // Sort by name: Cat, Dee, Sam T.
  await page.getByRole("button", { name: "Name" }).click();
  await expect(page.locator(".ranks tbody th")).toHaveText(["Cat", "Dee", "Sam T."]);
  await page.getByRole("button", { name: "Name" }).click();
  await expect(page.locator(".ranks tbody th")).toHaveText(["Sam T.", "Dee", "Cat"]);
  await page.getByRole("button", { name: "Best day" }).click();
  await expect(page.locator(".ranks tbody th")).toHaveText(["Cat", "Sam T.", "Dee"]);
  await expect(page.getByRole("row", { name: /Sam T\./ })).toContainText("Playing");
  await expect(page.getByText("3 pupils joined, 1 playing now.")).toBeVisible();
  await noA11y(page);

  await page.getByRole("button", { name: "Remove Sam T." }).click();
  await expect(page.getByRole("row", { name: /Sam T\./ })).toHaveCount(0);
  await expect(page.getByText("Removed from the board (1)")).toBeVisible();

  await page.getByRole("button", { name: "Stop new games" }).click();
  await expect(page.getByText(/finished, no new games/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reopen for 3 hours" })).toBeVisible();
});

test("class games are hidden when the deployment has no leaderboard", async ({ page }) => {
  await page.route("**/config.json", (r) => json(r, { dinoOrigin: "", dinoClientId: "materials_shop", callbackUrl: "" }));
  await page.goto("/play?join=K7QM2X");
  await expect(page.getByRole("button", { name: "Open the shop" })).toBeVisible();
  await expect(page.getByLabel("Class code")).toHaveCount(0);
});
