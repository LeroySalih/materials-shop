import type { KeyObject } from "node:crypto";
export const CLOCK_LEEWAY_S: number;
export class TokenError extends Error {}
export interface UmsCap {
  r: string;
  school?: string;
  classes?: string[] | "*";
  pupils?: string[];
}
export interface ContextClaims {
  iss: string;
  aud: string | string[];
  sub: string;
  grp: string;
  caps: UmsCap[];
  exp: number;
  nbf?: number;
  iat?: number;
  sid?: string;
  [k: string]: unknown;
}
export interface Jwks {
  get(kid?: string): Promise<KeyObject | null>;
}
export function createJwks(url: string, opts?: { fetchImpl?: typeof fetch; now?: () => number }): Jwks;
export function verifyContextToken(
  token: unknown,
  opts: { jwks: { get(kid?: string): Promise<unknown> }; issuer: string; audience: string; nowMs?: number; typ?: string | null },
): Promise<ContextClaims>;
export function verifyIdToken(
  token: unknown,
  opts: { jwks: { get(kid?: string): Promise<unknown> }; issuer: string; clientId: string; nonce: string | null; nowMs?: number },
): Promise<Record<string, unknown>>;
export function normaliseCaps(raw: unknown): UmsCap[];
export const RULES: Record<"teach" | "review_flags", string[]>;
export function capacityFor(caps: UmsCap[] | undefined, action: "teach" | "review_flags"): UmsCap | null;
export function capacityForClass(caps: UmsCap[] | undefined, cls: { id: string; school: string }, opts?: { teacherOnly?: boolean }): UmsCap | null;
export function guardianOf(caps: UmsCap[] | undefined, pupilId: string): UmsCap | null;
export function capLabel(cap: UmsCap | null): string;
export interface UmsConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  umsOrigin: string;
  umsIssuer: string;
  audience: string;
  appOrigin: string;
  /** "/api/auth", or "/auth" in the UK: the redirect URI is this and "/callback". */
  signInPath?: string;
  adminPersonIds: string[];
  /** Seconds a UMS answer is remembered in memory per context token; 0 turns it off. */
  memoSeconds?: number;
}
export function umsConfigFromEnv(env?: Record<string, string | undefined>): UmsConfig;
