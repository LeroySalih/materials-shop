import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { UmsConfig } from "./ums.mjs";
export function parseFlag(raw: unknown): { error: string } | { flag: Record<string, unknown>; error?: undefined };
export function createApiServer(opts: {
  db: DatabaseSync;
  dinoOrigin?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  mailer?: { configured: boolean; send: (m: { to: string; subject: string; text: string }) => Promise<void> };
  appOrigin?: string;
  adminEmails?: string[];
  authProvider?: "legacy" | "ums";
  ums?: UmsConfig | null;
  umsJwks?: { get(kid?: string): Promise<unknown> } | null;
}): Server & { purge: () => void };
export function authProviderFromEnv(env?: Record<string, string | undefined>): "legacy" | "ums";
