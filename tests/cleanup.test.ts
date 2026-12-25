import { describe, it, expect } from 'vitest';
import { cleanText, splitSentences, toChapters, cacheKey, detectLang } from '../lib/extract/cleanup';

describe('cleanText', () => {
  it('fixes ligatures and hyphenation', () => {
    expect(cleanText('ﬁnd exam-\nple')).toContain('find example');
  });
  it('strips lone page numbers', () => {
    expect(cleanText('Hello\n\n42\n\nWorld')).not.toMatch(/\n42\n/);
  });
});

describe('splitSentences', () => {
  it('splits English sentences', () => {
    const s = splitSentences('Hello world. This is a test! Is it working? Yes it is.');
    expect(s.length).toBe(4);
  });
  it('splits Hindi on danda', () => {
    const s = splitSentences('यह एक परीक्षण है। दूसरा वाक्य।');
    expect(s.length).toBeGreaterThanOrEqual(2);
    expect(s[0].lang).toBe('hi-IN');
  });
  it('splits >400 char sentences at commas', () => {
    const long = Array(60).fill('a reasonably long clause here').join(', ') + '.';
    const s = splitSentences(long);
    expect(s.length).toBeGreaterThan(1);
    expect(Math.max(...s.map(x => x.text.length))).toBeLessThanOrEqual(420);
  });
  it('does not collapse short terminated sentences', () => {
    expect(splitSentences('Short one. Short two. Third is a bit longer yes.').length).toBe(3);
  });
});

describe('toChapters', () => {
  it('splits on Chapter headings', () => {
    const ch = toChapters('Chapter 1\n\nHello world. This is one.\n\nChapter 2\n\nAnother part here. More text follows.');
    expect(ch.length).toBe(2);
    expect(ch[1].title).toContain('Chapter 2');
  });
});

describe('cacheKey / detectLang', () => {
  it('is stable per voice+lang', () => {
    expect(cacheKey('hello', 'hana', 'en-IN')).toBe(cacheKey('hello', 'hana', 'en-IN'));
    expect(cacheKey('hello', 'hana', 'en-IN')).not.toBe(cacheKey('hello', 'ren', 'en-IN'));
  });
  it('detects Devanagari', () => { expect(detectLang('नमस्ते दुनिया')).toBe('hi-IN'); });
});
