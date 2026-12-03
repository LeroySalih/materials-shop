// One-off: match Material-Shop's existing users to UMS people before switching AUTH_PROVIDER to ums.
// See docs/UMS-LOGIN.md, "Existing users".
//
// DINO user ids became UMS person_ids, so rows keyed on a DINO id (teachers.dino_sub,
// class_pupils.dino_sub, players.dino_sub) already match by id. Teachers with their own email
// account here have no DINO id; they are matched to a UMS person by email. Anyone not matched by id
// is reported: those matched by email (check them) and those not matched at all.
//
//   node map-ums-users.mjs <ums-people.csv> [--db /data/materials-shop.db] [--apply]
//
// ums-people.csv comes from UMS (header person_id,email; email may be empty for PIN pupils). It
// holds personal data: make it on the UMS server, copy it straight to this server, and delete it
// when done. Without --apply nothing is changed. With it, each email match is written to that
// teacher row (dino_sub = person_id, ums_mapped_at = now) in one transaction.
// Output names teachers by row id and email only.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openDb } from "./db.mjs";

/** Parses the UMS export: rows of {personId, email}. Accepts quoted fields and CRLF. */
export function parsePeopleCsv(text) {
  const lines = String(text).replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) throw new Error("The CSV is empty.");
  const cells = (l) => l.split(",").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
  const head = cells(lines[0]).map((h) => h.toLowerCase());
  const pi = head.indexOf("person_id");
  const ei = head.indexOf("email");
  if (pi < 0) throw new Error('The CSV needs a "person_id" column (and "email").');
  return lines.slice(1).map((l) => {
    const c = cells(l);
    return { personId: c[pi] ?? "", email: ei >= 0 ? (c[ei] ?? "").toLowerCase() : "" };
  }).filter((r) => r.personId);
}

/**
 * Works out the matches. `teachers`: rows {id, email, dino_sub}; `pupilSubs`: DINO ids stored for
 * pupils and players. Returns what would be done and what to report.
 */
export function planMapping(people, teachers, pupilSubs = []) {
  const ids = new Set(people.map((p) => p.personId));
  const byEmail = new Map();
  for (const p of people) {
    if (!p.email) continue;
    byEmail.set(p.email, [...(byEmail.get(p.email) ?? []), p.personId]);
  }
  const taken = new Map(teachers.filter((t) => t.dino_sub).map((t) => [t.dino_sub, t.id]));
  const out = { byId: [], byEmail: [], ambiguous: [], conflicts: [], unmatched: [], pupils: { byId: 0, unmatched: 0 } };
  for (const t of teachers) {
    if (t.dino_sub && ids.has(t.dino_sub)) {
      out.byId.push({ teacherId: t.id, personId: t.dino_sub });
      continue;
    }
    const email = (t.email ?? "").toLowerCase();
    const found = email ? [...new Set(byEmail.get(email) ?? [])] : [];
    if (found.length > 1) out.ambiguous.push({ teacherId: t.id, email, personIds: found });
    else if (found.length === 1 && taken.has(found[0]) && taken.get(found[0]) !== t.id) {
      out.conflicts.push({ teacherId: t.id, email, personId: found[0], otherTeacherId: taken.get(found[0]) });
    } else if (found.length === 1) {
      out.byEmail.push({ teacherId: t.id, email, personId: found[0], hadDinoSub: t.dino_sub ?? null });
      taken.set(found[0], t.id);
    } else out.unmatched.push({ teacherId: t.id, email: t.email ?? null, dinoSub: t.dino_sub ?? null });
  }
  for (const sub of new Set(pupilSubs)) out.pupils[ids.has(sub) ? "byId" : "unmatched"]++;
  return out;
}

function main(argv) {
  const args = argv.slice(2);
  const apply = args.includes("--apply");
  const dbAt = args.indexOf("--db");
  const dbFile = dbAt >= 0 ? args[dbAt + 1] : `${process.env.DATA_DIR ?? "/data"}/materials-shop.db`;
  const csv = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--db");
  if (!csv) {
    console.error("Usage: node map-ums-users.mjs <ums-people.csv> [--db <file>] [--apply]");
    process.exit(2);
  }
  const people = parsePeopleCsv(readFileSync(csv, "utf8"));
  const db = openDb(dbFile);
  const teachers = db.prepare("SELECT id, email, dino_sub FROM teachers ORDER BY created_at").all();
  const pupilSubs = db
    .prepare("SELECT dino_sub FROM class_pupils WHERE dino_sub IS NOT NULL UNION SELECT dino_sub FROM players WHERE dino_sub IS NOT NULL")
    .all()
    .map((r) => r.dino_sub);
  const plan = planMapping(people, teachers, pupilSubs);

  console.log(`UMS people in the CSV: ${people.length}. Teachers here: ${teachers.length}.`);
  console.log(`Teachers matched by id (DINO id = UMS person id): ${plan.byId.length}`);
  console.log(`Pupils/players with a DINO id: ${plan.pupils.byId} match by id, ${plan.pupils.unmatched} not in UMS`);
  console.log(`\nNot matched by id (${plan.byEmail.length + plan.ambiguous.length + plan.conflicts.length + plan.unmatched.length}):`);
  for (const r of plan.byEmail) console.log(`  by email   teacher ${r.teacherId} <${r.email}> -> person ${r.personId}`);
  for (const r of plan.ambiguous) console.log(`  AMBIGUOUS  teacher ${r.teacherId} <${r.email}>: ${r.personIds.length} UMS people have this email (${r.personIds.join(", ")})`);
  for (const r of plan.conflicts) console.log(`  CONFLICT   teacher ${r.teacherId} <${r.email}> -> person ${r.personId}, already teacher ${r.otherTeacherId}: two accounts, merge by hand`);
  for (const r of plan.unmatched) console.log(`  UNMATCHED  teacher ${r.teacherId} ${r.email ? `<${r.email}>` : `(DINO id ${r.dinoSub})`}`);

  if (!apply) {
    console.log("\nDry run: nothing changed. Add --apply to write the email matches.");
    return;
  }
  const set = db.prepare("UPDATE teachers SET dino_sub = ?, ums_mapped_at = ? WHERE id = ?");
  const at = new Date().toISOString();
  db.exec("BEGIN");
  try {
    for (const r of plan.byEmail) set.run(r.personId, at, r.teacherId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  console.log(`\nApplied: ${plan.byEmail.length} teacher(s) now keyed on their UMS person id.`);
  db.close();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv);
