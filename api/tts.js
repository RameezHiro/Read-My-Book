// Sarvam Bulbul TTS proxy — server-only key. Pay only for what is heard:
// the client calls this once per sentence, on play (never at upload).
// Set SARVAM_API_KEY in Vercel env. Without it, returns 503 and the client
// falls back to the free browser "Basic voice".
const VOICES = {
  hana: { speaker: 'sanchita_en_companion', pitch: 0.15, temperature: 0.8 },
  ren: { speaker: 'shubh_enhi_companion', pitch: -0.1, temperature: 0.75 },
  mio: { speaker: 'aparna_en_companion', pitch: 0.2, temperature: 0.85 },
  kaito: { speaker: 'varun_en_suspense', pitch: 0.05, temperature: 0.8 },
};
// In-memory daily cap (resets on cold start — replace with Supabase ledger in plan.md 10.3).
let usedToday = { day: '', chars: 0 };
const DAILY_CAP_CHARS = 8000; // per user/day in the plan; global guard here for the demo

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ code: 'UPSTREAM_FAILED', message: 'POST only' });
  if (!process.env.SARVAM_API_KEY || process.env.PAID_APIS_ENABLED === 'false')
    return res.status(503).json({ code: 'UPSTREAM_FAILED', message: 'Sarvam not configured' });

  const { text, voicePreset, lang = 'en-IN' } = req.body || {};
  const voice = VOICES[voicePreset];
  if (!text || !voice) return res.status(400).json({ code: 'VOICE_LOCKED', message: 'Unknown voice' });
  if (text.length > 600) return res.status(400).json({ code: 'TOO_LONG', message: 'Sentence too long' });

  const day = new Date().toISOString().slice(0, 10);
  if (usedToday.day !== day) usedToday = { day, chars: 0 };
  if (usedToday.chars + text.length > DAILY_CAP_CHARS)
    return res.status(429).json({ code: 'DAILY_CAP', message: "You've used today's listening time. Already-played parts still work." });
  usedToday.chars += text.length;

  try {
    const r = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inputs: [text], target_language_code: lang === 'hi-IN' ? 'hi-IN' : 'en-IN',
        speaker: voice.speaker, pitch: voice.pitch, temperature: voice.temperature,
        model: 'bulbul:v4-flash', enable_preprocessing: true,
      }),
    });
    if (!r.ok) return res.status(502).json({ code: 'UPSTREAM_FAILED', message: 'Upstream busy, retry' });
    const data = await r.json();
    const audio = data?.audios?.[0];
    if (!audio) return res.status(502).json({ code: 'UPSTREAM_FAILED', message: 'No audio returned' });
    return res.status(200).json({ audio, chars: text.length, remainingCharsToday: DAILY_CAP_CHARS - usedToday.chars });
  } catch (e) {
    return res.status(502).json({ code: 'UPSTREAM_FAILED', message: 'Upstream failed' });
  }
}
