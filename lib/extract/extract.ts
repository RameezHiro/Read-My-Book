// Browser-side extractors (plan.md 8.2) — files never leave the device here.
import type { Book, BookFormat } from '../types';
import { cleanText, hashFile, splitSentences, toChapters, uid } from './cleanup';

export interface RawChapter { title: string; paragraphs: string[]; }
const checkAbort = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };

export interface Progress { stage: string; ratio: number; }
export class ExtractError extends Error {
  constructor(public code: 'no-text' | 'bad-epub' | 'password' | 'unsupported') { super(code); }
}

const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png)$/i.test(f.name);

export async function extractTxt(f: File, signal?: AbortSignal): Promise<string> { const t = await f.text(); checkAbort(signal); return t; }

export async function extractPdf(f: File, onP: (i: number, n: number) => void, signal?: AbortSignal): Promise<{ text: string; pendingPages: number[]; chapters?: RawChapter[] }> {
  const pdfjs = await import('pdfjs-dist');
  // Worker is served verbatim from public/: the `?url` import resolves to a
  // non-string under Next's webpack config ("Invalid workerSrc type"), and
  // bundling it via new URL(...) makes the minifier choke on the .mjs worker.
  // Keep public/pdf.worker.min.mjs in sync with the pdfjs-dist version.
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  let pdf;
  try { pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise; }
  catch (e: any) { if (/password/i.test(String(e?.message || e))) throw new ExtractError('password'); throw e; }
  let text = ''; const pendingPages: number[] = []; const pageTexts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    checkAbort(signal);
    onP(i, pdf.numPages);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    // FUNC-005: rebuild lines by y-position (and pages with \f) so repeated
    // running headers/page numbers can be stripped by cleanText, and hyphen
    // joins ("har-\nbour") resolve — joining all items with spaces lost both.
    const linesMap = new Map<number, any[]>();
    for (const it of tc.items as any[]) {
      const y = Math.round((it.transform?.[5] || 0) / 2) * 2;
      const arr = linesMap.get(y) || [];
      arr.push(it);
      linesMap.set(y, arr);
    }
    const s = [...linesMap.entries()].sort((a, b) => b[0] - a[0])
      .map(([, items]) => items.sort((a: any, b: any) => (a.transform?.[4] || 0) - (b.transform?.[4] || 0)).map((it: any) => it.str).join(' '))
      .join('\n');
    if (s.trim().length < 50) pendingPages.push(i); // scanned page → lazy OCR
    pageTexts.push(s);
    text += `\n\f\n${s}`;
  }
  if (!text.trim() && !pendingPages.length) throw new ExtractError('no-text');
  // FUNC-005: strip running headers/page numbers across pages before chaptering.
  const cleanedPages = cleanText(pageTexts.join('\f')).split('\n\n');
  const chapterPages = cleanedPages.length === pageTexts.length ? cleanedPages : pageTexts;
  // F-04: PDF outline (bookmarks) → chapters by page range.
  let chapters: RawChapter[] | undefined;
  try {
    const outline: any[] = (await pdf.getOutline()) || [];
    const entries: { title: string; page: number }[] = [];
    const walk = async (items: any[]) => {
      for (const it of items) {
        let page = 0;
        try {
          const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
          if (dest?.length) page = (await pdf.getPageIndex(dest[0])) + 1;
        } catch {}
        const title = String(it.title || '').trim();
        if (title && page >= 1 && page <= pageTexts.length) entries.push({ title, page });
        if (it.items?.length) await walk(it.items);
      }
    };
    await walk(outline);
    entries.sort((a, b) => a.page - b.page);
    if (entries.length >= 1) {
      chapters = entries.map((e, idx) => {
        const end = idx + 1 < entries.length ? entries[idx + 1].page - 1 : pageTexts.length;
        const start = idx === 0 ? 1 : e.page;
        const paras = chapterPages.slice(start - 1, Math.max(start, end)).filter(t => t.trim());
        return { title: e.title, paragraphs: paras.length ? paras : [`(pages ${start}–${end})`] };
      }).filter(c => c.paragraphs.some(p => p.trim()));
      if (chapters.length < 2) chapters = undefined;
    }
  } catch { chapters = undefined; }
  checkAbort(signal);
  return { text, pendingPages, chapters };
}

