import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import { api, ApiError, configureApiAuth } from "../lib/api";
import type { SelfUser } from "../lib/contracts";
import { auth, googleProvider } from "../lib/firebase";

const SESSION_KEY = "nikahpath_session";
const APPEAL_KEY = "nikahpath_appeal";

/** A token that lets a suspended/banned member file an appeal (kept for this tab only). */
export function readAppealToken(): string | null {
  try {
    return sessionStorage.getItem(APPEAL_KEY);
  } catch {
    return null;
  }
}

function writeAppealToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(APPEAL_KEY, token);
    else sessionStorage.removeItem(APPEAL_KEY);
  } catch {
    // Storage unavailable; the member can sign in again to appeal.
  }
}

function isRestricted(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.code === "ACCOUNT_BANNED" || err.code === "ACCOUNT_SUSPENDED");
}

type AuthStatus = "loading" | "authenticated" | "anonymous";

export interface AuthContextValue {
  status: AuthStatus;
  user: SelfUser | null;
  /** Shown when the server reports the account as banned or suspended. */
  blockedMessage: string | null;
  loginWithPassword: (email: string, password: string) => Promise<SelfUser>;
  /** Only call once the member has ticked the terms & privacy notice; consent is recorded. */
  registerWithPassword: (email: string, password: string) => Promise<SelfUser>;
  /** Stores a session token re-issued by the server (e.g. after a password change). */
  replaceSessionToken: (token: string) => void;
  signInWithGoogle: () => Promise<SelfUser>;
  logout: () => Promise<void>;
  /** Re-validates the session with the server and returns the fresh user. */
  refresh: () => Promise<SelfUser | null>;
  setUser: (user: SelfUser) => void;
  dismissBlocked: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function writeSession(token: string | null): void {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage unavailable (private mode); the session lasts for this tab only.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUserState] = useState<SelfUser | null>(null);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);

  const clearSession = useCallback(async () => {
    writeSession(null);
    if (auth.currentUser) await signOut(auth).catch(() => undefined);
    setUserState(null);
    setStatus("anonymous");
  }, []);

  /** Keeps whatever token can still reach the appeal endpoint before the session is cleared. */
  const rememberRestriction = useCallback(async (err: ApiError, googleToken?: string | null) => {
    const token =
      err.details?.appealToken?.[0] ??
      googleToken ??
      (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : readSession());
    writeAppealToken(token);
    setBlockedMessage(err.message);
  }, []);

  const handleAuthError = useCallback(
    async (err: unknown) => {
      if (isRestricted(err)) await rememberRestriction(err);
      await clearSession();
    },
    [clearSession, rememberRestriction],
  );

  useEffect(() => {
    configureApiAuth(
      async () => (auth.currentUser ? auth.currentUser.getIdToken() : readSession()),
      (error) => void handleAuthError(error),
    );

    return onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        if (firebaseUser) {
          writeSession(null);
          const fresh = await api.firebaseSignIn(await firebaseUser.getIdToken());
          setUserState(fresh);
          setStatus("authenticated");
        } else if (readSession()) {
          setUserState(await api.me());
          setStatus("authenticated");
        } else {
          setUserState(null);
          setStatus("anonymous");
        }
      } catch (err) {
        if (err instanceof ApiError && err.status > 0 && err.status < 500) {
          await handleAuthError(err);
        } else {
          // Network/server outage: keep the stored session so a reload can recover.
          setUserState(null);
          setStatus("anonymous");
        }
      }
    });
  }, [handleAuthError]);

  const loginWithPassword = useCallback(async (identifier: string, password: string) => {
    let response: Awaited<ReturnType<typeof api.login>>;
    try {
      response = await api.login({ identifier, password });
    } catch (err) {
      if (isRestricted(err)) await rememberRestriction(err, null);
      throw err;
    }
    const { token, user: fresh } = response;
    if (auth.currentUser) await signOut(auth);
    writeSession(token);
    setBlockedMessage(null);
    writeAppealToken(null);
    setUserState(fresh);
    setStatus("authenticated");
    return fresh;
  }, [rememberRestriction]);

  const registerWithPassword = useCallback(async (email: string, password: string) => {
    const { token, user: fresh } = await api.register({ email, password, acceptTerms: true });
    if (auth.currentUser) await signOut(auth);
    writeSession(token);
    setUserState(fresh);
    setStatus("authenticated");
    return fresh;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const credential = await signInWithPopup(auth, googleProvider);
    writeSession(null);
    const idToken = await credential.user.getIdToken();
    try {
      const fresh = await api.firebaseSignIn(idToken);
      setBlockedMessage(null);
      writeAppealToken(null);
      setUserState(fresh);
      setStatus("authenticated");
      return fresh;
    } catch (err) {
      if (isRestricted(err)) await rememberRestriction(err, idToken);
      await signOut(auth).catch(() => undefined);
      throw err;
    }
  }, [rememberRestriction]);

  const replaceSessionToken = useCallback((token: string) => {
    if (readSession()) writeSession(token);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const fresh = await api.me();
      setUserState(fresh);
      setStatus("authenticated");
      return fresh;
    } catch (err) {
      if (err instanceof ApiError && err.status > 0 && err.status < 500) await handleAuthError(err);
      return null;
    }
  }, [handleAuthError]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      blockedMessage,
      loginWithPassword,
      registerWithPassword,
      replaceSessionToken,
      signInWithGoogle,
      logout: clearSession,
      refresh,
      setUser: setUserState,
      dismissBlocked: () => setBlockedMessage(null),
    }),
    [
      status,
      user,
      blockedMessage,
      loginWithPassword,
      registerWithPassword,
      replaceSessionToken,
      signInWithGoogle,
      clearSession,
      refresh,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** For components rendered only inside authenticated routes. */
export function useCurrentUser(): SelfUser {
  const { user } = useAuth();
  if (!user) throw new Error("useCurrentUser requires an authenticated route");
  return user;
}
