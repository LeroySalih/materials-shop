import type { DatabaseSync } from "node:sqlite";
export function openDb(file: string): DatabaseSync;
export const SCHEMA_VERSION: number;