export async function extractDocx(f: File, signal?: AbortSignal): Promise<{ text: string; chapters?: RawChapter[] }> {
  const mammoth = (await import('mammoth')).default || (await import('mammoth'));
  checkAbort(signal);
  // F-04: heading styles (H1–H3 in mammoth HTML) become chapter boundaries.
  const r = await (mammoth as any).convertToHtml({ arrayBuffer: await f.arrayBuffer() });
  checkAbort(signal);
  const doc = new DOMParser().parseFromString(r.value as string, 'text/html');
  const chapters: RawChapter[] = [];
  let cur: RawChapter = { title: 'Chapter 1', paragraphs: [] };
  const flush = () => { if (cur.paragraphs.length) chapters.push(cur); };
  let anyHeading = false;
  doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,table').forEach(el => {
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    if (/^H[1-3]$/.test(el.tagName)) {
      anyHeading = true; flush();
      cur = { title: t.slice(0, 120), paragraphs: [] };
    } else {
      // tables contain their paragraphs — only add leaf-ish blocks once
      if (el.tagName === 'TABLE' || el.querySelector('table') || el.querySelector('ul,ol')) return;
      cur.paragraphs.push(t);
    }
  });
  flush();
  const text = chapters.flatMap(c => [`${c.title}`, ...c.paragraphs]).join('\n\n');
  return { text, chapters: anyHeading && chapters.length >= 1 ? chapters : (chapters.length ? chapters : undefined) };
}

