import { z } from "zod";

const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "ids are lowercase words joined by hyphens");

export const CategorySchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** Section of the 1DT0 core content, e.g. "1.8". */
  spec: z.string().regex(/^1\.\d+$/),
});

export const PropertySchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  def: z.string().min(1),
  /** The materials wiki's group: mechanical, physical, working or other. */
  group: z.enum(["mechanical", "physical", "working", "other"]),
});

export const MaterialSchema = z.strictObject({
  id: Id,
  name: z.string().min(1),
  cat: Id,
  sub: z.string().min(1),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  /** Exactly the wiki's property links for the material; may be empty. */
  props: z.array(Id),
});

export const JobSchema = z.strictObject({
  id: Id,
  customer: z.string().min(1),
  text: z.string().min(1),
  needs: z.array(Id).min(1),
  good: z.array(Id).min(1),
  ok: z.array(Id),
  bad: z.array(Id),
  /** Feedback for a common misconception, keyed by material id. */
  why: z.record(Id, z.string().min(1)).optional(),
  /** The Paper 1D past paper the job is based on, e.g. "June 2019". */
  paper: z.string().min(1).optional(),
});

export const MetaSchema = z.strictObject({
  contentVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  spec: z.string().min(1),
  source: z.string().min(1),
  lastReviewed: z.string().date().nullable(),
});

export const ContentSchema = z.strictObject({
  meta: MetaSchema,
  categories: z.array(CategorySchema).min(1),
  properties: z.array(PropertySchema).min(1),
  materials: z.array(MaterialSchema).min(1),
  jobs: z.array(JobSchema).min(1),
});

export type Category = z.infer<typeof CategorySchema>;
export type Property = z.infer<typeof PropertySchema>;
export type Material = z.infer<typeof MaterialSchema>;
export type Job = z.infer<typeof JobSchema>;
export type Meta = z.infer<typeof MetaSchema>;
export type Content = z.infer<typeof ContentSchema>;
