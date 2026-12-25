import { getUser, errJson, sarvamConfigured } from '@/lib/server/auth';
import { sarvamRecall } from '@/lib/server/sarvam';

export const runtime = 'nodejs';

// POST /api/recall {sentences} → {questions[]}. Only heard text (client sends ≤ last 40).
// Client validates shape and falls back to local questions on any failure (plan.md 12).
export async function POST(req: Request) {
  try {
    await getUser(req);
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Sarvam not configured' }, { status: 503 });
    const body = await req.json().catch(() => ({}));
    const sentences = (Array.isArray(body.sentences) ? body.sentences : []).filter((s: any) => typeof s === 'string' && s.trim()).slice(-40);
    if (!sentences.length) return Response.json({ code: 'TOO_LONG', message: 'No heard sentences yet.' }, { status: 400 });
    const questions = await sarvamRecall(sentences);
    if (!questions.length) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Could not make questions — skipped quietly.' }, { status: 502 });
    return Response.json({ questions });
  } catch (e) { return errJson(e); }
}
