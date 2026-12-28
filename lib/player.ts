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
export interface SpeakHandle {
  stop: () => void;
  /** E-08: true pause (keeps position in the sentence). */
  pause: () => void;
  /** Resume a paused sentence. Returns false if the engine can't resume (caller restarts). */
  resume: () => boolean;
}

export interface TtsResult { blob: Blob | null; status: number; message?: string; }

/** Fetch (or reuse cached) Sarvam audio for one sentence. Replays are free (plan.md 10.1.6).
 *  Returns the HTTP status so the UI can explain caps/session expiry instead of failing silently. */
const inflightTts = new Map<string, Promise<TtsResult>>();

/** FUNC-006: concurrent requests for the same clip share one in-flight call. */
export function fetchTts(userId: string, text: string, voice: VoicePreset, lang: string, demo = false): Promise<TtsResult> {
  const key = `${voice.id}|${lang}|${text}`;
  const existing = inflightTts.get(key);
  if (existing) return existing;
  const p = fetchTtsInner(userId, text, voice, lang, demo).finally(() => { inflightTts.delete(key); });
  inflightTts.set(key, p);
  return p;
}

async function fetchTtsInner(userId: string, text: string, voice: VoicePreset, lang: string, demo = false): Promise<TtsResult> {
  const key = await cacheKey(text, voice.id, lang);
  const cached = await getAudio(key);
  if (cached) return { blob: cached, status: 200 };
  // Probe-once: if the server has no Sarvam key (503), don't re-POST (and spam
  // the console/network tab) for every sentence this session — Basic voice covers it.
  try { if (sessionStorage.getItem('readora-tts-unavailable') === '1') return { blob: null, status: 503 }; } catch {}
  try {
    const r = await api('/api/tts', { method: 'POST', headers: demo ? { 'x-demo-voices': '1' } : {}, body: JSON.stringify({ text, voicePreset: voice.id, lang }) });
    if (r.status === 503) { try { sessionStorage.setItem('readora-tts-unavailable', '1'); } catch {} }
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      return { blob: null, status: r.status, message: typeof d?.message === 'string' ? d.message : undefined };
    }
    const d = await r.json();
    const blob = b64ToBlob(d.audio);
    await putAudio(key, userId, blob).catch(() => {});
    return { blob, status: 200 };
  } catch { return { blob: null, status: 0 }; }
}
/** SRV-001: pre-generated Sarvam clips for the sample book (public/sample-audio).
 *  Guests hear a real character voice with no account and no per-play API cost. */
export async function fetchSampleAudio(lang: string, gender: 'female' | 'male', sentenceIndex: number): Promise<Blob | null> {
  const n = String(sentenceIndex + 1).padStart(2, '0');
  const r = await fetch(`/sample-audio/${lang}/${gender}/${n}.mp3`);
  if (!r.ok) return null;
  return r.blob();
}

export async function fetchTtsBlob(userId: string, text: string, voice: VoicePreset, lang: string, demo = false): Promise<Blob | null> {
  return (await fetchTts(userId, text, voice, lang, demo)).blob;
}

/** Player volume (0–1), applied live to Sarvam clips and Basic-voice utterances. */
let playerVolume = 1;
export function setPlayerVolume(v: number) {
  playerVolume = Math.min(1, Math.max(0, v));
  if (sharedAudio) sharedAudio.volume = playerVolume;
}

const sharedAudio = typeof window !== 'undefined' ? new Audio() : null;

/* Browser (Basic voice) selection: match the preset's gender by voice name,
   and map pitch strongly (female ≈1.3–1.45, male ≈0.6–0.8) so presets stay
   audibly distinct even on devices with only one built-in voice. */
