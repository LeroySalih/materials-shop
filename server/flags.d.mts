import type { Server } from "node:http";
export function parseFlag(raw: unknown): { error: string } | { flag: Record<string, unknown>; error?: undefined };
export function createFlagsServer(opts: { dataDir: string; dinoOrigin?: string; fetchImpl?: typeof fetch; now?: () => Date }): Server;
