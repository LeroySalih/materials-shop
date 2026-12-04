export const UMS_APP: string;
export const PLAN_CODES: { teacher: string; school: string };
export function licenceFromUms(
  stored: { plan: { plan_code?: string; plan_name?: string; source?: string; is_trial?: boolean } | null; features: Record<string, unknown> } | null,
  schoolName?: string | null,
): {
  active: boolean;
  plan: "free" | "teacher" | "school";
  source: string;
  until: null;
  renews: boolean;
  trial: boolean;
  limits: { classes: number | null; perSchool: boolean; pupilsPerClass: number; liveGames: boolean; history: boolean; schoolResults: boolean; analysis: boolean; homework: boolean; schoolCode: boolean };
  endedAt: null;
  school: { name: string } | null;
  ums: { planCode: string | null; planName: string | null; source: string | null } | null;
};
