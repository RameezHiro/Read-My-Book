import { db, getAudio, putAudio } from './db';
import { cacheKey } from './extract/cleanup';
import { api } from './supabase-browser';
import type { VoicePreset } from './types';

const b64ToBlob = (b64: string) => {
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: 'audio/wav' });
};

export type SpeakResult = 'ended' | 'stopped' | 'error';
export interface SpeakHandle { stop: () => void; }

/** Fetch (or reuse cached) Sarvam audio for one sentence. Replays are free (plan.md 10.1.6). */
export async function fetchTtsBlob(userId: string, text: string, voice: VoicePreset, lang: string): Promise<Blob | null> {
  const key = cacheKey(text, voice.id, lang);
  const cached = await getAudio(key);
  if (cached) return cached;
  const r = await api('/api/tts', { method: 'POST', body: JSON.stringify({ text, voicePreset: voice.id, lang }) });
  if (!r.ok) return null; // 503 not configured / 429 cap → caller falls back to Basic voice
  const d = await r.json();
  const blob = b64ToBlob(d.audio);
  await putAudio(key, userId, blob).catch(() => {});
  return blob;
}

const sharedAudio = typeof window !== 'undefined' ? new Audio() : null;

/**
 * Speak one sentence. Prefetch of the *next* sentence is the caller's job
 * (prefetchOneAhead): exactly one unit ahead, never more.
 */
export function speakSentence(opts: {
  blob: Blob | null; text: string; voice: VoicePreset; speed: number; lang: string;
  onEnd: () => void;
}): SpeakHandle {
  const { blob, text, voice, speed, lang, onEnd } = opts;
  let stopped = false;
  const finish = () => { if (!stopped) { stopped = true; onEnd(); } };
  if (blob && sharedAudio) {
    const url = URL.createObjectURL(blob);
    sharedAudio.src = url; sharedAudio.playbackRate = speed;
    sharedAudio.onended = () => { URL.revokeObjectURL(url); finish(); };
    sharedAudio.onerror = () => { URL.revokeObjectURL(url); fallback(); };
    sharedAudio.play().catch(() => fallback());
  } else fallback();

  function fallback() {
    if (!('speechSynthesis' in window)) return finish();
    const clean = text.replace(/[*_#`>]/g, '');
    const u = new SpeechSynthesisUtterance(clean);
    const vs = speechSynthesis.getVoices();
    const want = lang === 'hi-IN' ? /hi[-_]/i : /^en/i;
    const v = vs.find(x => want.test(x.lang) && (/female|zira|aria|jenny|samantha|swara|madhur/i.test(x.name))) || vs.find(x => want.test(x.lang));
    if (v) u.voice = v;
    u.lang = v?.lang || lang;
    u.pitch = voice.pitch > 0 ? Math.min(2, 1 + voice.pitch) : Math.max(0, 1 + voice.pitch);
    u.rate = voice.rate * speed;
    u.onend = finish;
    u.onerror = () => finish();
    speechSynthesis.speak(u);
  }
  return {
    stop() {
      stopped = true;
      if (sharedAudio) { sharedAudio.pause(); }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    },
  };
}

export function prefetchOneAhead(userId: string, text: string | undefined, voice: VoicePreset, lang: string) {
  if (!text) return;
  void fetchTtsBlob(userId, text, voice, lang).catch(() => {});
}

export async function storageBytes(userId: string) {
  const rows = await db.audioCache.where('userId').equals(userId).toArray();
  return rows.reduce((a, r) => a + r.bytes, 0);
}
