// Copies the materials wiki's properties into the game: content/properties.json, and each
// material's `props` in content/materials.json. The wiki is canonical (Leroy, 4 Dec 2026).
// Jobs are not touched: run `npm run validate` afterwards and fix any job it reports.
// Run: npx tsx scripts/sync-wiki.ts <path to materials-wiki/site/data>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Game material id -> wiki material id, where they differ. */
const WIKI_ID: Record<string, string> = { "felted-wool": "felt", polyester: "polyester-fibre" };

/** Link notes that say the material is poor at the property, so it does not have it. */
const NEGATIVE_NOTES = new Set(["poor", "low", "extremely soft for a timber", "about 2 to 2.9 on the Mohs scale"]);

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: npx tsx scripts/sync-wiki.ts <path to materials-wiki/site/data>");
  process.exit(1);
}
const wikiProps = JSON.parse(readFileSync(join(dir, "properties.json"), "utf8"));
const wikiMats = JSON.parse(readFileSync(join(dir, "materials.json"), "utf8"));

const firstSentence = (s: string) => (s.match(/^.*?[.!?](\s|$)/)?.[0] ?? s).trim();
const properties = wikiProps.properties.map((p: any) => ({
  id: p.id,
  name: p.name,
  def: firstSentence(p.definition),
  group: p.group,
}));
writeFileSync("content/properties.json", JSON.stringify(properties, null, 2) + "\n");

const byId = new Map<string, any>();
for (const c of wikiMats.categories) for (const g of c.groups) for (const m of g.materials) byId.set(m.id, m);

const matsPath = "content/materials.json";
const mats = JSON.parse(readFileSync(matsPath, "utf8"));
for (const m of mats) {
  const w = byId.get(WIKI_ID[m.id] ?? m.id);
  if (!w) {
    console.log(`warn  ${m.id}: not in the wiki, properties left as they are`);
    continue;
  }
  const props: string[] = [];
  for (const link of w.properties) {
    if (link.note && NEGATIVE_NOTES.has(link.note)) continue;
    if (link.note) console.log(`note  ${m.id}: ${link.id} "${link.note}" counted as having it`);
    props.push(link.id);
  }
  m.props = props;
}
writeFileSync(matsPath, JSON.stringify(mats, null, 2) + "\n");
console.log(`${properties.length} properties, ${mats.length} materials synced.`);
