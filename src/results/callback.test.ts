import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT } from "../content";
import { validReasonsFor } from "../engine";
import { DEFAULT_SETTINGS, newGame, reduce, type GameState } from "../engine/game";
import { RESULT_SCHEMA, buildPayload, captureStartupToken, flushQueue, pendingCount, sendResult } from "./callback";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
});

function playedGame(): GameState {
  let s = newGame(CONTENT, DEFAULT_SETTINGS, {}, 9);
  // One full sale, then one lost sale, then quit.
  const good = s.job.good[0] as string;
  s = reduce(CONTENT, s, { type: "choose", matId: good });
  s = reduce(CONTENT, s, { type: "answer", propId: validReasonsFor(s.job, CONTENT.materials.find((m) => m.id === good)!)[0] as string });
  s = reduce(CONTENT, s, { type: "next" });
  const bad = CONTENT.materials.find((m) => ![...s.job.good, ...s.job.ok].includes(m.id))!.id;
  s = reduce(CONTENT, s, { type: "choose", matId: bad });
  s = reduce(CONTENT, s, { type: "answer", propId: s.options[0] as string });
  return reduce(CONTENT, s, { type: "quit" });
}

const payload = () => buildPayload(playedGame(), "1.1.0", new Date("2026-12-02T10:00:00Z"), new Date("2026-12-02T10:03:00Z"), "g-1");

describe("buildPayload", () => {
  it("describes the game without naming the pupil", () => {
    const p = payload();
    expect(p).toMatchObject({ schema: RESULT_SCHEMA, gameId: "g-1", contentVersion: "1.1.0", mode: "day", served: 2, full: 1, lost: 1, money: 50, stars: 4 });
    expect(p.answers).toHaveLength(2);
    expect(Object.values(p.missedMaterials).every((n) => n === 1)).toBe(true);
    expect(JSON.stringify(p)).not.toMatch(/name|email/i);
  });
});

describe("sendResult", () => {
  it("posts JSON with the bearer token", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await sendResult("https://r.example.org/hook", "tok", payload(), fetchMock)).toBe("sent");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://r.example.org/hook");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body as string).gameId).toBe("g-1");
    expect(pendingCount()).toBe(0);
  });

  it("queues when offline and sends on the next flush", async () => {
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await sendResult("https://r.example.org/hook", "tok", payload(), offline)).toBe("queued");
    expect(pendingCount()).toBe(1);
    const online = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await flushQueue(online)).toBe(1);
    expect(pendingCount()).toBe(0);
  });

  it("keeps a result queued on a server error, drops it when rejected", async () => {
    await sendResult("https://r.example.org/hook", "tok", payload(), vi.fn(async () => new Response(null, { status: 503 })));
    expect(pendingCount()).toBe(1);
    await flushQueue(vi.fn(async () => new Response(null, { status: 401 })));
    expect(pendingCount()).toBe(0);
  });

  it("does not queue a result the server rejects", async () => {
    expect(await sendResult("https://r.example.org/hook", "bad", payload(), vi.fn(async () => new Response(null, { status: 403 })))).toBe("rejected");
    expect(pendingCount()).toBe(0);
  });
});

describe("captureStartupToken", () => {
  it("takes the token from the address and removes it", () => {
    const replaceState = vi.fn();
    const loc = { hash: "#token=abc.def&x=1", pathname: "/", search: "?seed=1" } as Location;
    expect(captureStartupToken(loc, { state: null, replaceState } as unknown as History)).toBe("abc.def");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/?seed=1#x=1");
    // Remembered for this tab after the address is cleaned.
    expect(captureStartupToken({ hash: "", pathname: "/", search: "" } as Location, { state: null, replaceState } as unknown as History)).toBe("abc.def");
  });
});
