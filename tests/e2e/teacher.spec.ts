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
  // The API allows 10 sign-ups an hour from one address; each test's teachers come from their own.
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
  await page.goto("/");
  await page.getByRole("link", { name: "Teachers: sign up free" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await page.getByLabel(/Your name/).fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/Password/).fill("a good password");
  await page.getByRole("button", { name: "Make my free account" }).click();
  await expect(page.getByRole("heading", { name: `Teacher page: ${name}` })).toBeVisible();
}

test("a teacher signs up free, makes a class, and sees a pupil who joined and played", async ({ page, browser }, info) => {
  await config(page);
  const email = `kim-${info.project.name}-${Date.now()}@e2e.test`;
  await signUp(page, email, "Kim Lee");
  await expect(page.getByText(/Free plan: 1 class, up to 30 pupils/)).toBeVisible();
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
  await pupil.goto(`/?seed=7&join=${code}`); // an older class link, to the front page: it opens the Play page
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
    const sent = await reported;
    expect(sent.status()).toBe(200);
    // Each answer goes with its job's material type, for a school licence's results by material type.
    const answers = sent.request().postDataJSON().answers;
    expect(answers).toHaveLength(i + 1);
    expect(answers[i]).toMatchObject({ j: expect.any(String), m: expect.any(String), c: expect.stringMatching(/^(timber|metal|polymer|textile|paper)$/) });
    await pupil.getByRole("button", { name: "Next customer" }).click();
  }
  await expect(pupil.getByText("Customer 3 of 8")).toBeVisible();
  await pupilCtx.close();

  await page.reload(); // still signed in on this device
  await page.getByRole("link", { name: "Teacher page", exact: true }).click();
  await page.getByRole("button", { name: "Open 10D materials" }).click();
  // The free plan shows who's in the class, not their games: pupil history comes with the teacher plan.
  const row = page.getByRole("row", { name: /Ana/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("£");
  await expect(page.getByText(/Each pupil's games and totals come with\s+the teacher plan/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Upgrade: pupil history/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Every pupil's games" })).toHaveCount(0);
  // Homework comes with the teacher plan too.
  await expect(page.getByText(/Homework comes with the\s+teacher plan/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Set the homework" })).toHaveCount(0);
  await noA11y(page);

  // Signing out and back in.
  await page.getByRole("button", { name: "Back to your classes" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await expect(page.getByText(/Paying online isn't set up yet/)).toBeVisible();
  await noA11y(page);
  // A 7-day free trial of Teacher Paid, no card.
  await expect(page.getByRole("group", { name: "Try a plan free for 7 days" })).toBeVisible();
  await page.getByRole("button", { name: "Start the free trial of Teacher Paid" }).click();
  await expect(page.getByText(/Your Teacher Paid trial has started/)).toBeVisible();
  await expect(page.getByText(/Free trial of Teacher Paid until/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start the free trial of Teacher Paid" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start the free trial of the School Licence" })).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Teacher sign-in" })).toBeVisible();
  await page.getByLabel("Email").fill(email.toUpperCase());
  await page.getByLabel("Password").fill("a good password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Teacher page: Kim Lee" })).toBeVisible({ timeout: 10_000 });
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
  // An offer code: one code of the admin's own, 3 months, for the first 10 teachers.
  const offer = `OFFER${info.project.name.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now() % 1_000_000}`.toUpperCase();
  await page.getByLabel(/Code of your own/).fill(offer);
  await page.getByLabel("Each gives").fill("3");
  await page.getByLabel("Days or months").selectOption("months");
  await page.getByLabel("Teachers per code").fill("10");
  await page.getByRole("button", { name: "Make the code" }).click();
  await expect(page.locator("pre.codes")).toHaveText(offer);
  await expect(page.getByRole("row", { name: new RegExp(offer) })).toContainText("3 months");
  await expect(page.getByRole("row", { name: new RegExp(offer) })).toContainText("0 of 10 (10 left)");
  await noA11y(page);
  await page.getByRole("button", { name: "Back to the teacher area" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await page.getByRole("button", { name: "New teacher? Sign up free" }).click();
  await page.getByLabel(/Your name/).fill("Lee Park");
  await page.getByLabel("Email").fill(`lee-${stamp}@e2e.test`);
  await page.getByLabel(/Password/).fill("a good password");
  await page.getByRole("button", { name: "Make my free account" }).click();
  await expect(page.getByRole("button", { name: "Licence codes (admin)" })).toHaveCount(0);
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByLabel("Code", { exact: true }).fill(code.toLowerCase());
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("Code accepted.")).toBeVisible();
  await expect(page.getByText(/Teacher plan with a code until/)).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill(offer.toLowerCase());
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("Code accepted.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("pupils see a clear message for a code that isn't a class", async ({ page }) => {
  await config(page);
  await page.goto("/play");
  await page.getByLabel("Class code").fill("ZZZ-ZZZ");
  await page.getByLabel("Your name", { exact: true }).fill("Ana");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(/no class or class game with that code/);
});

test("a teacher starts a live game from a class page: the class's pupils join from their start screen and start together", async ({ page, browser }, info) => {
  await config(page);
  await signUp(page, `live-${info.project.name}-${Date.now()}@e2e.test`, "Lou Park");
  await page.getByLabel(/Class name/).fill("9C");
  await page.getByRole("button", { name: "Make the class" }).click();
  await expect(page.getByRole("heading", { name: "9C" })).toBeVisible();
  const classCode = (await page.locator(".bigcode").textContent())!.replace("-", "");

  // Two pupils join the class (once, as they would at the start of the year) and wait on the start screen.
  const pupils = [];
  for (const name of ["Ana", "Ben"]) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await config(p);
    await p.goto(`/play?join=${classCode}`);
    await p.getByLabel("Your name", { exact: true }).fill(name);
    await p.getByRole("button", { name: "Join", exact: true }).click();
    await expect(p.getByText(/Your class: 9C/)).toBeVisible();
    await expect(p.getByRole("button", { name: "Open the shop" })).toBeVisible(); // practising on their own
    pupils.push({ ctx, p });
  }

  // The teacher sets up the game on the class page and opens the lobby.
  await page.reload();
  await page.getByRole("link", { name: "Teacher page", exact: true }).click();
  await page.getByRole("button", { name: "Open 9C" }).click();
  await expect(page.getByRole("heading", { name: "Live game in the lesson" })).toBeVisible();
  await page.getByRole("radio", { name: "Against the clock" }).check();
  await page.getByLabel("Difficulty").selectOption("starter");
  await expect(page.getByText(/Everyone plays: Against the clock, 5 minutes · Starter/)).toBeVisible();
  await noA11y(page);
  await page.getByRole("button", { name: "Open the lobby" }).click();
  await expect(page.getByRole("heading", { name: /Lobby: 0 pupils waiting/ })).toBeVisible();

  // Pupils see the offer on their start screen (no second code) and join the lobby.
  for (const { p } of pupils) {
    await p.getByRole("button", { name: "Join the live game" }).click({ timeout: 15_000 });
    await expect(p.getByText(/Waiting for your teacher to start the game/)).toBeVisible();
    await expect(p.getByRole("button", { name: "Open the shop" })).toHaveCount(0);
  }
  await noA11y(pupils[0]!.p);
  await expect(page.getByRole("heading", { name: /Lobby: 2 pupils waiting/ })).toBeVisible();
  await expect(page.locator(".lobby-names")).toContainText("Ana");
  await noA11y(page);

  await page.getByRole("button", { name: "Start the game for everyone" }).click();
  // Both pupils start by themselves, with the same first customer.
  for (const { p } of pupils) await expect(p.getByRole("timer")).toBeVisible({ timeout: 10_000 });
  for (const { p } of pupils) await expect(p.locator(".bubble")).toBeVisible();
  const first = await pupils[0]!.p.locator(".bubble").textContent();
  expect(await pupils[1]!.p.locator(".bubble").textContent()).toBe(first);

  const ana = pupils[0]!.p;
  await ana.locator(".mat").first().click();
  const reported = ana.waitForResponse((r) => /\/api\/sessions\/.+\/plays\//.test(r.url()) && r.request().postDataJSON()?.served === 1);
  await ana.locator(".reason").first().click();
  expect((await reported).status()).toBe(200);
  await ana.getByRole("button", { name: "End game" }).click();
  await expect(ana.getByText(/of the money on offer/)).toBeVisible();
  await ana.getByRole("button", { name: "Back to the start" }).click();
  await expect(ana.getByText("You've played your game.")).toBeVisible();

  await expect(page.getByText(/Live game started at/)).toBeVisible();
  await expect(page.getByRole("row", { name: /Ana/ })).toContainText("%");
  await noA11y(page);

  // Back on the class page, the live game is listed with its results (pupil history needs the teacher plan).
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByText(/This class's live games \(1\)/).click();
  await expect(page.getByRole("button", { name: /Results for 9C/ })).toBeVisible();
  for (const { ctx } of pupils) await ctx.close();
});

test("a school licence: the school's teachers see every class, each pupil's history and results by material type", async ({ page, browser }, info) => {
  await config(page);
  const stamp = `${info.project.name}-${Date.now()}`;
  // The admin makes a licence for a school paying by invoice.
  await signUp(page, `school-admin-${info.project.name}@e2e.test`, "Admin");
  await page.getByRole("button", { name: "Licence codes (admin)" }).click();
  await page.getByRole("tab", { name: "School licences" }).click();
  await page.getByLabel("School name").fill(`Hill School ${stamp}`);
  await page.getByRole("button", { name: "Make the school licence" }).click();
  const schoolCode = (await page.getByRole("status").filter({ hasText: "School code to send" }).locator(".code").textContent())!;
  expect(schoolCode).toMatch(/^SCH-/);
  await page.getByRole("button", { name: "Back to the teacher area" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  // A teacher joins it with the school code and makes a class; a pupil joins and plays.
  await page.getByRole("button", { name: "New teacher? Sign up free" }).click();
  await page.getByLabel(/Your name/).fill("Sol Ray");
  await page.getByLabel("Email").fill(`sol-${stamp}@e2e.test`);
  await page.getByLabel(/Password/).fill("a good password");
  await page.getByRole("button", { name: "Make my free account" }).click();
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByLabel("School code").fill(schoolCode);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByText(/Licensed by Hill School/)).toBeVisible();
  await page.getByRole("button", { name: "Back to the teacher area" }).click();
  await expect(page.getByText(/Your school has made 0 of its 20 classes/)).toBeVisible();
  await page.getByLabel(/Class name/).fill("8B");
  await page.getByRole("button", { name: "Make the class" }).click();
  const code = (await page.locator(".bigcode").textContent())!.replace("-", "");

  const ctx = await browser.newContext();
  const pupil = await ctx.newPage();
  await config(pupil);
  await pupil.goto(`/play?seed=7&join=${code}`);
  await pupil.getByLabel("Your name", { exact: true }).fill("Ana");
  await pupil.getByRole("button", { name: "Join", exact: true }).click();
  await pupil.getByRole("button", { name: "Open the shop" }).click();
  for (let i = 0; i < 2; i++) {
    await pupil.locator(".mat").first().click();
    const reported = pupil.waitForResponse((r) => /\/api\/class\/.+\/plays\//.test(r.url()) && r.request().postDataJSON()?.served === i + 1);
    await pupil.locator(".reason").first().click();
    expect((await reported).status()).toBe(200);
    await pupil.getByRole("button", { name: "Next customer" }).click();
  }
  await ctx.close();

  // The class page has each pupil's history and their results by material type.
  await page.reload();
  const row = page.getByRole("row", { name: /Ana/ }).first();
  await expect(row).toContainText("£");
  await expect(page.getByRole("heading", { name: "Results by material type" })).toBeVisible();
  await expect(page.getByText(/2 answers so far/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Each pupil by material type" })).toBeVisible();
  await noA11y(page);

  // The school's page lists every class and the results across the school.
  await page.getByRole("button", { name: "Back to your classes" }).click();
  await page.getByRole("button", { name: "Your school's results" }).click();
  await expect(page.getByRole("heading", { name: /Hill School .*: results/ })).toBeVisible();
  await expect(page.getByText(/1 pupil · 1 game/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Results by material type, across the school" })).toBeVisible();
  await expect(page.getByText(/2 answers so far/)).toBeVisible();
  await noA11y(page);
  if (process.env.SHOTS && info.project.name === "desktop") await page.screenshot({ path: `${process.env.SHOTS}/school-results.png`, fullPage: true });
});

test("a teacher sets homework with a due date; a pupil plays it from their start screen and shows as done", async ({ page, browser, request }, info) => {
  await config(page);
  const stamp = `${info.project.name}-${Date.now()}`;
  // The other tests use up the sign-ups allowed from one address an hour, so this one comes from its own.
  const from = { "cf-connecting-ip": `10.0.0.${info.project.name === "desktop" ? 1 : 2}` };
  await page.setExtraHTTPHeaders(from);
  // A licence code from the admin (ADMIN_EMAILS in playwright.config.ts), made through the API.
  const admin = await request.post("/api/teacher/signup", {
    headers: from,
    data: { email: `homework-admin-${info.project.name}@e2e.test`, password: "a good password", name: "Admin" },
  });
  expect(admin.status()).toBe(201);
  const made = await request.post("/api/admin/codes", { data: { count: 1, days: 30 }, headers: { Authorization: `Bearer ${(await admin.json()).token}` } });
  const code = (await made.json()).codes[0] as string;

  await signUp(page, `hw-${stamp}@e2e.test`, "Kim Lee");
  await page.getByRole("button", { name: "Your account and licence" }).click();
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Use code" }).click();
  await expect(page.getByText("Code accepted.")).toBeVisible();
  await page.getByRole("button", { name: "Back to the teacher area" }).click();
  await page.getByLabel(/Class name/).fill("10H");
  await page.getByRole("button", { name: "Make the class" }).click();
  await expect(page.getByRole("heading", { name: "10H" })).toBeVisible();
  const classCode = (await page.locator(".bigcode").textContent())!.replace("-", "");

  // Set homework: a day in the shop, due in a week (the default), with a name.
  await page
    .getByLabel(/Name \(optional, pupils see it\)/)
    .last()
    .fill("Materials practice");
  await page.getByRole("button", { name: "Set the homework" }).click();
  await expect(page.getByText(/Homework set: Materials practice, due/)).toBeVisible();
  await expect(page.getByText("0 done, 0 started, 0 not started")).toBeVisible();
  await noA11y(page);

  // The pupil joins, sees the homework, and plays the whole day.
  const pupilCtx = await browser.newContext();
  const pupil = await pupilCtx.newPage();
  await config(pupil);
  await pupil.goto(`/play?seed=7&join=${classCode}`);
  await pupil.getByLabel("Your name", { exact: true }).fill("Ana");
  await pupil.getByRole("button", { name: "Join", exact: true }).click();
  await expect(pupil.getByText("Your homework", { exact: true })).toBeVisible();
  await expect(pupil.locator(".pupilhw")).toContainText("To do");
  await noA11y(pupil);
  await pupil.getByRole("button", { name: /Do your homework/ }).click();
  for (let i = 0; i < 8; i++) {
    await pupil.locator(".mat").first().click();
    await pupil.waitForTimeout(1600); // the server refuses a game played faster than a customer every 1.5 s
    const reported = pupil.waitForResponse((r) => /\/plays\//.test(r.url()) && r.request().postDataJSON()?.served === i + 1);
    await pupil.locator(".reason").first().click();
    const sent = await reported;
    expect(sent.request().postDataJSON().homework).toEqual(expect.any(String));
    const next = pupil.getByRole("button", { name: /Next customer|Close the shop/ });
    if ((await next.textContent())?.includes("Close")) {
      await next.click();
      break;
    }
    await next.click();
  }
  await expect(pupil.getByText("This game counts towards your homework: Materials practice.")).toBeVisible();
  await pupil.getByRole("button", { name: "Back to the start" }).click();
  await expect(pupil.locator(".pupilhw")).toContainText("Done");
  await expect(pupil.getByRole("button", { name: /Play it again/ })).toBeVisible();
  await pupilCtx.close();

  // The teacher's completion list.
  await page.reload();
  await page.getByRole("button", { name: /Who has done it/ }).click();
  const row = page.locator(".hwlist").getByRole("row", { name: /Ana/ });
  await expect(row).toContainText("Done");
  await expect(row).toContainText("1 of 1 to the end");
  await expect(page.getByText("1 done, 0 started, 0 not started")).toBeVisible();
  await noA11y(page);
});
