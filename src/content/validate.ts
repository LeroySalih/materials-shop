import { ContentSchema, type Content } from "./schema";

export type Issue = { level: "error" | "warning"; where: string; message: string };

/** Names that must not appear in customer names or job text (real brands). Extend as needed. */
export const BRAND_WORDS = ["kellogg", "heinz", "cadbury", "nestle", "nike", "adidas", "ikea", "lego", "apple", "coca-cola", "pepsi"];

/** Past papers a job may cite. Add new series here as they are used. */
export const PAPER_PATTERN = /^(June|November) 20\d\d$|^Sample( \(additional\))? 20\d\d$/;

/**
 * Checks the content shape (schema) and the links between entries.
 * Errors stop a release; warnings are for a teacher to review.
 */
export function validateContent(raw: unknown): { content: Content | null; issues: Issue[] } {
  const parsed = ContentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      content: null,
      issues: parsed.error.issues.map((i) => ({ level: "error", where: i.path.join("."), message: i.message })),
    };
  }
  const c = parsed.data;
  const issues: Issue[] = [];
  const err = (where: string, message: string) => issues.push({ level: "error", where, message });
  const warn = (where: string, message: string) => issues.push({ level: "warning", where, message });

  const dupes = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) err(`${kind}.${id}`, `id "${id}" is used more than once`);
      seen.add(id);
    }
    return seen;
  };
  const cats = dupes("categories", c.categories.map((x) => x.id));
  const props = dupes("properties", c.properties.map((x) => x.id));
  const mats = dupes("materials", c.materials.map((x) => x.id));
  dupes("jobs", c.jobs.map((x) => x.id));
  const matById = new Map(c.materials.map((m) => [m.id, m]));

  for (const m of c.materials) {
    const at = `materials.${m.id}`;
    if (!cats.has(m.cat)) err(at, `unknown category "${m.cat}"`);
    for (const p of m.props) if (!props.has(p)) err(at, `unknown property "${p}"`);
    if (new Set(m.props).size !== m.props.length) err(at, "lists a property twice");
  }

  for (const cat of c.categories) {
    if (!c.materials.some((m) => m.cat === cat.id)) warn(`categories.${cat.id}`, "has no materials");
  }

  for (const j of c.jobs) {
    const at = `jobs.${j.id}`;
    for (const p of j.needs) if (!props.has(p)) err(at, `needs unknown property "${p}"`);
    const lists = { good: j.good, ok: j.ok, bad: j.bad };
    for (const [name, list] of Object.entries(lists)) {
      for (const id of list) if (!mats.has(id)) err(at, `${name} lists unknown material "${id}"`);
    }
    const all = [...j.good, ...j.ok, ...j.bad];
    for (const id of new Set(all)) {
      if (all.filter((x) => x === id).length > 1) err(at, `material "${id}" is in more than one of good/ok/bad`);
    }
    for (const id of Object.keys(j.why ?? {})) {
      if (!all.includes(id)) err(at, `misconception note for "${id}", which is not listed on this job`);
    }
    for (const id of j.good) {
      const m = matById.get(id);
      if (!m) continue;
      const has = j.needs.filter((n) => m.props.includes(n));
      if (has.length === 0) err(at, `good material "${id}" has none of the needed properties, so no reason can score`);
      else if (has.length < j.needs.length) {
        const missing = j.needs.filter((n) => !m.props.includes(n));
        warn(at, `good material "${id}" lacks needed ${missing.join(", ")}`);
      }
    }
    for (const id of j.ok) {
      const m = matById.get(id);
      if (m && !j.needs.some((n) => m.props.includes(n))) {
        warn(at, `ok material "${id}" has none of the needed properties, so it can never score`);
      }
    }
    const goodCats = new Set(j.good.map((id) => matById.get(id)?.cat));
    if (goodCats.size > 1) warn(at, "good materials span more than one category; the shop shows the first one's");
    if (j.paper !== undefined && !PAPER_PATTERN.test(j.paper)) err(at, `paper "${j.paper}" is not a recognised past paper`);
    const words = `${j.customer} ${j.text}`.toLowerCase();
    for (const b of BRAND_WORDS) if (words.includes(b)) warn(at, `mentions the real brand "${b}"`);
  }

  return { content: issues.some((i) => i.level === "error") ? null : c, issues };
}