export async function extractEpub(f: File, onP: (i: number, n: number) => void, signal?: AbortSignal): Promise<{ text: string; chapters?: RawChapter[]; metaTitle?: string }> {
  const { default: JSZip } = await import('jszip');
  let zip;
  try { zip = await JSZip.loadAsync(f); } catch { throw new ExtractError('bad-epub'); }
  // Zip-bomb guard: refuse absurd uncompressed totals.
  let total = 0; zip.forEach((_p: string, file: any) => { total += file?._data?.uncompressedSize || 0; });
  if (total > 200 * 1024 * 1024) throw new ExtractError('bad-epub');
  const contFile = zip.file('META-INF/container.xml');
  if (!contFile) throw new ExtractError('bad-epub');
  const cont = await contFile.async('text');
  const opfPath = (cont.match(/full-path="([^"]+)"/) || [])[1];
  const opfFile = opfPath ? zip.file(opfPath) : null;
  if (!opfPath || !opfFile) throw new ExtractError('bad-epub');
  const opf = await opfFile.async('text');
  const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  // F-05: parse the OPF as XML (regex missed attribute orders/forms and dropped
  // later spine documents). Resolve hrefs relative to the OPF, normalising ./ ../
  const docParser = new DOMParser();
  const opfDoc = docParser.parseFromString(opf, 'application/xml');
  // FUNC-020: prefer the book's own dc:title over the file name.
  const metaTitle = (opfDoc.getElementsByTagName('dc:title')[0]?.textContent || (opf.match(/<dc:title[^>]*>([^<]+)<\/dc:title>/) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 160) || undefined;
  const idHref: Record<string, string> = {};
  opfDoc.querySelectorAll('item').forEach(el => {
    const id = el.getAttribute('id'), href = el.getAttribute('href');
    if (id && href) idHref[id] = href;
  });
  if (!Object.keys(idHref).length) { // regex fallback for malformed OPFs
    for (const m of opf.matchAll(/<item\s[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]+)"/g)) idHref[m[1]] = m[2];
    for (const m of opf.matchAll(/<item\s[^>]*\bhref="([^"]+)"[^>]*\bid="([^"]+)"/g)) if (!idHref[m[2]]) idHref[m[2]] = m[1];
  }
  let spine: string[] = [];
  opfDoc.querySelectorAll('itemref').forEach(el => { const r = el.getAttribute('idref'); if (r) spine.push(r); });
  if (!spine.length) spine = [...opf.matchAll(/<itemref[^>]*\bidref="([^"]+)"/g)].map(m => m[1]);

  const normalizePath = (base: string, href: string) => {
    const parts = (base + href).split('/');
    const outParts: string[] = [];
    for (const part of parts) { if (part === '' || part === '.') continue; if (part === '..') outParts.pop(); else outParts.push(part); }
    return outParts.join('/');
  };
  const findFile = (hrefRaw: string) => {
    let href = hrefRaw;
    try { href = decodeURIComponent(hrefRaw); } catch {}
    return zip.file(normalizePath(dir, href)) || zip.file(dir + href) || zip.file(href) || zip.file(normalizePath('', href));
  };
  const readDoc = async (file: any) => {
    const x = await file.async('text');
    checkAbort(signal);
    const d = docParser.parseFromString(x, 'text/html');
    return d;
  };
  // F-04: each spine document is a chapter; title from <title>/first heading.
  // FUNC-004: collect innermost block elements only (no ancestor/descendant
  // duplicates); a list item's own text excludes its nested list.
  const ownText = (el: Element) => {
    if (el.tagName === 'LI') {
      const parts: string[] = [];
      el.childNodes.forEach(n => {
        if (n.nodeType === 3) parts.push(n.textContent || '');
        else if (n.nodeType === 1 && !['UL', 'OL'].includes((n as Element).tagName)) parts.push((n as Element).textContent || '');
      });
      return parts.join(' ');
    }
    return el.textContent || '';
  };
  const toRawChapter = (d: Document, fallback: string): RawChapter => {
    const bodyText = d.body ? (d.body.textContent || '') : '';
    const title = (d.querySelector('h1,h2')?.textContent || d.querySelector('title')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const BLOCK = 'p,li,div,blockquote,h1,h2,h3,h4,h5,h6';
    const paras = [...d.querySelectorAll(BLOCK)]
      .filter(el => !el.querySelector(BLOCK))
      .map(el => ownText(el).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    return { title: title || fallback, paragraphs: paras.length ? paras : (bodyText.trim() ? [bodyText.trim()] : []) };
  };

  let out = ''; let i = 0; const chapters: RawChapter[] = [];
  for (const id of spine) {
    checkAbort(signal);
    onP(++i, spine.length);
    const href = idHref[id]; if (!href) continue;
    const file = findFile(href);
    if (!file) continue;
    const d = await readDoc(file);
    const ch = toRawChapter(d, `Chapter ${chapters.length + 1}`);
    if (ch.paragraphs.length) chapters.push(ch);
    out += '\n\n' + (d.body?.textContent || '');
  }
  if (!out.trim()) {
    // Last resort (F-05): spine unresolved — read every XHTML/HTML/HTM doc in order.
    const docs: { name: string; file: any }[] = [];
    zip.forEach((name: string, file: any) => { if (/\.(x?html?|htm)$/i.test(name) && !file.dir) docs.push({ name, file }); });
    docs.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of docs) {
      checkAbort(signal);
      onP(++i, Math.max(spine.length, docs.length));
      const parsed = await readDoc(d.file);
      const ch = toRawChapter(parsed, `Chapter ${chapters.length + 1}`);
      if (ch.paragraphs.length) chapters.push(ch);
      out += '\n\n' + (parsed.body?.textContent || '');
    }
  }
  if (!out.trim()) throw new ExtractError('bad-epub');
  checkAbort(signal);
  return { text: out, chapters: chapters.length >= 2 ? chapters : undefined, metaTitle };
}

/** Render one PDF page to JPEG (~1800px long edge) for lazy OCR (plan.md 8.4). */
export async function renderPdfPageJpeg(file: Blob, pageNum: number): Promise<Blob> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'; // served from public/ (see extractPdf)
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await pdf.getPage(pageNum);
  const vp = page.getViewport({ scale: 1 });
  const scale = 1800 / Math.max(vp.width, vp.height);
  const v2 = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(v2.width); canvas.height = Math.ceil(v2.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: v2 }).promise;
  return new Promise(res => canvas.toBlob(b => res(b!), 'image/jpeg', 0.85));
}

/** F-06: content sniffing — don't trust the extension. Magic bytes for
 *  PDF/zip/images; strict UTF-8 decode + control-char sanity for TXT. */
export async function sniffFile(file: File): Promise<void> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const starts = (bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (isImage(file) || ext === 'jpg' || ext === 'jpeg') {
    if (!(starts([0xff, 0xd8, 0xff]) || starts([0x89, 0x50, 0x4e, 0x47]))) throw new ExtractError('unsupported');
    return;
  }
  if (ext === 'pdf') { if (!starts([0x25, 0x50, 0x44, 0x46])) throw new ExtractError('unsupported'); return; } // %PDF
  if (ext === 'docx' || ext === 'epub') {
    if (!(starts([0x50, 0x4b, 0x03, 0x04]) || starts([0x50, 0x4b, 0x05, 0x06]))) throw new ExtractError('unsupported'); // PK zip
    return;
  }
  if (ext === 'txt') {
    let text: string;
    // FUNC-003: stream-mode decode — a multi-byte char (e.g. Devanagari, 3 bytes)
    // split at the 4096-byte cut must not reject an otherwise valid TXT file.
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true }); }
    catch { throw new ExtractError('unsupported'); } // binary renamed .txt
    const controls = [...text].filter(c => { const n = c.charCodeAt(0); return n < 9 || (n > 13 && n < 32); }).length;
    if (text.length && controls / text.length > 0.05) throw new ExtractError('unsupported');
    if (text.includes('\u0000')) throw new ExtractError('unsupported');
  }
}

