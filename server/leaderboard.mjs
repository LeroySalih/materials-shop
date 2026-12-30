// Class games and quick class games (docs/LEADERBOARD.md, docs/DATA-RULES.md).
//
// A **class game** is started by a teacher (signed in with their school account) for one of their
// UMS classes in Materials Shop: the class's pupils join signed in with their school account (UMS
// says who is in the class), and their games are kept with the class (classes.mjs) under the
// school's agreement. A player keeps their person id, never a name: the teacher's board reads the
// pupils' names from UMS each time.
//
// A **quick class game** is a zero-data game: anyone can host one, with no account. The host gets a
// random host token, held in that browser tab only; every player is given a random name by the
// game ("red-wood-fox") and never types one; nobody signs in. When the game ends (the host ends it,
// or OPEN_HOURS + GRACE_MINUTES pass) the session, its players and their games are deleted
// (purgeOldSessions, run every few minutes). Nothing about a quick game is logged.
//
//   POST /api/sessions                                  {settings, live, classId?}: with classId (a UMS class id), its teacher
//                                                       starts a class game; without, anyone starts a quick game
//                                                       and gets {hostToken} (rate-limited per address, in memory)
//   GET  /api/sessions                                  teacher: their class games from the last 30 days
//   GET  /api/sessions/<code>                           anyone: settings, whether it is open
//   POST /api/sessions/<code>/join                      a quick game: anyone, {} (the game names them);
//                                                       a class game: its pupils, with their context token (Bearer)
//   GET  /api/sessions/<code>/players/<id>             the player (Bearer player token): has the live game started?
//   POST /api/sessions/<code>/players/<id>/plays/<gameId>  the player (Bearer player token): {money, served, full, finished}
//   GET  /api/sessions/<code>/board                     the host (Bearer host token) or the class game's teacher: the ranked board
//   POST /api/sessions/<code>/open                      the host or teacher: {open: false} stops new players and games
//   POST /api/sessions/<code>/start                     the host or teacher, live games: starts the game for everyone
//   POST /api/sessions/<code>/end                       the host of a quick game: ends it and deletes everything in it now
//   POST /api/sessions/<code>/players/<id>/hidden       the host or teacher: {hidden: true} takes a player off the board
//   POST /api/sessions/<code>/players/<id>/remove       the host or teacher: removes the player and their games (their token stops working)
//
// A live game waits in a lobby until the host starts it. Then every player plays one game with the
// same settings and the same customers (one seed), starting together. Players who join after the
// start begin straight away.
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1
export const CODE_LENGTH = 6;
export const OPEN_HOURS = 3; // a session takes new pupils and games for this long, unless the teacher stops it first
export const GRACE_MINUTES = 35; // games already started may finish (a timed game is at most 30 minutes)
/** Class games (a school's data) are kept this long; quick games only until they end. */
export const KEEP_DAYS = 30;
export const MAX_NAME = 20;
const MAX_QUICK_PLAYERS = 60;
const QUICK_GAMES_PER_HOUR = 20; // per address, in memory
const MAX_PLAYS = 50; // games per pupil per session
const PLAYING_MS = 3 * 60_000; // a game updated this recently counts as being played
const ID = /^[a-z0-9-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);
const DIFFICULTIES = new Set(["starter", "standard", "expert"]);
const DAY_LENGTH = 8;
const FULL = 50;
const PARTIAL = 25;
const MAX_SEED = 2 ** 31 - 1;

/**
 * Takings as a share of the money on offer: every customer served could have paid £50 for a full
 * sale. A finished day of 8 customers is out of £400. Null before the first customer.
 */
export function percentOf(money, served) {
  return served > 0 ? Math.round((100 * money) / (FULL * served)) : null;
}

const hash = (s) => createHash("sha256").update(s).digest("hex");
const minutesAfter = (iso, m) => new Date(Date.parse(iso) + m * 60_000).toISOString();

