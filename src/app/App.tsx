import { useEffect, useRef, useState } from "react";
import { CONTENT } from "../content";
import { summarise, type Settings } from "../engine/game";
import { useAuth, type Auth } from "../auth/useAuth";
import { buildPayload, sendResult, type SendOutcome } from "../results/callback";
import { isAllowedCallbackUrl } from "./config";
import { Flags } from "./Flags";
import { Home } from "./Home";
import { Play } from "./Play";
import { Study } from "./Study";
import { Summary } from "./Summary";
import { bestKey, clearProgress, load, save, type Saved } from "./storage";
import { useGame } from "./useGame";

type Screen = { name: "home" } | { name: "study" } | { name: "flags" } | { name: "game"; key: number; seed: number };

/** `?seed=123` makes games repeatable (for tests); otherwise each game is random. */
function seedFor(gameNo: number): number {
  const fixed = Number(new URLSearchParams(window.location.search).get("seed"));
  return Number.isFinite(fixed) && fixed > 0 ? fixed + gameNo : Math.floor(Math.random() * 2 ** 31);
}

/** The callback URL in use: the teacher's override on this device, else config.json. */
export function effectiveCallbackUrl(saved: Saved, auth: Auth): string {
  const url = saved.callbackUrl || auth.config.callbackUrl;
  return url && isAllowedCallbackUrl(url) ? url : "";
}

export function App() {
  const auth = useAuth();
  const [saved, setSaved] = useState<Saved>(load);
  const [screen, setScreen] = useState<Screen>({ name: "home" });
  const games = useRef(0);

  const update = (next: Saved) => {
    setSaved(next);
    save(next);
  };
  const start = () => {
    games.current += 1;
    setScreen({ name: "game", key: games.current, seed: seedFor(games.current) });
  };

  if (screen.name === "study") return <Study onBack={() => setScreen({ name: "home" })} misses={saved.misses} />;
  if (screen.name === "flags") return <Flags auth={auth} onBack={() => setScreen({ name: "home" })} />;
  if (screen.name === "game") {
    return (
      <Game
        key={screen.key}
        seed={screen.seed}
        saved={saved}
        auth={auth}
        onSave={update}
        onAgain={start}
        onHome={() => setScreen({ name: "home" })}
      />
    );
  }
  return (
    <Home
      settings={saved.settings}
      onChange={(settings: Settings) => update({ ...saved, settings })}
      onStart={start}
      onStudy={() => setScreen({ name: "study" })}
      onFlags={() => setScreen({ name: "flags" })}
      best={saved.best}
      onClear={() => {
        if (window.confirm("Reset your best scores and the materials you've missed on this device?")) setSaved(clearProgress(saved));
      }}
      auth={auth}
      callbackUrl={saved.callbackUrl}
      defaultCallbackUrl={auth.config.callbackUrl}
      onCallbackUrl={(callbackUrl) => update({ ...saved, callbackUrl })}
      sendsResults={Boolean(effectiveCallbackUrl(saved, auth) && (auth.startupToken || auth.user))}
    />
  );
}

function Game({
  seed,
  saved,
  auth,
  onSave,
  onAgain,
  onHome,
}: {
  seed: number;
  saved: Saved;
  auth: Auth;
  onSave: (s: Saved) => void;
  onAgain: () => void;
  onHome: () => void;
}) {
  const [state, dispatch] = useGame(saved.settings, saved.misses, seed);
  const [result, setResult] = useState<{ newBest: boolean } | null>(null);
  const [sent, setSent] = useState<SendOutcome | "sending" | null>(null);
  const startedAt = useRef(new Date());
  const key = bestKey(state.settings);

  // Save misses as the pupil goes, so leaving mid-game still helps the next one.
  useEffect(() => {
    if (state.misses !== saved.misses && state.phase !== "end") onSave({ ...saved, misses: state.misses });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.misses]);

  // Record the finished game once, and send it to the callback URL when there is one.
  useEffect(() => {
    if (state.phase !== "end" || result) return;
    const sum = summarise(state);
    const prev = saved.best[key] ?? 0;
    const newBest = sum.served > 0 && sum.money > prev;
    const { revise: _revise, ...rest } = sum;
    onSave({
      ...saved,
      misses: state.misses,
      best: newBest ? { ...saved.best, [key]: sum.money } : saved.best,
      history: [
        {
          ...rest,
          at: new Date().toISOString(),
          minutes: state.settings.mode === "timed" ? state.settings.minutes : null,
          contentVersion: CONTENT.meta.contentVersion,
        },
        ...saved.history,
      ],
    });
    setResult({ newBest });

    const url = effectiveCallbackUrl(saved, auth);
    if (!url || sum.served === 0) return;
    setSent("sending");
    void (async () => {
      const token = await auth.callbackToken();
      if (!token) return setSent(null);
      const payload = buildPayload(state, CONTENT.meta.contentVersion, startedAt.current, new Date(), crypto.randomUUID());
      setSent(await sendResult(url, token, payload));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase]);

  if (state.phase === "end") {
    return <Summary summary={summarise(state)} newBest={result?.newBest ?? false} sent={sent} onAgain={onAgain} onHome={onHome} />;
  }
  return <Play state={state} dispatch={dispatch} best={saved.best[key] ?? 0} canFlag={auth.config.flags} />;
}
