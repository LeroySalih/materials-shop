// Writes a consistent copy of the database, even while the game is running:
//   node backup.mjs              -> /data/backup-<date-time>.db
//   node backup.mjs <out.db>     -> that file (used by scripts/deploy.sh)
// On the server: docker compose exec api node backup.mjs
// The copy is checked with PRAGMA integrity_check; a bad copy is deleted and the exit code is 1.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = process.env.DATA_DIR ?? "/data";
const src = join(dir, "materials-shop.db");
const out =
  process.argv[2] ?? join(dir, `backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.db`);

if (!existsSync(src)) {
  console.error(`No database at ${src}`);
  process.exit(2);
}
if (existsSync(out)) rmSync(out);

// Opened directly (no migrations), so a backup never changes the database it copies.
const db = new DatabaseSync(src);
db.exec("PRAGMA busy_timeout = 5000");
db.prepare("VACUUM INTO ?").run(out);
db.close();

const copy = new DatabaseSync(out, { readOnly: true });
const result = copy.prepare("PRAGMA integrity_check").get();
copy.close();
if (Object.values(result)[0] !== "ok") {
  rmSync(out, { force: true });
  console.error(`Backup failed its integrity check: ${JSON.stringify(result)}`);
  process.exit(1);
}
console.log(`Backed up to ${out}`);
