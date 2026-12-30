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

  // 3: teachers and licences (docs/SUBSCRIPTIONS.md). A teacher signs in with DINO or with an email
  // and password; each gets a free trial from their first sign-in and is licensed by a code, their
  // own subscription or their school's. Class games now belong to a teacher row, not a DINO user id
  // (existing DINO teachers get a row, and a 30-day trial from this upgrade).
  // Classes keep their pupils (who join with the class code) and every game they play.
  `CREATE TABLE schools (
     id           TEXT PRIMARY KEY,
     name         TEXT NOT NULL,
     join_code    TEXT NOT NULL UNIQUE,
     owner_id     TEXT,
     created_at   TEXT NOT NULL
   );
   CREATE TABLE teachers (
     id             TEXT PRIMARY KEY,
     email          TEXT UNIQUE,
     password_hash  TEXT,
     dino_sub       TEXT UNIQUE,
     name           TEXT NOT NULL DEFAULT '',
     created_at     TEXT NOT NULL,
     trial_ends_at  TEXT NOT NULL,
     school_id      TEXT REFERENCES schools (id) ON DELETE SET NULL,
     last_seen_at   TEXT
   );
   CREATE TABLE auth_tokens (
     token_hash  TEXT PRIMARY KEY,
     teacher_id  TEXT NOT NULL REFERENCES teachers (id) ON DELETE CASCADE,
     created_at  TEXT NOT NULL,
     expires_at  TEXT NOT NULL
   );
   CREATE INDEX auth_tokens_teacher ON auth_tokens (teacher_id);
   CREATE TABLE reset_tokens (
     token_hash  TEXT PRIMARY KEY,
     teacher_id  TEXT REFERENCES teachers (id) ON DELETE CASCADE,
     address     TEXT NOT NULL,
     created_at  TEXT NOT NULL,
     expires_at  TEXT NOT NULL,
     used_at     TEXT
   );
   CREATE TABLE codes (
     id          TEXT PRIMARY KEY,
     code        TEXT NOT NULL UNIQUE,
     days        INTEGER NOT NULL,
     max_uses    INTEGER NOT NULL DEFAULT 1,
     note        TEXT NOT NULL DEFAULT '',
     redeem_by   TEXT,
     created_at  TEXT NOT NULL,
     created_by  TEXT NOT NULL,
     revoked_at  TEXT
   );
   CREATE TABLE code_redemptions (
     code_id     TEXT NOT NULL REFERENCES codes (id) ON DELETE CASCADE,
     teacher_id  TEXT NOT NULL REFERENCES teachers (id) ON DELETE CASCADE,
     at          TEXT NOT NULL,
     ends_at     TEXT NOT NULL,
     PRIMARY KEY (code_id, teacher_id)
   );
   CREATE INDEX code_redemptions_teacher ON code_redemptions (teacher_id);
   CREATE TABLE subscriptions (
     id            TEXT PRIMARY KEY,
     provider      TEXT NOT NULL,
     plan          TEXT NOT NULL,
     teacher_id    TEXT REFERENCES teachers (id) ON DELETE SET NULL,
     school_id     TEXT REFERENCES schools (id) ON DELETE SET NULL,
     customer_id   TEXT,
     status        TEXT NOT NULL,
     paid_until    TEXT,
     cancel_at     TEXT,
     event_at      TEXT NOT NULL,
     created_at    TEXT NOT NULL,
     updated_at    TEXT NOT NULL
   );
   CREATE INDEX subscriptions_teacher ON subscriptions (teacher_id);
   CREATE INDEX subscriptions_school ON subscriptions (school_id);
   CREATE TABLE billing_events (
     id           TEXT PRIMARY KEY,
     type         TEXT NOT NULL,
     received_at  TEXT NOT NULL,
     body         TEXT NOT NULL
   );
   CREATE TABLE classes (
     id          TEXT PRIMARY KEY,
     teacher_id  TEXT NOT NULL REFERENCES teachers (id) ON DELETE CASCADE,
     name        TEXT NOT NULL,
     code        TEXT NOT NULL UNIQUE,
     settings    TEXT,
     joining     INTEGER NOT NULL DEFAULT 1,
     created_at  TEXT NOT NULL
   );
   CREATE INDEX classes_teacher ON classes (teacher_id);
   CREATE TABLE class_pupils (
     id          TEXT PRIMARY KEY,
     class_id    TEXT NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
     token_hash  TEXT NOT NULL,
     dino_sub    TEXT,
     name        TEXT NOT NULL,
     joined_at   TEXT NOT NULL,
     UNIQUE (class_id, dino_sub)
   );
   CREATE INDEX class_pupils_class ON class_pupils (class_id);
   CREATE TABLE class_plays (
     pupil_id    TEXT NOT NULL REFERENCES class_pupils (id) ON DELETE CASCADE,
     game_id     TEXT NOT NULL,
     settings    TEXT NOT NULL,
     started_at  TEXT NOT NULL,
     updated_at  TEXT NOT NULL,
     money       INTEGER NOT NULL DEFAULT 0,
     served      INTEGER NOT NULL DEFAULT 0,
     full        INTEGER NOT NULL DEFAULT 0,
     finished    INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (pupil_id, game_id)
   );
   INSERT INTO teachers (id, dino_sub, created_at, trial_ends_at)
     SELECT lower(hex(randomblob(16))), owner_sub, min(created_at), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+30 days')
     FROM sessions GROUP BY owner_sub;
   UPDATE sessions SET owner_sub = (SELECT id FROM teachers t WHERE t.dino_sub = sessions.owner_sub);`,

  // 4: live games. A live class game waits in a lobby until its teacher starts it; then everyone
  // plays one game with the same customers (the seed). A class pupil's game played in a class game
  // keeps that game's code, so the teacher can see where it was played.
  `ALTER TABLE sessions ADD COLUMN live INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE sessions ADD COLUMN started_at TEXT;
   ALTER TABLE sessions ADD COLUMN seed INTEGER;
   ALTER TABLE class_plays ADD COLUMN session_code TEXT;`,

  // 5: live games for a class. A teacher starts one from the class page; the class's pupils see it on
  // their start screen and join with their place in the class, without a second code.
  `ALTER TABLE sessions ADD COLUMN class_id TEXT REFERENCES classes (id) ON DELETE SET NULL;
   ALTER TABLE players ADD COLUMN class_pupil_id TEXT;
   CREATE INDEX sessions_class ON sessions (class_id, created_at);`,

  // 6: sign-in with UMS (AUTH_PROVIDER=ums, server/oidc.mjs, docs/UMS-LOGIN.md). A browser's sign-in
  // is a row here, found by the hash of its HttpOnly cookie. Keycloak's tokens are encrypted
  // (AES-GCM, key from MATERIAL_SHOP_OIDC_SECRET) and never sent to the browser. ums_logins holds a
  // sign-in that has gone to Keycloak and not come back yet (10 minutes).
  // The person ids UMS gives (the token's sub) go in the existing dino_sub columns of teachers,
  // players and class_pupils: DINO user ids became UMS person_ids, so DINO rows match as they are.
  // teachers.ums_mapped_at records when scripts/map-ums-users.mjs matched an email teacher.
  `CREATE TABLE ums_logins (
     state_hash  TEXT PRIMARY KEY,
     verifier    TEXT NOT NULL,
     return_to   TEXT NOT NULL DEFAULT '/',
     created_at  TEXT NOT NULL
   );
   CREATE TABLE ums_sessions (
     id_hash             TEXT PRIMARY KEY,
     created_at          TEXT NOT NULL,
     last_used_at        TEXT NOT NULL,
     kc_sid              TEXT,
     refresh_token       TEXT,
     access_token        TEXT,
     access_expires_at   TEXT,
     id_token            TEXT,
     groups              TEXT NOT NULL DEFAULT '[]',
     group_id            TEXT,
     person_id           TEXT,
     context_token       TEXT,
     context_expires_at  TEXT
   );
   CREATE INDEX ums_sessions_used ON ums_sessions (last_used_at);
   ALTER TABLE teachers ADD COLUMN ums_mapped_at TEXT;`,

  // 7: campaign codes (docs/SUBSCRIPTIONS.md): one code, chosen by the admin (e.g. "WELCOME10"),
  // used by up to max_uses teachers first come first served. A code gives `months` calendar months
  // from each redemption when set, else `days` (0 when months is set).
  `ALTER TABLE codes ADD COLUMN months INTEGER;
   ALTER TABLE codes ADD COLUMN campaign INTEGER NOT NULL DEFAULT 0;`,

  // 8: what each class pupil answered (docs/CLASSES.md), for the school licence's results by
  // material type: a JSON list of {j: job id, m: material chosen, c: the job's material type,
  // o: outcome}. Null for games reported before this. And the school name a teacher typed before
  // buying a school licence, so it needn't go to Paddle.
  `ALTER TABLE class_plays ADD COLUMN answers TEXT;
   ALTER TABLE teachers ADD COLUMN pending_school_name TEXT;`,

  // 9: homework (docs/HOMEWORK.md). A teacher sets a class a game (its settings), how many games
  // to finish and a due date. A class pupil's game played as homework keeps the homework's id, and
  // `completed` says the game was played to its end (a full day, out of stars, or the clock ran
  // out), not stopped early.
  `CREATE TABLE homework (
     id          TEXT PRIMARY KEY,
     class_id    TEXT NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
     title       TEXT NOT NULL DEFAULT '',
     settings    TEXT NOT NULL,
     games       INTEGER NOT NULL DEFAULT 1,
     set_at      TEXT NOT NULL,
     due_at      TEXT NOT NULL
   );
   CREATE INDEX homework_class ON homework (class_id, due_at);
   ALTER TABLE class_plays ADD COLUMN homework_id TEXT REFERENCES homework (id) ON DELETE SET NULL;
   ALTER TABLE class_plays ADD COLUMN completed INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX class_plays_homework ON class_plays (homework_id);`,

  // 10: plans from UMS (server/billing.mjs). What UMS last said a teacher may do ({plan, features}
  // as JSON), the context token's `ent` it was for, and when; whether UMS said their own free trial
  // was used. A school under UMS is the teacher's UMS group (schools.ums_group_id). The Paddle
  // tables (subscriptions, billing_events) are no longer written: UMS owns paying.
  `ALTER TABLE teachers ADD COLUMN ums_plan TEXT;
   ALTER TABLE teachers ADD COLUMN ums_plan_ent TEXT;
   ALTER TABLE teachers ADD COLUMN ums_plan_at TEXT;
   ALTER TABLE teachers ADD COLUMN ums_teacher_trial_used INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE schools ADD COLUMN ums_group_id TEXT;
   CREATE UNIQUE INDEX schools_ums_group ON schools (ums_group_id) WHERE ums_group_id IS NOT NULL;`,

  // 11: a sign-in's kind of sign-up. Dropped in migration 15: this site only signs in
  // (migration 12). Kept, as migrations are never edited.
  `ALTER TABLE ums_logins ADD COLUMN signup TEXT;`,

  // 12: UMS owns sign-up, classes and rosters (docs/UMS-LOGIN.md, docs/CLASSES.md). The nonce a
  // sign-in sent Keycloak, checked in the id_token. A class here can be tied to a UMS class: its
  // pupils join through UMS (join code or link, the teacher lets them in) and are keyed on their
  // person_id; the class's settings, games, homework and live games stay here.
  `ALTER TABLE ums_logins ADD COLUMN nonce TEXT;
   ALTER TABLE classes ADD COLUMN ums_class_id TEXT;
   CREATE UNIQUE INDEX classes_ums_class ON classes (ums_class_id) WHERE ums_class_id IS NOT NULL;`,

  // 13: UMS data rules (5 Dec 2026, docs/DATA-RULES.md). UMS is the only sign-in and the only
  // source of plans, so the app's own licences, codes, Paddle records and email sign-ins go:
  // billing_events held raw Paddle webhooks (emails, addresses). Teachers' emails and password
  // hashes stayed until then; migration 15 dropped the teachers table.
  // A quick class game is a zero-data game: hosted with a random host token (its hash here, no
  // account), players named by the game, everything deleted when it ends (leaderboard.mjs).
  // A flag gives a fixed reason instead of a typed comment.
  `DROP TABLE IF EXISTS billing_events;
   DROP TABLE IF EXISTS subscriptions;
   DROP TABLE IF EXISTS code_redemptions;
   DROP TABLE IF EXISTS codes;
   DROP TABLE IF EXISTS auth_tokens;
   DROP TABLE IF EXISTS reset_tokens;
   ALTER TABLE teachers DROP COLUMN pending_school_name;
   ALTER TABLE teachers DROP COLUMN ums_teacher_trial_used;
   ALTER TABLE sessions ADD COLUMN host_hash TEXT;
   ALTER TABLE flags ADD COLUMN reason TEXT;`,
  // 14: the classes a school's licence covers, as the school admin chose them in UMS
  // (GET /v1/me/licensed-classes): the last answer as JSON {schools: [{schoolId, limit, chosen,
  // classIds}]} and when it was asked. Null until asked; the stored answer stands when UMS can't be
  // reached (billing.mjs refreshLicensed, accounts.mjs activeClassIds).
  `ALTER TABLE schools ADD COLUMN ums_licensed TEXT;
   ALTER TABLE schools ADD COLUMN ums_licensed_at TEXT;`,

  // 15: UMS is the only source of schools, classes, pupils, plans and covered classes (Leroy, 5 Dec
  // 2026: "only storing game specific data against UMS provided IDs"; a clean start, the old data
  // is dropped). Nothing here copies UMS: no teachers, schools, class names or pupil names. What is
  // kept is the game's own data, keyed on UMS ids:
  //   shop_classes  a UMS class that uses Materials Shop: its game settings, and when it was added
  //                 (its school's UMS id orders classes for the licence until the school chooses)
  //   class_plays   each pupil's games in a class, by UMS class id and person id
  //   homework      set for a UMS class
  //   sessions      class games (ums_class_id) and quick class games (host_hash); players and plays
  //                 as before. A class game's player has a person id and no stored name: the
  //                 teacher's board reads names from UMS.
  // Typed comments on flags from before 5 Dec 2026 are emptied (a flag now gives a fixed reason).
  // ums_logins.signup (migration 11) goes: this site only signs in (dino-ums notice, 5 Dec).
  `DROP TABLE IF EXISTS plays;
   DROP TABLE IF EXISTS players;
   DROP TABLE IF EXISTS sessions;
   DROP TABLE IF EXISTS class_plays;
   DROP TABLE IF EXISTS homework;
   DROP TABLE IF EXISTS class_pupils;
   DROP TABLE IF EXISTS classes;
   DROP TABLE IF EXISTS teachers;
   DROP TABLE IF EXISTS schools;
   UPDATE flags SET comment = '';
   ALTER TABLE ums_logins DROP COLUMN signup;
   CREATE TABLE shop_classes (
     ums_class_id   TEXT PRIMARY KEY,
     ums_school_id  TEXT NOT NULL,
     settings       TEXT,
     added_at       TEXT NOT NULL
   );
   CREATE INDEX shop_classes_school ON shop_classes (ums_school_id, added_at);
   CREATE TABLE homework (
     id            TEXT PRIMARY KEY,
     ums_class_id  TEXT NOT NULL REFERENCES shop_classes (ums_class_id) ON DELETE CASCADE,
     title         TEXT NOT NULL DEFAULT '',
     settings      TEXT NOT NULL,
     games         INTEGER NOT NULL DEFAULT 1,
     set_at        TEXT NOT NULL,
     due_at        TEXT NOT NULL
   );
   CREATE INDEX homework_class ON homework (ums_class_id, due_at);
   CREATE TABLE class_plays (
     ums_class_id  TEXT NOT NULL REFERENCES shop_classes (ums_class_id) ON DELETE CASCADE,
     person_id     TEXT NOT NULL,
     game_id       TEXT NOT NULL,
     settings      TEXT NOT NULL,
     started_at    TEXT NOT NULL,
     updated_at    TEXT NOT NULL,
     money         INTEGER NOT NULL DEFAULT 0,
     served        INTEGER NOT NULL DEFAULT 0,
     full          INTEGER NOT NULL DEFAULT 0,
     finished      INTEGER NOT NULL DEFAULT 0,
     session_code  TEXT,
     answers       TEXT,
     homework_id   TEXT REFERENCES homework (id) ON DELETE SET NULL,
     completed     INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (ums_class_id, person_id, game_id)
   );
   CREATE INDEX class_plays_person ON class_plays (person_id);
   CREATE INDEX class_plays_homework ON class_plays (homework_id);
   CREATE TABLE sessions (
     id            TEXT PRIMARY KEY,
     code          TEXT NOT NULL UNIQUE,
     owner_sub     TEXT NOT NULL DEFAULT '',
     title         TEXT NOT NULL DEFAULT '',
     settings      TEXT NOT NULL,
     created_at    TEXT NOT NULL,
     closes_at     TEXT NOT NULL,
     closed_at     TEXT,
     live          INTEGER NOT NULL DEFAULT 0,
     started_at    TEXT,
     seed          INTEGER,
     ums_class_id  TEXT REFERENCES shop_classes (ums_class_id) ON DELETE CASCADE,
     host_hash     TEXT
   );
   CREATE INDEX sessions_owner ON sessions (owner_sub, created_at);
   CREATE INDEX sessions_class ON sessions (ums_class_id, created_at);
   CREATE TABLE players (
     id          TEXT PRIMARY KEY,
     session_id  TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
     token_hash  TEXT NOT NULL,
     person_id   TEXT,
     name        TEXT NOT NULL DEFAULT '',
     joined_at   TEXT NOT NULL,
     hidden      INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX players_session ON players (session_id);
   CREATE UNIQUE INDEX players_person ON players (session_id, person_id) WHERE person_id IS NOT NULL;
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

  // 16: the UK's design rules (30 Dec 2026). A class's UMS group, so it goes when UMS deletes the school;
  // whether a game's board shows scores and places (off unless the school turned them on in UMS, or a
  // quick game's host ticked it); whether a pupil has seen the notice at this sign-in; when UMS's list of
  // deleted accounts was last read (settings) and what was deleted because of it (audit_log: ids and
  // counts only, kept 6 years). The group, settings and audit_log are for school accounts (version 1.1):
  // empty until then, and kept because the preview's database already has them.
  `ALTER TABLE shop_classes ADD COLUMN ums_group_id TEXT;
   ALTER TABLE sessions ADD COLUMN show_scores INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE sessions ADD COLUMN show_ranks INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE ums_sessions ADD COLUMN notice_seen INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE TABLE audit_log (
     id      INTEGER PRIMARY KEY,
     at      TEXT NOT NULL,
     action  TEXT NOT NULL,
     target  TEXT NOT NULL,
     counts  TEXT NOT NULL
   );`,

  // 17: whether a parent can see this pupil's progress, as UMS said with their latest token (the sign on
  // every page, design rule 20); and who asked for an export (a person id), beside what was deleted.
  // For version 1.1 too: nothing uses them yet.
  `ALTER TABLE ums_sessions ADD COLUMN parent_can_see INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE audit_log ADD COLUMN actor TEXT;`,
];

/**
 * Opens (and if needed creates or upgrades) the database. Use ":memory:" in tests; `upTo` stops at
 * an older version (tests of an upgrade).
 */
export function openDb(file, { upTo = MIGRATIONS.length } = {}) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  const current = db.prepare("PRAGMA user_version").get().user_version;
  for (let v = current; v < Math.min(upTo, MIGRATIONS.length); v++) {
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
