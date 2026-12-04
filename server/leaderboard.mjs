// The class leaderboard (docs/LEADERBOARD.md). A teacher starts a session and gets a join code;
// pupils join with it, signed in with DINO or as guests with a nickname, and every game they play
// in the session reports its takings as it goes. The teacher's board ranks each pupil's best game.
//
//   POST /api/sessions                                  a teacher: start a session {settings, title, live, classId?} (a class within their plan)
//   GET  /api/sessions                                  teacher: their sessions from the last 30 days
//   GET  /api/sessions/<code>                           anyone: title, settings, whether it is open
//   POST /api/sessions/<code>/join                      anyone: {name} as a guest, or a DINO (or, under UMS, context) Bearer token;
//                                                       a class game's pupils: {classPupilId, classPupilToken}
//   GET  /api/sessions/<code>/players/<id>             the player (Bearer player token): has the live game started?
//   POST /api/sessions/<code>/players/<id>/plays/<gameId>  the player (Bearer player token): {money, served, full, finished}
//   GET  /api/sessions/<code>/board                     the session's teacher: the ranked board
//   POST /api/sessions/<code>/open                      the session's teacher: {open: false} stops new games
//   POST /api/sessions/<code>/start                     the session's teacher, live games: starts the game for everyone
//
// A live game waits in a lobby until the teacher starts it. Then every pupil plays one game with the
// same settings and the same customers (one seed), starting together. Pupils who join after the start
// begin straight away.
//   POST /api/sessions/<code>/players/<id>/hidden       the session's teacher: {hidden: true} takes a pupil off the board
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1
export const CODE_LENGTH = 6;
export const OPEN_HOURS = 3; // a session takes new pupils and games for this long, unless the teacher stops it first
export const GRACE_MINUTES = 35; // games already started may finish (a timed game is at most 30 minutes)
export const KEEP_DAYS = 30;
export const MAX_NAME = 20;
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

