// Frontend (UI) language support.
//
// Structure (modular — adding a language = 3 small steps, no code changes elsewhere):
//   1. Copy `locales/en.json` to `locales/<code>.json` and translate its `strings`.
//   2. Import it below and add it to LOCALES + UI_LANG_ORDER.
//   3. Done — the header language menu picks it up automatically via UI_LANGS.
//
// Book text/TTS language is unaffected: sentences carry their own lang
// (en-IN/hi-IN detection); this only translates interface chrome.
import en from './locales/en.json';
import hi from './locales/hi.json';
import mr from './locales/mr.json';
import bn from './locales/bn.json';
import gu from './locales/gu.json';
import pa from './locales/pa.json';
import or from './locales/or.json';
import ml from './locales/ml.json';
import kn from './locales/kn.json';
import ta from './locales/ta.json';
import te from './locales/te.json';

export interface UiLocale {
  code: string;
  label: string;
  native: string;
  strings: Record<string, string>;
}

const LOCALES: UiLocale[] = [en, hi, mr, bn, gu, pa, or, ml, kn, ta, te] as unknown as UiLocale[];

export const UI_LANG_ORDER = ['en', 'hi', 'mr', 'bn', 'gu', 'pa', 'or', 'ml', 'kn', 'ta', 'te'] as const;
export type UiLang = (typeof UI_LANG_ORDER)[number];

export const UI_LANGS: { code: UiLang; label: string; native: string }[] = LOCALES.map(l => ({
  code: l.code as UiLang,
  label: l.label,
  native: l.native,
}));

export const isUiLang = (v: string): v is UiLang => (UI_LANG_ORDER as readonly string[]).includes(v);

const STRINGS: Record<string, Record<string, string>> = Object.fromEntries(LOCALES.map(l => [l.code, l.strings]));

/** Translate a UI key; falls back to English, then to the key itself. */
export function translate(lang: UiLang, key: string): string {
  return STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
}
