import type { Chapter, Sentence } from '../types';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const detectLang = (t: string): 'en-IN' | 'hi-IN' => (/[\u0900-\u097F]/.test(t) ? 'hi-IN' : 'en-IN');

/** plan.md 8.3 steps 1–5: NFKC, ligatures, hyphenation, hard-wraps, repeated furniture. */
export function cleanText(t: string): string {
  let s = t.normalize('NFKC')
    .replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl')
    .replace(/(\w)-\n(\w)/g, '$1$2')          // hyphenated across lines
    .replace(/[ \t]+/g, ' ');
  // Remove running headers/footers ONLY when real page boundaries (\f) exist and
  // the line sits at a page edge on most pages (F-02: the old global repeated-line
  // strip deleted legitimate repeated prose when no \f was present).
  const pages = s.split('\f');
  if (pages.length > 1) {
    const edgeCounts = new Map<string, number>();
    for (const page of pages) {
      const pageLines = page.split('\n').map(l => l.trim()).filter(Boolean);
      if (!pageLines.length) continue;
      for (const edge of new Set([pageLines[0], pageLines[pageLines.length - 1]])) {
        if (edge && edge.length < 80) edgeCounts.set(edge, (edgeCounts.get(edge) || 0) + 1);
      }
    }
    const furniture = new Set([...edgeCounts.entries()].filter(([, n]) => n >= pages.length * 0.6).map(([k]) => k));
    s = pages.map(page => page.split('\n').filter(l => {
      const k = l.trim();
      if (/^\d{1,4}$/.test(k)) return false;               // lone page number
      return !furniture.has(k);
    }).join('\n')).join('\n\n');
  }
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** Steps 7–9: sentence split (Intl.Segmenter w/ fallback), >400 char split, <30 merge, lang detect. */
export function splitSentences(text: string): Sentence[] {
  const flat = text.replace(/\s*\n\s*/g, ' ').trim();
  if (!flat) return [];
  let parts: string[] = [];
  try {
    const seg = new Intl.Segmenter('en', { granularity: 'sentence' });
    parts = [...seg.segment(flat)].map(s => s.segment.trim()).filter(Boolean);
  } catch { /* fallback below */ }
  if (!parts.length) parts = (flat.match(/[^.!?।…]+[.!?।…]+["”)]?|[^.!?।…]+$/g) || []).map(s => s.trim()).filter(Boolean);

  // F-07: re-join abbreviation/initial fragments ("Dr." + "Smith paid…") that
  // Intl.Segmenter splits off as their own sentence.
  const ABBREV = /^(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|approx|appt|dept|est|fig|no|vol|pp)\.$|^[A-Z]\.$|^(e\.g|i\.e|U\.S|U\.K)\.$/i;
  const trailingWord = (t: string) => (t.match(/(\S+)\s*$/) || [])[1] || '';
  const rejoined: string[] = [];
  for (const part of parts) {
    const prev = rejoined[rejoined.length - 1];
    // FUNC-017: join whenever the previous fragment *ends* with an abbreviation
    // token ("He met Dr." + "Smith…"), whatever its word count.
    if (prev && ABBREV.test(trailingWord(prev))) rejoined[rejoined.length - 1] += ' ' + part;
    else rejoined.push(part);
  }

  const out: string[] = [];
  for (let p of rejoined) {
    while (p.length > 400) {
      let cut = Math.max(p.lastIndexOf(', ', 380), p.lastIndexOf('; ', 380), p.lastIndexOf(' — ', 380));
      if (cut < 80) { // F-03: no punctuation cut — hard-split at the last space ≤380
        cut = p.lastIndexOf(' ', 380);                    // guarantees ≤~400, under the 600 server cap
        if (cut < 1) cut = 380;
        out.push(p.slice(0, cut).trim()); p = p.slice(cut).trim();
        continue;
      }
      out.push(p.slice(0, cut + 1).trim()); p = p.slice(cut + 1).trim();
    }
    // Merge true fragments (no terminal punctuation) under 30 chars into the previous sentence.
    if (out.length && p.length < 30 && !/[.!?।]["”)]?$/.test(p)) out[out.length - 1] += ' ' + p;
    else if (p) out.push(p);
  }
  // UI-001: first sentence of each block starts a paragraph in the reader.
  return out.map((text, i) => ({ id: uid(), text, lang: detectLang(text), chars: text.length, ...(i === 0 ? { para: true } : {}) }));
}

export function toChapters(text: string): Chapter[] {
  // F-04: flowing PDF/DOCX/EPUB text glues headings to body ("Chapter 1The
  // lighthouse…", "…end. Chapter 2 He…"). Insert block breaks before headings.
  const DEGLUED = cleanText(text)
    .replace(/(Chapter\s+(?:\d+|[IVXL]+))(?=[A-Z][a-z])/g, '$1\n\n')
    .replace(/(\S)\s+(Chapter\s+(?:\d+|[IVXL]+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\b)/g, '$1\n\n$2')
    // Bare "Chapter 2" heading glued to its first sentence ("Chapter 2 He walked…").
    .replace(/(^|\n\n)((?:Chapter|Part)\s+(?:\d+|[IVXL]+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten))\s+(?=[A-Z][a-z])/g, '$1$2\n\n');
  const blocks = DEGLUED.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  const chapters: Chapter[] = [];
  let cur: Chapter = { id: uid(), title: 'Chapter 1', order: 0, sentences: [] };
  const head = /^(chapter|part|appendix|अध्याय)\s+(?:[\dIVXLivxl]+|one|two|three|four|five|six|seven|eight|nine|ten)\b.*$/i;
  for (const b of blocks) {
    // Heading blocks: start with Chapter/Part N, short, and not a full sentence.
    if (head.test(b) && b.length < 90 && !/[.!?]\s/.test(b)) {
      if (cur.sentences.length) chapters.push(cur);
      cur = { id: uid(), title: b, order: chapters.length, sentences: [] };
      continue;
    }
    cur.sentences.push(...splitSentences(b));
  }
  if (cur.sentences.length) chapters.push(cur);
  // No heading found in a long text: keep as one chapter (reader still works).
  return chapters.length ? chapters : [{ id: uid(), title: 'Chapter 1', order: 0, sentences: splitSentences(text) }];
}

export async function hashFile(f: File): Promise<string> {
  const buf = await f.slice(0, 1 << 20).arrayBuffer();
  const h = await crypto.subtle.digest('SHA-1', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}
/** SHA-1 audio-cache key (replaces 32-bit djb2 — a wrong-audio collision would
 *  break "highlight matches speech"; §7). Async: uses crypto.subtle. */
export async function cacheKey(text: string, voice: string, lang: string, model = 'bulbul:v4-flash'): Promise<string> {
  const s = `${text}|${voice}|${lang}|${model}`;
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return 'tts-' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32) + '-' + text.length;
}
