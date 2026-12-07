export function parseAnswers(
  raw: unknown,
  progress: { money: number; served: number; full: number },
): { error: string; answers?: undefined } | { answers: { j: string; m: string; c: string; o: string }[] | null; error?: undefined };
