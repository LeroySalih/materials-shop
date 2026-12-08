export const CLASSES: { id: string; school: string; settings: Record<string, unknown> | null; pupils: number; addedDaysAgo: number }[];
export function runSeed(file: string, opts?: { force?: boolean }): Record<string, number>;
export function seedPresent(db: import("node:sqlite").DatabaseSync): Record<string, number>;
