// Who is signed in. Everyone signs in with their school account (UMS, docs/UMS-LOGIN.md); guests
// play without signing in, and nothing about them is kept (docs/DATA-RULES.md).
import { useCallback, useEffect, useMemo, useState } from "react";
import { CLOSED, DEFAULT_CONFIG, loadConfig, loadModes, type AppConfig, type Modes } from "../app/config";
import { flushFlags } from "../results/flags";
import { chooseGroup, createTokenKeeper, fetchSession, rolesOf, signInErrorMessage, startUmsSignIn, takeSignInError, umsSignOut, type UmsCap, type UmsGroup, type UmsSession } from "./ums";

/** The signed-in person. `roles` lists one entry per capacity (teacher, guardian …). */
export interface SignedInUser {
  sub: string;
  roles: string[];
  name: string | null;
  /** The capacities, each checked on its own. */
  caps?: UmsCap[];
  /** The group they are signed in to, its id and name. */
  groupId?: string;
  group?: string;
}

/** A teacher capacity (or the site's admin) opens the teacher area. */
export const isStaff = (roles: string[]) => roles.includes("teacher") || roles.includes("admin");

export interface Auth {
  config: AppConfig;
  /** Which ways in are open, as UMS has them. */
  modes: Modes;
  /** A pupil who has just signed in still has to see the notice. */
  notice: boolean;
  noticeSeen: () => void;
  ready: boolean;
  user: SignedInUser | null;
  error: string | null;
  signIn: () => void;
  /** Sign in with the pupil card a teacher printed (school code, pupil ID, PIN). */
  signInWithCard: () => void;
  /** A new context token now (after making a class, so it is in the token's capacities). */
  renewSession: () => Promise<void>;
  /** True from pressing Sign in until the browser leaves for the sign-in page (or it fails). */
  signingIn: boolean;
  signOut: () => void;
  /** A fresh UMS context token for this site's API for the signed-in user, else null. */
  userToken: () => Promise<string | null>;
  /** Where the sign-in stands. "pick_group" and "no_group" are signed in at Keycloak with no user yet. */
  session: "none" | "signed_in" | "pick_group" | "no_group";
  /** The groups to choose from right after sign-in, else null. */
  groupChoice: UmsGroup[] | null;
  /** The person's groups when they have several (to switch), else []. */
  groups: UmsGroup[];
  pickGroup: (groupId: string) => Promise<void>;
}

const umsUser = (s: UmsSession): SignedInUser | null =>
  s.state === "signed_in" ? { sub: s.user.sub, roles: rolesOf(s.user.caps), name: s.user.name || null, caps: s.user.caps, groupId: s.user.grp, group: s.user.group } : null;

export function useAuth(): Auth {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [modes, setModes] = useState<Modes>(CLOSED);
  const [notice, setNotice] = useState(false);
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [groupChoice, setGroupChoice] = useState<UmsGroup[] | null>(null);
  const [groups, setGroups] = useState<UmsGroup[]>([]);
  const [session, setSession] = useState<Auth["session"]>("none");

  const keeper = useMemo(
    () =>
      createTokenKeeper((s) => {
        setUser(umsUser(s));
        setNotice(s.state === "signed_in" && s.notice === true);
        setGroupChoice(s.state === "pick_group" ? s.groups : null);
        setGroups(s.state === "signed_in" ? s.groups : []);
        setSession(s.state === "signed_out" ? "none" : s.state);
        if (s.state === "no_group") setError("Your account isn't in a school or group that uses Materials Shop yet. Ask your teacher.");
        if (s.state === "signed_out" && s.ended) setError(s.why ? signInErrorMessage(s.why) : "Your sign-in has ended. Sign in again.");
      }),
    [],
  );

  useEffect(() => {
    let live = true;
    let flagsOn = false;
    (async () => {
      const [cfg, open] = await Promise.all([loadConfig(), loadModes()]);
      if (!live) return;
      setModes(open);
      setConfig(cfg);
      const problem = takeSignInError();
      if (problem) setError(problem);
      await keeper.token(); // loads the session, if any
      if (live) setReady(true);
      if (cfg.flags) void flushFlags();
      flagsOn = cfg.flags;
    })();
    const online = () => {
      if (flagsOn) void flushFlags();
    };
    window.addEventListener("online", online);
    return () => {
      live = false;
      window.removeEventListener("online", online);
    };
  }, [keeper]);

  // UMS can close a way in while the page is open, so an open page asks again now and then.
  useEffect(() => {
    if (!ready) return;
    let live = true;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      const open = await loadModes();
      if (live) setModes((was) => (JSON.stringify(was) === JSON.stringify(open) ? was : open));
    };
    const timer = window.setInterval(() => void ask(), 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [ready]);

  const signedInUms = user !== null;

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

  const signIn = useCallback(() => {
    setError(null);
    setSigningIn(true);
    startUmsSignIn();
  }, []);

  const signInWithCard = useCallback(() => {
    setError(null);
    setSigningIn(true);
    startUmsSignIn({ pin: true });
  }, []);
  const renewSession = useCallback(async () => {
    try {
      keeper.take(await fetchSession(undefined, true));
    } catch {
      /* the next request renews it in the usual way */
    }
  }, [keeper]);

  const noticeSeen = useCallback(() => {
    setNotice(false);
    // If this doesn't reach the server, the notice only shows again after a refresh.
    void fetch("/api/auth/notice", { method: "POST" }).catch(() => {});
  }, []);

  const doSignOut = useCallback(() => {
    setUser(null);
    setSession("none");
    keeper.clear();
    void umsSignOut();
  }, [keeper]);

  const userToken = useCallback(async () => {
    if (!user) return null;
    return keeper.token();
  }, [user, keeper]);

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
    modes,
    notice,
    noticeSeen,
    ready,
    user,
    error,
    signIn,
    signInWithCard,
    renewSession,
    signingIn,
    signOut: doSignOut,
    userToken,
    session,
    groupChoice,
    groups,
    pickGroup,
  };
}
