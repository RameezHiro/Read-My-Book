import { getUser, errJson, supabaseAdmin } from '@/lib/server/auth';
import { allowance } from '@/lib/server/metering';
import { stateFor, deleteState, unlocksFor, sanitizePrefs, loadPersistedState } from '@/lib/server/state';

export const runtime = 'nodejs';

// In-memory demo store when Supabase isn't configured (guest7 mode). With Supabase,
// profiles/preferences rows are read/written via the service client; RLS policies
// in supabase/schema.sql remain the enforcement layer for direct client access.
const memPrefs = new Map<string, any>();
const memActivity = new Map<string, any>();

export async function GET(req: Request) {
  try {
    const user = await getUser(req);
    const sb = supabaseAdmin();
    let prefs: any = memPrefs.get(user.id) || null;
    if (sb && !user.guest) {
      const [{ data: p }, { data: pr }] = await Promise.all([
        sb.from('profiles').select('*').eq('id', user.id).maybeSingle(),
        sb.from('preferences').select('*').eq('user_id', user.id).maybeSingle(),
      ]);
      prefs = { profile: p, preferences: pr };
    }
    await loadPersistedState(user.id); // B-02
    const s = stateFor(user.id);
    return Response.json({ user, preferences: prefs, allowance: allowance(user.id), unlocks: unlocksFor(s), state: s });
  } catch (e) { return errJson(e); }
}

export async function PATCH(req: Request) {
  try {
    const user = await getUser(req);
    const body = sanitizePrefs(await req.json().catch(() => ({})));
    const sb = supabaseAdmin();
    if (sb && !user.guest) {
      await sb.from('preferences').upsert({ user_id: user.id, ...body, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    } else {
      memPrefs.set(user.id, { ...(memPrefs.get(user.id) || {}), ...body });
    }
    void memActivity;
    return Response.json({ preferences: body });
  } catch (e) { return errJson(e); }
}

export async function DELETE(req: Request) {
  try {
    const user = await getUser(req);
    const sb = supabaseAdmin();
    if (sb && !user.guest) {
      // B-05 + SEC-001: remove every server row, then the auth user. Any failure
      // is reported as failure — never a false "deleted".
      let failed = false;
      for (const t of ['daily_activity', 'unlocks', 'recall_attempts', 'usage_ledger', 'preferences'] as const) {
        const { error } = await sb.from(t).delete().eq('user_id', user.id);
        if (error) failed = true;
      }
      const { error: profileError } = await sb.from('profiles').delete().eq('id', user.id);
      if (profileError) failed = true;
      const { error: authError } = await sb.auth.admin.deleteUser(user.id);
      if (authError) failed = true;
      if (failed) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Could not delete your account. Please try again.' }, { status: 500 });
    }
    deleteState(user.id); memPrefs.delete(user.id);
    return Response.json({ ok: true });
  } catch (e) { return errJson(e); }
}
