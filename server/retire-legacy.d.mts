import type { DatabaseSync } from "node:sqlite";
export function survey(db: DatabaseSync): {
  teachersToDelete: { id: string; name: string; email: string | null; createdAt: string; lastSeenAt: string | null; classes: number }[];
  teachersWithoutSchool: number;
  emailsToClear: number;
  legacyClasses: number;
  legacyClassPupils: number;
  legacyClassGames: number;
  guestPupilsInUmsClasses: number;
  quickGames: number;
  flagComments: number;
};
export function retire(db: DatabaseSync, opts?: { clearFlagComments?: boolean }): Record<string, number>;
