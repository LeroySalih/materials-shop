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