export async function fileToBook(file: File, userId: string, onP: (p: Progress) => void, signal?: AbortSignal): Promise<Book> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  checkAbort(signal);
  await sniffFile(file);
  checkAbort(signal);
  const title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Untitled book';
  const base = { id: uid(), userId, title, fileHash: await hashFile(file), createdAt: Date.now(), lastOpened: Date.now(), file, chapters: [] as Book['chapters'] };
  if (isImage(file)) {
    return { ...base, format: 'image' as BookFormat, pendingPages: [1], chapters: [{ id: uid(), title: 'Page 1 (scan)', order: 0, sentences: [] }] };
  }
  let text = ''; let pendingPages: number[] | undefined; let format: BookFormat; let rawChapters: RawChapter[] | undefined;
  if (ext === 'txt') { format = 'txt'; text = await extractTxt(file, signal); }
  else if (ext === 'pdf') { format = 'pdf'; const r = await extractPdf(file, (i, n) => onP({ stage: `Reading pages (${i} of ${n})`, ratio: 0.05 + 0.9 * i / n }), signal); text = r.text; pendingPages = r.pendingPages; rawChapters = r.chapters; }
  else if (ext === 'docx') { format = 'docx'; const r = await extractDocx(file, signal); text = r.text; rawChapters = r.chapters; }
  else if (ext === 'epub') { format = 'epub'; const r = await extractEpub(file, (i, n) => onP({ stage: `Unpacking chapter ${i} of ${n}`, ratio: 0.05 + 0.9 * i / Math.max(1, n) }), signal); text = r.text; rawChapters = r.chapters; if (r.metaTitle) base.title = r.metaTitle; }
  else if (ext === 'doc') throw new ExtractError('unsupported');
  else throw new ExtractError('unsupported');
  checkAbort(signal);
  if (!text.trim() && !(pendingPages?.length)) throw new ExtractError('no-text');
  onP({ stage: 'Finding chapters', ratio: 0.97 });
  checkAbort(signal);
  // F-04: structured chapters from outline/headings/spine win over text heuristics.
  let chapters = rawChapters?.length
    ? rawChapters.map((c, idx) => ({ id: uid(), title: c.title || `Chapter ${idx + 1}`, order: idx, sentences: c.paragraphs.flatMap(p => splitSentences(p)) })).filter(c => c.sentences.length)
    : [];
  if (!chapters.length) chapters = toChapters(text);
  return { ...base, format, pendingPages, chapters };
}

/** Built-in guest sample (static text; Basic voice in demo, Sarvam when key set). */
export function sampleBook(): Book {
  const lines = [
    'In a world where stories never truly end, there was a girl who found solace in the written word.',
    'Books were more than just pages to her — they were windows, bridges, and sometimes, a second home.',
    'And so, she read. Not because she had to, but because she wanted to.',
    'Because in every story, she found a little piece of herself.',
    'And perhaps, in the end... that was enough.',
    'That evening, the rain tapped softly against the library window while she turned the last page.',
    'She closed the book gently, smiled, and whispered: tomorrow, another story.',
    // E-04: second half keeps the sample over a minute of listening, so finishing
    // it credits real minutes (the original 7 sentences earned 0).
    'The next morning she woke before the sun, made tea, and carried her book to the window seat.',
    'Outside, the city was loud and hurried, but inside her story everything moved at the pace of turning pages.',
    'She met a traveller who collected lost letters, and a lighthouse keeper who feared the dark.',
    'Each character carried something unfinished, and she found she was carrying those small unfinished things too.',
    'By noon the tea had gone cold, and she did not mind at all.',
    'Stories, she decided, were a kind of company — quiet, patient, and entirely her own.',
    'And when the last page of that volume finally came, she sat for a while in the silence it left behind.',
    'Then she reached for the next book on the shelf, and the small, brave habit began again.',
  ];
  return { id: 'sample', userId: 'guest', title: 'The Girl Who Read', format: 'sample', fileHash: 'sample', createdAt: 0, lastOpened: 0,
    chapters: [{ id: 's1', title: 'Chapter 1', order: 0, sentences: lines.map((text, i) => ({ id: 'ss' + i, text, lang: 'en-IN' as const, chars: text.length })) }] };
}
