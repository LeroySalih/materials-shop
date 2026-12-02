import { useCallback, useEffect, useState } from "react";
import { DEFAULT_CONFIG, loadConfig, type AppConfig } from "../app/config";
import { captureStartupToken, flushQueue } from "../results/callback";
import { CALLBACK_PATH, currentAccessToken, fetchUser, finishSignIn, signOut, startSignIn, type DinoUser } from "./dino";

export interface Auth {
  config: AppConfig;
  ready: boolean;
  user: DinoUser | null;
  /** The token the game was launched with, if any. */
  startupToken: string | null;
  error: string | null;
  signIn: () => void;
  signOut: () => void;
  /** The bearer token for the callback: the startup token, else a fresh DINO token, else null. */
  callbackToken: () => Promise<string | null>;
}

export function useAuth(): Auth {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<DinoUser | null>(null);
  const [startupToken] = useState<string | null>(() => captureStartupToken());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const cfg = await loadConfig();
      if (!live) return;
      setConfig(cfg);
      if (cfg.dinoOrigin) {
        const url = new URL(window.location.href);
        try {
          await finishSignIn(cfg.dinoOrigin, cfg.dinoClientId, url);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Sign-in failed.");
        }
        if (url.pathname === CALLBACK_PATH) window.history.replaceState(null, "", "/");
        const token = await currentAccessToken(cfg.dinoOrigin, cfg.dinoClientId);
        if (token && live) setUser(await fetchUser(cfg.dinoOrigin, token));
      } else if (window.location.pathname === CALLBACK_PATH) {
        window.history.replaceState(null, "", "/");
      }
      if (live) setReady(true);
      void flushQueue();
    })();
    const online = () => void flushQueue();
    window.addEventListener("online", online);
    return () => {
      live = false;
      window.removeEventListener("online", online);
    };
  }, []);

  const signIn = useCallback(() => {
    if (config.dinoOrigin) void startSignIn(config.dinoOrigin, config.dinoClientId);
  }, [config]);

  const doSignOut = useCallback(() => {
    setUser(null);
    if (config.dinoOrigin) void signOut(config.dinoOrigin, config.dinoClientId);
  }, [config]);

  const callbackToken = useCallback(async () => {
    if (startupToken) return startupToken;
    if (!config.dinoOrigin || !user) return null;
    return currentAccessToken(config.dinoOrigin, config.dinoClientId);
  }, [config, user, startupToken]);

  return { config, ready, user, startupToken, error, signIn, signOut: doSignOut, callbackToken };
}
