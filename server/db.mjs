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

  // 2: class leaderboard. A teacher's session has a join code; each pupil who joins is a player,
  // and each game a player starts in the session is a play. Deleted 30 days after the session starts.
  `CREATE TABLE sessions (
     id          TEXT PRIMARY KEY,
     code        TEXT NOT NULL UNIQUE,
     owner_sub   TEXT NOT NULL,
     title       TEXT NOT NULL DEFAULT '',
     settings    TEXT NOT NULL,
     created_at  TEXT NOT NULL,
     closes_at   TEXT NOT NULL,
     closed_at   TEXT
   );
   CREATE INDEX sessions_owner ON sessions (owner_sub, created_at);
   CREATE TABLE players (
     id          TEXT PRIMARY KEY,
     session_id  TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
     token_hash  TEXT NOT NULL,
     dino_sub    TEXT,
     name        TEXT NOT NULL,
     joined_at   TEXT NOT NULL,
     hidden      INTEGER NOT NULL DEFAULT 0,
     UNIQUE (session_id, dino_sub)
   );
   CREATE INDEX players_session ON players (session_id);
   CREATE TABLE plays (
     player_id   TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     game_id     TEXT NOT NULL,
     started_at  TEXT NOT NULL,
     updated_at  TEXT NOT NULL,
     money       INTEGER NOT NULL DEFAULT 0,
     served      INTEGER NOT NULL DEFAULT 0,
     full        INTEGER NOT NULL DEFAULT 0,
     finished    INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (player_id, game_id)
   );`,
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
