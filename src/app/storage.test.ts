import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../engine/game";
import { EMPTY, load, progressFile, readProgressFile, save } from "./storage";

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe("storage", () => {
  it("keeps only the settings in the browser", () => {
    const settings = { ...DEFAULT_SETTINGS, difficulty: "expert" as const };
    save({ settings, misses: { oak: 2 }, best: { day: 300 }, history: [] });
    expect([...store.keys()]).toEqual(["materials-shop.v3"]);
    expect(JSON.parse(store.get("materials-shop.v3")!)).toEqual({ settings });
    expect(load()).toEqual({ ...EMPTY, settings });
  });

  it("moves the settings from an old record and drops its progress and old keys", () => {
    store.set("materials-shop.v2", JSON.stringify({ settings: { ...DEFAULT_SETTINGS, minutes: 7 }, misses: { oak: 1 }, best: { day: 100 }, history: [{}], callbackUrl: "x" }));
    store.set("materials-shop.classroom", "{}");
    store.set("materials-shop.teacher", "tok");
    const s = load();
    expect(s.settings.minutes).toBe(7);
    expect(s.best).toEqual({});
    expect([...store.keys()]).toEqual(["materials-shop.v3"]);
  });

  it("saves progress to a file and opens it again", () => {
    const at = "2026-12-05T10:00:00.000Z";
    const saved = { ...EMPTY, misses: { oak: 2 }, best: { day: 320 }, history: [{ at, money: 320, served: 8, full: 6, partial: 1, lost: 1, mode: "day", minutes: null, contentVersion: "1.2.0" }] };
    const back = readProgressFile(progressFile(saved as never), EMPTY);
    expect(back.best).toEqual({ day: 320 });
    expect(back.misses).toEqual({ oak: 2 });
    expect(back.history).toHaveLength(1);
    expect(() => readProgressFile("{}", EMPTY)).toThrow(/isn't a Materials Shop progress file/);
    expect(() => readProgressFile("not json", EMPTY)).toThrow();
  });
});
