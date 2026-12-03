export function parsePeopleCsv(text: string): { personId: string; email: string }[];
export interface MappingPlan {
  byId: { teacherId: string; personId: string }[];
  byEmail: { teacherId: string; email: string; personId: string; hadDinoSub: string | null }[];
  ambiguous: { teacherId: string; email: string; personIds: string[] }[];
  conflicts: { teacherId: string; email: string; personId: string; otherTeacherId: string }[];
  unmatched: { teacherId: string; email: string | null; dinoSub: string | null }[];
  pupils: { byId: number; unmatched: number };
}
export function planMapping(
  people: { personId: string; email: string }[],
  teachers: { id: string; email: string | null; dino_sub: string | null }[],
  pupilSubs?: string[],
): MappingPlan;
