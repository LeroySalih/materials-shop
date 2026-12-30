// Deletes what this site keeps for people, classes and schools UMS has deleted (design rules 13 and 31).
// UMS runs the periods (90 days after someone leaves, 2 years unused …) and lists each change by ids only
// in GET /v1/apps/changes, asked with this app's own client-credentials token:
//   removed        the person is gone: everything kept for them goes (with class_id, the class too)
//   archived       they may not sign in for now: their sign-in here ends, their games stay
//   class_removed  the class is gone; person_id is its teacher, who stays
//   group_removed  a whole school is gone; person_id is nobody
// Read at start and every hour, from a day before the last check that worked: a change can reach the list
// late, and deleting twice does no harm. If the last check is over 2 hours old the database may be a
// backup put back, so `holding()` is true, and the API answers nobody, until a check has worked.
//
// A new table that holds anything about a person, class or school must be added here.
const KEY = "ums_removals_checked_at";
const HOUR_MS = 3_600_000;
const RETRY_MS = 60_000;
const LIMIT = 500;
const AUDIT_YEARS = 6;

const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

export function createRemovals({ db, appCall, now = () => new Date(), log = (m) => console.log(m), onPerson = () => {} }) {
  const run = (sql, ...a) => Number(db.prepare(sql).run(...a).changes);
  const lastCheck = () => db.prepare("SELECT value FROM settings WHERE key = ?").get(KEY)?.value ?? null;
  const last = lastCheck();
  let hold = last !== null && now().getTime() - Date.parse(last) > 2 * HOUR_MS;
  let error = null;
  const ended = new Set(); // archived rows already acted on: someone who is back isn't signed out again

  function audit(kind, target, counts) {
    if (total(counts)) db.prepare("INSERT INTO audit_log (at, action, target, counts) VALUES (?, ?, ?, ?)").run(now().toISOString(), `delete.${kind}`, target, JSON.stringify(counts));
  }
  const endSignIn = (id) => {
    onPerson(id);
    return run("DELETE FROM ums_sessions WHERE person_id = ?", id);
  };
  function deletePerson(id) {
    endSignIn(id);
    audit("person", id, {
      class_plays: run("DELETE FROM class_plays WHERE person_id = ?", id),
      players: run("DELETE FROM players WHERE person_id = ?", id),
      sessions: run("DELETE FROM sessions WHERE owner_sub = ?", id),
    });
  }
  // Homework, games, class games and their players go with the class (ON DELETE CASCADE).
  const deleteClass = (id) => audit("class", id, { classes: run("DELETE FROM shop_classes WHERE ums_class_id = ?", id) });
  const deleteGroup = (id) => {
    run("DELETE FROM ums_sessions WHERE group_id = ?", id);
    audit("school", id, { classes: run("DELETE FROM shop_classes WHERE ums_group_id = ?", id) });
  };

  function apply(changes) {
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const c of changes) {
        if (c.change === "group_removed") deleteGroup(c.group_id);
        else if (c.change === "class_removed") deleteClass(c.class_id);
        else if (c.change === "removed") {
          if (c.class_id) deleteClass(c.class_id);
          deletePerson(c.person_id);
        } else if (c.change === "archived" && !ended.has(c.id)) {
          endSignIn(c.person_id);
          ended.add(c.id);
        }
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const id = (x) => typeof x === "string" && x !== "";
  const readable = (c) => id(c?.person_id) && (c.change !== "group_removed" || id(c.group_id)) && (c.change !== "class_removed" || id(c.class_id));

  /** Reads UMS's list and deletes; never throws. */
  async function check() {
    const started = now();
    try {
      const old = new Date(started);
      old.setUTCFullYear(old.getUTCFullYear() - AUDIT_YEARS);
      run("DELETE FROM audit_log WHERE at < ?", old.toISOString());
      const from = lastCheck();
      const since = from ? `&since=${encodeURIComponent(new Date(Date.parse(from) - 24 * HOUR_MS).toISOString())}` : "";
      for (let after = 0, more = true; more; ) {
        const page = await appCall(`/v1/apps/changes?after=${after}&limit=${LIMIT}${since}`);
        if (!Array.isArray(page?.changes) || !page.changes.every(readable)) throw new Error("bad_changes");
        apply(page.changes);
        more = page.more === true;
        if (more && !(Number.isSafeInteger(page.next_after) && page.next_after > after)) throw new Error("bad_changes");
        after = page.next_after;
      }
      db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(KEY, started.toISOString());
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      hold = false;
      error = null;
    } catch (e) {
      error = e.umsError ?? e.code ?? e.message;
      log(`[removals] checking UMS for deleted accounts failed (${error})`);
    }
  }

  return {
    check,
    holding: () => hold,
    start() {
      let timer;
      let stopped = false;
      const go = () =>
        check().then(() => {
          if (stopped) return;
          timer = setTimeout(go, error ? RETRY_MS * (hold ? 0.5 : 5) : HOUR_MS);
          timer.unref();
        });
      void go();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  };
}
