import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
export function parseFlag(raw: unknown): { error: string } | { flag: Record<string, unknown>; error?: undefined };
export function createApiServer(opts: { db: DatabaseSync; dinoOrigin?: string; fetchImpl?: typeof fetch; now?: () => Date }): Server;
