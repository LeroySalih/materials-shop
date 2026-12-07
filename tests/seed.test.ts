import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAnswers } from "../server/classes.mjs";
import { openDb } from "../server/db.mjs";
import { parseProgress, parseSettings, purgeOldSessions } from "../server/leaderboard.mjs";
import { CLASSES, runSeed, seedPresent } from "../scripts/seed.mjs";

const tempDb = async () => join(await mkdtemp(join(tmpdir(), "seed-")), "materials-shop.db");
type Row = Record<string, unknown>;

describe("scripts/seed.mjs", () => {
  it("writes the same data when run twice", async () => {
    const file = await tempDb();
    const first = runSeed(file);
    const second = runSeed(file);
    expect(second).toEqual(first);
    const db = openDb(file);
    expect(seedPresent(db)).toEqual({
      shop_classes: first.shop_classes, class_plays: first.class_plays, homework: first.homework,
      sessions: first.sessions, players: first.players, plays: first.plays, flags: first.flags,
    });
    expect(first.class_plays).toBeGreaterThan(50);
    db.close();
  });

  it("refuses a database with real classes unless forced", async () => {
    const file = await tempDb();
    const db = openDb(file);
    db.prepare("INSERT INTO shop_classes (ums_class_id, ums_school_id, settings, added_at) VALUES ('real-class', 'real-school', NULL, ?)").run(new Date().toISOString());
    db.close();
    expect(() => runSeed(file)).toThrow(/test databases only/);
    expect(runSeed(file, { force: true }).shop_classes).toBe(CLASSES.length);
    const after = openDb(file);
    expect(after.prepare("SELECT count(*) AS n FROM shop_classes WHERE ums_class_id = 'real-class'").get()).toEqual({ n: 1 });
    after.close();
  });

  it("only writes data the API itself would accept, with no names of real people", async () => {
    const file = await tempDb();
    runSeed(file);
    const db = openDb(file);
    for (const c of db.prepare("SELECT settings FROM shop_classes WHERE settings IS NOT NULL").all() as Row[]) {
      expect(parseSettings(JSON.parse(String(c.settings))).error).toBeUndefined();
    }
    for (const p of db.prepare("SELECT * FROM class_plays").all() as Row[]) {
      const settings = JSON.parse(String(p.settings));
      const progress = { money: Number(p.money), served: Number(p.served), full: Number(p.full), finished: p.finished === 1 };
      expect(parseProgress(progress, settings).error).toBeUndefined();
      expect(parseAnswers(JSON.parse(String(p.answers)), progress).error).toBeUndefined();
    }
    // Class game players carry a UMS-style id and no stored name; quick game names are made up.
    for (const p of db.prepare("SELECT * FROM players").all() as Row[]) {
      if (p.person_id) expect(p.name).toBe("");
      else expect(String(p.name)).toMatch(/^[a-z]+-[a-z]+-[a-z]+$/);
    }
    // The tidy-up the API runs on start must not delete the seed's games.
    expect(purgeOldSessions(db)).toBe(0);
    db.close();
  });
});
