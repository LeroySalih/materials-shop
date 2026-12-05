import { useCallback, useEffect, useRef, useState } from "react";
import { CONTENT } from "../content";
import { newGame, reduce, type Action, type GameState, type Settings } from "../engine/game";
import type { Misses } from "../engine";

const TICK_MS = 250;

/**
 * Holds one game and runs its clock. The clock only matters in timed mode; the reducer ignores it
 * otherwise. A live game (`startedAtMs`, when the host started it) runs on the shared clock: time
 * since the start, the same for every player and the host's board, and it keeps running between
 * customers and across a page refresh. `initial` resumes a game after a refresh.
 */
export function useGame(settings: Settings, misses: Misses, seed: number, opts: { startedAtMs?: number | null; initial?: GameState | null } = {}) {
  const [state, setState] = useState<GameState>(() => opts.initial ?? newGame(CONTENT, settings, misses, seed));
  const dispatch = useCallback((a: Action) => setState((s) => reduce(CONTENT, s, a)), []);
  const last = useRef<number | null>(null);
  const startedAtMs = opts.startedAtMs ?? null;

  const shared = startedAtMs !== null && state.settings.mode === "timed" && state.phase !== "end";
  useEffect(() => {
    if (!shared) return;
    const tick = () => dispatch({ type: "clock", elapsedMs: Math.max(0, Date.now() - startedAtMs) });
    tick();
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [shared, startedAtMs, dispatch]);

  const running = startedAtMs === null && state.settings.mode === "timed" && state.phase !== "result" && state.phase !== "end";
  useEffect(() => {
    if (!running) {
      last.current = null;
      return;
    }
    last.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const ms = now - (last.current ?? now);
      last.current = now;
      dispatch({ type: "tick", ms });
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [running, dispatch]);

  return [state, dispatch] as const;
}
