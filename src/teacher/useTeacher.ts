import { useCallback, useEffect, useRef, useState } from "react";
import { isStaff } from "../auth/dino";
import type { Auth } from "../auth/useAuth";
import { getMe, loadTeacherToken, saveTeacherToken, signOutTeacher, type Me } from "./api";

export interface Teacher {
  /** The signed-in teacher, or null. Undefined while it is being looked up. */
  me: Me | null | undefined;
  /** A token for the teacher API: the email account's (legacy only), else the signed-in teacher's DINO or UMS token. */
  token: () => Promise<string>;
  /** After signing in with an email account. */
  signedIn: (token: string, me: Me) => void;
  setMe: (me: Me) => void;
  refresh: () => Promise<Me | null>;
  signOut: () => void;
  error: string | null;
  /** Under UMS: a new sign-in token now, so a class just made in UMS is in it. */
  renew: () => Promise<void>;
}

export function useTeacher(auth: Auth): Teacher {
  const [stored, setOwn] = useState<string | null>(loadTeacherToken);
  // Under UMS there are no email accounts: an email sign-in left on this device is ignored.
  const own = auth.config.authProvider === "ums" ? null : stored;
  // The current email sign-in, so a slow reply for an older one can't sign out a newer one.
  const current = useRef(own);
  current.current = own;
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const dinoStaff = Boolean(auth.user && isStaff(auth.user.roles));

  // auth is a new object on every render; its dinoToken only changes with the sign-in. Depending on
  // auth itself made token, refresh and the effect below change on every render, so the teacher's
  // account was fetched again and again and screens that load with the token kept reloading.
  const { userToken } = auth;
  const token = useCallback(async () => {
    if (own) return own;
    if (dinoStaff) {
      const t = await userToken();
      if (t) return t;
      throw new Error("Your sign-in has ended. Go back to the start and sign in again.");
    }
    throw new Error("Sign in as a teacher first.");
  }, [own, dinoStaff, userToken]);

  const refresh = useCallback(async () => {
    if (!own && !dinoStaff) {
      setMe(null);
      return null;
    }
    const used = own;
    try {
      const m = await getMe(await token());
      if (used !== current.current) return null;
      setMe(m);
      setError(null);
      return m;
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (used !== current.current) return null;
      if (status === 401 && own) {
        saveTeacherToken(null);
        setOwn(null);
      }
      setMe(null);
      setError(status === 401 ? null : e instanceof Error ? e.message : "Couldn't load your account.");
      return null;
    }
  }, [own, dinoStaff, token]);

  useEffect(() => {
    if (!auth.ready) return;
    void refresh();
  }, [auth.ready, refresh]);

  const signedIn = useCallback((t: string, m: Me) => {
    saveTeacherToken(t);
    setOwn(t);
    setMe(m);
  }, []);

  const { signOut: endSignIn } = auth;
  const ums = auth.config.authProvider === "ums";
  const signOut = useCallback(() => {
    if (ums) endSignIn(); // ends the Keycloak session too
    if (own) void signOutTeacher(own).catch(() => undefined);
    saveTeacherToken(null);
    setOwn(null);
    setMe(null);
  }, [own, ums, endSignIn]);

  const { renewSession } = auth;
  return { me, token, signedIn, setMe, refresh, signOut, error, renew: renewSession };
}
