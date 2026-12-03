export function computeLicence(
  input: { trialEndsAt: string; codeEnd: string | null; subs: { plan: string; status: string; paid_until: string | null; cancel_at: string | null }[]; school: { name: string } | null },
  nowMs: number,
): { active: boolean; source: string; until: string; renews: boolean; trialEndsAt: string; school: { name: string } | null; viewUntil: string };
export function normaliseLicenceCode(raw: unknown): string | null;
export function normaliseSchoolCode(raw: unknown): string | null;
export function hashPassword(p: string): Promise<string>;
export function checkPassword(p: string, stored: string): Promise<boolean>;
