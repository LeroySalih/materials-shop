// The game's database: SQLite through Node's built-in node:sqlite, so there are no dependencies.
// One file (DATA_DIR/materials-shop.db) on a Docker volume. Schema changes are numbered migrations
// tracked in PRAGMA user_version: add new ones to the end, never edit an old one.
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = [
  // 1: flagged answers
  `CREATE TABLE flags (
     id              TEXT PRIMARY KEY,
     at              TEXT NOT NULL,
     job_id          TEXT NOT NULL,
     mat_id          TEXT NOT NULL,
     prop_id         TEXT NOT NULL,
     outcome         TEXT NOT NULL,
     content_version TEXT NOT NULL,
     comment         TEXT NOT NULL DEFAULT '',
     game_id         TEXT,
     checked_at      TEXT
   );
   CREATE INDEX flags_answer ON flags (job_id, mat_id, prop_id);
   CREATE INDEX flags_at ON flags (at);`,
];

/** Opens (and if needed creates or upgrades) the database. Use ":memory:" in tests. */
export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  const current = db.prepare("PRAGMA user_version").get().user_version;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return db;
}

export const SCHEMA_VERSION = MIGRATIONS.length;
