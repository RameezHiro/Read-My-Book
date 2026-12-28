import { describe, it, expect } from 'vitest';
import { cleanText, splitSentences, toChapters, cacheKey, detectLang } from '../lib/extract/cleanup';

describe('cleanText', () => {
  it('fixes ligatures and hyphenation', () => {
    expect(cleanText('ﬁnd exam-\nple')).toContain('find example');
  });
  it('strips lone page numbers at page edges (with form feeds)', () => {
    expect(cleanText('Hello\f42\fWorld')).not.toMatch(/42/);
  });
  it('F-02: keeps legitimately repeated lines when no page boundaries exist', () => {
    const t = 'He said the same thing.\n\nHe said the same thing.\n\nHe said the same thing.\n\nHe said the same thing.\n\nHe said the same thing.';
    expect(cleanText(t).match(/He said the same thing\./g)?.length).toBe(5);
  });
  it('F-02: strips true running headers at page edges', () => {
    const page = 'My Book Title\nBody text here.\n42';
    const t = [page, page.replace('42', '43'), page.replace('42', '44')].join('\f');
    const out = cleanText(t);
    expect(out).not.toContain('My Book Title');
    expect(out.match(/Body text here\./g)?.length).toBe(3);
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
  it('F-03: hard-splits long sentences without punctuation cuts to ≤400 chars', () => {
    const long = Array(120).fill('word').join(' ') + '.';
    const s = splitSentences(long);
    expect(s.length).toBeGreaterThan(1);
    expect(Math.max(...s.map(x => x.text.length))).toBeLessThanOrEqual(400);
    expect(s.every(x => x.text.length <= 600)).toBe(true);
  });
  it('F-07: does not split after abbreviations like Dr.', () => {
    const s = splitSentences('Dr. Smith paid 50 dollars for the book. Then he read it.');
    expect(s[0].text).toContain('Dr. Smith paid');
    expect(s.length).toBe(2);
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

describe('F-04 glued chapter headings', () => {
  it('splits "Chapter 1The lighthouse…" with no space after the number', () => {
    const ch = toChapters('Chapter 1The lighthouse stood tall. Waves struck the rocks below.\n\nChapter 2The keeper lit the lamp. Darkness covered the sea.');
    expect(ch.length).toBe(2);
    expect(ch[0].sentences.map(s => s.text).join(' ')).toContain('The lighthouse stood tall');
    expect(ch[1].title).toContain('Chapter 2');
  });
  it('splits heading glued mid-paragraph after a sentence', () => {
    const ch = toChapters('Chapter 1\n\nThe story ends here. Chapter 2 He walked home slowly. The rain had stopped.');
    expect(ch.length).toBe(2);
    expect(ch[1].sentences.map(s => s.text).join(' ')).toContain('He walked home slowly');
  });
});

describe('cacheKey / detectLang', () => {
  it('is stable per voice+lang', async () => {
    expect(await cacheKey('hello', 'sakura', 'en-IN')).toBe(await cacheKey('hello', 'sakura', 'en-IN'));
    expect(await cacheKey('hello', 'sakura', 'en-IN')).not.toBe(await cacheKey('hello', 'arthur', 'en-IN'));
  });
  it('detects Devanagari', () => { expect(detectLang('नमस्ते दुनिया')).toBe('hi-IN'); });
});
