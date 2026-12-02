import { useCallback, useEffect, useRef, useState } from "react";
import { CONTENT } from "../content";
import { newGame, reduce, type Action, type GameState, type Settings } from "../engine/game";
import type { Misses } from "../engine";

const TICK_MS = 250;

/** Holds one game and runs its clock. The clock only matters in timed mode; the reducer ignores it otherwise. */
export function useGame(settings: Settings, misses: Misses, seed: number) {
  const [state, setState] = useState<GameState>(() => newGame(CONTENT, settings, misses, seed));
  const dispatch = useCallback((a: Action) => setState((s) => reduce(CONTENT, s, a)), []);
  const last = useRef<number | null>(null);

  const running = state.settings.mode === "timed" && state.phase !== "result" && state.phase !== "end";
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
