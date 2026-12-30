import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { Flows } from "./flows.mjs";
import type { UmsConfig } from "./ums.mjs";
export const FLAG_REASONS: string[];
export function parseFlag(raw: unknown): { error: string } | { flag: Record<string, unknown>; error?: undefined };
export function createApiServer(opts: {
  db: DatabaseSync;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  appOrigin?: string;
  ums: UmsConfig;
  umsJwks?: { get(kid?: string): Promise<unknown> } | null;
  /** Left out: nobody new gets in, as when UMS doesn't answer. */
  flows?: Flows;
}): Server & { purge: () => Promise<void>; removals: { check(): Promise<void>; holding(): boolean } };
