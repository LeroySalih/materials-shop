// Writes a consistent copy of the database next to it: node backup.mjs
// On the server: docker compose exec api node backup.mjs
import { join } from "node:path";
import { openDb } from "./db.mjs";

const dir = process.env.DATA_DIR ?? "/data";
const out = join(dir, `backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.db`);
const db = openDb(join(dir, "materials-shop.db"));
db.prepare("VACUUM INTO ?").run(out);
db.close();
console.log(`Backed up to ${out}`);
