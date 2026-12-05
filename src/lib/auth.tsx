/**
 * Authentication Context & Utilities — Prompt 13.
 *
 * Provides React context for Supabase Auth state, login/logout flows,
 * and protected route handling.
 */

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase-client";

export interface User {
  id: string;
  email: string | null;
  workspaceId: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Supabase is optional: the app must still render when it is not configured.
    // Every access below can throw the configuration error, so the whole effect is
    // guarded and the provider degrades to "no signed-in user" instead of crashing.
    let subscription: { unsubscribe: () => void } | null = null;

    try {
      // Get initial session
      void supabase.auth
        .getSession()
        .then(({ data: { session } }) => {
          if (session?.user) {
            setUser({
              id: session.user.id,
              email: session.user.email ?? null,
              workspaceId: session.user.user_metadata["workspace_id"] ?? session.user.id,
            });
          }
          setLoading(false);
        })
        .catch((error) => {
          console.warn("Supabase session lookup failed; continuing without auth.", error);
          setLoading(false);
        });

      // Listen for auth changes
      const {
        data: { subscription: activeSubscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email ?? null,
            workspaceId: session.user.user_metadata["workspace_id"] ?? session.user.id,
          });
        } else {
          setUser(null);
        }
        setLoading(false);
      });
      subscription = activeSubscription;
    } catch (error) {
      console.warn("Supabase is not configured; continuing without auth.", error);
      setLoading(false);
    }

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signUp = async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({ email, password });
    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return { error };
  };

  const updatePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return { error };
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, signIn, signUp, signOut, resetPassword, updatePassword }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

/**
 * Hook for accessing the Authorization header for API calls.
 * Returns the Bearer token from the current Supabase session.
 */
export async function getAuthHeader(): Promise<string | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  return `Bearer ${session.access_token}`;
}

/**
 * Fetch wrapper that automatically includes the auth header.
 */
export async function authenticatedFetch(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const authHeader = await getAuthHeader();
  const headers = new Headers(options.headers);
  if (authHeader) {
    headers.set("Authorization", authHeader);
  }
  return fetch(url, { ...options, headers });
}
