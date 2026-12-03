import type { Server } from "node:http";
import type { DatabaseSync } from "node:sqlite";
export function parseFlag(raw: unknown): { error: string } | { flag: Record<string, unknown>; error?: undefined };
export interface BillingConfig {
  environment: "sandbox" | "production";
  clientToken: string;
  apiKey: string;
  webhookSecret: string;
  prices: { teacher: string; school: string };
  labels: { teacher: string; school: string };
}
export function billingConfigFromEnv(env?: Record<string, string | undefined>): BillingConfig;
export function createApiServer(opts: {
  db: DatabaseSync;
  dinoOrigin?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  billing?: BillingConfig;
  mailer?: { configured: boolean; send: (m: { to: string; subject: string; text: string }) => Promise<void> };
  appOrigin?: string;
  adminEmails?: string[];
  trialDays?: number;
}): Server & { purge: () => number };
