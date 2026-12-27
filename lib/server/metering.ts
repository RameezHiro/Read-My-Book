import { supabaseAdmin } from './auth';

// Pay-only-for-what-is-heard metering (plan.md 10.3–10.4).
// With Supabase service key: append-only usage_ledger rows. Without it: in-memory
// counters (per server instance) so the demo still enforces the same caps.
export const CHAR_RATE_INR = 2 / 1000;       // Bulbul: ₹2 / 1,000 chars
export const PER_USER_DAILY_CHARS = 8000;    // ~9 min/day
export const GLOBAL_DAILY_INR = 80;
const RATE_LIMIT_PER_MIN = 30;

interface Bucket { day: string; chars: number; minutes: number[]; }
const mem = new Map<string, Bucket>();
const globalMem = { day: '', inr: 0 };

function bucketFor(userId: string): Bucket {
  const day = new Date().toISOString().slice(0, 10);
  let b = mem.get(userId);
  if (!b || b.day !== day) { b = { day, chars: 0, minutes: [] }; mem.set(userId, b); }
  return b;
}

export type ReserveResult =
  | { ok: true; remainingChars: number; ledgerId?: number }
  | { ok: false; code: 'DAILY_CAP' | 'GLOBAL_CAP' | 'RATE_LIMIT' | 'TOO_LONG'; message: string };

export async function reserveChars(userId: string, chars: number): Promise<ReserveResult> {
  if (chars > 600) return { ok: false, code: 'TOO_LONG', message: 'Sentence too long.' };
  const b = bucketFor(userId);
  const nowMin = Math.floor(Date.now() / 60000);
  b.minutes = b.minutes.filter(m => nowMin - m < 1);
  if (b.minutes.length >= RATE_LIMIT_PER_MIN) return { ok: false, code: 'RATE_LIMIT', message: 'Too fast — give it a moment.' };
  const day = b.day;
  if (globalMem.day !== day) { globalMem.day = day; globalMem.inr = 0; }
  const cost = chars * CHAR_RATE_INR;

  // SRV-002: when Supabase is configured, today's usage_ledger rows are the
  // durable floor — caps survive cold starts instead of resetting per process.
  const sb = supabaseAdmin();
  let dbUserChars = 0;
  let dbGlobalInr = 0;
  if (sb) {
    try {
      const since = `${day}T00:00:00.000Z`;
      const [{ data: urows }, { data: grows }] = await Promise.all([
        sb.from('usage_ledger').select('units').eq('user_id', userId).eq('kind', 'tts').neq('status', 'released').gte('created_at', since),
        sb.from('usage_ledger').select('cost_inr').eq('kind', 'tts').neq('status', 'released').gte('created_at', since),
      ]);
      dbUserChars = (urows || []).reduce((a: number, r: any) => a + (r.units || 0), 0);
      dbGlobalInr = (grows || []).reduce((a: number, r: any) => a + Number(r.cost_inr || 0), 0);
      if (dbUserChars > b.chars) b.chars = dbUserChars;
      if (dbGlobalInr > globalMem.inr) globalMem.inr = dbGlobalInr;
    } catch { /* fall through to in-memory counters */ }
  }

  if (globalMem.inr + cost > GLOBAL_DAILY_INR) return { ok: false, code: 'GLOBAL_CAP', message: "Today's shared listening allowance is used up. Already-played parts still work." };
  if (b.chars + chars > PER_USER_DAILY_CHARS) return { ok: false, code: 'DAILY_CAP', message: "You've used today's listening time. Already-played parts still work." };
  b.chars += chars; b.minutes.push(nowMin); globalMem.inr += cost;

  let ledgerId: number | undefined;
  if (sb) {
    try {
      const { data } = await sb.from('usage_ledger').insert({ user_id: userId, kind: 'tts', units: chars, cost_inr: cost, status: 'reserved' }).select('id').single();
      ledgerId = data?.id;
    } catch { /* best-effort */ }
  }
  return { ok: true, remainingChars: PER_USER_DAILY_CHARS - b.chars, ledgerId };
}

/** SRV-012: flip the exact reserved ledger row (by id from reserve) to committed. */
export async function commitUsage(userId: string, ledgerId?: number) {
  const sb = supabaseAdmin();
  if (!sb || userId === 'guest') return;
  try {
    if (ledgerId != null) {
      await sb.from('usage_ledger').update({ status: 'committed' }).eq('id', ledgerId);
      return;
    }
    const { data } = await sb.from('usage_ledger').select('id').eq('user_id', userId).eq('kind', 'tts').eq('status', 'reserved').order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (data?.id) await sb.from('usage_ledger').update({ status: 'committed' }).eq('id', data.id);
  } catch { /* best-effort */ }
}

export async function releaseChars(userId: string, chars: number, billed: boolean, ledgerId?: number) {
  if (billed) return; // already received by Sarvam — counts as spent (plan.md 10.2)
  const b = bucketFor(userId); b.chars = Math.max(0, b.chars - chars);
  globalMem.inr = Math.max(0, globalMem.inr - chars * CHAR_RATE_INR);
  const sb = supabaseAdmin();
  if (sb && ledgerId != null) {
    try { await sb.from('usage_ledger').update({ status: 'released' }).eq('id', ledgerId); } catch { /* best-effort */ }
  }
}

export function allowance(userId: string) {
  const b = bucketFor(userId);
  const remaining = Math.max(0, PER_USER_DAILY_CHARS - b.chars);
  return { remainingChars: remaining, remainingMinutes: Math.floor(remaining / 900), usedChars: b.chars };
}
