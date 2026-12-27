import { getUser, errJson, sarvamConfigured, supabaseAdmin } from '@/lib/server/auth';
import { sarvamRecall } from '@/lib/server/sarvam';

export const runtime = 'nodejs';

// SRV-010: recall generation is a paid model — cap per user per day.
const RECALL_GEN_DAILY_CAP = 30;
const recallGen = new Map<string, number>();

// POST /api/recall {sentences} → {questions[]}. Only heard text (client sends ≤ last 40).
// Client validates shape and falls back to local questions on any failure (plan.md 12).
export async function POST(req: Request) {
  try {
    const user = await getUser(req);
    const genKey = `${user.id}:${new Date().toISOString().slice(0, 10)}`;
    if ((recallGen.get(genKey) || 0) >= RECALL_GEN_DAILY_CAP) return Response.json({ code: 'DAILY_CAP', message: "Today's recall allowance is used up." }, { status: 429 });
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Sarvam not configured' }, { status: 503 });
    const body = await req.json().catch(() => ({}));
    const sentences = (Array.isArray(body.sentences) ? body.sentences : []).filter((s: any) => typeof s === 'string' && s.trim()).slice(-40);
    if (!sentences.length) return Response.json({ code: 'TOO_LONG', message: 'No heard sentences yet.' }, { status: 400 });
    const questions = await sarvamRecall(sentences);
    if (!questions.length) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Could not make questions — skipped quietly.' }, { status: 502 });
    recallGen.set(genKey, (recallGen.get(genKey) || 0) + 1);
    const sb = supabaseAdmin();
    if (sb && !user.guest) { try { await sb.from('usage_ledger').insert({ user_id: user.id, kind: 'recall', units: 1, cost_inr: 0.01, status: 'committed' }); } catch { /* best-effort */ } }
    return Response.json({ questions });
  } catch (e) { return errJson(e); }
}
