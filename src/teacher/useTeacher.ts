import { useCallback, useEffect, useState } from "react";
import { isStaff, type Auth } from "../auth/useAuth";
import { getMe, type Me } from "./api";

export interface Teacher {
  /** The signed-in teacher, or null. Undefined while it is being looked up. */
  me: Me | null | undefined;
  /** The signed-in teacher's UMS context token, for the teacher API. */
  token: () => Promise<string>;
  setMe: (me: Me) => void;
  refresh: () => Promise<Me | null>;
  signOut: () => void;
  error: string | null;
  /** A new sign-in token now, so a class just made in UMS is in it. */
  renew: () => Promise<void>;
}

export function useTeacher(auth: Auth): Teacher {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const staff = Boolean(auth.user && isStaff(auth.user.roles));

  // auth is a new object on every render; userToken only changes with the sign-in. Depending on
  // auth itself made token, refresh and the effect below change on every render, so the teacher's
  // account was fetched again and again and screens that load with the token kept reloading.
  const { userToken } = auth;
  const token = useCallback(async () => {
    if (staff) {
      const t = await userToken();
      if (t) return t;
      throw new Error("Your sign-in has ended. Go back to the start and sign in again.");
    }
    throw new Error("Sign in as a teacher first.");
  }, [staff, userToken]);

  const refresh = useCallback(async () => {
    if (!staff) {
      setMe(null);
      return null;
    }
    try {
      const m = await getMe(await token());
      setMe(m);
      setError(null);
      return m;
    } catch (e) {
      const status = (e as { status?: number }).status;
      setMe(null);
      setError(status === 401 ? null : e instanceof Error ? e.message : "Couldn't load your account.");
      return null;
    }
  }, [staff, token]);

  useEffect(() => {
    if (!auth.ready) return;
    void refresh();
  }, [auth.ready, refresh]);

  const { signOut: endSignIn } = auth;
  const signOut = useCallback(() => {
    endSignIn(); // ends the Keycloak session too
    setMe(null);
  }, [endSignIn]);

  const { renewSession } = auth;
  return { me, token, setMe, refresh, signOut, error, renew: renewSession };
}
