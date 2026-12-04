import meta from "../../content/meta.json";
import categories from "../../content/categories.json";
import properties from "../../content/properties.json";
import materials from "../../content/materials.json";
import jobs from "../../content/jobs.json";
import { ContentSchema, type Content } from "./schema";

export const rawContent: unknown = { meta, categories, properties, materials, jobs };

/** The game content, checked against the schema at load. The build also runs the full validator. */
export const CONTENT: Content = ContentSchema.parse(rawContent);

export * from "./schema";

/** A job's material type: the category of the materials that suit it best (they share one). */
export function jobCategory(content: Content, jobId: string): string | null {
  const job = content.jobs.find((j) => j.id === jobId);
  const mat = job && content.materials.find((m) => m.id === job.good[0]);
  return mat?.cat ?? null;
}
