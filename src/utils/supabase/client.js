import { createBrowserClient } from '@supabase/ssr';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';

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
 * Crée ou retourne le client Supabase configuré pour le navigateur (Vite + React)
 * ou pour Node.js (scripts de diagnostic).
 */
export function createClient() {
  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  if (cachedClient) {
    return cachedClient;
  }

  if (typeof window !== 'undefined') {
    cachedClient = createBrowserClient(supabaseUrl, supabaseKey);
  } else {
    cachedClient = createSupabaseJsClient(supabaseUrl, supabaseKey);
  }

  return cachedClient;
}

export function getSupabaseConfig() {
  return {
    url: supabaseUrl,
    hasKey: Boolean(supabaseKey),
    isConfigured: Boolean(supabaseUrl && supabaseKey)
  };
}
