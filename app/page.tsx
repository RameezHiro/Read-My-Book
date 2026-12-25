'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, listBooks } from '@/lib/db';
import { fileToBook, renderPdfPageJpeg, sampleBook, ExtractError } from '@/lib/extract/extract';
import { cleanText, splitSentences, uid } from '@/lib/extract/cleanup';
import { fetchTtsBlob, speakSentence, prefetchOneAhead, pickBrowserVoice, browserPitch, type SpeakHandle } from '@/lib/player';
import { api, browserSupabase, supabaseConfigured } from '@/lib/supabase-browser';
import { VOICES, voiceById } from '@/lib/voices';
import type { Book, Prefs } from '@/lib/types';
import { DEFAULT_PREFS } from '@/lib/types';
import { APP_NAME } from '@/lib/brand';
import Icon from '@/components/icons';

type View = 'home' | 'library' | 'achievements' | 'rewards' | 'settings' | 'reader';
interface Stats { totalMinutes: number; totalSentences: number; xp: number; recallCorrect: number; finished: boolean; days: Record<string, number>; heard: Record<string, 1>; }
const emptyStats = (): Stats => ({ totalMinutes: 0, totalSentences: 0, xp: 0, recallCorrect: 0, finished: false, days: {}, heard: {} });
const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => fmtDate(new Date());
const fmtTime = (s: number) => { s = Math.round(Math.max(0, s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const DUR_HINT = 900;

const ACH = [
  { id: 'first', icon: 'book' as const, name: 'First Page', rule: 'Play your first sentence', max: 1, prog: (s: Stats) => Math.min(s.totalSentences, 1) },
  { id: 'bookworm', icon: 'trophy' as const, name: 'Bookworm', rule: '60 total minutes listened', max: 60, prog: (s: Stats) => Math.min(Math.floor(s.totalMinutes), 60) },
  { id: 'finisher', icon: 'cap' as const, name: 'Finisher', rule: 'Finish a book', max: 1, prog: (s: Stats) => (s.finished ? 1 : 0) },
  { id: 'memory', icon: 'star' as const, name: 'Good Memory', rule: '10 recall answers correct', max: 10, prog: (s: Stats) => Math.min(s.recallCorrect, 10) },
];
function longestStreak(days: Record<string, number>) {
  let best = 0, cur = 0, prev: Date | null = null;
  for (const k of Object.keys(days).sort()) { const d = new Date(k + 'T00:00:00'); cur = prev && (d.getTime() - prev.getTime()) / 864e5 === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
  return best;
}
function currentStreak(days: Record<string, number>) {
  let n = 0; const d = new Date(); if (!days[fmtDate(d)]) d.setDate(d.getDate() - 1);
  while (days[fmtDate(d)]) { n++; d.setDate(d.getDate() - 1); } return n;
}

export default function Page() {
  const [view, setView] = useState<View>('home');
  const [books, setBooks] = useState<Book[]>([]);
  const [current, setCurrent] = useState<Book | null>(null);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [sentIdx, setSentIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [toast, setToast] = useState('');
  const [uploadState, setUploadState] = useState<{ text: string; ratio: number } | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [allowance, setAllowance] = useState<string>('about 9 minutes of character voice');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [recallQs, setRecallQs] = useState<{ q: string; options: string[]; answer: string; sentence?: string }[] | null>(null);
  const [recallIdx, setRecallIdx] = useState(0);
  const [recallScore, setRecallScore] = useState(0);
  const [ocrBusy, setOcrBusy] = useState<number | null>(null);
  const [sort, setSort] = useState<'recent' | 'title'>('recent');
  const [navOpen, setNavOpen] = useState(false);
  const [userId, setUserId] = useState('guest');
  const [userEmail, setUserEmail] = useState('');

  const handleRef = useRef<SpeakHandle | null>(null);
  const tokenRef = useRef(0);
  const secAccRef = useRef(0);
  const heardSessionRef = useRef<Set<string>>(new Set());
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((m: string) => { setToast(m); if (toastT.current) clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(''), 4000); }, []);

  const persistStats = useCallback((s: Stats) => { setStats(s); try { localStorage.setItem('readora-stats', JSON.stringify(s)); } catch {} }, []);
  const persistPrefs = useCallback((p: Prefs) => { setPrefs(p); try { localStorage.setItem('readora-prefs', JSON.stringify(p)); } catch {} }, []);

  const unlocked = useCallback((vId: string) => {
    const v = voiceById(vId);
    if (prefs.demo) return true;
    if (v.unlockMin) return stats.totalMinutes >= v.unlockMin;
    if (v.unlockDays) return longestStreak(stats.days) >= v.unlockDays;
    if (v.minRecall) return stats.recallCorrect >= v.minRecall;
    return true;
  }, [prefs.demo, stats]);
  const unlockLabel = (vId: string) => {
    const v = voiceById(vId);
    if (v.unlockMin) return `${Math.floor(stats.totalMinutes)} of ${v.unlockMin} minutes`;
    if (v.unlockDays) return `${longestStreak(stats.days)} of ${v.unlockDays}-day streak`;
    if (v.minRecall) return `${stats.recallCorrect} of ${v.minRecall} recall answers`;
    return '';
  };

  const refreshBooks = useCallback(async (uidv: string) => { setBooks(await listBooks(uidv)); }, []);

  // init: prefs/stats, session, books, allowance probe
  useEffect(() => {
    try { const p = JSON.parse(localStorage.getItem('readora-prefs') || 'null'); if (p) setPrefs({ ...DEFAULT_PREFS, ...p }); } catch {}
    try { const s = JSON.parse(localStorage.getItem('readora-stats') || 'null'); if (s) setStats({ ...emptyStats(), ...s }); } catch {}
    (async () => {
      const sb = browserSupabase();
      if (sb) {
        const { data } = await sb.auth.getSession();
        if (data.session?.user) { setUserId(data.session.user.id); setUserEmail(data.session.user.email || ''); }
        sb.auth.onAuthStateChange((_e, session) => {
          if (session?.user) { setUserId(session.user.id); setUserEmail(session.user.email || ''); void refreshBooks(session.user.id); }
        });
      }
      await refreshBooks(userId);
      try {
        const r = await api('/api/me'); const d = await r.json();
        if (d.allowance) setAllowance(`about ${d.allowance.remainingMinutes} minutes of character voice left today`);
        if (d.user?.id && d.user.id !== 'guest') setUserId(d.user.id);
      } catch {}
    })();
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (prefs.onboardingDone === false && view === 'home') { const t = setTimeout(() => setShowOnboarding(true), 600); return () => clearTimeout(t); } }, [prefs.onboardingDone, view]);
  useEffect(() => { document.documentElement.style.setProperty('--read-scale', String(prefs.textScale)); }, [prefs.textScale]);

  const googleSignIn = async () => {
    const sb = browserSupabase();
    if (!sb) { showToast('Google sign-in is not configured yet — continuing as guest (books stay on this device).'); return; }
    await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin, scopes: 'openid email profile' } });
  };

  /* ---------- player ---------- */
  const stop = useCallback((clearPlaying = true) => {
    tokenRef.current++;
    handleRef.current?.stop(); handleRef.current = null;
    if (clearPlaying) setPlaying(false);
  }, []);

  const savePos = useCallback(async (book: Book, ci: number, si: number) => {
    book.pos = { chapter: ci, sentence: si }; book.lastOpened = Date.now();
    await db.books.put(book).catch(() => {});
    await db.positions.put({ bookId: book.id, userId, chapter: ci, sentence: si, updatedAt: Date.now() }).catch(() => {});
  }, [userId]);

  const playFrom = useCallback(async (book: Book, ci: number, si: number) => {
    stop(false);
    const token = ++tokenRef.current;
    setCurrent(book); setChapterIdx(ci); setSentIdx(si); setPlaying(true);
    void savePos(book, ci, si);
    const sents = book.chapters[ci]?.sentences || [];
    if (si >= sents.length) { setPlaying(false); finishChapter(book, ci); return; }
    const voice = voiceById(prefs.voice);
    const sent = sents[si];
    // prefetch exactly one ahead (plan.md 10.1.3)
    prefetchOneAhead(userId, sents[si + 1]?.text, voice, sent.lang);
    const blob = await fetchTtsBlob(userId, sent.text, voice, sent.lang).catch(() => null);
    if (token !== tokenRef.current) return;
    handleRef.current = speakSentence({
      blob, text: sent.text, voice, speed: prefs.speed, lang: sent.lang,
      onEnd: () => {
        if (token !== tokenRef.current) return;
        handleRef.current = null;
        markHeard(sent.text);
        setStats(prev => { const ns = { ...prev, totalSentences: prev.totalSentences + 1 }; persistStats(ns); return ns; });
        const next = si + 1;
        if (next >= sents.length) { setPlaying(false); setSentIdx(next); finishChapter(book, ci); void savePos(book, ci, next); }
        else void playFrom(book, ci, next);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.voice, prefs.speed, userId, stop, savePos]);

  const markHeard = (text: string) => {
    const key = `${today()}:${text.slice(0, 80)}`;
    setStats(prev => {
      if (prev.heard[key]) return prev;
      const ns = { ...prev, heard: { ...prev.heard, [key]: 1 as const } };
      secAccRef.current += Math.round(text.length / DUR_HINT * 60);
      if (secAccRef.current >= 60) {
        const mins = Math.floor(secAccRef.current / 60); secAccRef.current %= 60;
        ns.totalMinutes = prev.totalMinutes + mins; ns.xp = prev.xp + mins * 10;
        ns.days = { ...prev.days, [today()]: (prev.days[today()] || 0) + mins };
        void api('/api/activity', { method: 'POST', body: JSON.stringify({ seconds: mins * 60, sectionId: text.slice(0, 80) }) }).catch(() => {});
      }
      persistStats(ns); return ns;
    });
    heardSessionRef.current.add(text);
  };

  const finishChapter = (book: Book, ci: number) => {
    setStats(prev => { const ns = { ...prev, xp: prev.xp + 100, finished: prev.finished || ci >= book.chapters.length - 1 }; persistStats(ns); return ns; });
    showToast(`Chapter finished · +100 XP${prefs.recallOn ? ' — try the Recall check!' : ''}`);
    if (prefs.recallOn) setTimeout(() => void openRecall(), 800);
  };

  const togglePlay = () => {
    if (!current) { openBook(sampleBook()); return; }
    if (playing) { stop(); void savePos(current, chapterIdx, sentIdx); return; }
    void playFrom(current, chapterIdx, sentIdx);
  };

  /* ---------- recall (Sarvam 105B when configured, local cloze otherwise) ---------- */
  const makeLocalRecall = (sents: string[]) => {
    const pool = sents.filter(s => s.split(/\s+/).length >= 10);
    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
    return picked.map(sent => {
      const words = sent.replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length >= 6).sort((a, b) => b.length - a.length);
      const answer = words[0] || 'story';
      const distractors = words.filter(w => w !== answer).slice(0, 3);
      while (distractors.length < 3) distractors.push(['window', 'morning', 'garden', 'journey'][distractors.length]);
      return { q: sent.replace(new RegExp('\\b' + answer + '\\b', 'i'), '_____'), options: [answer, ...distractors].sort(() => Math.random() - 0.5), answer, sentence: sent };
    });
  };
  const openRecall = async () => {
    if (!current) { showToast('Open a book first, then take the recall check.'); return; }
    const sents = (current.chapters[chapterIdx]?.sentences || []).map(s => s.text);
    let qs: typeof recallQs = null;
    try {
      const heard = [...heardSessionRef.current].slice(-40);
      const r = await api('/api/recall', { method: 'POST', body: JSON.stringify({ sentences: heard.length ? heard : sents.slice(Math.max(0, sentIdx - 30), sentIdx + 1) }) });
      if (r.ok) qs = (await r.json()).questions;
    } catch {}
    setRecallQs(qs && qs.length ? qs : makeLocalRecall(sents));
    setRecallIdx(0); setRecallScore(0);
  };
  const answerRecall = (opt: string, qAnswer: string) => {
    const correct = opt === qAnswer;
    if (correct) {
      setRecallScore(s => s + 1);
      setStats(prev => { const ns = { ...prev, recallCorrect: prev.recallCorrect + 1, xp: prev.xp + 20 }; persistStats(ns); return ns; });
      void api('/api/activity', { method: 'POST', body: JSON.stringify({ seconds: 0, sectionId: `recall-${Date.now()}`, recallCorrect: 1 }) }).catch(() => {});
    }
    setTimeout(() => setRecallIdx(i => i + 1), 900);
    return correct;
  };

  /* ---------- books ---------- */
  const openBook = (book: Book) => {
    stop();
    setCurrent(book);
    const ci = book.pos?.chapter || 0, si = book.pos?.sentence || 0;
    setChapterIdx(ci); setSentIdx(si);
    if (book.id !== 'sample') { book.lastOpened = Date.now(); void db.books.put(book).catch(() => {}); }
    setView('reader'); window.scrollTo(0, 0);
  };

  const handleFile = async (file: File | undefined) => {
    setUploadError(''); if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const ok = ['txt', 'pdf', 'epub', 'docx', 'jpg', 'jpeg', 'png'].includes(ext) || file.type.startsWith('image/');
    if (!ok) { setUploadError("This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG."); return; }
    const max = file.type.startsWith('image/') || ext.startsWith('jp') ? 10 * 1024 * 1024 : 25 * 1024 * 1024;
    if (file.size > max) { setUploadError(`That file is over ${max === 10 * 1024 * 1024 ? '10' : '25'} MB.`); return; }
    setUploadState({ text: 'Checking…', ratio: 0.05 });
    try {
      const book = await fileToBook(file, userId, p => setUploadState({ text: p.stage + '…', ratio: p.ratio }));
      if (!book.chapters.length && !(book.pendingPages?.length)) { setUploadError("We couldn't find text here."); return; }
      await db.books.put(book);
      setBooks(prev => [book, ...prev.filter(b => b.id !== book.id)]);
      setUploadState({ text: 'Saved ✓', ratio: 1 });
      setTimeout(() => setUploadState(null), 600);
      showToast(`“${book.title}” added to your library.`);
      openBook(book);
    } catch (e) {
      if (e instanceof ExtractError) {
        setUploadError(e.code === 'password' ? 'This PDF is password protected. Upload an unlocked copy.'
          : e.code === 'bad-epub' ? "This book is copy protected, so we can't read it."
          : e.code === 'unsupported' ? "This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG."
          : "We couldn't find text here. If this is a scan, use “Read scanned page” in the reader once a Sarvam key is configured.");
      } else { console.error(e); setUploadError('Couldn’t read that file. Try another copy, or a TXT export.'); }
      setUploadState(null);
    }
  };

  /* ---------- lazy OCR (one page, on reach — plan.md 8.4) ---------- */
  const ocrPage = async (pageNum: number) => {
    if (!current?.file) { showToast('Original file is not on this device for this book.'); return; }
    setOcrBusy(pageNum);
    try {
      const imgBlob = current.format === 'image' ? current.file : await renderPdfPageJpeg(current.file, pageNum);
      const buf = new Uint8Array(await imgBlob.arrayBuffer());
      let binary = ''; for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = await api('/api/ocr', { method: 'POST', body: JSON.stringify({ imageBase64: btoa(binary), mime: imgBlob.type || 'image/jpeg' }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'OCR unavailable');
      let text: string | undefined;
      for (let i = 0; i < 12 && !text; i++) {
        await new Promise(res => setTimeout(res, 2000));
        const s = await (await api(`/api/ocr?jobId=${encodeURIComponent(d.jobId)}`)).json();
        if (s.text) text = s.text;
        else if (s.status && /fail|error/i.test(s.status)) throw new Error('OCR failed for this page — retake it in better light.');
      }
      if (!text) throw new Error('OCR is still processing — try again in a moment.');
      const book = { ...current };
      book.ocrText = { ...(book.ocrText || {}), [pageNum]: text };
      book.pendingPages = (book.pendingPages || []).filter(p => p !== pageNum);
      const sents = splitSentences(cleanText(text));
      book.chapters = [...book.chapters, { id: uid(), title: `Scanned page ${pageNum}`, order: book.chapters.length, sentences: sents }];
      setCurrent(book);
      if (book.id !== 'sample') await db.books.put(book);
      setBooks(prev => prev.map(b => (b.id === book.id ? book : b)));
      showToast(`Page ${pageNum} read (${sents.length} sentences).`);
    } catch (e: any) { showToast(e?.message || 'Couldn’t read that page.'); }
    finally { setOcrBusy(null); }
  };

  /* ---------- derived ---------- */
  const sentences = current?.chapters[chapterIdx]?.sentences || [];
  const totalChars = sentences.reduce((a, s) => a + s.text.length, 0);
  const doneChars = sentences.slice(0, sentIdx).reduce((a, s) => a + s.text.length, 0);
  const streak = currentStreak(stats.days);
  const sortedBooks = useMemo(() => [...books].sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : (b.lastOpened || 0) - (a.lastOpened || 0)), [books, sort]);
  const continueBook = [...books].sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0))[0];
  const nextVoice = VOICES.find(v => !unlocked(v.id));

  const show = (v: View) => { if (v !== 'reader' && v !== 'home') stop(); setView(v); setNavOpen(false); };

  const previewVoice = (vId: string) => {
    if (!unlocked(vId)) { showToast(`Locked — ${voiceById(vId).short}: ${unlockLabel(vId)}.`); return; }
    persistPrefs({ ...prefs, voice: vId });
    const v = voiceById(vId);
    if ('speechSynthesis' in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance('Hello! I would love to read with you today.');
      const bv = pickBrowserVoice(v, prefs.language);
      if (bv) u.voice = bv;
      u.lang = bv?.lang || prefs.language;
      u.pitch = browserPitch(v); u.rate = v.rate * (prefs.speed || 1);
      speechSynthesis.speak(u);
    }
  };

  const clearData = async () => {
    if (!confirm('Remove all books and progress from this device?')) return;
    await db.books.clear(); await db.audioCache.clear(); await db.positions.clear();
    setBooks([]); persistStats(emptyStats()); setCurrent(null); setView('home');
    showToast('Local data cleared.');
  };

  const goPage = async (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } };

  const sample = useMemo(() => sampleBook(), []);

  return (
    <div className="app">
      <aside className={`sidebar ${navOpen ? 'open' : ''}`} aria-label="Primary">
        <div className="side-head">
          <div className="brand"><span className="brand-mark" aria-hidden="true"><Icon name="book" size={22} /></span><span>{APP_NAME}</span></div>
          <button className="nav-close" aria-label="Close navigation" onClick={() => setNavOpen(false)}><Icon name="close" size={16} /></button>
        </div>
        <nav>
          {([['home', 'home', 'Home'], ['library', 'book', 'My Library'], ['achievements', 'trophy', 'Achievements'], ['rewards', 'gift', 'Rewards'], ['settings', 'settings', 'Settings']] as [View, 'home' | 'book' | 'trophy' | 'gift' | 'settings', string][]).map(([v, icon, label]) => (
            <button key={v} className={`nav-item ${view === v ? 'active' : ''}`} onClick={() => show(v)}><Icon name={icon} size={18} /> {label}{v === 'library' && <span className="count">{books.length}</span>}</button>
          ))}
        </nav>
        <div className="side-art" aria-hidden="true"><div className="pagoda"><Icon name="landmark" size={34} /></div><p>“In every story, she found a little piece of herself.”</p></div>
        <div className="privacy-note">Your file stays on this device. Sentences you listen to are sent to Sarvam to create audio. Scanned pages you open are sent to Sarvam to read the text.</div>
      </aside>

      <main>
        <header className="topbar">
          <button className="hamburger" aria-label="Open navigation" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Icon name="menu" size={20} /></button>
          <div className="brand mobile-brand"><span aria-hidden="true"><Icon name="book" size={20} /></span> {APP_NAME}</div>
          <div className="top-actions">
            <span className="xp" title="Experience points"><Icon name="sparkle" size={12} /> {stats.xp} XP</span>
            {supabaseConfigured() && !userEmail
              ? <button className="btn secondary small" onClick={googleSignIn}>Continue with Google</button>
              : <span className="muted">{userEmail || 'Guest'}</span>}
            <button className="icon-btn" aria-label="Notifications" title="Notifications" onClick={() => showToast(`Streak: ${streak} day(s) · Goal ${prefs.dailyGoalMin} min/day`)}><Icon name="bell" size={19} /></button>
            <button className="avatar" aria-label="Profile and settings" title={`${prefs.name} — profile & settings`} onClick={() => show('settings')}>{(prefs.name || 'R').trim().charAt(0).toUpperCase()}</button>
          </div>
        </header>
        <input ref={fileRef} type="file" accept=".txt,.pdf,.epub,.docx,.jpg,.jpeg,.png" hidden onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />

        {view === 'home' && <>
          <div className="hero">
            <div className="hero-copy">
              <h1>Upload. Listen.<br />Fall in Love with <em>Books</em> Again.</h1>
              <p><em>Turn your books into captivating audio experiences, with your favourite character voice!</em></p>
              <div className="hero-cta">
                <button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" size={18} /> Upload a Book <span aria-hidden="true">→</span></button>
                <button className="btn secondary" onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, 0), 120); }}><Icon name="play" size={15} /> Try a sample chapter</button>
              </div>
              <p className="hero-note">No account needed for the sample · First sentence in under 60 seconds</p>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="moon" /><div className="petal p1" /><div className="petal p2" /><div className="petal p3" /><div className="petal p4" />
              <svg viewBox="0 0 220 260" className="hero-figure">
                <circle cx="110" cy="88" r="52" fill="#f6d7c9" />
                <path d="M52 84c0-48 26-74 58-74s58 26 58 74c0 44 18 62 26 92 4 16-18 18-28 4-8-12-8-34-8-52l-4-34c-2-14-8-20-18-20h-52c-10 0-16 6-18 20l-4 34c0 18-2 40-10 52-10 14-30 10-26-4 8-30 26-48 26-92z" fill="#2b1d22" />
                <path d="M150 44l34-12-6 26c-8 8-20 6-30-2z" fill="#ae1f36" />
                <circle cx="92" cy="92" r="5" fill="#ae1f36" /><circle cx="130" cy="92" r="5" fill="#ae1f36" />
                <path d="M102 116c5 4 11 4 16 0" stroke="#ae1f36" strokeWidth="3" fill="none" strokeLinecap="round" />
                <path d="M58 250c6-46 24-74 52-74s46 28 52 74z" fill="#403a66" />
                <path d="M92 176l18 26 18-26" stroke="#f9dde0" strokeWidth="5" fill="none" />
              </svg>
              <div className="hero-branch"><Icon name="flower" size={30} /></div>
            </div>
          </div>

          {continueBook && <div className="continue-card">
            <div><div className="eyebrow">Continue reading</div><strong>{continueBook.title}</strong><span>{continueBook.chapters[continueBook.pos?.chapter || 0]?.title}</span></div>
            <button className="btn primary" onClick={() => openBook(continueBook)}><Icon name="play" size={15} /> Resume</button>
          </div>}

          <div className="grid-2">
            <div className="card">
              <h2><span className="spark"><Icon name="sparkle" size={18} /></span> Start Reading</h2>
              <div className="dropzone" tabIndex={0} aria-label="Upload a book file" onKeyDown={goPage}
                onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('drag'); }}
                onDragLeave={e => e.currentTarget.classList.remove('drag')}
                onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('drag'); void handleFile(e.dataTransfer.files?.[0]); }}>
                <div className="dz-icon" aria-hidden="true"><Icon name="upload" size={36} /></div>
                <p>Drag &amp; drop your book here<br />or <span className="link" role="button" tabIndex={0} onClick={() => fileRef.current?.click()} onKeyDown={e => { if (e.key === 'Enter') fileRef.current?.click(); }}>choose a file</span></p>
                <p className="muted">Supported formats: PDF, EPUB, TXT, DOCX and JPG</p>
              </div>
              {uploadState && <div className="progress"><div className="bar"><span style={{ width: `${uploadState.ratio * 100}%` }} /></div><span>{uploadState.text}</span></div>}
              <p className="fine">Only upload material you have the right to use. Max 25 MB (images 10 MB). Legacy .doc is not supported.</p>
              {uploadError && <div className="error" role="alert">{uploadError}</div>}
              <h3 className="subhead"><Icon name="music" size={16} /> Choose Your Voice</h3>
              <div className="voice-cards">
                {VOICES.slice(0, 4).map(v => (
                  <button key={v.id} className={`voice-card ${prefs.voice === v.id ? 'selected' : ''} ${unlocked(v.id) ? '' : 'locked'}`} onClick={() => previewVoice(v.id)}>
                    <span className={`voice-face ${v.cls}`} aria-hidden="true">{unlocked(v.id) ? <Icon name={v.face as 'flower'} size={24} /> : <Icon name="lock" size={20} />}</span>
                    <span><strong>{v.name}</strong><small>{v.desc}{unlocked(v.id) ? '' : ` · ${unlockLabel(v.id)}`}</small></span>
                    {prefs.voice === v.id && <span className="vcheck">✓</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="card reader-preview">
              <div className="rp-head"><strong className="crimson"><Icon name="book" size={16} /> Reading…</strong><span>Sample · Chapter 1</span></div>
              <div className="sample-text">
                {sample.chapters[0].sentences.map((s, i) => (
                  <span key={s.id} className={`sent ${current?.id === 'sample' && chapterIdx === 0 && sentIdx === i ? 'current' : ''}`}
                    onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, i), 120); }}>{s.text} </span>
                ))}
              </div>
              <div className="mini-player">
                <button className="round" aria-label="Previous sentence" onClick={() => current && void playFrom(current, chapterIdx, Math.max(0, sentIdx - 1))}><Icon name="rotateBack" size={18} /></button>
                <button className="round play" aria-label={playing ? 'Pause' : 'Play sample'} onClick={togglePlay}>{playing ? <Icon name="pause" size={18} /> : <Icon name="play" size={18} />}</button>
                <button className="round" aria-label="Next sentence" onClick={() => current && void playFrom(current, chapterIdx, Math.min(sentIdx + 1, sentences.length - 1))}><Icon name="rotateFwd" size={18} /></button>
                <div className="track"><span style={{ width: `${sentences.length ? (sentIdx + 1) / sentences.length * 100 : 0}%` }} /></div>
                <span className="time">{sentences.length ? `${sentIdx + 1} / ${sentences.length}` : '0:00 / 0:00'}</span>
                <button className="btn small secondary" onClick={() => openBook(sample)}>Open reader →</button>
              </div>
              <div className="cat" aria-hidden="true">— on a stack of books</div>
            </div>
          </div>

          <div className="grid-4">
            <div className="card stat">
              <h3><Icon name="flame" size={18} /> Reading Streak</h3>
              <div className="stat-big"><span>{streak} {streak === 1 ? 'Day' : 'Days'}</span>
                <span className="bars" aria-hidden="true">{[...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); const m = stats.days[fmtDate(d)] || 0; const mx = Math.max(5, ...Object.values(stats.days)); return <i key={i} className={i === 6 ? 'today' : ''} style={{ height: `${Math.max(6, m / mx * 44)}px` }} />; })}</span></div>
              <p className="muted">{streak ? 'Keep going!' : 'Listen for 5 minutes to start a streak.'}</p>
              <p className="muted">Today: {Math.floor(stats.days[today()] || 0)} of {prefs.dailyGoalMin} min goal · {Math.floor(stats.totalMinutes)} total minutes</p>
            </div>
            <div className="card stat">
              <h3><Icon name="trophy" size={18} /> Your Achievements <button className="linklike" onClick={() => show('achievements')}>View All →</button></h3>
              <div className="badges">{ACH.map(a => <div key={a.id} className={`hex ${a.prog(stats) >= a.max ? '' : 'locked'}`} title={`${a.name} — ${a.rule}`}><Icon name={a.icon} size={22} /></div>)}</div>
            </div>
            <div className="card stat">
              <h3><Icon name="sparkle" size={18} /> Unlock More Characters</h3>
              <p className="muted">Read more to unlock new voices!</p>
              <div className="unlock-row">{VOICES.map(v => <span key={v.id} className={`unlock-face ${unlocked(v.id) ? 'open' : 'locked'} ${v.cls}`} title={`${v.short} — ${unlocked(v.id) ? 'unlocked' : unlockLabel(v.id)}`}>{unlocked(v.id) ? <Icon name={v.face as 'flower'} size={24} /> : <Icon name="lock" size={20} />}</span>)}</div>
              <p className="muted">{nextVoice ? `Next: ${nextVoice.short} — ${unlockLabel(nextVoice.id)}` : 'All characters unlocked. Nice work!'}</p>
            </div>
            <div className="card rewards-card">
              <h3>Collect Rewards</h3>
              <p className="muted">Earn points, unlock rewards and more!</p>
              <div className="gift" aria-hidden="true"><Icon name="gift" size={44} /></div>
              <button className="btn primary small" onClick={() => show('rewards')}>View Rewards →</button>
            </div>
          </div>
        </>}

        {view === 'library' && <>
          <h1 className="page-title">My Library</h1>
          <p className="muted">Books stay on this device. Clearing browser data removes them; books do not sync between devices.</p>
          <div className="lib-tools">
            <label>Sort <select value={sort} onChange={e => setSort(e.target.value as 'recent' | 'title')}><option value="recent">Recent</option><option value="title">Title</option></select></label>
            <button className="btn secondary small" onClick={() => fileRef.current?.click()}>＋ Add a book</button>
          </div>
          {uploadState && <div className="progress"><div className="bar"><span style={{ width: `${uploadState.ratio * 100}%` }} /></div><span>{uploadState.text}</span></div>}
          {uploadError && <div className="error" role="alert">{uploadError}</div>}
          {books.length === 0
            ? <div className="empty"><p>No books yet. Add one, or try the sample.</p><button className="btn primary" onClick={() => fileRef.current?.click()}>Upload a Book</button></div>
            : <div className="library-grid">{sortedBooks.map((b, i) => {
              const total = b.chapters.reduce((a, c) => a + c.sentences.length, 0);
              const done = b.chapters.slice(0, b.pos?.chapter || 0).reduce((a, c) => a + c.sentences.length, 0) + (b.pos?.sentence || 0);
              const pct = total ? Math.round(done / total * 100) : 0;
              const colors = ['#AE1F36', '#403A66', '#861529', '#6B4E71', '#2F5233', '#8A5A2B'];
              return <div key={b.id} className="book-card">
                <div className="book-cover" style={{ background: colors[i % colors.length] }}>{b.title}</div>
                <div className="book-body"><strong>{b.title}</strong><br /><span className="muted">{b.format.toUpperCase()} · {pct}% read · {b.lastOpened ? new Date(b.lastOpened).toLocaleDateString() : ''}</span>
                  <div className="prog"><span style={{ width: `${pct}%` }} /></div>
                  <div className="actions">
                    <button className="btn primary small" onClick={() => openBook(b)}><Icon name="play" size={13} /> Open</button>
                    <button className="btn secondary small" onClick={async () => { const t = prompt('New title', b.title); if (t) { b.title = t; await db.books.put(b); setBooks([...books]); } }}>Rename</button>
                    <button className="btn danger-ghost small" onClick={async () => { if (confirm('Delete this book from this device?')) { await db.books.delete(b.id); setBooks(books.filter(x => x.id !== b.id)); } }}>Delete</button>
                  </div></div>
              </div>;
            })}</div>}
        </>}

        {view === 'achievements' && <>
          <h1 className="page-title">Achievements</h1>
          <div className="ach-grid">{ACH.map(a => { const got = a.prog(stats) >= a.max; return (
            <div key={a.id} className={`ach ${got ? '' : 'locked'}`}><div className={`hex ${got ? '' : 'locked'}`}><Icon name={a.icon} size={22} /></div><strong>{a.name}</strong><p className="muted">{a.rule}</p>
            <p className="muted">{got ? 'Earned ✓' : `${a.prog(stats)} of ${a.max}`}</p><div className="prog"><span style={{ width: `${a.prog(stats) / a.max * 100}%` }} /></div></div>); })}
          </div>
        </>}

        {view === 'rewards' && <>
          <h1 className="page-title">Rewards</h1>
          <div className="card">
            <p><strong>{stats.xp} XP</strong> · {Math.floor(stats.totalMinutes)} minutes listened · {stats.recallCorrect} recall answers correct</p>
            {VOICES.map(v => <div key={v.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--rule)' }}>
              <span className={`voice-face ${v.cls}`}>{unlocked(v.id) ? <Icon name={v.face as 'flower'} size={24} /> : <Icon name="lock" size={20} />}</span>
              <span><strong>{v.name}</strong><br /><small className="muted">{unlocked(v.id) ? 'Unlocked' : `Locked — ${unlockLabel(v.id)}`}</small></span>
              {unlocked(v.id) && <button className="btn secondary small" style={{ marginLeft: 'auto' }} onClick={() => previewVoice(v.id)}><Icon name="play" size={13} /> Preview</button>}
            </div>)}
          </div>
        </>}

        {view === 'settings' && <>
          <h1 className="page-title">Settings</h1>
          <form className="card form" onSubmit={async e => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const np: Prefs = { ...prefs, name: String(fd.get('name') || 'Reader'), dailyGoalMin: Number(fd.get('goal')), speed: Number(fd.get('speed')), textScale: Number(fd.get('textSize')), recallOn: !!fd.get('recall'), demo: !!fd.get('demo'), onboardingDone: true };
            persistPrefs(np);
            await api('/api/me', { method: 'PATCH', body: JSON.stringify({ language: np.language, voice_id: np.voice, speed: np.speed, daily_goal_min: np.dailyGoalMin, recall_on: np.recallOn }) }).catch(() => {});
            showToast('Settings saved.');
          }}>
            <label>Display name <input name="name" type="text" defaultValue={prefs.name} /></label>
            <label>Daily goal <select name="goal" defaultValue={String(prefs.dailyGoalMin)}><option>5</option><option>10</option><option>20</option><option>30</option></select> minutes</label>
            <label>Speed <select name="speed" defaultValue={String(prefs.speed)}><option>0.8</option><option>1</option><option>1.2</option><option>1.5</option></select></label>
            <label>Text size <select name="textSize" defaultValue={String(prefs.textScale)}><option value="1">Standard</option><option value="1.15">Large</option><option value="1.35">Extra large</option></select></label>
            <label className="check"><input type="checkbox" name="recall" defaultChecked={prefs.recallOn} /> Recall check after a session</label>
            <label className="check"><input type="checkbox" name="demo" defaultChecked={prefs.demo} /> Preview all voices (demo switch for judges)</label>
            <button className="btn primary" type="submit">Save settings</button>
            <p className="fine">Listening allowance today: <strong>{allowance}</strong> (Basic voice is unlimited). Your file stays on this device; sentences you listen to are sent to Sarvam to create audio, and scanned pages you open are sent to Sarvam to read the text.</p>
            {supabaseConfigured()
              ? <button className="btn secondary" type="button" onClick={async () => { await browserSupabase()?.auth.signOut(); setUserId('guest'); setUserEmail(''); showToast('Signed out. Books stay on this device.'); }}>Sign out</button>
              : <button className="btn secondary" type="button" onClick={googleSignIn}>Continue with Google</button>}
            <button className="btn danger-ghost" type="button" onClick={clearData}>Remove my books &amp; progress from this device</button>
          </form>
        </>}

        {view === 'reader' && current && <>
          <div className="reader-top">
            <button className="btn secondary small" onClick={() => { stop(); void savePos(current, chapterIdx, sentIdx); show('library' as View); }}>← Library</button>
            <div className="reader-title"><strong>{current.title}</strong><span className="muted">{current.format.toUpperCase()} · {current.chapters.length} chapter(s) · ~{Math.max(1, Math.round(current.chapters.flatMap(c => c.sentences).reduce((a, s) => a + s.text.length, 0) / DUR_HINT))} min listening</span></div>
            <select aria-label="Chapter" value={chapterIdx} onChange={e => { stop(); setChapterIdx(+e.target.value); setSentIdx(0); }}>
              {current.chapters.map((c, i) => <option key={c.id} value={i}>{c.title}</option>)}
            </select>
          </div>
          {!!(current.pendingPages?.length) && <div className="card">
            <strong>Scanned pages</strong>
            <p className="muted">{current.pendingPages.length} page(s) are scans. We read each one only when you reach it (Sarvam Document AI, needs a key):</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {current.pendingPages.map(p => <button key={p} className="btn secondary small" disabled={ocrBusy === p} onClick={() => void ocrPage(p)}>{ocrBusy === p ? 'Reading…' : `Read scanned page ${p}`}</button>)}
            </div>
          </div>}
          <div className="reader-layout">
            <article className="reader-body card">
              <div className="reader-text">
                {sentences.map((s, i) => (
                  <span key={s.id} tabIndex={0} className={`sent ${playing && sentIdx === i ? 'current' : ''}`}
                    ref={el => { if (playing && sentIdx === i && el) el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}
                    onClick={() => void playFrom(current, chapterIdx, i)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void playFrom(current, chapterIdx, i); } }}>{s.text} </span>
                ))}
                {!sentences.length && <p className="muted">No text yet — if this is a scan, use “Read scanned page” above.</p>}
              </div>
            </article>
            <aside className="reader-side" aria-hidden="true"><div className="side-portrait"><Icon name="flower" size={44} /></div><p>{voiceById(prefs.voice).short} is listening with you.</p></aside>
          </div>
          <div className="player card">
            <button className="round" aria-label="Previous sentence" onClick={() => void playFrom(current, chapterIdx, Math.max(0, sentIdx - 1))}><Icon name="skipBack" size={19} /></button>
            <button className="round play big" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>{playing ? <Icon name="pause" size={22} /> : <Icon name="play" size={22} />}</button>
            <button className="round" aria-label="Next sentence" onClick={() => void playFrom(current, chapterIdx, Math.min(sentIdx + 1, sentences.length - 1))}><Icon name="skipFwd" size={19} /></button>
            <div className="track grow"><span style={{ width: `${sentences.length ? (sentIdx + 1) / sentences.length * 100 : 0}%` }} /></div>
            <span className="time">{fmtTime(doneChars / DUR_HINT * 60)} / ~{fmtTime(totalChars / DUR_HINT * 60)} · ~{Math.max(0, Math.round((totalChars - doneChars) / DUR_HINT))} min left</span>
            <label>Speed <select value={String(prefs.speed)} onChange={e => { const sp = +e.target.value; persistPrefs({ ...prefs, speed: sp }); if (playing) void playFrom(current, chapterIdx, sentIdx); }}><option>0.8</option><option>1</option><option>1.2</option><option>1.5</option></select></label>
            <select aria-label="Voice" value={prefs.voice} onChange={e => { if (unlocked(e.target.value)) { persistPrefs({ ...prefs, voice: e.target.value }); if (playing) void playFrom(current, chapterIdx, sentIdx); } }}>
              {VOICES.map(v => <option key={v.id} value={v.id} disabled={!unlocked(v.id)}>{v.short}{unlocked(v.id) ? '' : ' 🔒'}</option>)}
            </select>
            <button className="btn secondary small" onClick={() => void openRecall()}><Icon name="sparkle" size={14} /> Recall check</button>
            <button className="btn primary small" onClick={() => { stop(); void savePos(current, chapterIdx, sentIdx); showToast(`Done for today · ${Math.floor(stats.days[today()] || 0)} of ${prefs.dailyGoalMin} minutes`); show('home'); }}>Done for today</button>
          </div>
          <p className="fine">Basic voice (browser) is free and unlimited. When SARVAM_API_KEY is set on the server, playback uses Sarvam Bulbul per-sentence — pay only for what is heard, replays are cached free. Keys: Space play/pause, ←/→ sentence.</p>
        </>}
      </main>

      {navOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}

      <nav className="bottom-nav" aria-label="Mobile">
        {([['home', 'home', 'Home'], ['library', 'book', 'Library'], ['rewards', 'gift', 'Rewards'], ['settings', 'settings', 'Settings']] as [View, 'home' | 'book' | 'gift' | 'settings', string][]).map(([v, icon, label]) => (
          <button key={v} className={view === v ? 'active' : ''} onClick={() => show(v)}><Icon name={icon} size={20} /><span>{label}</span></button>
        ))}
      </nav>

      {showOnboarding && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="obTitle">
        <div className="modal-card">
          <h2 id="obTitle">Welcome to {APP_NAME}</h2>
          <p className="muted">Three quick choices — all skippable, all editable in Settings.</p>
          <form onSubmit={e => { e.preventDefault(); const fd = new FormData(e.currentTarget); persistPrefs({ ...prefs, name: String(fd.get('name') || prefs.name), voice: String(fd.get('voice')), dailyGoalMin: Number(fd.get('goal')), onboardingDone: true }); setShowOnboarding(false); showToast('You’re all set. Try the sample chapter!'); }}>
            <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginBottom: 10 }}>What should we call you? <input name="name" type="text" defaultValue={prefs.name} /></label>
            <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginBottom: 10 }}>Who should read to you?
              <select name="voice" defaultValue={prefs.voice}>{VOICES.slice(0, 2).map(v => <option key={v.id} value={v.id}>{v.name} — {v.desc}</option>)}</select></label>
            <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginBottom: 10 }}>How much do you want to read each day?
              <select name="goal" defaultValue={String(prefs.dailyGoalMin)}><option>5</option><option>10</option><option>20</option><option>30</option></select> minutes</label>
            <div className="modal-actions" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn secondary" onClick={() => { persistPrefs({ ...prefs, onboardingDone: true }); setShowOnboarding(false); }}>Skip</button>
              <button className="btn primary" type="submit">Start reading</button>
            </div>
          </form>
          <button className="btn secondary small" onClick={googleSignIn} style={{ marginTop: 8 }}>Continue with Google</button>
          <p className="fine">Your books stay on this device. We only send the sentences you listen to, so they can be voiced.</p>
        </div>
      </div>}

      {recallQs && <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-card">
          <h2>Remember this?</h2>
          <p className="muted">Three quick questions from what you just heard. Wrong answers are never punished.</p>
          {recallIdx < recallQs.length ? <>
            <p className="muted">Question {recallIdx + 1} of {recallQs.length}</p>
            <p style={{ fontSize: '1.1rem' }}>{recallQs[recallIdx].q}</p>
            {recallQs[recallIdx].options.map(o => {
              const picked = (recallQs[recallIdx] as any)._picked;
              const cls = picked ? (o === recallQs[recallIdx].answer ? 'opt right' : o === picked ? 'opt wrong' : 'opt') : 'opt';
              return <button key={o} className={cls} disabled={!!picked} onClick={() => { (recallQs[recallIdx] as any)._picked = o; setRecallQs([...recallQs]); answerRecall(o, recallQs[recallIdx].answer); }}>{o}</button>;
            })}
          </> : <>
            <p><strong>{recallScore} of {recallQs.length} correct.</strong> Hearing that part again is free (cached).</p>
          </>}
          <div className="modal-actions"><button className="btn secondary" onClick={() => setRecallQs(null)}>Close</button></div>
        </div>
      </div>}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
