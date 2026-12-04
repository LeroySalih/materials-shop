import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_CONFIG, loadConfig, type AppConfig } from "../app/config";
import { captureStartupToken, flushQueue } from "../results/callback";
import { flushFlags } from "../results/flags";
import { navigate, safeNext } from "../app/router";
import { CALLBACK_PATH, currentAccessToken, fetchUser, finishSignIn, signOut, startSignIn } from "./dino";
import { chooseGroup, createTokenKeeper, fetchSession, rolesOf, startUmsSignIn, umsPageUrl, takeSignInError, umsSignOut, type UmsCap, type UmsGroup, type UmsSession } from "./ums";

/** The signed-in person. Under UMS `roles` lists one entry per capacity (teacher, guardian …). */
export interface SignedInUser {
  sub: string;
  roles: string[];
  name: string | null;
  /** UMS only: the capacities, each checked on its own. */
  caps?: UmsCap[];
  /** UMS only: the group they are signed in to, its id and name. */
  groupId?: string;
  group?: string;
}

export interface Auth {
  config: AppConfig;
  ready: boolean;
  user: SignedInUser | null;
  /** Which sign-in this site uses, or null when there is none (guest play only). */
  provider: "dino" | "ums" | null;
  /** How to name the sign-in to people: "DINO" or "school account". */
  providerName: string;
  /** The token the game was launched with, if any. */
  startupToken: string | null;
  error: string | null;
  signIn: () => void;
  /** UMS only: UMS's "Create teacher account" page, then back to `next` (a page of this site). */
  signUpTeacher: (next: string) => void;
  /** UMS only: UMS's "Join your class" page for a pupil (with the teacher's code, if known), then back to `next`. */
  joinClassUms: (next: string, code?: string) => void;
  /** UMS only: sign in with the pupil card a teacher printed (school code, pupil ID, PIN). */
  signInWithCard: () => void;
  /** UMS only: a new context token now (after making a class, so it is in the token's capacities). */
  renewSession: () => Promise<void>;
  /** True from pressing Sign in until the browser leaves for the sign-in page (or it fails). */
  signingIn: boolean;
  signOut: () => void;
  /**
   * The bearer token for the results callback: the startup token, else (DINO only) a fresh DINO
   * token, else null. A UMS token is never sent to the callback URL (docs/UMS-LOGIN.md).
   */
  callbackToken: () => Promise<string | null>;
  /** A fresh token for this site's API for the signed-in user (DINO's, or the UMS context token), else null. */
  userToken: () => Promise<string | null>;
  /** UMS: where the sign-in stands. "pick_group" and "no_group" are signed in at Keycloak with no user yet. */
  session: "none" | "signed_in" | "pick_group" | "no_group";
  /** UMS: the groups to choose from right after sign-in, else null. */
  groupChoice: UmsGroup[] | null;
  /** UMS: the person's groups when they have several (to switch), else []. */
  groups: UmsGroup[];
  pickGroup: (groupId: string) => Promise<void>;
}

/** The page to come back to after DINO's sign-in page (UMS passes it through the server instead). */
const RETURN_KEY = "materials-shop:return";
function rememberReturn(): void {
  try {
    sessionStorage.setItem(RETURN_KEY, window.location.pathname + window.location.search);
  } catch {
    /* private mode: come back to the landing page */
  }
}
function takeReturn(): string {
  let back: string | null = null;
  try {
    back = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
  } catch {
    /* nothing kept */
  }
  return safeNext(back) ?? "/";
}

const umsUser = (s: UmsSession): SignedInUser | null =>
  s.state === "signed_in" ? { sub: s.user.sub, roles: rolesOf(s.user.caps), name: s.user.name || null, caps: s.user.caps, groupId: s.user.grp, group: s.user.group } : null;

