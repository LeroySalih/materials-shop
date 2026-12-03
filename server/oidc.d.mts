export function readCookie(header: string | undefined, name: string): string | null;
export function sealer(secret: string): { seal(plain: string | null): string | null; open(sealed: string | null): string | null };
export const RENEW_EARLY_MS: number;
