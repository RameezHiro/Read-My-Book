import { createClient } from '@supabase/supabase-js';

export interface AuthedUser { id: string; email?: string; guest: boolean; }

/**
 * Auth (plan.md 4): Supabase Google OAuth when env is configured — paid routes
 * then require a valid Bearer access token (verified server-side). Without
 * Supabase env this is a single local "guest" demo user; never claim otherwise.
 */
export async function getUser(req: Request): Promise<AuthedUser> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && key) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    const sb = createClient(url, key);
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Session expired. Sign in again.');
    return { id: data.user.id, email: data.user.email, guest: false };
  }
  return { id: 'guest', guest: true };
}
export class HttpError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
export const errJson = (e: unknown) =>
  e instanceof HttpError
    ? Response.json({ code: e.code, message: e.message }, { status: e.status })
    : Response.json({ code: 'UPSTREAM_FAILED', message: 'Something went wrong. Retry.' }, { status: 500 });

export function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}
export const sarvamConfigured = () => !!process.env.SARVAM_API_KEY && process.env.PAID_APIS_ENABLED !== 'false';
