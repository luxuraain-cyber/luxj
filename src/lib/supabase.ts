import {createClient, type SupabaseClient} from '@supabase/supabase-js';

export const SUPABASE_PROJECT_REF = 'exfclupjmrabqygkbllw';
export const SUPER_ADMIN_EMAIL = 'luxuraain@gmail.com';

export type DatabaseRole =
  | 'customer'
  | 'reseller'
  | 'supplier'
  | 'admin'
  | 'fulfilment_staff';

export type AccountTrack = 'reseller' | 'supplier';

export type ApprovalState = 'none' | 'pending' | 'approved' | 'paused' | 'rejected';

export interface UserProfileRecord {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface PublicRuntimeConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

declare global {
  interface Window {
    __LUXURAA_PUBLIC_CONFIG__?: PublicRuntimeConfig;
  }
}

function readInitialSupabaseConfig(): {url: string; anonKey: string} {
  const runtimeCfg =
    typeof window !== 'undefined' ? window.__LUXURAA_PUBLIC_CONFIG__ : undefined;
  const url = (import.meta.env.VITE_SUPABASE_URL ?? runtimeCfg?.supabaseUrl ?? '').trim();
  const anonKey = (
    import.meta.env.VITE_SUPABASE_ANON_KEY ??
    runtimeCfg?.supabaseAnonKey ??
    ''
  ).trim();
  return {url, anonKey};
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildSupabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'luxuraa_supabase_auth',
    },
  });
}

const initialConfig = readInitialSupabaseConfig();

export let isSupabaseConfigured = Boolean(
  initialConfig.url && initialConfig.anonKey && isValidHttpUrl(initialConfig.url)
);

export let supabase: SupabaseClient | null = isSupabaseConfigured
  ? buildSupabaseClient(initialConfig.url, initialConfig.anonKey)
  : null;

export function configureRuntimeSupabase(
  rawUrl?: string | null,
  rawAnonKey?: string | null
): SupabaseClient | null {
  if (supabase) {
    return supabase;
  }
  const url = (rawUrl ?? '').trim();
  const anonKey = (rawAnonKey ?? '').trim();
  if (!url || !anonKey || !isValidHttpUrl(url)) {
    return null;
  }
  supabase = buildSupabaseClient(url, anonKey);
  isSupabaseConfigured = true;
  return supabase;
}

