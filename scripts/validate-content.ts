// Checks content/*.json. Exits 1 on any error; prints warnings for review.
// Run: npm run validate
import { rawContent } from "../src/content/index";
import { validateContent } from "../src/content/validate";

const { content, issues } = validateContent(rawContent);
const errors = issues.filter((i) => i.level === "error");
const warnings = issues.filter((i) => i.level === "warning");

for (const i of [...errors, ...warnings]) {
  console.log(`${i.level === "error" ? "ERROR" : "warn "}  ${i.where}: ${i.message}`);
}
if (content) {
  const beyond = content.properties.filter((p) => p.beyond).length;
  const pp = content.jobs.filter((j) => j.paper).length;
  console.log(
    `\nContent ${content.meta.contentVersion}: ${content.categories.length} categories, ` +
      `${content.properties.length} properties (${beyond} beyond the spec), ${content.materials.length} materials, ` +
      `${content.jobs.length} jobs (${pp} from past papers).`,
  );
}
console.log(`${errors.length} errors, ${warnings.length} warnings.`);
process.exit(errors.length ? 1 : 0);
