import type { DatabaseSync } from "node:sqlite";
export function openDb(file: string, opts?: { upTo?: number }): DatabaseSync;
export const SCHEMA_VERSION: number;