const FEMALE_HINT = /female|zira|aria|jenny|samantha|heera|swara|priya|neerja|kajal|isha/i;
const MALE_HINT = /male|david|christopher|eric|james|daniel|alex|fred|hemant|rishi|madhur|ravi/i;
export function pickBrowserVoice(preset: VoicePreset, lang: string): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices();
  if (!vs.length) return null;
  const prefix = (lang || 'en').split('-')[0];
  const want = prefix === 'od' ? /^(or|od)[-_]/i : new RegExp(`^${prefix}[-_]`, 'i');
  const pool = vs.filter(x => want.test(x.lang));
  const candidates = pool.length ? pool : vs;
  const isFemale = (name: string) => FEMALE_HINT.test(name);
  const isMale = (name: string) => !isFemale(name) && MALE_HINT.test(name);
  const match = preset.gender === 'female' ? candidates.find(x => isFemale(x.name)) : candidates.find(x => isMale(x.name));
  return match || candidates[0] || null;
}
export function browserPitch(preset: VoicePreset): number {
  const base = preset.gender === 'female' ? 1.25 : 0.72;
  return Math.min(2, Math.max(0.3, base + preset.pitch));
}

/**
 * Speak one sentence. Prefetch of the *next* sentence is the caller's job
 * (prefetchOneAhead): exactly one unit ahead, never more.
 */
export function speakSentence(opts: {
  blob: Blob | null; text: string; voice: VoicePreset; speed: number; lang: string;
  onEnd: () => void;
  /** FUNC-016: engine failure must not count as heard — caller stops instead of advancing. */
  onError?: () => void;
}): SpeakHandle {
  const { blob, text, voice, speed, lang, onEnd, onError } = opts;
  let stopped = false;
  let mode: 'audio' | 'basic' = blob ? 'audio' : 'basic';
  const finish = () => { if (!stopped) { stopped = true; onEnd(); } };
  if (blob && sharedAudio) {
    const url = URL.createObjectURL(blob);
    sharedAudio.src = url; sharedAudio.playbackRate = speed; sharedAudio.volume = playerVolume;
    sharedAudio.onended = () => { URL.revokeObjectURL(url); finish(); };
    sharedAudio.onerror = () => { URL.revokeObjectURL(url); fallback(); };
    sharedAudio.play().catch(() => fallback());
  } else fallback();

  function fallback() {
    mode = 'basic';
    if (!('speechSynthesis' in window)) return finish();
    const speakNow = () => {
      if (stopped) return;
      const clean = text.replace(/[*_#`>]/g, '');
      const u = new SpeechSynthesisUtterance(clean);
      const v = pickBrowserVoice(voice, lang);
      if (v) u.voice = v;
      else if (lang === 'hi-IN') u.lang = lang; // no voice loaded: let the engine default instead of pinning a code it may not have
      u.pitch = browserPitch(voice);
      u.volume = playerVolume;
      u.rate = voice.rate * speed;
      u.onend = finish;
      u.onerror = () => { if (stopped) return; if (onError) { stopped = true; onError(); } else finish(); };
      speechSynthesis.speak(u);
    };
    // Chrome/Edge often report zero voices until voiceschanged fires; speaking
    // before that can silently stall. Wait briefly for the list, then speak anyway.
    if (speechSynthesis.getVoices().length) { speakNow(); return; }
    let done = false;
    const proceed = () => { if (done) return; done = true; speechSynthesis.removeEventListener('voiceschanged', proceed); speakNow(); };
    speechSynthesis.addEventListener('voiceschanged', proceed);
    setTimeout(proceed, 600);
  }
  return {
    stop() {
      stopped = true;
      if (sharedAudio) { sharedAudio.pause(); }
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    },
    pause() {
      if (mode === 'audio' && sharedAudio) sharedAudio.pause();
      else if ('speechSynthesis' in window) speechSynthesis.pause();
    },
    resume() {
      if (mode === 'audio' && sharedAudio) { void sharedAudio.play().catch(() => {}); return true; }
      if ('speechSynthesis' in window && speechSynthesis.paused) { speechSynthesis.resume(); return true; }
      return false; // engine can't resume mid-utterance → caller restarts the sentence
    },
  };
}

export function prefetchOneAhead(userId: string, text: string | undefined, voice: VoicePreset, lang: string, demo = false) {
  if (!text) return;
  void fetchTtsBlob(userId, text, voice, lang, demo).catch(() => {});
}

export async function storageBytes(userId: string) {
  const rows = await db.audioCache.where('userId').equals(userId).toArray();
  return rows.reduce((a, r) => a + r.bytes, 0);
}
