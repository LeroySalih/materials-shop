// Quick class games: zero personal data (docs/DATA-RULES.md). Anyone hosts without an account,
// players are named by the game, and everything goes when the game ends. Class games for UMS
// classes are tested in ums-auth.test.ts.
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../server/api.mjs";
import { fixedFlows } from "../server/flows.mjs";
import { openDb } from "../server/db.mjs";
import { NAME_ANIMALS, NAME_COLOURS, NAME_MATERIALS, normaliseCode, parseProgress, parseSettings, percentOf, purgeOldSessions, randomName, shortName } from "../server/leaderboard.mjs";

const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };
const UMS_CFG = { issuer: "https://auth.test", clientId: "material-shop", clientSecret: "x", umsOrigin: "https://ums.test", umsIssuer: "https://ums.test", audience: "material-shop", appOrigin: "https://shop.test", adminPersonIds: [] };
const NAME = /^[a-z]+-[a-z]+-[a-z]+$/;

let db: DatabaseSync;
let base: string;
let close: () => void;
let clock: number;
let outside: string[];
let flowState: { guest: boolean; answering: boolean };

beforeEach(async () => {
  clock = Date.parse("2026-12-02T09:00:00Z");
  outside = [];
  flowState = { guest: true, answering: true };
  db = openDb(":memory:");
  // A quick game never asks UMS anything: any call out is recorded and fails.
  const fetchImpl = (async (url: string) => {
    outside.push(String(url));
    return new Response(null, { status: 500 });
  }) as typeof fetch;
  const server = createApiServer({ db, fetchImpl, now: () => new Date(clock), ums: UMS_CFG, flows: { ...fixedFlows(), guest: () => flowState.guest, answering: () => flowState.answering } });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    server.close();
    db.close();
  };
});
afterEach(() => close());

const call = async (method: string, path: string, body?: unknown, token?: string) => {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};
const minutes = (m: number) => (clock += m * 60_000);

/** Hosts a quick game with no account: its code and the host's token. */
async function host(settings = SETTINGS, live = false, scores = false) {
  const r = await call("POST", "/api/sessions", { settings, title: "Sam Taylor's group", live, scores });
  expect(r.status).toBe(201);
  return { code: r.body.code as string, hostToken: r.body.hostToken as string, session: r.body };
}
async function join(code: string, body: object = {}, token?: string) {
  return call("POST", `/api/sessions/${code}/join`, body, token);
}
const report = (code: string, p: { playerId: string; playerToken: string }, gameId: string, progress: object) =>
  call("POST", `/api/sessions/${code}/players/${p.playerId}/plays/${gameId}`, progress, p.playerToken);
const G1 = "00000000-0000-4000-8000-000000000001";
const G2 = "00000000-0000-4000-8000-000000000002";

describe("guests switched off in UMS", () => {
  it("no new quick games and nobody new in one; the page is told", async () => {
    const { code } = await host();
    flowState.guest = false;
    expect((await call("GET", "/api/modes")).body).toEqual({ guest: false, school: true, answering: true, notice: false, quick: true });
    expect((await call("POST", "/api/sessions", { settings: SETTINGS })).status).toBe(403);
    expect((await join(code)).status).toBe(403);
    expect(outside).toEqual([]);
  });
});

describe("games under way when UMS changes", () => {
  it("a plain no from UMS stops a quick game's scores; silence lets it finish", async () => {
    const { code } = await host();
    const p = (await join(code)).body;
    const play = (served: number) => report(code, p, G1, { money: 0, served, full: 0, finished: false });
    expect((await play(0)).status).toBe(200);
    flowState.guest = flowState.answering = false;
    expect((await play(1)).status).toBe(200);
    expect((await join(code)).status).toBe(403);
    flowState.answering = true;
    expect((await play(2)).status).toBe(403);
  });
});

describe("the UK's site", () => {
  it("has no quick class games: the server refuses them, whatever the page asks", async () => {
    const uk = createApiServer({ db, ums: { ...UMS_CFG, appOrigin: "https://materials.mr-salih.uk" }, flows: fixedFlows() });
    await new Promise<void>((r) => uk.listen(0, "127.0.0.1", r));
    try {
      const { code } = await host(); // the same database, made elsewhere
      base = `http://127.0.0.1:${(uk.address() as AddressInfo).port}`;
      expect((await call("GET", "/api/modes")).body).toMatchObject({ guest: true, quick: false });
      expect((await call("POST", "/api/sessions", { settings: SETTINGS })).status).toBe(403);
      expect((await join(code)).status).toBe(403);
      expect(db.prepare("SELECT count(*) AS n FROM players").get()).toEqual({ n: 0 });
    } finally {
      uk.close();
    }
  });
});

