/**
 * Supabase Client — Prompt 13.
 *
 * Browser-safe Supabase client using the publishable/anon key.
 * Never use the service-role key in the browser.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env["VITE_SUPABASE_URL"];
const supabaseAnonKey = import.meta.env["VITE_SUPABASE_ANON_KEY"];

if (!supabaseUrl || !supabaseAnonKey) {
  // Don't throw at import time - allow the app to load and show a helpful error
  console.warn("Supabase credentials not configured. Authentication will not work.");
}

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (!supabaseInstance) {
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error(
        "Supabase credentials not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
      );
    }
    supabaseInstance = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return supabaseInstance;
}

/**
 * Lazy Supabase handle.
 *
 * Building the client eagerly (e.g. `export const supabase = getSupabaseClient()`)
 * throws at import time whenever the credentials are missing, which takes down the
 * whole SSR render of every route instead of only the auth flows. The client is
 * therefore created on first property access, so the app still boots and renders
 * without Supabase configured; only code that actually talks to Supabase sees the
 * configuration error.
 */
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, property) {
    const client = getSupabaseClient() as unknown as Record<string | symbol, unknown>;
    const value = client[property];
    return typeof value === "function" ? value.bind(client) : value;
  },
});
