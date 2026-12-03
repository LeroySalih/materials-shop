import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiServer } from "../server/api.mjs";
import { openDb } from "../server/db.mjs";
import { cleanNickname, normaliseCode, parseProgress, parseSettings, percentOf, purgeOldSessions, shortName } from "../server/leaderboard.mjs";

const SETTINGS = { mode: "day", minutes: 5, categories: [], difficulty: "standard", pastPapersOnly: false };

const USERS: Record<string, { sub: string; roles: string[]; name: string }> = {
  teacher: { sub: "t1", roles: ["teacher"], name: "Leroy Salih" },
  teacher2: { sub: "t2", roles: ["teacher"], name: "Other Teacher" },
  sam: { sub: "p1", roles: ["pupil"], name: "Sam Taylor" },
  sam2: { sub: "p2", roles: ["pupil"], name: "Sam Tomkins" },
};
const dino = (async (_url: string, init?: RequestInit) => {
  const auth = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
  const u = USERS[auth];
  return u ? Response.json(u) : new Response(null, { status: 401 });
}) as typeof fetch;

let db: DatabaseSync;
let base: string;
let close: () => void;
let clock: number;

beforeEach(async () => {
  clock = Date.parse("2026-12-02T09:00:00Z");
  db = openDb(":memory:");
  const server = createApiServer({ db, dinoOrigin: "https://dino.test", fetchImpl: dino, now: () => new Date(clock) });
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

async function start(settings = SETTINGS) {
  const r = await call("POST", "/api/sessions", { settings, title: " 10D  materials " }, "teacher");
  expect(r.status).toBe(201);
  return r.body.code as string;
}
async function join(code: string, name?: string, token?: string) {
  return call("POST", `/api/sessions/${code}/join`, name === undefined ? {} : { name }, token);
}
const report = (code: string, p: { playerId: string; playerToken: string }, gameId: string, progress: object) =>
  call("POST", `/api/sessions/${code}/players/${p.playerId}/plays/${gameId}`, progress, p.playerToken);
const G1 = "00000000-0000-4000-8000-000000000001";
const G2 = "00000000-0000-4000-8000-000000000002";

describe("checks", () => {
  it("normalises codes and names", () => {
    expect(normaliseCode(" abc-23k ")).toBe("ABC23K");
    expect(normaliseCode("ABC10K")).toBeNull(); // 1 and 0 are never in a code
    expect(shortName("Sam Taylor")).toBe("Sam T.");
    expect(shortName("Mary Jane van Dyke")).toBe("Mary D.");
    expect(shortName("Cher")).toBe("Cher");
    expect(cleanNickname("  <b>Zoë</b>   the  great!!! ")).toBe("bZoëb the great");
    expect(cleanNickname("<>")).toBeNull();
    expect(cleanNickname("x".repeat(40))).toHaveLength(20);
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

describe("class leaderboard", () => {
  it("only teachers start sessions, and pupils join with the code", async () => {
    expect((await call("POST", "/api/sessions", { settings: SETTINGS })).status).toBe(401);
    expect((await call("POST", "/api/sessions", { settings: SETTINGS }, "sam")).status).toBe(401);
    const code = await start();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    const preview = await call("GET", `/api/sessions/${code.toLowerCase()}`);
    expect(preview.body).toMatchObject({ code, title: "10D materials", settings: SETTINGS, open: true });
    expect((await call("GET", "/api/sessions/ZZZZZZ")).status).toBe(404);

    expect((await join(code, "  ")).status).toBe(400);
    const guest = await join(code, "Ace");
    expect(guest.status).toBe(201);
    expect(guest.body).toMatchObject({ name: "Ace", playerToken: expect.any(String), session: { code } });
    expect((await join(code, "ace")).body.name).toBe("ace 2");

    // A DINO pupil appears as first name and initial, whatever name they typed; joining again is the same player.
    const sam = await join(code, "Whatever", "sam");
    expect(sam.body.name).toBe("Sam T.");
    const again = await join(code, undefined, "sam");
    expect(again.body.playerId).toBe(sam.body.playerId);
    expect(again.body.playerToken).not.toBe(sam.body.playerToken);
    expect((await join(code, undefined, "sam2")).body.name).toBe("Sam T. 2");
    expect((await join(code, "x", "not-a-token")).status).toBe(401);
    expect(db.prepare("SELECT count(*) AS n FROM players").get()).toEqual({ n: 4 });
  });

  it("ranks each pupil's best game and shows the board to its teacher only", async () => {
    const code = await start();
    const a = (await join(code, "Ana")).body;
    const b = (await join(code, "Ben")).body;
    const c = (await join(code, "Cat")).body;
    await join(code, "Dee"); // joined, not playing yet

    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
    minutes(1);
    expect((await report(code, a, G1, { money: 100, served: 2, full: 2, finished: false })).body).toEqual({ rank: 1, of: 1 });
    await report(code, b, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(2);
    await report(code, b, G1, { money: 150, served: 4, full: 2, finished: true });
    await report(code, c, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(2);
    const r = await report(code, c, G1, { money: 150, served: 3, full: 3, finished: true });
    expect(r.body).toEqual({ rank: 1, of: 3 }); // same money as Ben with fewer customers

    // Ana's second game is worse; her first still counts.
    await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false });
    minutes(1);
    await report(code, a, G2, { money: 25, served: 1, full: 0, finished: true });

    expect((await call("GET", `/api/sessions/${code}/board`)).status).toBe(401);
    expect((await call("GET", `/api/sessions/${code}/board`, undefined, "teacher2")).status).toBe(401);
    const board = await call("GET", `/api/sessions/${code}/board`, undefined, "teacher");
    expect(board.status).toBe(200);
    expect(board.body.players.map((p: { name: string; rank: number | null; money: number | null; games: number }) => [p.name, p.rank, p.money, p.games])).toEqual([
      ["Cat", 1, 150, 1],
      ["Ben", 2, 150, 1],
      ["Ana", 3, 100, 2],
      ["Dee", null, null, 0],
    ]);
    expect(board.body.players[2]).toMatchObject({ playing: false, finished: true });

    // The teacher takes a pupil off the board.
    expect((await call("POST", `/api/sessions/${code}/players/${c.playerId}/hidden`, { hidden: true }, "teacher")).status).toBe(200);
    const after = await call("GET", `/api/sessions/${code}/board`, undefined, "teacher");
    expect(after.body.players.find((p: { name: string }) => p.name === "Cat")).toMatchObject({ hidden: true, rank: null });
    expect(after.body.players.find((p: { name: string }) => p.name === "Ben").rank).toBe(1);

    const list = await call("GET", "/api/sessions", undefined, "teacher");
    expect(list.body.sessions).toEqual([expect.objectContaining({ code, players: 4, open: true })]);
    expect((await call("GET", "/api/sessions", undefined, "teacher2")).body.sessions).toEqual([]);
  });

  it("refuses scores that can't happen, or from someone else", async () => {
    const code = await start();
    const a = (await join(code, "Ana")).body;
    const b = (await join(code, "Ben")).body;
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

  it("stops new pupils and games when the teacher stops it or after three hours, and lets games finish", async () => {
    const code = await start();
    const a = (await join(code, "Ana")).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    expect((await call("POST", `/api/sessions/${code}/open`, { open: false }, "sam")).status).toBe(401);
    const stopped = await call("POST", `/api/sessions/${code}/open`, { open: false }, "teacher");
    expect(stopped.body.open).toBe(false);
    expect((await join(code, "Late")).status).toBe(410);
    expect((await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false })).status).toBe(410);
    minutes(5);
    expect((await report(code, a, G1, { money: 50, served: 1, full: 1, finished: true })).status).toBe(200);

    expect((await call("POST", `/api/sessions/${code}/open`, { open: true }, "teacher")).body.open).toBe(true);
    expect((await join(code, "Late")).status).toBe(201);
    minutes(3 * 60 + 1);
    expect((await call("GET", `/api/sessions/${code}`)).body.open).toBe(false);
    expect((await join(code, "Later")).status).toBe(410);
    minutes(40);
    expect((await report(code, a, G1, { money: 50, served: 1, full: 1, finished: true })).status).toBe(410);
  });

  it("gives each pupil's best game as a percentage of the money on offer, and their total takings", async () => {
    expect(percentOf(400, 8)).toBe(100);
    expect(percentOf(125, 3)).toBe(83);
    expect(percentOf(0, 0)).toBeNull();
    const code = await start();
    const a = (await join(code, "Ana")).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    minutes(1);
    await report(code, a, G1, { money: 125, served: 3, full: 2, finished: true });
    await report(code, a, G2, { money: 25, served: 1, full: 0, finished: true });
    const board = await call("GET", `/api/sessions/${code}/board`, undefined, "teacher");
    expect(board.body.players[0]).toMatchObject({ money: 125, percent: 83, total: 150, games: 2 });
  });

  it("live games wait in a lobby until the teacher starts them, then everyone plays one game with the same customers", async () => {
    const r = await call("POST", "/api/sessions", { settings: SETTINGS, title: "Live", live: true }, "teacher");
    expect(r.body).toMatchObject({ live: true, startedAt: null, open: true });
    const code = r.body.code as string;
    const a = (await join(code, "Ana")).body;
    const b = (await join(code, "Ben")).body;
    expect(a).toMatchObject({ seed: null, played: false });
    const state = (p: { playerId: string; playerToken: string }) => call("GET", `/api/sessions/${code}/players/${p.playerId}`, undefined, p.playerToken);
    expect((await state(a)).body).toMatchObject({ seed: null, session: { startedAt: null } });
    expect((await call("GET", `/api/sessions/${code}/players/${a.playerId}`, undefined, b.playerToken)).status).toBe(401);
    // No games before the start.
    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(409);

    expect((await call("POST", `/api/sessions/${code}/start`, undefined, "teacher2")).status).toBe(401);
    const started = await call("POST", `/api/sessions/${code}/start`, undefined, "teacher");
    expect(started.body.startedAt).toBeTruthy();
    const sa = (await state(a)).body;
    const sb = (await state(b)).body;
    expect(sa.seed).toBeGreaterThan(0);
    expect(sb.seed).toBe(sa.seed);

    expect((await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false })).status).toBe(200);
    expect((await state(a)).body.played).toBe(true);
    expect((await report(code, a, G2, { money: 0, served: 0, full: 0, finished: false })).status).toBe(409); // one game each
    // Joining late starts straight away with the same customers.
    const late = (await join(code, "Late")).body;
    expect(late).toMatchObject({ seed: sa.seed, played: false });

    // A game that isn't live can't be started.
    const plain = await start();
    expect((await call("POST", `/api/sessions/${plain}/start`, undefined, "teacher")).status).toBe(400);
  });

  it("deletes sessions after 30 days", async () => {
    const code = await start();
    const a = (await join(code, "Ana")).body;
    await report(code, a, G1, { money: 0, served: 0, full: 0, finished: false });
    expect(purgeOldSessions(db, new Date(clock + 29 * 86_400_000))).toBe(0);
    expect(purgeOldSessions(db, new Date(clock + 31 * 86_400_000))).toBe(1);
    expect(db.prepare("SELECT (SELECT count(*) FROM players) + (SELECT count(*) FROM plays) AS n").get()).toEqual({ n: 0 });
  });
});
