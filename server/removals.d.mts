import type { DatabaseSync } from "node:sqlite";
export function createRemovals(o: {
  db: DatabaseSync;
  appCall: (path: string) => Promise<unknown>;
  now?: () => Date;
  log?: (m: string) => void;
  onPerson?: (id: string) => void;
}): { check(): Promise<void>; holding(): boolean; start(): () => void };
