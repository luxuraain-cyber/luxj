import {createClient, type SupabaseClient} from '@supabase/supabase-js';

export const SUPABASE_PROJECT_REF = 'exfclupjmrabqygkbllw';

export type DatabaseRole =
  | 'customer'
  | 'reseller'
  | 'supplier'
  | 'admin'
  | 'fulfilment_staff';

export type AccountTrack = 'customer' | 'reseller' | 'supplier';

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

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'luxuraa_supabase_auth',
      },
    })
  : null;
