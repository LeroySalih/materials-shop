// Runs one read-only SQL query against the database and prints the rows as a table.
// On the server: docker compose exec api node query.mjs "SELECT * FROM flags LIMIT 20"
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const sql = process.argv[2];
if (!sql) {
  console.error('Usage: node query.mjs "SELECT …"');
  process.exit(1);
}
const db = new DatabaseSync(join(process.env.DATA_DIR ?? "/data", "materials-shop.db"), { readOnly: true });
console.table(db.prepare(sql).all());
db.close();
