import { getUser, errJson, supabaseAdmin } from '@/lib/server/auth';
import { allowance } from '@/lib/server/metering';
import { stateFor, deleteState, unlocksFor, sanitizePrefs } from '@/lib/server/state';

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
      await sb.from('profiles').delete().eq('id', user.id);
      await sb.from('preferences').delete().eq('user_id', user.id);
      await sb.from('usage_ledger').delete().eq('user_id', user.id);
    }
    deleteState(user.id); memPrefs.delete(user.id);
    return Response.json({ ok: true });
  } catch (e) { return errJson(e); }
}
