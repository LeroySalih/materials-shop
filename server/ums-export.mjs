// This site's part of UMS's exports of a school's or a teacher's classes (design rule 14: only ever by
// UMS's emailed link, never a download from here). When someone opens their link, UMS asks for the work
// kept here and puts it in the file it gives them. It asks once a site admin has set this app's export
// address in UMS. Nobody signed in here can call this: only UMS, with a request it signed.
//
//   POST /api/ums/export  {request: "<token>"}
//
// The token is signed like a context token, with typ "app-export+jwt", at most 5 minutes to live, a `jti`
// used once, `sub` (who exports), `grp`, and scope "school", or "classes" with
// classes: [{id, pupils: [person ids]}]. The answer names nobody: ids and game data only.
import { TokenError } from "./ums.mjs";

export const EXPORT_TYP = "app-export+jwt";
const MAX_LIFE_S = 5 * 60;
const MAX_BODY = 1_000_000;
const isId = (x) => typeof x === "string" && x.length > 0 && x.length <= 100;

/** What a request asks for: {classes} (null: the whole school), or null when it isn't one. */
export function readExportClaims(c, nowS) {
  if (!isId(c?.jti) || c.exp > nowS + MAX_LIFE_S + 30) return null;
  if (c.scope === "school" && c.classes === undefined) return { classes: null };
  const ok = c.scope === "classes" && Array.isArray(c.classes) && c.classes.length > 0 && c.classes.every((k) => isId(k?.id) && Array.isArray(k.pupils) && k.pupils.every(isId));
  return ok ? { classes: c.classes.map(({ id, pupils }) => ({ id, pupils: new Set(pupils) })) } : null;
}

/** `verify(token, typ)` checks UMS's signature and returns the claims. */
export function createUmsExport({ db, send, readRaw, now, verify }) {
  const q = {
    school: db.prepare("SELECT * FROM shop_classes WHERE ums_group_id = ? ORDER BY added_at, rowid"),
    one: db.prepare("SELECT * FROM shop_classes WHERE ums_class_id = ? AND (ums_group_id = ? OR ums_group_id IS NULL)"),
    homework: db.prepare("SELECT id, title, settings, games, set_at, due_at FROM homework WHERE ums_class_id = ? ORDER BY set_at"),
    games: db.prepare(
      `SELECT person_id, game_id, settings, started_at, updated_at, money, served, full, finished, session_code, answers, homework_id, completed
       FROM class_plays WHERE ums_class_id = ? ORDER BY person_id, started_at`,
    ),
    sessions: db.prepare("SELECT id, code, title, settings, created_at, started_at, closed_at, live FROM sessions WHERE ums_class_id = ? ORDER BY created_at"),
    plays: db.prepare(
      `SELECT p.person_id, p.joined_at, g.started_at, g.updated_at, g.money, g.served, g.full, g.finished
       FROM players p LEFT JOIN plays g ON g.player_id = p.id WHERE p.session_id = ? ORDER BY p.joined_at, g.started_at`,
    ),
    audit: db.prepare("INSERT INTO audit_log (at, actor, action, target, counts) VALUES (?, ?, ?, ?, ?)"),
  };
  const used = new Map(); // jti -> when it runs out (seconds)
  const json = (s) => (s ? JSON.parse(s) : null);

  /** A class and its work; `pupils`, when given, are the only ones whose work is in it. */
  function classPart(c, pupils) {
    const theirs = (r) => !pupils || pupils.has(r.person_id);
    return {
      class_id: c.ums_class_id,
      school_id: c.ums_school_id,
      settings: json(c.settings),
      added_at: c.added_at,
      homework: q.homework.all(c.ums_class_id).map((h) => ({ ...h, settings: json(h.settings) })),
      games: q.games.all(c.ums_class_id).filter(theirs).map((g) => ({ ...g, settings: json(g.settings), answers: json(g.answers), finished: Boolean(g.finished), completed: Boolean(g.completed) })),
      class_games: q.sessions.all(c.ums_class_id).map(({ id, ...s }) => ({
        ...s,
        settings: json(s.settings),
        live: Boolean(s.live),
        players: q.plays.all(id).filter(theirs).map((p) => ({ ...p, finished: p.finished === null ? null : Boolean(p.finished) })),
      })),
    };
  }

  return async function handle(req, res) {
    if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
    let body = null;
    try {
      body = JSON.parse((await readRaw(req, MAX_BODY)).toString("utf8"));
    } catch (e) {
      if (e.status) throw e;
    }
    let claims;
    try {
      claims = await verify(body?.request, EXPORT_TYP);
    } catch (e) {
      if (e instanceof TokenError) return send(res, 401, { error: "bad_request_token" });
      throw e;
    }
    const nowS = now().getTime() / 1000;
    const ask = readExportClaims(claims, nowS);
    if (!ask) return send(res, 400, { error: "bad_request" });
    for (const [k, exp] of used) if (exp + 60 < nowS) used.delete(k);
    if (used.has(claims.jti)) return send(res, 409, { error: "already_used" });
    used.set(claims.jti, claims.exp);

    const list = ask.classes ? ask.classes.map((k) => ({ row: q.one.get(k.id, claims.grp), pupils: k.pupils })).filter((x) => x.row) : q.school.all(claims.grp).map((row) => ({ row, pupils: null }));
    // On record before anything is sent, so an export that breaks off is there too.
    q.audit.run(now().toISOString(), claims.sub, ask.classes ? "export.classes" : "export.school", claims.grp, JSON.stringify({ classes: list.length }));
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.write(`{"app":"material-shop","exported_at":${JSON.stringify(now().toISOString())},"classes":[`);
    try {
      for (const [i, { row, pupils }] of list.entries()) {
        if (res.destroyed) return;
        const ready = res.write(`${i ? "," : ""}${JSON.stringify(classPart(row, pupils))}`);
        if (!ready) await new Promise((ok) => {
          const go = () => (res.off("drain", go), res.off("close", go), ok());
          res.on("drain", go);
          res.on("close", go);
        });
      }
    } catch (e) {
      // Half a file has gone: break the connection, so UMS never takes it for a whole one.
      console.error(`[export] broke off (${e?.name ?? "error"})`);
      return res.destroy();
    }
    res.end("]}");
  };
}