export function newCode() {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/** Codes are typed by pupils: ignore case, spaces and dashes. */
export function normaliseCode(raw) {
  const c = String(raw ?? "").toUpperCase().replace(/[\s-]+/g, "");
  return CODE.test(c) ? c : null;
}

/** The game settings everyone in the session plays with. Same shape as the app's Settings. */
export function parseSettings(raw) {
  if (!raw || typeof raw !== "object") return { error: "Expected settings." };
  const { mode, minutes, categories, difficulty, pastPapersOnly } = raw;
  if (mode !== "day" && mode !== "timed") return { error: "Bad mode." };
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) return { error: "Bad minutes." };
  if (!Array.isArray(categories) || categories.length > 20 || !categories.every((c) => typeof c === "string" && ID.test(c))) return { error: "Bad categories." };
  if (!DIFFICULTIES.has(difficulty)) return { error: "Bad difficulty." };
  if (typeof pastPapersOnly !== "boolean") return { error: "Bad pastPapersOnly." };
  return { settings: { mode, minutes, categories: [...new Set(categories)], difficulty, pastPapersOnly } };
}

/** "Sam Taylor" -> "Sam T." DINO gives the full name; the board only needs a first name and initial. */
export function shortName(full) {
  const words = String(full ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const first = words[0].slice(0, MAX_NAME);
  return words.length > 1 ? `${first} ${[...words[words.length - 1]][0].toUpperCase()}.` : first;
}

/** A first name and initial from UMS's name for a pupil, for the class lists. */
export function cleanName(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.normalize("NFC").replace(/[^\p{L}\p{N} '.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return s.length ? s : null;
}

// A quick game's players are named colour-material-animal ("red-wood-fox"): the materials are the
// game's own. 12 x 18 x 20 = 4320 names, so a game of 60 always finds a free one.
export const NAME_COLOURS = ["red", "blue", "green", "gold", "pink", "teal", "grey", "lime", "plum", "navy", "amber", "white"];
export const NAME_MATERIALS = ["oak", "beech", "balsa", "pine", "cedar", "plywood", "steel", "iron", "copper", "brass", "acrylic", "wool", "cotton", "calico", "denim", "felt", "paper", "card"];
export const NAME_ANIMALS = ["fox", "owl", "otter", "badger", "hare", "wren", "seal", "lynx", "panda", "koala", "gecko", "heron", "bison", "moose", "tiger", "zebra", "llama", "robin", "squid", "whale"];
const pick = (list) => list[randomInt(list.length)];

/** A random player name not in `taken` (lower-case names already in the game). */
export function randomName(taken = new Set()) {
  for (let i = 0; i < 200; i++) {
    const n = `${pick(NAME_COLOURS)}-${pick(NAME_MATERIALS)}-${pick(NAME_ANIMALS)}`;
    if (!taken.has(n)) return n;
  }
  for (const c of NAME_COLOURS) for (const m of NAME_MATERIALS) for (const a of NAME_ANIMALS) if (!taken.has(`${c}-${m}-${a}`)) return `${c}-${m}-${a}`;
  return null;
}

/**
 * Checks a progress report against the game's rules: a full sale is £50, a smaller one £25,
 * a day is 8 customers. Returns the stored fields or an error message.
 */
export function parseProgress(raw, settings) {
  if (!raw || typeof raw !== "object") return { error: "Expected a JSON object." };
  const { money, served, full, finished } = raw;
  const maxServed = settings.mode === "day" ? DAY_LENGTH : 600;
  if (!Number.isInteger(served) || served < 0 || served > maxServed) return { error: "Bad served." };
  if (!Number.isInteger(full) || full < 0 || full > served) return { error: "Bad full." };
  if (!Number.isInteger(money) || money < FULL * full || money > FULL * full + PARTIAL * (served - full) || money % PARTIAL) return { error: "Bad money." };
  if (typeof finished !== "boolean") return { error: "Bad finished." };
  return { progress: { money, served, full, finished } };
}

/** Each player's best game, best first: most money, then fewer customers for it, then whoever got there first. */
export function rankPlayers(players, plays, nowMs) {
  const byPlayer = new Map(players.map((p) => [p.id, { ...p, best: null, total: 0, games: 0, playing: false, finished: false }]));
  for (const g of plays) {
    const p = byPlayer.get(g.playerId);
    if (!p) continue;
    p.games++;
    p.total += g.money;
    if (g.finished) p.finished = true;
    else if (nowMs - Date.parse(g.updatedAt) < PLAYING_MS) p.playing = true;
    const b = p.best;
    if (!b || g.money > b.money || (g.money === b.money && (g.served < b.served || (g.served === b.served && g.updatedAt < b.updatedAt)))) {
      p.best = { money: g.money, served: g.served, full: g.full, updatedAt: g.updatedAt };
    }
  }
  const list = [...byPlayer.values()];
  list.sort((a, b) => {
    if (!a.best || !b.best) return (b.best ? 1 : 0) - (a.best ? 1 : 0) || a.joinedAt.localeCompare(b.joinedAt);
    return b.best.money - a.best.money || a.best.served - b.best.served || a.best.updatedAt.localeCompare(b.best.updatedAt);
  });
  let rank = 0;
  for (const p of list) {
    p.rank = p.hidden || !p.best ? null : ++rank;
  }
  return list;
}

/**
 * Deletes quick games (no class) that have ended: stopped or past their time, plus the grace for
 * games under way. Class games go after KEEP_DAYS. Players and plays go with their session.
 */
export function purgeOldSessions(db, now = new Date()) {
  const graceAgo = new Date(now.getTime() - GRACE_MINUTES * 60_000).toISOString();
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  const quick = db.prepare("DELETE FROM sessions WHERE ums_class_id IS NULL AND coalesce(closed_at, closes_at) < ?").run(graceAgo).changes;
  const old = db.prepare("DELETE FROM sessions WHERE created_at < ?").run(cutoff).changes;
  return quick + old;
}

/**
 * Whether guests may create and join quick class games on the site at this address. Not in the UK yet: the
 * company's data protection documents say a guest's work is never saved on the server, and a quick game's
 * scores are, until it ends. The page says the same from src/app/place.ts.
 */
export function quickGamesAt(origin) {
  return !/^https?:\/\/[^/]*\.mr-salih\.uk(:\d+)?$/i.test(origin ?? "");
}

/**
 * Returns a request handler for /api/sessions…, or null for other paths.
 * `h` gives the shared helpers: send, readBody, user, umsApi, accounts (teachers and plans,
 * accounts.mjs), limited (rate limit, in memory), address, now.
 */
export function createLeaderboard(db, h) {
  const q = {
    insertSession: db.prepare(
      `INSERT INTO sessions (id, code, owner_sub, title, settings, created_at, closes_at, live, seed, ums_class_id, host_hash, show_scores, show_ranks)
       VALUES (:id, :code, :ownerSub, :title, :settings, :createdAt, :closesAt, :live, :seed, :classId, :hostHash, :scores, :ranks)`,
    ),
    sessionByCode: db.prepare("SELECT * FROM sessions WHERE code = ?"),
    sessionsOf: db.prepare(
      `SELECT s.*, (SELECT count(*) FROM players p WHERE p.session_id = s.id) AS players
       FROM sessions s WHERE owner_sub = ? AND ums_class_id IS NOT NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 50`,
    ),
    setStarted: db.prepare("UPDATE sessions SET started_at = ? WHERE id = ? AND started_at IS NULL"),
    setShown: db.prepare("UPDATE sessions SET show_scores = ?, show_ranks = ? WHERE id = ?"),
    shopSchool: db.prepare("SELECT ums_school_id AS id FROM shop_classes WHERE ums_class_id = ?"),
    setOpen: db.prepare("UPDATE sessions SET closed_at = :closedAt, closes_at = :closesAt WHERE id = :id"),
    removeSession: db.prepare("DELETE FROM sessions WHERE id = ?"),
    playersOf: db.prepare("SELECT id, name, person_id AS personId, hidden, joined_at AS joinedAt FROM players WHERE session_id = ?"),
    namesOf: db.prepare("SELECT lower(name) AS n FROM players WHERE session_id = ?"),
    playerCount: db.prepare("SELECT count(*) AS n FROM players WHERE session_id = ?"),
    playerById: db.prepare("SELECT * FROM players WHERE session_id = ? AND id = ?"),
    playerByPerson: db.prepare("SELECT * FROM players WHERE session_id = ? AND person_id = ?"),
    shopClass: db.prepare("SELECT 1 FROM shop_classes WHERE ums_class_id = ?"),
    insertPlayer: db.prepare(
      `INSERT INTO players (id, session_id, token_hash, person_id, name, joined_at)
       VALUES (:id, :sessionId, :tokenHash, :personId, :name, :joinedAt)`,
    ),
    setToken: db.prepare("UPDATE players SET token_hash = ? WHERE id = ?"),
    setHidden: db.prepare("UPDATE players SET hidden = ? WHERE id = ? AND session_id = ?"),
    removePlayer: db.prepare("DELETE FROM players WHERE id = ? AND session_id = ?"),
    playsOf: db.prepare(
      `SELECT g.player_id AS playerId, g.money, g.served, g.full, g.finished, g.updated_at AS updatedAt
       FROM plays g JOIN players p ON p.id = g.player_id WHERE p.session_id = ?`,
    ),
    play: db.prepare("SELECT * FROM plays WHERE player_id = ? AND game_id = ?"),
    lastPlay: db.prepare("SELECT * FROM plays WHERE player_id = ? ORDER BY started_at DESC LIMIT 1"),
    playCount: db.prepare("SELECT count(*) AS n FROM plays WHERE player_id = ?"),
    insertPlay: db.prepare(
      `INSERT INTO plays (player_id, game_id, started_at, updated_at, money, served, full, finished)
       VALUES (:playerId, :gameId, :at, :at, :money, :served, :full, :finished)`,
    ),
    updatePlay: db.prepare(
      `UPDATE plays SET updated_at = :at, money = :money, served = :served, full = :full, finished = :finished
       WHERE player_id = :playerId AND game_id = :gameId`,
    ),
  };

  const nowIso = () => h.now().toISOString();
  const isOpen = (s) => !s.closed_at && nowIso() < s.closes_at;
  /** Games already under way may still report until GRACE_MINUTES after the session stops. */
  const takesUpdates = (s) => nowIso() < minutesAfter(s.closed_at ?? s.closes_at, GRACE_MINUTES);
  const isQuick = (s) => !s.ums_class_id;
  const publicSession = (s) => ({
    code: s.code,
    title: s.title,
    settings: JSON.parse(s.settings),
    open: isOpen(s),
    live: Boolean(s.live),
    startedAt: s.started_at ?? null,
    classId: s.ums_class_id ?? null,
    /** A quick game: zero personal data, deleted when it ends. */
    quick: isQuick(s),
    /** Whether the board shows scores, and places (off by default: design rules 5 and 8). */
    scores: Boolean(s.show_scores),
    ranks: Boolean(s.show_ranks),
    createdAt: s.created_at,
    closesAt: s.closed_at ?? s.closes_at,
    /** When a quick game and everything in it is deleted. */
    deletedAt: isQuick(s) ? minutesAfter(s.closed_at ?? s.closes_at, GRACE_MINUTES) : null,
  });

  /** The board; a class game's players are named from UMS's roster (`nameOf`), never from storage. */
  function board(s, nameOf = null) {
    const ranked = rankPlayers(
      q.playersOf.all(s.id).map((p) => ({ ...p, name: p.personId && nameOf ? nameOf(p.personId) : p.name, hidden: Boolean(p.hidden) })),
      q.playsOf.all(s.id).map((g) => ({ ...g, finished: Boolean(g.finished) })),
      h.now().getTime(),
    );
    // Places off: in the order of their names, so the order doesn't give the places away. Scores off: none leave here.
    if (!s.show_ranks) ranked.sort((a, b) => a.name.localeCompare(b.name));
    if (!s.show_scores) return ranked.map(({ id, name, hidden, games, playing, finished }) => ({ id, name, hidden, rank: null, money: null, served: null, full: null, percent: null, total: 0, games, playing, finished }));
    return ranked.map(({ id, name, hidden, rank, best, total, games, playing, finished }) => ({
      id,
      name,
      hidden,
      rank: s.show_ranks ? rank : null,
      money: best?.money ?? null,
      served: best?.served ?? null,
      full: best?.full ?? null,
      percent: best ? percentOf(best.money, best.served) : null,
      /** Takings from all their games in this class game. */
      total,
      games,
      playing,
      finished,
    }));
  }

  const bearerOf = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? null;

  /** The player a request's Bearer player token belongs to, or null. */
  function playerOf(req, s, id) {
    const bearer = bearerOf(req);
    const player = bearer && UUID.test(id) ? q.playerById.get(s.id, id) : null;
    return player && player.token_hash === hash(bearer) ? player : null;
  }

  /**
   * What a player needs to play: in a live game, the shared seed once it has started, whether
   * they've played, their game so far (so a player whose browser lost it can carry on with the same
   * game and score), and whether the game still takes scores.
   */
  function playerState(s, playerId) {
    if (!s.live) return {};
    const p = q.lastPlay.get(playerId);
    return {
      seed: s.started_at ? s.seed : null,
      played: Boolean(p),
      play: p ? { gameId: p.game_id, money: p.money, served: p.served, full: p.full, finished: Boolean(p.finished) } : null,
      takesScores: takesUpdates(s),
    };
  }

  /**
   * Who runs this session: a quick game's host (its host token), or the teacher who started a class
   * game. Returns { teacher } (null for a host) or null.
   */
  async function runner(req, s) {
    if (s.host_hash) {
      const bearer = bearerOf(req);
      return bearer && hash(bearer) === s.host_hash ? { teacher: null } : null;
    }
    const t = await h.accounts.teacher(req);
    return t && t.sub === s.owner_sub ? { teacher: t } : null;
  }

  /** One of the teacher's UMS classes that uses Materials Shop, as UMS gives it, or null. */
  async function teachersClass(t, id) {
    if (typeof id !== "string" || !/^[0-9A-Za-z-]{1,64}$/.test(id) || !q.shopClass.get(id)) return null;
    return (await h.accounts.myTeaching(t)).find((c) => c.id === id) ?? null;
  }

  /** Names for a class game's players, from the class's roster in UMS (the teacher's token). */
  async function classNamer(who, s) {
    if (!s.ums_class_id || !who.teacher) return null;
    let pupils = [];
    try {
      pupils = (await h.umsApi.members(who.teacher.ums.token, s.ums_class_id)).members.filter((p) => p.role === "pupil");
    } catch (e) {
      if (e.status !== 403 && e.status !== 404) throw e;
    }
    const names = new Map(pupils.map((p) => [p.personId, shortName(`${p.givenName} ${p.familyName}`) || "A pupil"]));
    return (id) => names.get(id) ?? "A pupil who has left the class";
  }

  /** What the class's school lets the board show, asked of UMS with the teacher's token. */
  const shownFor = async (t, classId) => {
    const p = await h.umsApi.pupilSettings(t.ums.token, q.shopSchool.get(classId)?.id ?? null);
    return { scores: p.leaderboards ? 1 : 0, ranks: p.rankings ? 1 : 0 };
  };

  function insertSession(base) {
    const createdAt = nowIso();
    for (let tries = 0; tries < 10; tries++) {
      const code = newCode();
      const s = { id: randomUUID(), code, createdAt, closesAt: minutesAfter(createdAt, OPEN_HOURS * 60), seed: base.live ? randomInt(1, MAX_SEED) : null, ...base };
      try {
        q.insertSession.run(s);
      } catch (e) {
        if (/UNIQUE/.test(String(e))) continue;
        throw e;
      }
      return q.sessionByCode.get(s.code);
    }
    return null;
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/sessions") {
      if (req.method === "GET") {
        const t = await h.accounts.requireTeacher(req);
        const since = new Date(h.now().getTime() - KEEP_DAYS * 86_400_000).toISOString();
        return send(res, 200, { sessions: q.sessionsOf.all(t.sub, since).map((s) => ({ ...publicSession(s), players: s.players })) });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      const body = await readBody(req);
      const parsed = parseSettings(body?.settings);
      if (parsed.error) return send(res, 400, { error: parsed.error });
      const live = body?.live === true;

      if (body?.classId === undefined || body?.classId === null) {
        // A quick game: no account, no name, nothing kept after it ends. Its players are guests.
        if (!h.quickGames || !h.flows.guest()) return send(res, 403, { error: "Games for guests aren't open here at the moment." });
        if (h.limited(`quick:${h.address(req)}`, QUICK_GAMES_PER_HOUR)) return send(res, 429, { error: "Too many games started from here. Try again later." });
        const hostToken = `host_${randomBytes(24).toString("base64url")}`;
        const s = insertSession({ ownerSub: "", title: "", settings: JSON.stringify(parsed.settings), live: live ? 1 : 0, classId: null, hostHash: hash(hostToken), scores: body?.scores === true ? 1 : 0, ranks: body?.scores === true ? 1 : 0 });
        if (!s) return send(res, 503, { error: "Couldn't make a join code. Try again." });
        return send(res, 201, { ...publicSession(s), hostToken });
      }

      const t = await h.accounts.requireTeacher(req);
      const c = await teachersClass(t, body.classId);
      if (!c) return send(res, 404, { error: "No such class." });
      if (live) await h.accounts.requireLiveGames(t);
      await h.accounts.requireActiveClass(t, c, "start live games");
      const title = typeof body?.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      const s = insertSession({ ownerSub: t.sub, title, settings: JSON.stringify(parsed.settings), live: live ? 1 : 0, classId: c.id, hostHash: null, ...(await shownFor(t, c.id)) });
      if (!s) return send(res, 503, { error: "Couldn't make a join code. Try again." });
      return send(res, 201, publicSession(s));
    }

    const m = /^\/api\/sessions\/([^/]+)(\/.*)?$/.exec(path);
    if (!m) return null;
    const code = normaliseCode(decodeURIComponent(m[1]));
    const rest = m[2] ?? "";
    // A whole class shares one school address, so the limit is generous; it only stops code guessing.
    if ((rest === "" || rest === "/join") && h.limited(`join:${h.address(req)}`, 300)) return send(res, 429, { error: "Too many tries. Wait a few minutes." });
    const s = code ? q.sessionByCode.get(code) : null;
    if (!s) return send(res, 404, { error: "There's no class game with that code. Check it with your teacher." });

    if (rest === "" && req.method === "GET") return send(res, 200, publicSession(s));

    if (rest === "/join" && req.method === "POST") {
      const body = await readBody(req);
      const token = randomBytes(24).toString("base64url");
      if (isQuick(s)) {
        // Nobody signs in or types a name: the game names each player.
        if (!h.quickGames || !h.flows.guest()) return send(res, 403, { error: "Games for guests aren't open here at the moment." });
        if (!isOpen(s)) return send(res, 410, { error: "This class game has finished. Ask your teacher for a new code." });
        if (q.playerCount.get(s.id).n >= MAX_QUICK_PLAYERS) return send(res, 409, { error: "This class game is full." });
        const name = randomName(new Set(q.namesOf.all(s.id).map((r) => r.n)));
        const player = { id: randomUUID(), sessionId: s.id, tokenHash: hash(token), personId: null, name, joinedAt: nowIso() };
        q.insertPlayer.run(player);
        return send(res, 201, { playerId: player.id, playerToken: token, name, session: publicSession(s), ...playerState(s, player.id) });
      }
      // A class game: only the class's pupils, signed in with their school account (UMS says who is in it).
      const u = await h.user(req);
      const inClass = u?.token ? (await h.umsApi.myClasses(u.token)).some((c) => c.id === s.ums_class_id && c.role === "pupil") : false;
      if (!inClass) return send(res, 401, { error: "This class game is for your teacher's class. Sign in with your school account and join from the start screen." });
      const name = shortName(u.name) || "You";
      const existing = q.playerByPerson.get(s.id, u.sub);
      if (existing && takesUpdates(s)) {
        q.setToken.run(hash(token), existing.id);
        return send(res, 200, { playerId: existing.id, playerToken: token, name, session: publicSession(s), ...playerState(s, existing.id) });
      }
      if (!isOpen(s)) return send(res, 410, { error: "This class game has finished. Ask your teacher for a new code." });
      // No name is kept: the board names class players from UMS.
      const player = { id: randomUUID(), sessionId: s.id, tokenHash: hash(token), personId: u.sub, name: "", joinedAt: nowIso() };
      q.insertPlayer.run(player);
      return send(res, 201, { playerId: player.id, playerToken: token, name, session: publicSession(s), ...playerState(s, player.id) });
    }

    const me = /^\/players\/([0-9a-f-]{36})$/.exec(rest);
    if (me && req.method === "GET") {
      // Players in a lobby ask every few seconds, so this is not rate-limited; it needs their token.
      const player = playerOf(req, s, me[1]);
      if (!player) return send(res, 401, { error: "You're no longer in this class game. Join it again with the code." });
      return send(res, 200, { session: publicSession(s), ...playerState(s, player.id) });
    }

    const m2 = /^\/players\/([0-9a-f-]{36})\/plays\/([0-9a-f-]{36})$/.exec(rest);
    if (m2 && req.method === "POST") {
      const gameId = m2[2];
      const player = playerOf(req, s, m2[1]);
      if (!player) return send(res, 401, { error: "You're no longer in this class game. Join it again with the code." });
      if (!UUID.test(gameId)) return send(res, 400, { error: "Bad game id." });
      // UMS has closed guest play: games under way stop too. While UMS is only silent, they may finish.
      if (isQuick(s) && h.flows.answering() && !h.flows.guest()) return send(res, 403, { error: "Games for guests aren't open here at the moment." });
      const parsed = parseProgress(await readBody(req), JSON.parse(s.settings));
      if (parsed.error) return send(res, 400, { error: parsed.error });
      const p = parsed.progress;
      const at = nowIso();
      const row = { playerId: player.id, gameId, at, money: p.money, served: p.served, full: p.full, finished: p.finished ? 1 : 0 };
      const old = q.play.get(player.id, gameId);
      if (!old) {
        if (!isOpen(s)) return send(res, 410, { error: "This class game has stopped taking new games." });
        if (s.live && !s.started_at) return send(res, 409, { error: "Wait for your teacher to start the game." });
        if (s.live && q.playCount.get(player.id).n >= 1) return send(res, 409, { error: "Everyone plays one game in a live game, and you've played yours." });
        if (q.playCount.get(player.id).n >= MAX_PLAYS) return send(res, 429, { error: "That's the most games one pupil can play in a class game." });
        if (p.served > 3) return send(res, 409, { error: "This game started before it joined the class game." });
        q.insertPlay.run(row);
      } else {
        if (!takesUpdates(s)) return send(res, 410, { error: "This class game has finished." });
        const same = old.served === p.served && old.money === p.money && old.full === p.full && Boolean(old.finished) === p.finished;
        if (!same) {
          const backwards = p.served < old.served || (p.served === old.served && (p.money !== old.money || p.full !== old.full));
          if (old.finished || backwards) return send(res, 409, { error: "That doesn't follow from the game's last score." });
          // No one serves a customer a second: allow about one every 1.5 seconds since the game started.
          const seconds = (Date.parse(at) - Date.parse(old.started_at)) / 1000;
          if (p.served > 3 + seconds / 1.5) return send(res, 409, { error: "Too fast." });
          q.updatePlay.run(row);
        }
      }
      const all = board(s);
      const mine = all.find((x) => x.id === player.id);
      const of = s.show_ranks ? all.filter((x) => x.rank !== null).length : 0;
      return send(res, 200, { rank: mine?.rank ?? null, of });
    }

    const who = await runner(req, s);
    const notYours = (doing) => send(res, 401, { error: `Only whoever started this class game can ${doing}.` });

    if (rest === "/board" && req.method === "GET") {
      if (!who) return notYours("see its board");
      if (who.teacher && s.ums_class_id) {
        const now = await shownFor(who.teacher, s.ums_class_id);
        if (now.scores !== s.show_scores || now.ranks !== s.show_ranks) {
          q.setShown.run(now.scores, now.ranks, s.id);
          Object.assign(s, { show_scores: now.scores, show_ranks: now.ranks });
        }
      }
      return send(res, 200, { session: publicSession(s), players: board(s, await classNamer(who, s)) });
    }

    if (rest === "/open" && req.method === "POST") {
      if (!who) return notYours("change it");
      const body = await readBody(req);
      if (typeof body?.open !== "boolean") return send(res, 400, { error: "Expected {open: true|false}." });
      if (body.open && who.teacher && s.ums_class_id) await h.accounts.requireActiveClass(who.teacher, await teachersClass(who.teacher, s.ums_class_id), "reopen class games");
      if (body.open && isQuick(s) && !takesUpdates(s)) return send(res, 410, { error: "This game has ended. Start a new one." });
      if (body.open) q.setOpen.run({ id: s.id, closedAt: null, closesAt: minutesAfter(nowIso(), OPEN_HOURS * 60) });
      else if (isOpen(s)) q.setOpen.run({ id: s.id, closedAt: nowIso(), closesAt: s.closes_at });
      return send(res, 200, publicSession(q.sessionByCode.get(s.code)));
    }

    if (rest === "/start" && req.method === "POST") {
      if (!who) return notYours("start it");
      if (!s.live) return send(res, 400, { error: "This class game isn't a live game: players start when they're ready." });
      if (who.teacher) {
        await h.accounts.requireLiveGames(who.teacher);
        if (s.ums_class_id) await h.accounts.requireActiveClass(who.teacher, await teachersClass(who.teacher, s.ums_class_id), "start live games");
      }
      if (!isOpen(s)) return send(res, 410, { error: "This class game has finished. Start a new one." });
      q.setStarted.run(nowIso(), s.id);
      return send(res, 200, publicSession(q.sessionByCode.get(s.code)));
    }

    if (rest === "/end" && req.method === "POST") {
      if (!who) return notYours("end it");
      if (!isQuick(s)) return send(res, 400, { error: "A class game is stopped with {open: false}; its games stay with the class." });
      q.removeSession.run(s.id);
      return send(res, 200, { ended: true, deleted: true });
    }

    const pl = /^\/players\/([0-9a-f-]{36})\/(hidden|remove)$/.exec(rest);
    if (pl && req.method === "POST") {
      if (!who) return notYours("change it");
      if (pl[2] === "remove") {
        if (!q.removePlayer.run(pl[1], s.id).changes) return send(res, 404, { error: "No such player." });
        return send(res, 200, { id: pl[1], removed: true });
      }
      const body = await readBody(req);
      if (typeof body?.hidden !== "boolean") return send(res, 400, { error: "Expected {hidden: true|false}." });
      if (!q.setHidden.run(body.hidden ? 1 : 0, pl[1], s.id).changes) return send(res, 404, { error: "No such player." });
      return send(res, 200, { id: pl[1], hidden: body.hidden });
    }

    return send(res, 404, { error: "Not found." });
  }

  return handle;
}
