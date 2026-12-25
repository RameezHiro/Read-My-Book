import type { Chapter, Sentence } from '../types';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const detectLang = (t: string): 'en-IN' | 'hi-IN' => (/[\u0900-\u097F]/.test(t) ? 'hi-IN' : 'en-IN');

/** plan.md 8.3 steps 1–5: NFKC, ligatures, hyphenation, hard-wraps, repeated furniture. */
export function cleanText(t: string): string {
  let s = t.normalize('NFKC')
    .replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl')
    .replace(/(\w)-\n(\w)/g, '$1$2')          // hyphenated across lines
    .replace(/[ \t]+/g, ' ');
  // Remove lines that repeat on most pages (headers/footers) and lone page numbers.
  const lines = s.split('\n');
  const counts = new Map<string, number>();
  for (const l of lines) { const k = l.trim(); if (k) counts.set(k, (counts.get(k) || 0) + 1); }
  const totalPages = Math.max(1, s.split(/\f/).length);
  s = lines.filter(l => {
    const k = l.trim();
    if (/^\d{1,4}$/.test(k)) return false;
    if (counts.get(k) && (counts.get(k)! > 3) && (counts.get(k)! >= totalPages * 0.6) && k.length < 80) return false;
    return true;
  }).join('\n');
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

  const out: string[] = [];
  for (let p of parts) {
    while (p.length > 400) {
      const cut = Math.max(p.lastIndexOf(', ', 380), p.lastIndexOf('; ', 380), p.lastIndexOf(' — ', 380));
      if (cut < 80) break;
      out.push(p.slice(0, cut + 1).trim()); p = p.slice(cut + 1).trim();
    }
    // Merge true fragments (no terminal punctuation) under 30 chars into the previous sentence.
    if (out.length && p.length < 30 && !/[.!?।]["”)]?$/.test(p)) out[out.length - 1] += ' ' + p;
    else if (p) out.push(p);
  }
  return out.map(text => ({ id: uid(), text, lang: detectLang(text), chars: text.length }));
}

export function toChapters(text: string): Chapter[] {
  const blocks = cleanText(text).split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  const chapters: Chapter[] = [];
  let cur: Chapter = { id: uid(), title: 'Chapter 1', order: 0, sentences: [] };
  const head = /^(chapter|part|appendix|अध्याय)\s+[\dIVXLivxl]+.*$/i;
  for (const b of blocks) {
    if (head.test(b) && b.length < 80) {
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
export function cacheKey(text: string, voice: string, lang: string, model = 'bulbul:v4-flash'): string {
  let h = 5381; const s = `${text}|${voice}|${lang}|${model}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return 'tts-' + (h >>> 0).toString(36) + '-' + text.length;
}
