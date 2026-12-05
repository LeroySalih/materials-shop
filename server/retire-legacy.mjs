// One-off clean-up for the UMS data rules (docs/DATA-RULES.md, 5 Dec 2026). Deletes what the app no
// longer keeps: data from before everyone signed in with a school account.
//
//   node retire-legacy.mjs [--db /data/materials-shop.db]                 report only, changes nothing
//   node retire-legacy.mjs --apply                                         does the clean-up below
//   node retire-legacy.mjs --apply --clear-flag-comments                   also clears flag comments
//
// On the server: docker compose exec api node retire-legacy.mjs   (back up first: ./scripts/deploy.sh does,
// or docker compose exec api node backup.mjs). Run server/map-ums-users.mjs first if any teachers with
// their own email account should keep their classes under their school account.
//
// With --apply, in one transaction:
//   1. teachers with no UMS person id (email-only accounts never linked to a school account) are
//      deleted, with their classes, pupils, games and homework;
//   2. every teacher's email and password hash is cleared (sign-in is UMS's now);
//   3. classes from before school accounts (no ums_class_id) are deleted, with their pupils, games
//      and homework, and so are the class games played in them;
//   4. pupils in a UMS class who joined as guests with a typed name (no person id) are deleted with
//      their games;
//   5. quick class games (no class) are deleted: they keep nothing once over.
// --clear-flag-comments also empties the typed comments on flagged answers (read them on the
// Flags page first). Output names teachers by row id, name and email so you can recognise them;
// it is printed here only.
import { pathToFileURL } from "node:url";
import { openDb } from "./db.mjs";

/** What would be deleted or cleared: counts, and the teachers to be deleted. */
export function survey(db) {
  const one = (sql) => db.prepare(sql).get().n;
  const legacyClasses = "SELECT id FROM classes WHERE ums_class_id IS NULL";
  return {
    teachersToDelete: db
      .prepare(
        `SELECT t.id, t.name, t.email, t.created_at AS createdAt, t.last_seen_at AS lastSeenAt,
                (SELECT count(*) FROM classes c WHERE c.teacher_id = t.id) AS classes
         FROM teachers t WHERE t.dino_sub IS NULL ORDER BY t.created_at`,
      )
      .all()
      .map((r) => ({ ...r })),
    teachersWithoutSchool: one("SELECT count(*) AS n FROM teachers WHERE dino_sub IS NOT NULL AND school_id IS NULL"),
    emailsToClear: one("SELECT count(*) AS n FROM teachers WHERE email IS NOT NULL OR password_hash IS NOT NULL"),
    legacyClasses: one(`SELECT count(*) AS n FROM (${legacyClasses})`),
    legacyClassPupils: one(`SELECT count(*) AS n FROM class_pupils WHERE class_id IN (${legacyClasses})`),
    legacyClassGames: one(`SELECT count(*) AS n FROM class_plays WHERE pupil_id IN (SELECT id FROM class_pupils WHERE class_id IN (${legacyClasses}))`),
    guestPupilsInUmsClasses: one("SELECT count(*) AS n FROM class_pupils p JOIN classes c ON c.id = p.class_id WHERE c.ums_class_id IS NOT NULL AND p.dino_sub IS NULL"),
    quickGames: one("SELECT count(*) AS n FROM sessions WHERE class_id IS NULL"),
    flagComments: one("SELECT count(*) AS n FROM flags WHERE comment <> ''"),
  };
}

/** Does the clean-up (see the top of this file). Returns how many rows each step changed. */
export function retire(db, { clearFlagComments = false } = {}) {
  const run = (sql) => db.prepare(sql).run().changes;
  db.exec("BEGIN");
  try {
    const done = {
      // Sessions point at teachers and classes without a foreign key, so they go first.
      classGamesInLegacyClasses: run("DELETE FROM sessions WHERE class_id IN (SELECT id FROM classes WHERE ums_class_id IS NULL OR teacher_id IN (SELECT id FROM teachers WHERE dino_sub IS NULL))"),
      teachersDeleted: run("DELETE FROM teachers WHERE dino_sub IS NULL"),
      emailsCleared: run("UPDATE teachers SET email = NULL, password_hash = NULL WHERE email IS NOT NULL OR password_hash IS NOT NULL"),
      legacyClassesDeleted: run("DELETE FROM classes WHERE ums_class_id IS NULL"),
      guestPupilsDeleted: run("DELETE FROM class_pupils WHERE dino_sub IS NULL"),
      quickGamesDeleted: run("DELETE FROM sessions WHERE class_id IS NULL"),
      flagCommentsCleared: clearFlagComments ? run("UPDATE flags SET comment = '' WHERE comment <> ''") : 0,
    };
    db.exec("COMMIT");
    return done;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--db");
  const file = at >= 0 ? args[at + 1] : `${process.env.DATA_DIR ?? "/data"}/materials-shop.db`;
  const apply = args.includes("--apply");
  const clearFlagComments = args.includes("--clear-flag-comments");
  const db = openDb(file);
  db.exec("PRAGMA foreign_keys = ON");
  const s = survey(db);
  console.log(`Database: ${file}`);
  console.log(`\nTeachers with no school account (deleted with their classes): ${s.teachersToDelete.length}`);
  for (const t of s.teachersToDelete) {
    console.log(`  ${t.id}  ${t.name || "(no name)"}  ${t.email ?? "(no email)"}  classes ${t.classes}  made ${t.createdAt.slice(0, 10)}  last seen ${(t.lastSeenAt ?? "never").slice(0, 10)}`);
  }
  console.log(`Teachers signed in with a school account but no School Licence school on record (kept; UMS decides if their school is verified): ${s.teachersWithoutSchool}`);
  console.log(`Teachers whose email and password hash are cleared: ${s.emailsToClear}`);
  console.log(`Classes from before school accounts (deleted): ${s.legacyClasses}, with ${s.legacyClassPupils} pupils and ${s.legacyClassGames} games`);
  console.log(`Guest pupils (typed names) in school-account classes (deleted): ${s.guestPupilsInUmsClasses}`);
  console.log(`Quick class games (deleted): ${s.quickGames}`);
  console.log(`Flags with a typed comment: ${s.flagComments}${clearFlagComments ? " (cleared)" : " (kept: add --clear-flag-comments once you've read them)"}`);
  if (!apply) {
    console.log("\nNothing changed. Run again with --apply to do it.");
  } else {
    const done = retire(db, { clearFlagComments });
    db.exec("VACUUM"); // so deleted rows don't linger in the file's free pages
    console.log("\nDone:", JSON.stringify(done));
    console.log("Older copies of the database in ./backups/ still hold this data: they age out after 14 deploys.");
  }
  db.close();
}
