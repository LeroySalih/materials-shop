export function computeLicence(
  input: { codeEnd: string | null; subs: { plan: string; provider?: string; status: string; paid_until: string | null; cancel_at: string | null }[]; school: { name: string } | null },
  nowMs: number,
): {
  active: boolean;
  plan: "free" | "teacher" | "school";
  source: string;
  until: string | null;
  renews: boolean;
  trial: boolean;
  limits: { classes: number | null; perSchool: boolean; pupilsPerClass: number; history: boolean; schoolResults: boolean; analysis: boolean };
  endedAt: string | null;
  school: { name: string } | null;
};
export function normaliseRedeemCode(raw: unknown): string | null;
export function addMonths(fromIso: string, months: number): string;
export function normaliseSchoolCode(raw: unknown): string | null;
export function hashPassword(p: string): Promise<string>;
export function checkPassword(p: string, stored: string): Promise<boolean>;
