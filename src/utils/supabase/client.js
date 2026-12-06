import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const supabaseUrl =
  (typeof import.meta !== 'undefined' && (import.meta.env?.NEXT_PUBLIC_SUPABASE_URL || import.meta.env?.VITE_SUPABASE_URL)) ||
  (typeof process !== 'undefined' && (process.env?.NEXT_PUBLIC_SUPABASE_URL || process.env?.VITE_SUPABASE_URL)) ||
  '';

const supabaseKey =
  (typeof import.meta !== 'undefined' && (import.meta.env?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY)) ||
  (typeof process !== 'undefined' && (process.env?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env?.VITE_SUPABASE_PUBLISHABLE_KEY || process.env?.VITE_SUPABASE_ANON_KEY)) ||
  '';

let cachedClient = null;

/**
 * Crée ou retourne le client Supabase unique pour le navigateur (Vite + React + PWA)
 * et pour Node.js (scripts de diagnostic).
 */
export function createClient() {
  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  if (cachedClient) {
    return cachedClient;
  }

  cachedClient = createSupabaseClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });

  return cachedClient;
}

export function getSupabaseConfig() {
  return {
    url: supabaseUrl,
    hasKey: Boolean(supabaseKey),
    isConfigured: Boolean(supabaseUrl && supabaseKey)
  };
}
