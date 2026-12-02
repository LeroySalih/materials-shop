import { useCallback, useEffect, useState } from "react";
import { DEFAULT_CONFIG, loadConfig, type AppConfig } from "../app/config";
import { captureStartupToken, flushQueue } from "../results/callback";
import { flushFlags } from "../results/flags";
import { CALLBACK_PATH, currentAccessToken, fetchUser, finishSignIn, signOut, startSignIn, type DinoUser } from "./dino";

export interface Auth {
  config: AppConfig;
  ready: boolean;
  user: DinoUser | null;
  /** The token the game was launched with, if any. */
  startupToken: string | null;
  error: string | null;
  signIn: () => void;
  /** True from pressing Sign in until the browser leaves for DINO (or it fails). */
  signingIn: boolean;
  signOut: () => void;
  /** The bearer token for the callback: the startup token, else a fresh DINO token, else null. */
  callbackToken: () => Promise<string | null>;
  /** A fresh DINO access token for the signed-in user, else null. */
  dinoToken: () => Promise<string | null>;
}

export function useAuth(): Auth {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<DinoUser | null>(null);
  const [startupToken] = useState<string | null>(() => captureStartupToken());
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    let live = true;
    let flagsOn = false;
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
      if (cfg.flags) void flushFlags();
      flagsOn = cfg.flags;
    })();
    const online = () => {
      void flushQueue();
      if (flagsOn) void flushFlags();
    };
    window.addEventListener("online", online);
    return () => {
      live = false;
      window.removeEventListener("online", online);
    };
  }, []);

  const signIn = useCallback(() => {
    if (!config.dinoOrigin) return;
    setError(null);
    setSigningIn(true);
    startSignIn(config.dinoOrigin, config.dinoClientId).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : "Sign-in couldn't start.");
      setSigningIn(false);
    });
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

  const dinoToken = useCallback(async () => {
    if (!config.dinoOrigin || !user) return null;
    return currentAccessToken(config.dinoOrigin, config.dinoClientId);
  }, [config, user]);

  return { config, ready, user, startupToken, error, signIn, signingIn, signOut: doSignOut, callbackToken, dinoToken };
}
