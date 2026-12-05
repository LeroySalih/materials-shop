export const UMS_CLASS_SUBJECT: string;
export const UMS_APP: string;
export function parseLicensed(r: unknown): { schoolId: string; limit: number | null; chosen: boolean; classIds: Set<string> }[];
export function createUmsApi(
  h: { fetchImpl: typeof fetch; now: () => Date },
  cfg: { umsOrigin: string; appOrigin?: string; audience?: string; memoSeconds?: number },
): {
  myClasses(token: string): Promise<{ id: string; code: string | null; name: string; role: string; schoolId: string | null; schoolName: string | null; joinCode: string | null; licensed: boolean | null }[]>;
  entitlements(token: string): Promise<{ plan: unknown; features: Record<string, unknown> }>;
  forget(token: string): void;
  [k: string]: unknown;
};
