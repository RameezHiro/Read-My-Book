// Browser-side extractors (plan.md 8.2) — files never leave the device here.
import type { Book, BookFormat } from '../types';
import { hashFile, toChapters, uid } from './cleanup';

export interface Progress { stage: string; ratio: number; }
export class ExtractError extends Error {
  constructor(public code: 'no-text' | 'bad-epub' | 'password' | 'unsupported') { super(code); }
}

const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png)$/i.test(f.name);

export async function extractTxt(f: File): Promise<string> { return f.text(); }

export async function extractPdf(f: File, onP: (i: number, n: number) => void): Promise<{ text: string; pendingPages: number[] }> {
  const pdfjs = await import('pdfjs-dist');
  // Worker is served verbatim from public/: the `?url` import resolves to a
  // non-string under Next's webpack config ("Invalid workerSrc type"), and
  // bundling it via new URL(...) makes the minifier choke on the .mjs worker.
  // Keep public/pdf.worker.min.mjs in sync with the pdfjs-dist version.
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  let pdf;
  try { pdf = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise; }
  catch (e: any) { if (/password/i.test(String(e?.message || e))) throw new ExtractError('password'); throw e; }
  let text = ''; const pendingPages: number[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    onP(i, pdf.numPages);
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const s = tc.items.map((it: any) => it.str).join(' ');
    if (s.trim().length < 50) pendingPages.push(i); // scanned page → lazy OCR
    text += `\n\n${s}`;
  }
  if (!text.trim() && !pendingPages.length) throw new ExtractError('no-text');
  return { text, pendingPages };
}

export async function extractDocx(f: File): Promise<string> {
  const mammoth = (await import('mammoth')).default || (await import('mammoth'));
  const r = await (mammoth as any).extractRawText({ arrayBuffer: await f.arrayBuffer() });
  return r.value as string;
}

export async function extractEpub(f: File, onP: (i: number, n: number) => void): Promise<string> {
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
    const d = docParser.parseFromString(x, 'text/html');
    return d.body ? (d.body.textContent || '') : '';
  };

  let out = ''; let i = 0;
  for (const id of spine) {
    onP(++i, spine.length);
    const href = idHref[id]; if (!href) continue;
    const file = findFile(href);
    if (!file) continue;
    out += '\n\n' + await readDoc(file);
  }
  if (!out.trim()) {
    // Last resort (F-05): spine unresolved — read every XHTML/HTML/HTM doc in order.
    const docs: { name: string; file: any }[] = [];
    zip.forEach((name: string, file: any) => { if (/\.(x?html?|htm)$/i.test(name) && !file.dir) docs.push({ name, file }); });
    docs.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of docs) { onP(++i, Math.max(spine.length, docs.length)); out += '\n\n' + await readDoc(d.file); }
  }
  if (!out.trim()) throw new ExtractError('bad-epub');
  return out;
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
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(head); }
    catch { throw new ExtractError('unsupported'); } // binary renamed .txt
    const controls = [...text].filter(c => { const n = c.charCodeAt(0); return n < 9 || (n > 13 && n < 32); }).length;
    if (text.length && controls / text.length > 0.05) throw new ExtractError('unsupported');
    if (text.includes('\u0000')) throw new ExtractError('unsupported');
  }
}

export async function fileToBook(file: File, userId: string, onP: (p: Progress) => void): Promise<Book> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  await sniffFile(file);
  const title = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Untitled book';
  const base = { id: uid(), userId, title, fileHash: await hashFile(file), createdAt: Date.now(), lastOpened: Date.now(), file, chapters: [] as Book['chapters'] };
  if (isImage(file)) {
    return { ...base, format: 'image' as BookFormat, pendingPages: [1], chapters: [{ id: uid(), title: 'Page 1 (scan)', order: 0, sentences: [] }] };
  }
  let text = ''; let pendingPages: number[] | undefined; let format: BookFormat;
  if (ext === 'txt') { format = 'txt'; text = await extractTxt(file); }
  else if (ext === 'pdf') { format = 'pdf'; const r = await extractPdf(file, (i, n) => onP({ stage: `Reading pages (${i} of ${n})`, ratio: 0.05 + 0.9 * i / n })); text = r.text; pendingPages = r.pendingPages; }
  else if (ext === 'docx') { format = 'docx'; text = await extractDocx(file); }
  else if (ext === 'epub') { format = 'epub'; text = await extractEpub(file, (i, n) => onP({ stage: `Unpacking chapter ${i} of ${n}`, ratio: 0.05 + 0.9 * i / Math.max(1, n) })); }
  else if (ext === 'doc') throw new ExtractError('unsupported');
  else throw new ExtractError('unsupported');
  if (!text.trim() && !(pendingPages?.length)) throw new ExtractError('no-text');
  onP({ stage: 'Finding chapters', ratio: 0.97 });
  return { ...base, format, pendingPages, chapters: toChapters(text) };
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
