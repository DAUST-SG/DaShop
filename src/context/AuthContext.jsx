/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";

const SESSION_KEY = "daust_user_session";

export const AuthContext = createContext(null);

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    // Logins saved before session tokens existed only held a user id: sign those out.
    if (parsed && !parsed.sessionToken) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(loadSession);
  const logoutUser = useMutation(api.users.logoutUser);

  const clearSession = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  }, []);

  // Check the stored token with the server; sign out if it expired or was revoked
  // (e.g. after a password reset).
  const me = useQuery(api.users.me, session?.sessionToken ? { sessionToken: session.sessionToken } : "skip");
  useEffect(() => {
    if (session?.sessionToken && me === null) clearSession();
  }, [session?.sessionToken, me, clearSession]);

  const login = useCallback((userData) => {
    const s = {
      sessionToken: userData.sessionToken,
      name: userData.name,
      email: userData.email,
      referral_code: userData.referral_code,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    setSession(s);
  }, []);

  const logout = useCallback(() => {
    const token = session?.sessionToken;
    clearSession();
    if (token) logoutUser({ sessionToken: token })?.catch?.(() => {});
  }, [session?.sessionToken, clearSession, logoutUser]);

  return (
    <AuthContext.Provider
      value={{ session, sessionToken: session?.sessionToken ?? null, login, logout, isLoggedIn: !!session?.sessionToken }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
