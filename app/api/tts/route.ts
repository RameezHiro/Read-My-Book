import { getUser, errJson, HttpError, sarvamConfigured } from '@/lib/server/auth';
import { reserveChars, releaseChars } from '@/lib/server/metering';
import { sarvamTts } from '@/lib/server/sarvam';
import { VOICES } from '@/lib/voices';

export const runtime = 'nodejs';

// POST /api/tts {text, voicePreset, lang} → {audio(base64 wav), remainingCharsToday}
// Checks: session → voice known → length ≤600 → meter reserve → Sarvam → commit/release (plan.md 10.3).
export async function POST(req: Request) {
  try {
    const user = await getUser(req);
    if (!sarvamConfigured()) return Response.json({ code: 'UPSTREAM_FAILED', message: 'Sarvam not configured — use Basic voice' }, { status: 503 });
    const { text, voicePreset, lang = 'en-IN' } = await req.json().catch(() => ({}));
    if (!text || typeof text !== 'string') throw new HttpError(400, 'TOO_LONG', 'No text.');
    if (text.length > 600) throw new HttpError(400, 'TOO_LONG', 'Sentence too long.');
    if (!VOICES.some(v => v.id === voicePreset)) throw new HttpError(403, 'VOICE_LOCKED', 'Voice not available.');
    const res = await reserveChars(user.id, text.length);
    if (!res.ok) return Response.json({ code: res.code, message: res.message }, { status: 429 });
    let billed = false;
    try {
      const audio = await sarvamTts(text, voicePreset, lang);
      billed = true;
      return Response.json({ audio, chars: text.length, remainingCharsToday: res.remainingChars });
    } catch {
      releaseChars(user.id, text.length, billed);
      return Response.json({ code: 'UPSTREAM_BUSY', message: 'Voice busy — retry.' }, { status: 502 });
    }
  } catch (e) { return errJson(e); }
}
export async function OPTIONS() { return new Response(null, { status: 200 }); }
