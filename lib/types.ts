import type { UiLang } from './i18n';

export type BookFormat = 'pdf' | 'epub' | 'docx' | 'txt' | 'image';
/** Sarvam BCP-47 language codes (Odia is od-IN). Mirrored in lib/sample-texts.ts LANG_ORDER. */
export type LangCode = 'en-IN' | 'hi-IN' | 'mr-IN' | 'bn-IN' | 'gu-IN' | 'pa-IN' | 'od-IN' | 'ml-IN' | 'kn-IN' | 'ta-IN' | 'te-IN';
export interface Sentence { id: string; text: string; lang: LangCode; chars: number; /** UI-001: first sentence of a paragraph (older saved books omit it). */ para?: boolean; }
export interface Chapter { id: string; title: string; order: number; sentences: Sentence[]; }
export interface Book {
  id: string; userId: string; title: string; format: BookFormat | 'sample';
  fileHash: string; createdAt: number; lastOpened: number;
  /** Original file, kept on-device so scanned pages can be rendered lazily for OCR. */
  file?: Blob;
  chapters: Chapter[];
  /** PDF/image page numbers with no text layer (OCR'd one page at a time, on reach). */
  pendingPages?: number[];
  pos?: { chapter: number; sentence: number };
  ocrText?: Record<number, string>;
}
export interface VoicePreset {
  id: string; short: string; name: string; desc: string; face: string; cls: string;
  speaker: string; pitch: number; rate: number; temperature: number;
  /** Used to pick a matching browser voice in Basic-voice fallback mode. */
  gender: 'female' | 'male';
  unlockMin?: number; unlockDays?: number; minRecall?: number;
}
export interface Prefs {
  name: string; readKind: string; language: LangCode; voice: string; sampleNarrator: 'female' | 'male';
  speed: number; dailyGoalMin: number; recallOn: boolean; textScale: number; demo: boolean; onboardingDone: boolean;
  theme: 'system' | 'light' | 'dark'; volume: number; reduceMotion: boolean;
  readingFont: 'serif' | 'sans'; highlight: 'blush' | 'underline' | 'both';
  /** FUNC-010: keep playing into the next chapter instead of stopping for recall. */
  continuous: boolean;
  /** Interface (frontend) language — see lib/i18n/locales/*.json. Default en. */
  uiLanguage: UiLang;
  /** One-time migration marker: Small text became the default (see loadUserLocal). */
  smallDefaultMigrated?: boolean;
}
export const DEFAULT_PREFS: Prefs = {
  name: 'Reader', readKind: 'fiction', language: 'en-IN', voice: 'sakura', sampleNarrator: 'female',
  speed: 1, dailyGoalMin: 5, recallOn: true, textScale: 0.85, demo: false, onboardingDone: false,
  theme: 'light', volume: 1, reduceMotion: false, readingFont: 'serif', highlight: 'both', continuous: false, uiLanguage: 'en',
};
