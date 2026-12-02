// One-off: pulls CONTENT out of prototype/materials-shop.html into content/*.json.
// Kept for the record; the JSON files are now the source of truth.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../prototype/materials-shop.html", import.meta.url), "utf8");
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const ctx = { module: { exports: {} } };
vm.runInNewContext(scripts[0], ctx);
const C = ctx.module.exports;

const SPEC = { timber: "1.12", metal: "1.8", polymer: "1.10", textile: "1.11", paper: "1.9" };
const out = (name, data) => writeFileSync(new URL(`../content/${name}.json`, import.meta.url), JSON.stringify(data, null, 2) + "\n");

out("categories", C.categories.map((c) => ({ ...c, spec: SPEC[c.id] })));
out("properties", C.properties.map(({ id, name, def, beyond }) => ({ id, name, def, beyond: !!beyond })));
out("materials", C.materials);
out("jobs", C.jobs);
console.log(`categories ${C.categories.length}, properties ${C.properties.length}, materials ${C.materials.length}, jobs ${C.jobs.length}`);
