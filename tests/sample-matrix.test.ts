import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_TEXTS, SAMPLE_NARRATORS, LANG_ORDER } from '../lib/sample-texts';
import { UI_LANGS } from '../lib/i18n/index';
import { sampleBook } from '../lib/extract/extract';

const SCRIPT: Record<string, RegExp> = {
  'en-IN': /^[A-Za-z0-9\s.,—'":()\-]+$/,
  'hi-IN': /[\u0900-\u097F]/,
  'mr-IN': /[\u0900-\u097F]/,
  'bn-IN': /[\u0980-\u09FF]/,
  'gu-IN': /[\u0A80-\u0AFF]/,
  'pa-IN': /[\u0A01-\u0A7F]/,
  'od-IN': /[\u0B00-\u0B7F]/,
  'ml-IN': /[\u0D00-\u0D7F]/,
  'kn-IN': /[\u0C80-\u0CFF]/,
  'ta-IN': /[\u0B80-\u0BFF]/,
  'te-IN': /[\u0C00-\u0C7F]/,
};

describe('multilingual sample matrix (11 languages × female/male)', () => {
  it('covers exactly the 11 existing UI languages (Odia = od-IN)', () => {
    expect(LANG_ORDER).toHaveLength(11);
    expect(new Set(LANG_ORDER.map(l => (l === 'od-IN' ? 'or' : l.slice(0, 2)))).size).toBe(11);
  });
  for (const lang of LANG_ORDER) {
    it(`${lang}: 15 native-script sentences, title, narrators, audio files`, () => {
      const t = SAMPLE_TEXTS[lang];
      expect(t.title.length).toBeGreaterThan(1);
      expect(t.lines).toHaveLength(15);
      for (const line of t.lines) {
        expect(line.trim().length).toBeGreaterThan(20);
        expect(line).toMatch(SCRIPT[lang]);
      }
      // narrator registry: real Sarvam speaker ids, documented pair
      expect(SAMPLE_NARRATORS[lang].female.speaker).toBeTruthy();
      expect(SAMPLE_NARRATORS[lang].male.speaker).toBeTruthy();
      expect(SAMPLE_NARRATORS[lang].female.speaker).not.toBe(SAMPLE_NARRATORS[lang].male.speaker);
      if (lang === 'en-IN') {
        expect(SAMPLE_NARRATORS[lang].female.model).toBe('bulbul:v4-flash');
      } else {
        expect(SAMPLE_NARRATORS[lang]).toEqual({
          female: { speaker: 'ishita', model: 'bulbul:v3' },
          male: { speaker: 'shubh', model: 'bulbul:v3' },
        });
      }
      // sampleBook wiring
      const book = sampleBook(lang);
      expect(book.chapters[0].sentences).toHaveLength(15);
      expect(book.chapters[0].sentences[0].lang).toBe(lang);
      expect(book.title).toBe(t.title);
      // pre-generated audio for both narrators
      for (const g of ['female', 'male'] as const) {
        for (let i = 1; i <= 15; i++) {
          const f = path.join(process.cwd(), 'public/sample-audio', lang, g, `${String(i).padStart(2, '0')}.mp3`);
          expect(fs.existsSync(f), f).toBe(true);
          expect(fs.statSync(f).size).toBeGreaterThan(4000);
        }
      }
    });
  }
  it('UI languages still resolve to sample languages', () => {
    for (const l of UI_LANGS) expect(LANG_ORDER).toContain(l.code === 'or' ? 'od-IN' : `${l.code}-IN`);
  });
});