/** A guest's nickname: letters, digits, spaces and - ' . only, at most 20 characters. */
export function cleanNickname(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.normalize("NFC").replace(/[^\p{L}\p{N} '.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();
  return s.length ? s : null;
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

/** Deletes sessions (and their players and plays) older than KEEP_DAYS. */
export function purgeOldSessions(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  return db.prepare("DELETE FROM sessions WHERE created_at < ?").run(cutoff).changes;
}

/**
 * Returns a request handler for /api/sessions…, or null for other paths.
 * `h` gives the shared helpers: send, readBody, dinoUser (the Bearer token's DINO user, or null),
 * accounts (teachers and licences, accounts.mjs), codeTaken (a class already uses the code),
 * limited (per-address rate limit), now.
 */
export function createLeaderboard(db, h) {
  const q = {
    insertSession: db.prepare(
      `INSERT INTO sessions (id, code, owner_sub, title, settings, created_at, closes_at, live, seed, class_id)
       VALUES (:id, :code, :ownerSub, :title, :settings, :createdAt, :closesAt, :live, :seed, :classId)`,
    ),
    sessionByCode: db.prepare("SELECT * FROM sessions WHERE code = ?"),
    sessionsOf: db.prepare(
      `SELECT s.*, (SELECT count(*) FROM players p WHERE p.session_id = s.id) AS players
       FROM sessions s WHERE owner_sub = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 50`,
    ),
    setStarted: db.prepare("UPDATE sessions SET started_at = ? WHERE id = ? AND started_at IS NULL"),
    setOpen: db.prepare("UPDATE sessions SET closed_at = :closedAt, closes_at = :closesAt WHERE id = :id"),
    playersOf: db.prepare("SELECT id, name, hidden, joined_at AS joinedAt FROM players WHERE session_id = ?"),
    namesOf: db.prepare("SELECT lower(name) AS n FROM players WHERE session_id = ?"),
    playerBySub: db.prepare("SELECT * FROM players WHERE session_id = ? AND dino_sub = ?"),
    playerById: db.prepare("SELECT * FROM players WHERE session_id = ? AND id = ?"),
    playerByClassPupil: db.prepare("SELECT * FROM players WHERE session_id = ? AND class_pupil_id = ?"),
    classOf: db.prepare("SELECT * FROM classes WHERE id = ?"),
    classPupil: db.prepare("SELECT * FROM class_pupils WHERE class_id = ? AND id = ?"),
    insertPlayer: db.prepare(
      `INSERT INTO players (id, session_id, token_hash, dino_sub, name, joined_at, class_pupil_id)
       VALUES (:id, :sessionId, :tokenHash, :dinoSub, :name, :joinedAt, :classPupilId)`,
    ),
    setToken: db.prepare("UPDATE players SET token_hash = ? WHERE id = ?"),
    setHidden: db.prepare("UPDATE players SET hidden = ? WHERE id = ? AND session_id = ?"),
    playsOf: db.prepare(
      `SELECT g.player_id AS playerId, g.money, g.served, g.full, g.finished, g.updated_at AS updatedAt
       FROM plays g JOIN players p ON p.id = g.player_id WHERE p.session_id = ?`,
    ),
    play: db.prepare("SELECT * FROM plays WHERE player_id = ? AND game_id = ?"),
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
  const publicSession = (s) => ({
    code: s.code,
    title: s.title,
    settings: JSON.parse(s.settings),
    open: isOpen(s),
    live: Boolean(s.live),
    startedAt: s.started_at ?? null,
    classId: s.class_id ?? null,
    createdAt: s.created_at,
    closesAt: s.closed_at ?? s.closes_at,
  });

  function uniqueName(sessionId, name) {
    const taken = new Set(q.namesOf.all(sessionId).map((r) => r.n));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const n = `${name} ${i}`;
      if (!taken.has(n.toLowerCase())) return n;
    }
  }

  function board(s) {
    const ranked = rankPlayers(
      q.playersOf.all(s.id).map((p) => ({ ...p, hidden: Boolean(p.hidden) })),
      q.playsOf.all(s.id).map((g) => ({ ...g, finished: Boolean(g.finished) })),
      h.now().getTime(),
    );
    return ranked.map(({ id, name, hidden, rank, best, total, games, playing, finished }) => ({
      id,
      name,
      hidden,
      rank,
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

  /** The player a request's Bearer player token belongs to, or null. */
  function playerOf(req, s, id) {
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const player = bearer && UUID.test(id) ? q.playerById.get(s.id, id) : null;
    return player && player.token_hash === hash(bearer) ? player : null;
  }

  /** What a pupil needs to play: in a live game, the shared seed once it has started, and whether they've played. */
  function playerState(s, playerId) {
    if (!s.live) return {};
    return { seed: s.started_at ? s.seed : null, played: q.playCount.get(playerId).n > 0 };
  }

  /** The teacher who started this session, or null. */
  async function owner(req, s) {
    const t = await h.accounts.teacher(req);
    return t && t.row.id === s.owner_sub ? t : null;
  }

  async function handle(req, res, path) {
    const { send, readBody } = h;

    if (path === "/api/sessions") {
      const t = await h.accounts.requireTeacher(req);
      if (req.method === "GET") {
        const since = new Date(h.now().getTime() - KEEP_DAYS * 86_400_000).toISOString();
        return send(res, 200, { sessions: q.sessionsOf.all(t.row.id, since).map((s) => ({ ...publicSession(s), players: s.players })) });
      }
      if (req.method !== "POST") return send(res, 405, { error: "Use GET or POST." });
      const body = await readBody(req);
      const parsed = parseSettings(body?.settings);
      if (parsed.error) return send(res, 400, { error: parsed.error });
      const title = typeof body?.title === "string" ? body.title.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      const live = body?.live === true;
      if (live) h.accounts.requireLiveGames(t);
      let classId = null;
      if (body?.classId !== undefined && body?.classId !== null) {
        const c = typeof body.classId === "string" && UUID.test(body.classId) ? q.classOf.get(body.classId) : null;
        if (!c || c.teacher_id !== t.row.id) return send(res, 404, { error: "No such class." });
        h.accounts.requireActiveClass(t, c.id, "start live games");
        classId = c.id;
      }
      const createdAt = nowIso();
      for (let tries = 0; tries < 10; tries++) {
        const code = newCode();
        if (h.codeTaken?.(code)) continue;
        const s = { id: randomUUID(), code, ownerSub: t.row.id, title, settings: JSON.stringify(parsed.settings), createdAt, closesAt: minutesAfter(createdAt, OPEN_HOURS * 60), live: live ? 1 : 0, seed: live ? randomInt(1, MAX_SEED) : null, classId };
        try {
          q.insertSession.run(s);
        } catch (e) {
          if (/UNIQUE/.test(String(e))) continue;
          throw e;
        }
        return send(res, 201, publicSession(q.sessionByCode.get(s.code)));
      }
      return send(res, 503, { error: "Couldn't make a join code. Try again." });
    }

    const m = /^\/api\/sessions\/([^/]+)(\/.*)?$/.exec(path);
    if (!m) return null;
    const code = normaliseCode(decodeURIComponent(m[1]));
    const rest = m[2] ?? "";
    const address = String(req.headers["cf-connecting-ip"] ?? req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "");
    // A whole class shares one school address, so the limit is generous; it only stops code guessing.
    if ((rest === "" || rest === "/join") && h.limited(`join:${address}`, 300)) return send(res, 429, { error: "Too many tries. Wait a few minutes." });
    const s = code ? q.sessionByCode.get(code) : null;
    if (!s) return send(res, 404, { error: "There's no class game with that code. Check it with your teacher." });

    if (rest === "" && req.method === "GET") return send(res, 200, publicSession(s));

    if (rest === "/join" && req.method === "POST") {
      const body = await readBody(req);
      const token = randomBytes(24).toString("base64url");
      const signedIn = /^Bearer /.test(req.headers.authorization ?? "");
      let sub = null;
      let name = null;
      let classPupilId = null;
      if (body?.classPupilId !== undefined) {
        // A pupil in the class this game is for: their place in the class is enough, no second code.
        const p = s.class_id && typeof body.classPupilId === "string" && UUID.test(body.classPupilId) ? q.classPupil.get(s.class_id, body.classPupilId) : null;
        if (!p || typeof body.classPupilToken !== "string" || p.token_hash !== hash(body.classPupilToken)) {
          return send(res, 401, { error: "You're not in the class this game is for." });
        }
        classPupilId = p.id;
        sub = p.dino_sub;
        const existing = q.playerByClassPupil.get(s.id, p.id) ?? (sub ? q.playerBySub.get(s.id, sub) : undefined);
        if (existing && takesUpdates(s)) {
          q.setToken.run(hash(token), existing.id);
          return send(res, 200, { playerId: existing.id, playerToken: token, name: existing.name, session: publicSession(s), ...playerState(s, existing.id) });
        }
        name = p.name;
      } else if (signedIn) {
        const u = await h.dinoUser(req);
        if (!u) return send(res, 401, { error: "Couldn't check your sign-in. Sign in again, or sign out and join as a guest." });
        sub = u.sub;
        const existing = q.playerBySub.get(s.id, sub);
        if (existing && takesUpdates(s)) {
          q.setToken.run(hash(token), existing.id);
          return send(res, 200, { playerId: existing.id, playerToken: token, name: existing.name, session: publicSession(s), ...playerState(s, existing.id) });
        }
        name = shortName(u.name) || cleanNickname(body?.name) || "Pupil";
      } else {
        name = cleanNickname(body?.name);
        if (!name) return send(res, 400, { error: "Type a name for the leaderboard." });
      }
      if (!isOpen(s)) return send(res, 410, { error: "This class game has finished. Ask your teacher for a new code." });
      const player = { id: randomUUID(), sessionId: s.id, tokenHash: hash(token), dinoSub: sub, name: uniqueName(s.id, name), joinedAt: nowIso(), classPupilId };
      q.insertPlayer.run(player);
      return send(res, 201, { playerId: player.id, playerToken: token, name: player.name, session: publicSession(s), ...playerState(s, player.id) });
    }

    const me = /^\/players\/([0-9a-f-]{36})$/.exec(rest);
    if (me && req.method === "GET") {
      // Pupils in a lobby ask every few seconds, so this is not rate-limited; it needs their token.
      const player = playerOf(req, s, me[1]);
      if (!player) return send(res, 401, { error: "Join the class game again." });
      return send(res, 200, { session: publicSession(s), ...playerState(s, player.id) });
    }

    const m2 = /^\/players\/([0-9a-f-]{36})\/plays\/([0-9a-f-]{36})$/.exec(rest);
    if (m2 && req.method === "POST") {
      const gameId = m2[2];
      const player = playerOf(req, s, m2[1]);
      if (!player) return send(res, 401, { error: "Join the class game again." });
      if (!UUID.test(gameId)) return send(res, 400, { error: "Bad game id." });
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
      const me = all.find((x) => x.id === player.id);
      const of = all.filter((x) => x.rank !== null).length;
      return send(res, 200, { rank: me?.rank ?? null, of });
    }

    if (rest === "/board" && req.method === "GET") {
      if (!(await owner(req, s))) return send(res, 401, { error: "Only the teacher who started this class game can see its board." });
      return send(res, 200, { session: publicSession(s), players: board(s) });
    }

    if (rest === "/open" && req.method === "POST") {
      const t = await owner(req, s);
      if (!t) return send(res, 401, { error: "Only the teacher who started this class game can change it." });
      const body = await readBody(req);
      if (typeof body?.open !== "boolean") return send(res, 400, { error: "Expected {open: true|false}." });
      if (body.open && s.class_id) h.accounts.requireActiveClass(t, s.class_id, "reopen class games");
      if (body.open) q.setOpen.run({ id: s.id, closedAt: null, closesAt: minutesAfter(nowIso(), OPEN_HOURS * 60) });
      else if (isOpen(s)) q.setOpen.run({ id: s.id, closedAt: nowIso(), closesAt: s.closes_at });
      return send(res, 200, publicSession(q.sessionByCode.get(s.code)));
    }

    if (rest === "/start" && req.method === "POST") {
      const t = await owner(req, s);
      if (!t) return send(res, 401, { error: "Only the teacher who started this class game can start it." });
      if (!s.live) return send(res, 400, { error: "This class game isn't a live game: pupils start when they're ready." });
      h.accounts.requireLiveGames(t);
      if (s.class_id) h.accounts.requireActiveClass(t, s.class_id, "start live games");
      if (!isOpen(s)) return send(res, 410, { error: "This class game has finished. Start a new one." });
      q.setStarted.run(nowIso(), s.id);
      return send(res, 200, publicSession(q.sessionByCode.get(s.code)));
    }

    const hide = /^\/players\/([0-9a-f-]{36})\/hidden$/.exec(rest);
    if (hide && req.method === "POST") {
      if (!(await owner(req, s))) return send(res, 401, { error: "Only the teacher who started this class game can change it." });
      const body = await readBody(req);
      if (typeof body?.hidden !== "boolean") return send(res, 400, { error: "Expected {hidden: true|false}." });
      if (!q.setHidden.run(body.hidden ? 1 : 0, hide[1], s.id).changes) return send(res, 404, { error: "No such pupil." });
      return send(res, 200, { id: hide[1], hidden: body.hidden });
    }

    return send(res, 404, { error: "Not found." });
  }

  return handle;
}