describe("the address a limit counts", () => {
  const start = (headers: Record<string, string>) =>
    fetch(`${base}/api/sessions`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ settings: SETTINGS }) }).then((r) => r.status);

  it("is the one the front door wrote last: nothing a visitor sends gets round it, and visitors don't share one", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = await start({ "x-forwarded-for": `10.0.0.${i}, 203.0.113.7`, "cf-connecting-ip": `10.1.0.${i}`, "x-real-ip": "172.18.0.2" });
    expect(last).toBe(429);
    expect(await start({ "x-forwarded-for": "203.0.113.8", "x-real-ip": "172.18.0.2" })).toBe(201);
  });
});

describe("checks", () => {
  it("normalises codes and names", () => {
    expect(normaliseCode(" abc-23k ")).toBe("ABC23K");
    expect(normaliseCode("ABC10K")).toBeNull(); // 1 and 0 are never in a code
    expect(shortName("Sam Taylor")).toBe("Sam T.");
    expect(shortName("Mary Jane van Dyke")).toBe("Mary D.");
    expect(shortName("Cher")).toBe("Cher");
  });

  it("names players colour-material-animal, never twice in a game", () => {
    const n = randomName();
    expect(n).toMatch(NAME);
    const [c, m, a] = n!.split("-");
    expect(NAME_COLOURS).toContain(c);
    expect(NAME_MATERIALS).toContain(m);
    expect(NAME_ANIMALS).toContain(a);
    const all = new Set<string>();
    for (const c2 of NAME_COLOURS) for (const m2 of NAME_MATERIALS) for (const a2 of NAME_ANIMALS) all.add(`${c2}-${m2}-${a2}`);
    const last = [...all].pop()!;
    all.delete(last);
    expect(randomName(all)).toBe(last);
    all.add(last);
    expect(randomName(all)).toBeNull();
  });

  it("checks settings and progress against the game's rules", () => {
    expect(parseSettings(SETTINGS).error).toBeUndefined();
    expect(parseSettings({ ...SETTINGS, minutes: 31 }).error).toBeTruthy();
    expect(parseSettings({ ...SETTINGS, categories: ["Bad Id"] }).error).toBeTruthy();
    const day = { mode: "day" };
    expect(parseProgress({ money: 125, served: 3, full: 2, finished: false }, day).error).toBeUndefined();
    expect(parseProgress({ money: 150, served: 3, full: 2, finished: false }, day).error).toBeTruthy(); // more than 2 full + 1 partial
    expect(parseProgress({ money: 75, served: 3, full: 2, finished: false }, day).error).toBeTruthy(); // less than 2 full sales
    expect(parseProgress({ money: 0, served: 9, full: 0, finished: true }, day).error).toBeTruthy(); // a day is 8 customers
    expect(parseProgress({ money: 0, served: 9, full: 0, finished: true }, { mode: "timed" }).error).toBeUndefined();
  });
});

