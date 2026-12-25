import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;
export const supabaseConfigured = () => !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export function browserSupabase(): SupabaseClient | null {
  if (!supabaseConfigured()) return null;
  client ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  return client;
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
