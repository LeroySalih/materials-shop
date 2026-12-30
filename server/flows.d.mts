export interface Flows {
  guest(): boolean;
  school(): boolean;
  answering(): boolean;
  notice(): boolean;
}
export function fixedFlows(over?: { guest?: boolean; school?: boolean; answering?: boolean; notice?: boolean }): Flows;
export function createFlows(o: { umsOrigin: string; audience: string; fetchImpl?: typeof fetch; log?: (m: string) => void; retryMs?: number[] }): Flows & {
  check(): Promise<void>;
  start(): () => void;
};