describe("quick class games (zero personal data)", () => {
  it("anyone hosts one without an account; players are named by the game and can't choose a name", async () => {
    const { code, hostToken, session } = await host();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(hostToken).toMatch(/^host_/);
    expect(session).toMatchObject({ quick: true, title: "", classId: null, deletedAt: expect.any(String) }); // a typed title isn't kept
    expect(db.prepare("SELECT owner_sub, title FROM sessions").get()).toEqual({ owner_sub: "", title: "" });

    const preview = await call("GET", `/api/sessions/${code.toLowerCase()}`);
    expect(preview.body).toMatchObject({ code, settings: SETTINGS, open: true, quick: true });
    expect((await call("GET", "/api/sessions/ZZZZZZ")).status).toBe(404);

    const a = await join(code, { name: "Sam Taylor" }, "some-sign-in-token");
    expect(a.status).toBe(201);
    expect(a.body.name).toMatch(NAME);
    expect(a.body.name).not.toContain("Sam");
    const b = await join(code);
    expect(b.body.name).toMatch(NAME);
    expect(b.body.name).not.toBe(a.body.name);
    expect(db.prepare("SELECT count(*) AS n FROM players WHERE person_id IS NOT NULL").get()).toEqual({ n: 0 });
    expect(outside).toEqual([]); // nothing asked of UMS, nothing sent anywhere
  });

  it("limits how many games one address can start", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await call("POST", "/api/sessions", { settings: SETTINGS })).status;
    expect(last).toBe(429);
  });

  it("ranks each player's best game and shows the board to its host only", async () => {
    const { code, hostToken } = await host(SETTINGS, false, true);
    const other = await host();
    const a = (await join(code)).body;
    const b = (await join(code)).body;
    const c = (await join(code)).body;
    const d = (await join(code)).body; // joined, not playing yet

    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
    minutes(1);
    expect((await report(code, a, G1, { money: 100, served: 2, full: 2, finished: false })).body).toEqual({ rank: 1, of: 1 });
    await report(code, b, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(2);
    await report(code, b, G1, { money: 150, served: 4, full: 2, finished: true });
    await report(code, c, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(2);
    const r = await report(code, c, G1, { money: 150, served: 3, full: 3, finished: true });
    expect(r.body).toEqual({ rank: 1, of: 3 }); // same money as b with fewer customers

    await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false });
    minutes(1);
    await report(code, a, G2, { money: 25, served: 1, full: 0, finished: true });

    expect((await call("GET", `/api/sessions/${code}/board`)).status).toBe(401);
    expect((await call("GET", `/api/sessions/${code}/board`, undefined, other.hostToken)).status).toBe(401);
    expect((await call("GET", `/api/sessions/${code}/board`, undefined, a.playerToken)).status).toBe(401);
    const board = await call("GET", `/api/sessions/${code}/board`, undefined, hostToken);
    expect(board.status).toBe(200);
    expect(board.body.players.map((p: { name: string; rank: number | null; money: number | null; games: number }) => [p.name, p.rank, p.money, p.games])).toEqual([
      [c.name, 1, 150, 1],
      [b.name, 2, 150, 1],
      [a.name, 3, 100, 2],
      [d.name, null, null, 0],
    ]);

    // The host takes a player off the board, or removes them altogether.
    expect((await call("POST", `/api/sessions/${code}/players/${c.playerId}/hidden`, { hidden: true }, hostToken)).status).toBe(200);
    expect((await call("POST", `/api/sessions/${code}/players/${d.playerId}/remove`, undefined, a.playerToken)).status).toBe(401);
    expect((await call("POST", `/api/sessions/${code}/players/${d.playerId}/remove`, undefined, hostToken)).body).toEqual({ id: d.playerId, removed: true });
    const after = await call("GET", `/api/sessions/${code}/board`, undefined, hostToken);
    expect(after.body.players.map((p: { name: string }) => p.name)).not.toContain(d.name);
    expect(after.body.players.find((p: { name: string }) => p.name === c.name)).toMatchObject({ hidden: true, rank: null });
    // A removed player's token no longer works.
    expect((await call("GET", `/api/sessions/${code}/players/${d.playerId}`, undefined, d.playerToken)).status).toBe(401);
    expect((await report(code, d, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(401);
  });

  it("keeps scores and places off the board unless the host asks for them", async () => {
    const { code, hostToken, session } = await host();
    expect(session).toMatchObject({ scores: false, ranks: false });
    const a = (await join(code)).body;
    const b = (await join(code)).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(1);
    expect((await report(code, a, G1, { money: 100, served: 2, full: 2, finished: true })).body).toEqual({ rank: null, of: 0 });
    const board = await call("GET", `/api/sessions/${code}/board`, undefined, hostToken);
    expect(board.body.players.map((p: { name: string }) => p.name)).toEqual([a.name, b.name].sort((x, y) => x.localeCompare(y)));
    expect(board.body.players.find((p: { name: string }) => p.name === a.name)).toMatchObject({ rank: null, money: null, served: null, full: null, percent: null, total: 0, games: 1, finished: true });
  });

  it("refuses scores that can't happen, or from someone else", async () => {
    const { code } = await host();
    const a = (await join(code)).body;
    const b = (await join(code)).body;
    expect((await report(code, { ...a, playerToken: b.playerToken }, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(401);
    expect((await report(code, a, G1, { money: 400, served: 8, full: 8, finished: true })).status).toBe(409); // a whole day at once
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    expect((await report(code, a, G1, { money: 300, served: 6, full: 6, finished: false })).status).toBe(409); // too fast
    minutes(1);
    expect((await report(code, a, G1, { money: 100, served: 2, full: 2, finished: false })).status).toBe(200);
    expect((await report(code, a, G1, { money: 100, served: 2, full: 2, finished: false })).status).toBe(200); // a repeat is fine
    expect((await report(code, a, G1, { money: 50, served: 1, full: 1, finished: false })).status).toBe(409); // backwards
    expect((await report(code, a, G1, { money: 125, served: 2, full: 2, finished: false })).status).toBe(400);
    expect((await report(code, a, G1, { money: 150, served: 3, full: 3, finished: true })).status).toBe(200);
    expect((await report(code, a, G1, { money: 200, served: 4, full: 4, finished: true })).status).toBe(409); // finished
  });

  it("stops new players and games when the host stops it, lets games finish, then deletes everything", async () => {
    const { code, hostToken } = await host();
    const a = (await join(code)).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    expect((await call("POST", `/api/sessions/${code}/open`, { open: false }, a.playerToken)).status).toBe(401);
    const stopped = await call("POST", `/api/sessions/${code}/open`, { open: false }, hostToken);
    expect(stopped.body.open).toBe(false);
    expect((await join(code)).status).toBe(410);
    expect((await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false })).status).toBe(410);
    minutes(5);
    expect((await report(code, a, G1, { money: 50, served: 1, full: 1, finished: true })).status).toBe(200);
    expect(purgeOldSessions(db, new Date(clock))).toBe(0); // games under way may still finish
    minutes(31);
    expect(purgeOldSessions(db, new Date(clock))).toBe(1);
    expect(db.prepare("SELECT (SELECT count(*) FROM sessions) + (SELECT count(*) FROM players) + (SELECT count(*) FROM plays) AS n").get()).toEqual({ n: 0 });
  });

  it("deletes a game left running once its three hours and the grace have passed", async () => {
    const { code } = await host();
    const a = (await join(code)).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(3 * 60 + 1);
    expect((await call("GET", `/api/sessions/${code}`)).body.open).toBe(false);
    expect((await join(code)).status).toBe(410);
    expect(purgeOldSessions(db, new Date(clock))).toBe(0);
    minutes(35);
    expect(purgeOldSessions(db, new Date(clock))).toBe(1);
    expect((await call("GET", `/api/sessions/${code}`)).status).toBe(404);
  });

  it("the host ends the game and everything in it is deleted at once", async () => {
    const { code, hostToken } = await host();
    const a = (await join(code)).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    expect((await call("POST", `/api/sessions/${code}/end`, undefined, a.playerToken)).status).toBe(401);
    expect((await call("POST", `/api/sessions/${code}/end`, undefined, hostToken)).body).toEqual({ ended: true, deleted: true });
    expect(db.prepare("SELECT (SELECT count(*) FROM sessions) + (SELECT count(*) FROM players) + (SELECT count(*) FROM plays) AS n").get()).toEqual({ n: 0 });
    expect((await call("GET", `/api/sessions/${code}`)).status).toBe(404);
  });

  it("gives each player's best game as a percentage of the money on offer, and their total takings", async () => {
    expect(percentOf(400, 8)).toBe(100);
    expect(percentOf(125, 3)).toBe(83);
    expect(percentOf(0, 0)).toBeNull();
    const { code, hostToken } = await host(SETTINGS, false, true);
    const a = (await join(code)).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(1);
    await report(code, a, G1, { money: 125, served: 3, full: 2, finished: true });
    await report(code, a, G2, { money: 25, served: 1, full: 0, finished: true });
    const board = await call("GET", `/api/sessions/${code}/board`, undefined, hostToken);
    expect(board.body.players[0]).toMatchObject({ money: 125, percent: 83, total: 150, games: 2 });
  });

  it("live games wait in a lobby until the host starts them, then everyone plays one game with the same customers", async () => {
    const { code, hostToken, session } = await host(SETTINGS, true);
    expect(session).toMatchObject({ live: true, startedAt: null, open: true });
    const a = (await join(code)).body;
    const b = (await join(code)).body;
    expect(a).toMatchObject({ seed: null, played: false });
    const state = (p: { playerId: string; playerToken: string }) => call("GET", `/api/sessions/${code}/players/${p.playerId}`, undefined, p.playerToken);
    expect((await state(a)).body).toMatchObject({ seed: null, session: { startedAt: null } });
    expect((await call("GET", `/api/sessions/${code}/players/${a.playerId}`, undefined, b.playerToken)).status).toBe(401);
    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(409);

    expect((await call("POST", `/api/sessions/${code}/start`, undefined, a.playerToken)).status).toBe(401);
    const started = await call("POST", `/api/sessions/${code}/start`, undefined, hostToken);
    expect(started.body.startedAt).toBeTruthy();
    const sa = (await state(a)).body;
    const sb = (await state(b)).body;
    expect(sa.seed).toBeGreaterThan(0);
    expect(sb.seed).toBe(sa.seed);

    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
    expect((await state(a)).body.played).toBe(true);
    // The player's game so far, so a browser that lost it can carry on with the same game.
    expect((await report(code, a, G1, { money: 50, served: 1, full: 1, finished: false })).status).toBe(200);
    expect((await state(a)).body).toMatchObject({ takesScores: true, play: { gameId: G1, money: 50, served: 1, full: 1, finished: false } });
    expect(sb).toMatchObject({ played: false, play: null });
    expect((await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false })).status).toBe(409); // one game each
    const late = (await join(code)).body;
    expect(late).toMatchObject({ seed: sa.seed, played: false });

    const plain = await host();
    expect((await call("POST", `/api/sessions/${plain.code}/start`, undefined, plain.hostToken)).status).toBe(400);
  });

  it("a class game needs its class's teacher; nobody joins one with just the code", async () => {
    expect((await call("POST", "/api/sessions", { settings: SETTINGS, classId: "00000000-0000-4000-8000-000000000009" })).status).toBe(401);
  });
});