export function useAuth(): Auth {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [startupToken] = useState<string | null>(() => captureStartupToken());
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [groupChoice, setGroupChoice] = useState<UmsGroup[] | null>(null);
  const [groups, setGroups] = useState<UmsGroup[]>([]);
  const [session, setSession] = useState<Auth["session"]>("none");

  const keeper = useMemo(
    () =>
      createTokenKeeper((s) => {
        setUser(umsUser(s));
        setGroupChoice(s.state === "pick_group" ? s.groups : null);
        setGroups(s.state === "signed_in" ? s.groups : []);
        setSession(s.state === "signed_out" ? "none" : s.state);
        if (s.state === "no_group") setError("Your account isn't in a school or group that uses Materials Shop yet. Ask your teacher.");
        if (s.state === "signed_out" && s.ended) setError("Your sign-in has ended. Sign in again.");
      }),
    [],
  );

  useEffect(() => {
    let live = true;
    let flagsOn = false;
    (async () => {
      const cfg = await loadConfig();
      if (!live) return;
      setConfig(cfg);
      if (cfg.authProvider === "ums") {
        const problem = takeSignInError();
        if (problem) setError(problem);
        await keeper.token(); // loads the session, if any
      } else if (cfg.dinoOrigin) {
        const url = new URL(window.location.href);
        try {
          await finishSignIn(cfg.dinoOrigin, cfg.dinoClientId, url);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Sign-in failed.");
        }
        const token = await currentAccessToken(cfg.dinoOrigin, cfg.dinoClientId);
        if (token && live) setUser(await fetchUser(cfg.dinoOrigin, token));
        if (url.pathname === CALLBACK_PATH) navigate(takeReturn(), { replace: true });
      } else if (window.location.pathname === CALLBACK_PATH) {
        navigate("/", { replace: true });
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
  }, [keeper]);

  const ums = config.authProvider === "ums";
  const signedInUms = ums && user !== null;

  // Keep a school-account sign-in alive while the page is open and in view: the token is renewed
  // (with Keycloak's refresh token) shortly before it ends, so Keycloak's idle limit doesn't end the
  // sign-in under someone who is still here. A tab left in the background still times out.
  useEffect(() => {
    if (!signedInUms) return;
    const tick = () => {
      if (document.visibilityState === "visible") void keeper.token();
    };
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [signedInUms, keeper]);

  const provider = ums ? "ums" : config.dinoOrigin ? "dino" : null;

  const signIn = useCallback(() => {
    setError(null);
    setSigningIn(true);
    if (ums) return startUmsSignIn();
    if (!config.dinoOrigin) return setSigningIn(false);
    rememberReturn();
    startSignIn(config.dinoOrigin, config.dinoClientId).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : "Sign-in couldn't start.");
      setSigningIn(false);
    });
  }, [config, ums]);

  const signUpTeacher = useCallback(
    (next: string) => {
      if (!ums) return;
      setError(null);
      setSigningIn(true);
      window.location.assign(umsPageUrl("signup", next));
    },
    [ums],
  );
  const joinClassUms = useCallback(
    (next: string, code?: string) => {
      if (!ums) return;
      setError(null);
      setSigningIn(true);
      window.location.assign(umsPageUrl("join", next, code));
    },
    [ums],
  );
  const signInWithCard = useCallback(() => {
    if (!ums) return;
    setError(null);
    setSigningIn(true);
    startUmsSignIn({ pin: true });
  }, [ums]);
  const renewSession = useCallback(async () => {
    if (!ums) return;
    try {
      keeper.take(await fetchSession(undefined, true));
    } catch {
      /* the next request renews it in the usual way */
    }
  }, [ums, keeper]);

  const doSignOut = useCallback(() => {
    setUser(null);
    setSession("none");
    if (ums) {
      keeper.clear();
      void umsSignOut();
    } else if (config.dinoOrigin) void signOut(config.dinoOrigin, config.dinoClientId);
  }, [config, ums, keeper]);

  const userToken = useCallback(async () => {
    if (!user) return null;
    if (ums) return keeper.token();
    if (!config.dinoOrigin) return null;
    return currentAccessToken(config.dinoOrigin, config.dinoClientId);
  }, [config, user, ums, keeper]);

  const callbackToken = useCallback(async () => {
    if (startupToken) return startupToken;
    if (ums) return null;
    return userToken();
  }, [startupToken, ums, userToken]);

  const pickGroup = useCallback(
    async (groupId: string) => {
      setError(null);
      try {
        keeper.take(await chooseGroup(groupId));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't switch group.");
        if ((e as { status?: number }).status === 401) keeper.take({ state: "signed_out", ended: true });
      }
    },
    [keeper],
  );

  return {
    config,
    ready,
    user,
    provider,
    providerName: ums ? "school account" : "DINO",
    startupToken,
    error,
    signIn,
    signUpTeacher,
    joinClassUms,
    signInWithCard,
    renewSession,
    signingIn,
    signOut: doSignOut,
    callbackToken,
    userToken,
    session,
    groupChoice,
    groups,
    pickGroup,
  };
}
