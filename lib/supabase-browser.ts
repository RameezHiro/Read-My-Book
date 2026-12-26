import { createClient, type SupabaseClient, type Session, type User } from '@supabase/supabase-js';

export interface AuthIdentity {
  id: string;
  email: string;
  name: string;
  avatarUrl: string;
}

let client: SupabaseClient | null = null;

export function normalizedSupabaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    url.pathname = url.pathname
      .replace(/\/rest\/v1\/?$/i, '')
      .replace(/\/auth\/v1\/?$/i, '')
      .replace(/\/storage\/v1\/?$/i, '');
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

export const supabaseConfigured = () => !!normalizedSupabaseUrl() && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export function browserSupabase(): SupabaseClient | null {
  if (!supabaseConfigured()) return null;
  client ??= createClient(normalizedSupabaseUrl(), process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  });
  return client;
}

export function authIdentity(user: User | null | undefined): AuthIdentity | null {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  const name = String(metadata.full_name || metadata.name || user.email?.split('@')[0] || 'Google account').trim();
  const avatarUrl = String(metadata.avatar_url || metadata.picture || '').trim();
  return { id: user.id, email: user.email || '', name, avatarUrl };
}

export function sessionIdentity(session: Session | null | undefined): AuthIdentity | null {
  return authIdentity(session?.user);
}

export async function restoreBrowserSession(): Promise<AuthIdentity | null> {
  const sb = browserSupabase();
  if (!sb) return null;
  const { data, error } = await sb.auth.getSession();
  if (error) return null;
  return sessionIdentity(data.session);
}
export async function accessToken(): Promise<string | null> {
  const sb = browserSupabase(); if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token || null;
}
export async function api(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  return fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) } });
}
