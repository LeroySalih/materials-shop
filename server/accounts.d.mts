export function computeLicence(
  input: { codeEnd: string | null; subs: { plan: string; status: string; paid_until: string | null; cancel_at: string | null }[]; school: { name: string } | null },
  nowMs: number,
): {
  active: boolean;
  plan: "free" | "teacher" | "school";
  source: string;
  until: string | null;
  renews: boolean;
  trial: boolean;
  limits: { classes: number | null; perSchool: boolean; pupilsPerClass: number; liveGames: boolean; history: boolean; schoolResults: boolean; analysis: boolean; homework: boolean; schoolCode: boolean };
  endedAt: string | null;
  school: { name: string } | null;
  ums: null;
};
export function normaliseRedeemCode(raw: unknown): string | null;
export function addMonths(fromIso: string, months: number): string;
export function normaliseSchoolCode(raw: unknown): string | null;
export function hashPassword(p: string): Promise<string>;
export function checkPassword(p: string, stored: string): Promise<boolean>;
