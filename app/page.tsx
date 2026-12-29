'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, listBooks } from '@/lib/db';
import { fileToBook, renderPdfPageJpeg, sampleBook, ExtractError } from '@/lib/extract/extract';
import { cleanText, splitSentences, uid } from '@/lib/extract/cleanup';
import { fetchTts, fetchSampleAudio, speakSentence, prefetchOneAhead, pickBrowserVoice, browserPitch, setPlayerVolume, storageBytes, type SpeakHandle } from '@/lib/player';
import { UI_LANGS, translate, isUiLang, type UiLang } from '@/lib/i18n';
import { api, authIdentity, browserSupabase, restoreBrowserSession, supabaseConfigured, type AuthIdentity } from '@/lib/supabase-browser';
import { VOICES, voiceById } from '@/lib/voices';
import { LANG_ORDER, langToUi } from '@/lib/sample-texts';
import type { Book, LangCode, Prefs } from '@/lib/types';
import { DEFAULT_PREFS } from '@/lib/types';
import { APP_NAME } from '@/lib/brand';
import Icon, { GoogleG } from '@/components/icons';

type View = 'landing' | 'home' | 'library' | 'achievements' | 'rewards' | 'settings' | 'reader';

// Google sign-in action: official G logo + label. In the navbar the label is
// responsive — "Sign in" below 640px, "Continue with Google" from 640px up
// (CSS .g-short/.g-full in globals.css). Same OAuth handler in every spot.
function GoogleSignInButton({ onClick, navbar = false, className = '', style }: { onClick: () => void; navbar?: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <button type="button" className={`btn secondary google-btn${navbar ? ' google-nav' : ''}${className ? ` ${className}` : ''}`} style={style} onClick={onClick}>
      <GoogleG size={18} />
      {navbar
        ? <><span className="g-short">Sign in</span><span className="g-full">Continue with Google</span></>
        : <span>Continue with Google</span>}
    </button>
  );
}
// Hero character art (transparent PNGs in public/characters): the girl pairs
// with every female voice, the boy with every male voice. Both images are
// rendered and cross-faded so switching voices never shows a broken/blank slot.
function HeroCharacterArt({ voiceId, className = '' }: { voiceId: string; className?: string }) {
  const voice = voiceById(voiceId);
  const female = voice.gender !== 'male';
  return (
    <div className={`hero-art hero-character ${female ? 'is-female' : 'is-male'}${className ? ` ${className}` : ''}`} role="img" aria-label={`${voice.name} character artwork`}>
      <span className="hero-art-empty hero-art-fallback" aria-hidden="true" />
      <img className="hero-character-img" src="/characters/girl.png" alt="" width="640" height="636" loading={female ? 'eager' : 'lazy'} decoding="async" fetchPriority={female ? 'high' : 'auto'} />
      <img className="hero-character-img" src="/characters/boy.png" alt="" width="640" height="624" loading={female ? 'lazy' : 'eager'} decoding="async" fetchPriority={female ? 'auto' : 'high'} />
    </div>
  );
}

// Wordmark with enlarged crimson initials (R·M·B) as a design highlight.
function BrandName() {
  return (
    <span className="brand-name" aria-label={APP_NAME}>
      <span aria-hidden="true">{APP_NAME.split(' ').map((w, i) => (<span key={i}>{i > 0 ? ' ' : ''}<span className="brand-initial">{w.charAt(0)}</span>{w.slice(1)}</span>))}</span>
    </span>
  );
}

interface Stats { totalMinutes: number; totalSentences: number; xp: number; recallCorrect: number; finished: boolean; days: Record<string, number>; heard: Record<string, 1>; chapterXp?: Record<string, 1>; nightDates?: Record<string, 1>; finishedBooks?: Record<string, 1>; goalXpDays?: Record<string, 1>; }
const emptyStats = (): Stats => ({ totalMinutes: 0, totalSentences: 0, xp: 0, recallCorrect: 0, finished: false, days: {}, heard: {}, chapterXp: {}, nightDates: {}, finishedBooks: {}, goalXpDays: {} });
const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => fmtDate(new Date());
const fmtTime = (s: number) => { s = Math.round(Math.max(0, s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const DUR_HINT = 900;
/** B-07: activity dedupe id — a hash of the sentence, never the book text itself. */
const sectionHash = (t: string) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return 's' + (h >>> 0).toString(36); };

const ACH = [
  { id: 'first', icon: 'book' as const, name: 'First Page', rule: 'Play your first sentence', max: 1, prog: (s: Stats, goal?: number) => Math.min(s.totalSentences, 1) },
  { id: 'bookworm', icon: 'trophy' as const, name: 'Bookworm', rule: '60 total minutes listened', max: 60, prog: (s: Stats, goal?: number) => Math.min(Math.floor(s.totalMinutes), 60) },
  { id: 'finisher', icon: 'cap' as const, name: 'Finisher', rule: 'Finish a book', max: 1, prog: (s: Stats, goal?: number) => (s.finished ? 1 : 0) },
  { id: 'memory', icon: 'star' as const, name: 'Good Memory', rule: '10 recall answers correct', max: 10, prog: (s: Stats, goal?: number) => Math.min(s.recallCorrect, 10) },
  { id: 'seven', icon: 'flame' as const, name: 'Seven Days', rule: '7-day streak (goal met)', max: 7, prog: (s: Stats, goal?: number) => Math.min(longestStreak(s.days, goal || 5), 7) },
  { id: 'nightowl', icon: 'sparkle' as const, name: 'Night Owl', rule: 'Listen on 5 nights', max: 5, prog: (s: Stats) => Math.min(Object.keys(s.nightDates || {}).length, 5) },
];
/** E-02: streak days must meet the daily goal; one missed day can be bridged by a freeze (reusable after 7+ days). Mirrors lib/server/state.ts. */
function longestStreak(days: Record<string, number>, goalMin = 5) {
  const qualified = Object.keys(days).filter(k => (days[k] || 0) >= goalMin).sort();
  let best = 0, cur = 0, prev: Date | null = null, lastFreeze = -Infinity;
  for (const k of qualified) {
    const d = new Date(k + 'T00:00:00');
    if (!prev) cur = 1;
    else { const gap = (d.getTime() - prev.getTime()) / 864e5; if (gap === 1) cur += 1; else if (gap === 2 && d.getTime() - lastFreeze >= 7 * 864e5) { cur += 1; lastFreeze = d.getTime(); } else cur = 1; }
    best = Math.max(best, cur); prev = d;
  }
  return best;
}
function currentStreak(days: Record<string, number>, goalMin = 5) {
  // FUNC-011: today may still be pending; one missed day after a run bridges
  // (freeze) instead of resetting the streak to 0.
  const qualifies = (d: Date) => (days[fmtDate(d)] || 0) >= goalMin;
  let n = 0; let started = false; let freezeUsed = false;
  const d = new Date();
  for (let guard = 0; guard < 3660; guard++) {
    if (qualifies(d)) { n++; started = true; }
    else if (!started) { /* today not yet at goal — keep looking back */ }
    else if (!freezeUsed) { freezeUsed = true; }
    else break;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export default function Page() {
  const [view, setView] = useState<View>('home');
  const [books, setBooks] = useState<Book[]>([]);
  const [current, setCurrent] = useState<Book | null>(null);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [sentIdx, setSentIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const prefsRef = useRef(prefs); prefsRef.current = prefs; // stable read inside player callbacks
  const userIdRef = useRef('guest'); // B-09: per-user storage keys follow the signed-in user
  const [stats, setStats] = useState<Stats>(emptyStats);
  const statsRef = useRef(stats); statsRef.current = stats; // ARCH-002: compute outside updaters from the live value
  const [toast, setToast] = useState('');
  const [uploadState, setUploadState] = useState<{ text: string; ratio: number } | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [allowance, setAllowance] = useState<string>('about 9 minutes of character voice');
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [recallQs, setRecallQs] = useState<{ q: string; options: string[]; answer: string; sentence?: string; explanation?: string; sourceIndex?: number }[] | null>(null);
  const [recallIdx, setRecallIdx] = useState(0);
  const [recallScore, setRecallScore] = useState(0);
  const [ocrBusy, setOcrBusy] = useState<number | null>(null);
  const [sort, setSort] = useState<'recent' | 'title'>('recent');
  const [navOpen, setNavOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [userId, setUserId] = useState('guest');
  const [authIdentityState, setAuthIdentityState] = useState<AuthIdentity | null>(null);
  const userEmail = authIdentityState?.email || '';
  const [toastKind, setToastKind] = useState<'info' | 'error'>('info');
  const [preparing, setPreparing] = useState(false);
  const [srAnnounce, setSrAnnounce] = useState(''); // §6: polite SR announcements of sentence changes
  const [playerExpanded, setPlayerExpanded] = useState(false); // mobile: secondary controls collapsed by default
  const [failedSent, setFailedSent] = useState(-1);
  const [voiceMode, setVoiceMode] = useState<'sarvam' | 'basic'>('basic');
  const [hasStarted, setHasStarted] = useState(false);
  const [userScrolled, setUserScrolled] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [showAllVoices, setShowAllVoices] = useState(false);
  const [unlockToast, setUnlockToast] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; confirmLabel: string; onConfirm: () => void | Promise<void> } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [petals, setPetals] = useState<number[]>([]);
  const [pendingBook, setPendingBook] = useState<Book | null>(null);
  const [pendingTitle, setPendingTitle] = useState('');
  const [obVoice, setObVoice] = useState('sakura');
  const [obName, setObName] = useState('');
  const [storageMb, setStorageMb] = useState<number | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [delText, setDelText] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const userScrolledRef = useRef(false);
  const landingSeenRef = useRef(false);
  const prevUnlockedRef = useRef<Set<string> | null>(null);

  const handleRef = useRef<SpeakHandle | null>(null);
  const speakStartRef = useRef(0); // E-08: adjusted on resume so paused time isn't credited
  const pausedAtRef = useRef(0);
  const tokenRef = useRef(0);
  const secAccRef = useRef(0);
  const heardSessionRef = useRef<Set<string>>(new Set());
  const heardByChapterRef = useRef<Map<string, Set<string>>>(new Map()); // FUNC-008: recall heard text scoped per book+chapter
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null); // F-08: cancel extraction

  const showToast = useCallback((m: string, kind: 'info' | 'error' = 'info') => {
    setToast(m); setToastKind(kind);
    if (toastT.current) clearTimeout(toastT.current);
    if (kind === 'info') toastT.current = setTimeout(() => setToast(''), 4000);
  }, []);

  // Custom confirm dialog (replaces native confirm()): shared modal below.
  const askConfirm = (opts: { title: string; message: string; confirmLabel: string; onConfirm: () => void | Promise<void> }) => setConfirmState(opts);

  // Navbar profile dropdown: close on outside click / Escape.
  useEffect(() => {
    if (!profileOpen) return;
    const onDown = (e: MouseEvent) => { if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setProfileOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [profileOpen]);

  const signOutAccount = async () => {
    // Always clear local identity even if the server logout call fails —
    // a stuck authenticated UI after a failed network call is a dead end.
    try { await browserSupabase()?.auth.signOut(); } catch {}
    userIdRef.current = 'guest'; setUserId('guest'); setAuthIdentityState(null);
    loadUserLocal('guest'); void refreshBooks('guest');
    showToast('Signed out. Books stay on this device.');
  };

  // Unlock-moment chime (design.md §14: only on user tap). Synthesized with
  // WebAudio — no audio asset to ship; respects the volume setting.
  const playChime = () => {
    try {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      const vol = (prefsRef.current.volume ?? 1) * 0.16;
      const now = ctx.currentTime;
      [1318.51, 1760].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, now + i * 0.09);
        gain.gain.linearRampToValueAtTime(vol, now + i * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.55);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.6);
      });
      setTimeout(() => void ctx.close().catch(() => {}), 1200);
    } catch {}
  };

  // B-09: prefs/stats keyed by user so a second account on this device doesn't inherit the first's.
  const persistStats = useCallback((s: Stats, goal?: number) => { setStats(s); try { localStorage.setItem(`readora-stats:${userIdRef.current}`, JSON.stringify(s)); } catch {} }, []);
  const persistPrefs = useCallback((p: Prefs) => {
    // Voice-switch fix: update the live ref synchronously so an immediate
    // playFrom() restart (reader voice/speed change) sees the new values,
    // not the pre-render closure. Also normalize legacy voice ids.
    p = { ...p, voice: voiceById(p.voice).id };
    prefsRef.current = p;
    setPrefs(p);
    try { localStorage.setItem(`readora-prefs:${userIdRef.current}`, JSON.stringify(p)); } catch {}
  }, []);
  const loadUserLocal = useCallback((uid: string) => {
    // SEC-003: reset to defaults first so a new identity never inherits the
    // previous identity's in-memory prefs/stats (and then saves them as its own).
    setPrefs({ ...DEFAULT_PREFS }); setStats(emptyStats());
    try {
      const p = JSON.parse(localStorage.getItem(`readora-prefs:${uid}`) || 'null');
      if (p) {
        const merged: Prefs = { ...DEFAULT_PREFS, ...p };
        // One-time migration: Small (0.85) is now the default text size in every
        // UI language. Existing untouched Standard (1) prefs migrate once; an
        // explicit Large choice is respected; later explicit choices stick.
        if (!merged.smallDefaultMigrated) {
          if (!p.textScale || Number(p.textScale) === 1) merged.textScale = 0.85;
          merged.smallDefaultMigrated = true;
          try { localStorage.setItem(`readora-prefs:${uid}`, JSON.stringify(merged)); } catch {}
        }
        setPrefs(merged);
      }
    } catch {}
    try { const s = JSON.parse(localStorage.getItem(`readora-stats:${uid}`) || 'null'); if (s) setStats({ ...emptyStats(), ...s }); } catch {}
  }, []);

  // Settings apply immediately on change — no Save button, no extra clicks.
  const applyPrefs = (patch: Partial<Prefs>) => {
    const np: Prefs = { ...prefs, ...patch, onboardingDone: true };
    persistPrefs(np);
    void api('/api/me', { method: 'PATCH', body: JSON.stringify({ language: np.language, voice_id: np.voice, speed: np.speed, daily_goal_min: np.dailyGoalMin, recall_on: np.recallOn, continuous: np.continuous, sample_narrator: np.sampleNarrator }) }).catch(() => {});
  };

  const unlocked = useCallback((vId: string) => {
    const v = voiceById(vId);
    if (prefs.demo) return true;
    if (v.unlockMin) return stats.totalMinutes >= v.unlockMin;
    if (v.unlockDays) return longestStreak(stats.days, prefs.dailyGoalMin) >= v.unlockDays;
    if (v.minRecall) return stats.recallCorrect >= v.minRecall;
    return true;
  }, [prefs.demo, stats]);
  const unlockLabel = (vId: string) => {
    const v = voiceById(vId);
    if (v.unlockMin) return `${Math.floor(stats.totalMinutes)} of ${v.unlockMin} minutes`;
    if (v.unlockDays) return `${longestStreak(stats.days, prefs.dailyGoalMin)} of ${v.unlockDays}-day streak`;
    if (v.minRecall) return `${stats.recallCorrect} of ${v.minRecall} recall answers`;
    return '';
  };

  const booksRef = useRef<Book[]>([]);
  const refreshBooks = useCallback(async (uidv: string) => { const rows = await listBooks(uidv); booksRef.current = rows; setBooks(rows); }, []);

  // D-18: hash routing — view/book in the URL so Back, refresh and deep links work.
  const syncHash = useCallback((v: View, bookId?: string, push = false) => {
    const h = v === 'reader' && bookId ? `#/read/${bookId}` : v === 'landing' || v === 'home' ? '#/' : `#/${v}`;
    // UI-002: user navigation pushes a history entry so Back returns inside the app.
    try { if (push) history.pushState(null, '', h); else history.replaceState(null, '', h); } catch {}
  }, []);
  const applyHash = useCallback(async () => {
    const m = location.hash.match(/^#\/read\/(.+)$/);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const found = id === 'sample' ? sampleBook() : booksRef.current.find(b => b.id === id);
      if (found) { void openBook(found); return; }
    }
    const v = location.hash.replace('#/', '').split('/')[0].split('?')[0];
    if (!v) { setView('home'); return; }
    if ((['landing', 'home', 'library', 'achievements', 'rewards', 'settings'] as View[]).includes(v as View)) setView(v as View);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const onPop = () => void applyHash();
    window.addEventListener('popstate', onPop);
    // Apply a deep-linked view (#/home, #/library, …) on first load too —
    // popstate alone never fires for the URL the page was opened with.
    void applyHash();
    return () => window.removeEventListener('popstate', onPop);
  }, [applyHash]);

  // init: prefs/stats, session, books, allowance probe
  useEffect(() => {
    let authCleanup: (() => void) | null = null;
    // Legacy unkeyed keys migrate to the guest bucket on first load.
    try {
      for (const k of ['prefs', 'stats'] as const) {
        const legacy = localStorage.getItem(`readora-${k}`);
        if (legacy && !localStorage.getItem(`readora-${k}:guest`)) localStorage.setItem(`readora-${k}:guest`, legacy);
      }
    } catch {}
    loadUserLocal('guest');
    setPrefsLoaded(true);
    (async () => {
      const sb = browserSupabase();
      let resolvedUid = 'guest';
      if (sb) {
        // Supabase has already established PKCE state by this point. Restore the
        // persisted browser session before subscribing to auth changes.
        const initialIdentity = await restoreBrowserSession();
        if (initialIdentity) {
          resolvedUid = initialIdentity.id;
          userIdRef.current = resolvedUid;
          setUserId(resolvedUid);
          setAuthIdentityState(initialIdentity);
          loadUserLocal(resolvedUid);

          // Callback reached the app successfully; remove any stale auth_error
          // from the hash query (our router lives in the hash: #/?auth_error=…).
          const hash = window.location.hash;
          const qIndex = hash.indexOf('?');
          if (qIndex >= 0) {
            const params = new URLSearchParams(hash.slice(qIndex + 1));
            if (params.has('auth_error')) {
              params.delete('auth_error');
              const qs = params.toString();
              const cleanHash = hash.slice(0, qIndex) + (qs ? `?${qs}` : '');
              history.replaceState(history.state, '', window.location.pathname + cleanHash);
            }
          }
        } else {
          const hashParams = new URLSearchParams((window.location.hash.split('?')[1] || ''));
          if (hashParams.has('auth_error') || new URL(window.location.href).searchParams.has('auth_error')) {
            showToast('Google sign-in could not be completed. Please try again.', 'error');
          }
        }
        const { data: authSubscription } = sb.auth.onAuthStateChange((_event, session) => {
          const identity = authIdentity(session?.user);
          if (identity) {
            userIdRef.current = identity.id;
            setUserId(identity.id);
            setAuthIdentityState(identity);
            loadUserLocal(identity.id);
            void refreshBooks(identity.id);
          } else {
            userIdRef.current = 'guest';
            setUserId('guest');
            setAuthIdentityState(null);
            loadUserLocal('guest');
            void refreshBooks('guest');
          }
        });
        authCleanup = () => authSubscription.subscription.unsubscribe();
      }
      await refreshBooks(resolvedUid); // B-09: not the stale 'guest' state closure
      if (location.hash.startsWith('#/read/')) void applyHash(); // D-18: deep link into a book
      try {
        const r = await api('/api/me'); const d = await r.json();
        if (d.allowance) setAllowance(`about ${d.allowance.remainingMinutes} minutes of character voice left today`);
        if (d.user?.id && d.user.id !== 'guest') setUserId(d.user.id);
        // SRV-007: sync durable preferences/progress instead of ignoring server data.
        const pr = d.preferences?.preferences;
        if (pr) applyPrefs({
          language: (LANG_ORDER as string[]).includes(pr.language) ? (pr.language as LangCode) : prefsRef.current.language,
          sampleNarrator: pr.sample_narrator === 'male' ? 'male' : 'female',
          voice: typeof pr.voice_id === 'string' ? pr.voice_id : prefsRef.current.voice,
          speed: typeof pr.speed === 'number' ? pr.speed : prefsRef.current.speed,
          dailyGoalMin: typeof pr.daily_goal_min === 'number' ? pr.daily_goal_min : prefsRef.current.dailyGoalMin,
          recallOn: typeof pr.recall_on === 'boolean' ? pr.recall_on : prefsRef.current.recallOn,
        });
        if (d.state) {
          setStats(prev => ({
            ...prev,
            totalMinutes: Math.max(prev.totalMinutes, Number(d.state.totalMinutes || 0)),
            recallCorrect: Math.max(prev.recallCorrect, Number(d.state.recallCorrect || 0)),
            days: { ...d.state.days, ...prev.days },
          }));
        }
      } catch {}
    })();
    let warm: (() => void) | null = null;
    if ('speechSynthesis' in window) {
      speechSynthesis.getVoices();
      warm = () => speechSynthesis.getVoices();
      speechSynthesis.addEventListener('voiceschanged', warm);
    }
    return () => {
      authCleanup?.();
      if (warm) speechSynthesis.removeEventListener('voiceschanged', warm);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // §6: return focus to the trigger when a modal closes.
  const lastFocusRef = useRef<Element | null>(null);
  useEffect(() => {
    if ((recallQs || showOnboarding || confirmState) && !lastFocusRef.current) lastFocusRef.current = document.activeElement;
    if (!recallQs && !showOnboarding && !confirmState && lastFocusRef.current) {
      (lastFocusRef.current as HTMLElement | null)?.focus?.();
      lastFocusRef.current = null;
    }
  }, [recallQs, showOnboarding, confirmState]);

  // Returning and first-time users enter the dashboard (design.md screenshot 2).
  // The onboarding modal is shown after entering the app, not by replacing the
  // dashboard shell with a separate full-screen landing view.
  useEffect(() => { if (prefsLoaded && prefs.onboardingDone === false && view === 'home') { const t = setTimeout(() => setShowOnboarding(true), 600); return () => clearTimeout(t); } }, [prefsLoaded, prefs.onboardingDone, view]);
  useEffect(() => { document.documentElement.style.setProperty('--read-scale', String(prefs.textScale)); }, [prefs.textScale]);
  useEffect(() => { document.documentElement.lang = isUiLang(prefs.uiLanguage || 'en') ? prefs.uiLanguage : 'en'; }, [prefs.uiLanguage]);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setIsDark(prefs.theme === 'dark' || (prefs.theme === 'system' && mq.matches));
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [prefs.theme]);
  useEffect(() => { document.documentElement.style.setProperty('--read-font', prefs.readingFont === 'sans' ? '"Atkinson Hyperlegible", "Noto Serif Devanagari", system-ui, sans-serif' : '"Source Serif 4", "Noto Serif Devanagari", Georgia, serif'); }, [prefs.readingFont]);
  useEffect(() => { document.documentElement.dataset.motion = prefs.reduceMotion ? 'reduced' : 'full'; }, [prefs.reduceMotion]);
  useEffect(() => { setPlayerVolume(prefs.volume ?? 1); }, [prefs.volume]);
  useEffect(() => {
    const apply = () => { document.documentElement.dataset.theme = (prefs.theme === 'dark' || (prefs.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)) ? 'dark' : 'light'; };
    apply();
    if (prefs.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [prefs.theme]);
  useEffect(() => { if (view === 'settings') storageBytes(userId).then(b => setStorageMb(b / 1048576)).catch(() => setStorageMb(0)); }, [view, userId]);
  // Unlock moment: toast at the next pause (design.md 4/14), tap to preview.
  useEffect(() => {
    const now = new Set(VOICES.filter(v => unlocked(v.id)).map(v => v.id));
    const prev = prevUnlockedRef.current;
    // FUNC-018: initialize from the first settled state; only queue voices unlocked
    // after this session, and never announce existing earned voices on every load.
    if (!prev) { prevUnlockedRef.current = now; return; }
    prevUnlockedRef.current = now;
    const fresh = VOICES.find(v => now.has(v.id) && !prev.has(v.id));
    if (fresh && !playing) setUnlockToast(fresh.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, playing]);
  useEffect(() => { if (!unlockToast) return; const t = setTimeout(() => setUnlockToast(null), 10000); return () => clearTimeout(t); }, [unlockToast]);

  const googleSignIn = async () => {
    // B-09: common sign-in failure states (design §5).
    if (!navigator.onLine) { showToast("You're offline. Connect to sign in.", 'error'); return; }
    if (/Instagram|FBAN|FBAV|MicroMessenger|Line\//i.test(navigator.userAgent)) {
      showToast('Open this page in Chrome or Safari to sign in — in-app browsers often block Google sign-in.', 'error'); return;
    }
    const sb = browserSupabase();
    if (!sb) { showToast('Google sign-in is not configured yet — continuing as guest (books stay on this device).'); return; }
    // Use one PKCE flow end-to-end. Supabase stores the verifier, redirects
    // to the callback route, and exchanges the authorization code there.
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/auth/callback',
        scopes: 'openid email profile',
        skipBrowserRedirect: false,
      },
    });
    if (error) { showToast('Could not start Google sign-in. Try again.'); return; }
  };

  /* ---------- player ---------- */
  const stop = useCallback((clearPlaying = true) => {
    tokenRef.current++;
    handleRef.current?.stop(); handleRef.current = null;
    setPreparing(false);
    if (clearPlaying) setPlaying(false);
  }, []);

  const savePos = useCallback(async (book: Book, ci: number, si: number) => {
    // FUNC-001: never put() a possibly file-less list row back — it would erase
    // the stored original file. Position lives in `positions`; patch fields only.
    book.pos = { chapter: ci, sentence: si }; book.lastOpened = Date.now();
    if (book.id !== 'sample') await db.books.update(book.id, { pos: book.pos, lastOpened: book.lastOpened }).catch(() => {});
    await db.positions.put({ bookId: book.id, userId, chapter: ci, sentence: si, updatedAt: Date.now() }).catch(() => {});
  }, [userId]);

  const playFrom = useCallback(async (book: Book, ci: number, si: number) => {
    stop(false);
    const token = ++tokenRef.current;
    setCurrent(book); setChapterIdx(ci); setSentIdx(si); setPlaying(true); setHasStarted(true); setPreparing(true); setFailedSent(-1);
    // E-06 Night Owl: one night session per night-date (evening + after-midnight = same night).
    { const now = new Date(); const h = now.getHours();
      if (h >= 22 || h < 4) { const nd = fmtDate(new Date(now.getTime() - 12 * 3600e3));
        setStats(prev => prev.nightDates?.[nd] ? prev : (() => { const ns = { ...prev, nightDates: { ...(prev.nightDates || {}), [nd]: 1 as const } }; persistStats(ns); return ns; })());
      } }
    void savePos(book, ci, si);
    const sents = book.chapters[ci]?.sentences || [];
    setSrAnnounce(sents.length ? `${book.chapters[ci]?.title || 'Chapter'}, sentence ${Math.min(si + 1, sents.length)} of ${sents.length}` : '');
    if (si >= sents.length) { setPreparing(false); setPlaying(false); finishChapter(book, ci); return; }
    // FUNC-002: read live prefs via ref — playFrom recurses per sentence with a
    // stale closure otherwise, so voice/speed changes were ignored mid-playback.
    const livePrefs = prefsRef.current;
    const voice = voiceById(livePrefs.voice);
    const sent = sents[si];
    // prefetch exactly one ahead (plan.md 10.1.3) — sample uses static clips, no paid prefetch
    if (book.id !== 'sample') prefetchOneAhead(userId, sents[si + 1]?.text, voice, sent.lang, livePrefs.demo);
    // SRV-001: sample book plays pre-generated Sarvam clips (works for guests, no API cost)
    const sampleBlob = book.id === 'sample' ? await fetchSampleAudio(livePrefs.language, livePrefs.sampleNarrator, si).catch(() => null) : null;
    const tts = sampleBlob
      ? { blob: sampleBlob, status: 200 }
      : await fetchTts(userId, sent.text, voice, sent.lang, livePrefs.demo).catch(() => ({ blob: null, status: 0 } as { blob: Blob | null; status: number; message?: string }));
    if (token !== tokenRef.current) return;
    setPreparing(false);
    const blob = tts.blob;
    setVoiceMode(blob ? 'sarvam' : 'basic');
    if (!blob && tts.status === 429) showToast(tts.message || "You've used today's listening time. Already-played parts still work.", 'error');
    else if (!blob && tts.status === 401) showToast(tts.message || 'Session expired. Sign in again to use character voices.', 'error');
    if (!blob && !('speechSynthesis' in window)) { setFailedSent(si); setPlaying(false); showToast("Couldn't voice this sentence. Retry.", 'error'); return; }
    speakStartRef.current = Date.now(); // E-01: credit real playback time, not char estimate
    handleRef.current = speakSentence({
      blob, text: sent.text, voice, speed: prefsRef.current.speed, lang: sent.lang,
      onError: () => {
        if (token !== tokenRef.current) return;
        handleRef.current = null; setPlaying(false); setPreparing(false); setFailedSent(si);
        showToast("Couldn't voice this sentence. Tap it to retry.", 'error');
      },
      onEnd: () => {
        if (token !== tokenRef.current) return;
        handleRef.current = null;
        const estSec = sent.text.length / DUR_HINT * 60 / (prefsRef.current.speed || 1);
        const playedSec = Math.min(Math.max(0, (Date.now() - speakStartRef.current) / 1000), estSec * 1.6 + 3);
        markHeard(sent.text, playedSec, book.id, ci);
        setStats(prev => { const ns = { ...prev, totalSentences: prev.totalSentences + 1 }; persistStats(ns); return ns; });
        const next = si + 1;
        if (next >= sents.length) {
          if (prefsRef.current.continuous && ci + 1 < book.chapters.length) { void playFrom(book, ci + 1, 0); }
          else { setPlaying(false); setSentIdx(next); finishChapter(book, ci); void savePos(book, ci, next); }
        }
        else void playFrom(book, ci, next);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.voice, prefs.speed, userId, stop, savePos]);

  const markHeard = (text: string, playedSec?: number, bookId?: string, chapterIdx?: number) => {
    const prev = statsRef.current;
    const day = today();
    const key = `${day}:${text.slice(0, 80)}`;
    if (prev.heard[key]) return;
    // PERF-002: keep only today's heard keys (unbounded history bloated stats).
    const heardToday: Stats['heard'] = {};
    for (const k of Object.keys(prev.heard)) if (k.startsWith(day + ':')) heardToday[k] = 1;
    heardToday[key] = 1;
    const ns: Stats = { ...prev, heard: heardToday };
    // Design §13: muted playback earns no minutes/XP.
    const muted = (prefsRef.current.volume ?? 1) <= 0;
    if (!muted) {
      // E-01: real seconds actually played (falls back to char estimate if absent).
      secAccRef.current += playedSec != null ? playedSec : Math.round(text.length / DUR_HINT * 60);
      if (secAccRef.current >= 60) {
        const mins = Math.floor(secAccRef.current / 60); secAccRef.current %= 60;
        // Design §13: 120 credited minutes per day cap.
        const prevDayMins = prev.days[day] || 0;
        const credited = Math.max(0, Math.min(mins, 120 - prevDayMins));
        const newDayMins = prevDayMins + credited;
        ns.totalMinutes = prev.totalMinutes + credited;
        ns.days = { ...prev.days, [day]: newDayMins };
        ns.xp = prev.xp + credited * 10;
        // Design §13: +50 XP the first time the daily goal is met.
        const goal = prefsRef.current.dailyGoalMin;
        const goalXpDays = { ...(prev.goalXpDays || {}) };
        if (prevDayMins < goal && newDayMins >= goal && !goalXpDays[day]) { goalXpDays[day] = 1 as const; ns.xp += 50; }
        ns.goalXpDays = goalXpDays;
        if (credited > 0) void api('/api/activity', { method: 'POST', body: JSON.stringify({ seconds: credited * 60, sectionId: sectionHash(text), dailyGoalMin: goal, localDate: day }) }).catch(() => {});
      }
    }
    persistStats(ns);
    heardSessionRef.current.add(text);
    if (bookId != null && chapterIdx != null) {
      const hk = `${bookId}:${chapterIdx}`;
      const set = heardByChapterRef.current.get(hk) || new Set<string>();
      set.add(text);
      heardByChapterRef.current.set(hk, set);
    }
  };

  const finishChapter = (book: Book, ci: number) => {
    // FUNC-009: chapter/book XP requires actually hearing most of the chapter —
    // tapping the last sentence alone earns nothing.
    const prev = statsRef.current;
    const sents = book.chapters[ci]?.sentences || [];
    const heardHere = heardByChapterRef.current.get(`${book.id}:${ci}`) || new Set<string>();
    const heardCount = sents.filter(s => heardHere.has(s.text) || Object.keys(prev.heard).some(k => k.endsWith(':' + s.text.slice(0, 80)))).length;
    const coverage = sents.length ? heardCount / sents.length : 0;
    const xpKey = `${book.id}:${ci}`;
    const chapterXp = { ...(prev.chapterXp || {}) };
    let bonus = 0;
    if (coverage >= 0.8 && !chapterXp[xpKey]) { chapterXp[xpKey] = 1 as const; bonus += 100; }
    const isLast = ci >= book.chapters.length - 1;
    const finishedBooks = { ...(prev.finishedBooks || {}) };
    if (isLast && coverage >= 0.8 && !finishedBooks[book.id]) { finishedBooks[book.id] = 1 as const; bonus += 500; }
    const ns: Stats = { ...prev, chapterXp, finishedBooks, xp: prev.xp + bonus, finished: prev.finished || (isLast && coverage >= 0.8) };
    persistStats(ns);
    showToast(`Chapter finished${bonus ? ` · +${bonus} XP` : ''}${prefsRef.current.recallOn ? ' — try the Recall check!' : ''}`);
    if (prefsRef.current.recallOn) setTimeout(() => void openRecallFor(book, ci), 800);
  };

  const togglePlay = () => {
    if (!current) { openBook(sampleBook()); return; }
    // E-08: true pause/resume mid-sentence when the engine supports it.
    if (playing && handleRef.current) {
      handleRef.current.pause();
      pausedAtRef.current = Date.now();
      setPlaying(false);
      void savePos(current, chapterIdx, sentIdx);
      return;
    }
    if (!playing && handleRef.current) {
      if (handleRef.current.resume()) {
        speakStartRef.current += Date.now() - pausedAtRef.current; // don't credit paused time (E-01)
        setPlaying(true);
        return;
      }
      handleRef.current = null; // engine can't resume → restart this sentence below
    }
    void playFrom(current, chapterIdx, sentIdx);
  };

  // Keyboard shortcuts (design.md 10.5): Space play/pause, ←/→ sentence, F fullscreen.
  useEffect(() => {
    if (view !== 'reader' || !current) return;
    const sentsLen = current.chapters[chapterIdx]?.sentences.length || 0;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest('input, select, textarea, [contenteditable="true"]')) return;
      if (showOnboarding || recallQs) return;
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        else void document.documentElement.requestFullscreen?.().catch(() => {});
        return;
      }
      if (e.key === ' ') {
        if (t.closest('button') || t.closest('.sent')) return; // native button / sentence activation handles it
        e.preventDefault(); togglePlay();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const next = Math.min(Math.max(0, sentIdx + delta), Math.max(0, sentsLen - 1));
        if (next === sentIdx) return;
        e.preventDefault();
        userScrolledRef.current = false; setUserScrolled(false);
        if (playing) void playFrom(current, chapterIdx, next);
        else { setSentIdx(next); setHasStarted(true); void savePos(current, chapterIdx, next); }
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, current, chapterIdx, sentIdx, playing, showOnboarding, recallQs]);

  // Manual scroll during playback pauses auto-follow (design.md 10.4).
  useEffect(() => {
    if (view !== 'reader' || !playing) return;
    const onScrollIntent = () => { userScrolledRef.current = true; setUserScrolled(true); };
    window.addEventListener('wheel', onScrollIntent, { passive: true });
    window.addEventListener('touchmove', onScrollIntent, { passive: true });
    return () => { window.removeEventListener('wheel', onScrollIntent); window.removeEventListener('touchmove', onScrollIntent); };
  }, [view, playing]);

  const scrollBackToSentence = useCallback(() => {
    userScrolledRef.current = false; setUserScrolled(false);
    document.querySelector('.reader-text .sent.current')?.scrollIntoView({ block: 'center', behavior: prefs.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [prefs.reduceMotion]);

  // Shared dialog behaviour: Escape closes, Tab is trapped inside the modal.
  const modalKey = (close: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const root = e.currentTarget as HTMLElement;
    const els = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(el => el.offsetParent !== null || el === document.activeElement);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  /* ---------- recall (Sarvam 105B when configured, local cloze otherwise) ---------- */
  const makeLocalRecall = (sents: string[]) => {
    // FUNC-007: Unicode-aware words (Hindi works), distractors drawn from other
    // heard sentences (not visible in the question itself).
    const wordsOf = (s: string) => (s.match(/[\p{L}][\p{L}\p{M}'-]*/gu) || []).filter(w => [...w].length >= 5);
    const pool = sents.filter(s => wordsOf(s).length >= 8);
    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 3);
    const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return picked.map(sent => {
      const words = [...new Set(wordsOf(sent))].sort((a, b) => [...b].length - [...a].length);
      const answer = words[0];
      if (!answer) return null;
      const others = [...new Set(sents.flatMap(wordsOf))].filter(w => w !== answer && !words.includes(w));
      const distractors = others.sort(() => Math.random() - 0.5).slice(0, 3);
      while (distractors.length < 3) distractors.push(['window', 'morning', 'garden', 'journey'][distractors.length]);
      return { q: sent.replace(new RegExp(escapeRe(answer), 'i'), '_____'), options: [answer, ...distractors].sort(() => Math.random() - 0.5), answer, sentence: sent };
    }).filter((q): q is NonNullable<typeof q> => !!q);
  };
  // E-07: explicit book/chapter args (no stale state closures) + E-03 gate:
  // recall only opens for sentences actually heard this session.
  const openRecallFor = async (book: Book, ci: number) => {
    // FUNC-008: only sentences heard in *this* book+chapter feed recall.
    const heard = [...(heardByChapterRef.current.get(`${book.id}:${ci}`) || [])].slice(-40);
    if (!heard.length) { showToast('Listen to a few sentences first — then check what you remember.'); return; }
    let qs: typeof recallQs = null;
    try {
      const r = await api('/api/recall', { method: 'POST', body: JSON.stringify({ sentences: heard }) });
      if (r.ok) qs = (await r.json()).questions;
    } catch {}
    const finalQs = qs && qs.length ? qs : makeLocalRecall(heard);
    if (!finalQs.length) { showToast('Not enough heard yet for a recall check — listen a little more.'); return; }
    setRecallQs(finalQs);
    setRecallIdx(0); setRecallScore(0);
  };
  const openRecall = async () => {
    if (!current) { showToast('Open a book first, then take the recall check.'); return; }
    return openRecallFor(current, chapterIdx);
  };
  const answerRecall = (opt: string, qAnswer: string) => {
    const correct = opt === qAnswer;
    if (correct) {
      setRecallScore(s => s + 1);
      persistStats({ ...statsRef.current, recallCorrect: statsRef.current.recallCorrect + 1, xp: statsRef.current.xp + 20 });
      void api('/api/activity', { method: 'POST', body: JSON.stringify({ seconds: 0, sectionId: `recall-${Date.now()}`, recallCorrect: 1 }) }).catch(() => {});
    }
    setTimeout(() => setRecallIdx(i => i + 1), 900);
    return correct;
  };

  /* ---------- books ---------- */
  const openBook = async (bookInput: Book) => {
    // Library lists carry metadata only (no file Blob) — load the full record for OCR/reading.
    const book = bookInput.id === 'sample' ? bookInput : ((await db.books.get(bookInput.id).catch(() => null)) || bookInput);
    stop();
    setHasStarted(false); setFailedSent(-1); userScrolledRef.current = false; setUserScrolled(false);
    setCurrent(book);
    const ci = book.pos?.chapter || 0, si = book.pos?.sentence || 0;
    setChapterIdx(ci); setSentIdx(si);
    // B-12: positions table is the source of truth — apply it if newer than book.pos.
    void db.positions.get(book.id).then(row => {
      if (row && row.updatedAt >= (book.lastOpened || 0)) { setChapterIdx(row.chapter); setSentIdx(row.sentence); }
    }).catch(() => {});
    if (book.id !== 'sample') { book.lastOpened = Date.now(); void db.books.update(book.id, { lastOpened: book.lastOpened }).catch(() => {}); }
    setView('reader'); syncHash('reader', book.id, true); window.scrollTo(0, 0);
  };

  const handleFile = async (file: File | undefined) => {
    setUploadError(''); if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const ok = ['txt', 'pdf', 'epub', 'docx', 'jpg', 'jpeg', 'png'].includes(ext) || file.type.startsWith('image/');
    if (!ok) { setUploadError("This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG."); return; }
    const max = file.type.startsWith('image/') || ext.startsWith('jp') ? 10 * 1024 * 1024 : 25 * 1024 * 1024;
    if (file.size > max) { setUploadError(`That file is over ${max === 10 * 1024 * 1024 ? '10' : '25'} MB.`); return; }
    setUploadState({ text: 'Checking…', ratio: 0.05 });
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    try {
      const book = await fileToBook(file, userId, p => setUploadState({ text: p.stage + '…', ratio: p.ratio }), controller.signal);
      if (!book.chapters.length && !(book.pendingPages?.length)) { setUploadError("We couldn't find text here. Scan this page to read it?"); setUploadState(null); return; }
      // Preview before saving (design.md 4 / plan.md 3.3): editable title, chapters, first text.
      setPendingBook(book); setPendingTitle(book.title);
      setUploadState({ text: 'Preview ready', ratio: 1 });
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        setUploadState(null); setUploadError('');
        showToast('Upload cancelled.');
        return;
      }
      if (e?.name === 'QuotaExceededError') {
        setUploadError('Your device is out of space. Delete a book to add this one.');
      } else if (e instanceof ExtractError) {
        setUploadError(e.code === 'password' ? 'This PDF is password protected. Upload an unlocked copy.'
          : e.code === 'bad-epub' ? "This EPUB file looks damaged or incomplete — try another copy."
          : e.code === 'unsupported' ? "This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG."
          : "We couldn't find text here. Scan this page to read it?");
      } else { console.error(e); setUploadError('Couldn’t read that file. Try another copy, or a TXT export.'); }
      setUploadState(null);
    }
  };

  const confirmPreview = async () => {
    if (!pendingBook) return;
    // B-12: same file (same hash) is already in the library — reopen it, don't duplicate.
    const existing = pendingBook.fileHash && pendingBook.fileHash !== 'sample'
      ? books.find(b => b.fileHash === pendingBook.fileHash)
      : undefined;
    if (existing) {
      setPendingBook(null); setUploadState(null);
      showToast(`“${existing.title}” is already in your library.`);
      openBook(existing);
      return;
    }
    const book = { ...pendingBook, title: pendingTitle.trim() || pendingBook.title };
    try { await db.books.put(book); } catch (e: any) {
      setUploadError(e?.name === 'QuotaExceededError' ? 'Your device is out of space. Delete a book to add this one.' : 'Could not save this book on this device.');
      return;
    }
    setBooks(prev => [book, ...prev.filter(b => b.id !== book.id)]);
    setPendingBook(null); setUploadState(null);
    showToast(`“${book.title}” added to your library.`);
    openBook(book);
  };
  const cancelPreview = () => { setPendingBook(null); setUploadState(null); setUploadError(''); };

  /* ---------- lazy OCR (one page, on reach — plan.md 8.4) ---------- */
  const ocrPage = async (pageNum: number) => {
    if (!current?.file) { showToast('Original file is not on this device for this book.'); return; }
    setOcrBusy(pageNum);
    try {
      let imgBlob = current.format === 'image' ? current.file : await renderPdfPageJpeg(current.file, pageNum);
      // FUNC-012: photos are resized/compressed before upload so the 6 MB route
      // limit and host body limit are not hit by an original 10 MB camera image.
      if (imgBlob && imgBlob.size > 3 * 1024 * 1024) {
        const bmp = await createImageBitmap(imgBlob);
        const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const canvas = document.createElement('canvas'); canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
        const ctx = canvas.getContext('2d'); if (ctx) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height); }
        bmp.close();
        imgBlob = await new Promise<Blob>(res => canvas.toBlob(b => res(b || imgBlob!), 'image/jpeg', 0.82));
      }
      const buf = new Uint8Array(await imgBlob.arrayBuffer());
      let binary = ''; for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      const r = await api('/api/ocr', { method: 'POST', body: JSON.stringify({ imageBase64: btoa(binary), mime: imgBlob.type || 'image/jpeg', language: prefsRef.current.language }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || 'OCR unavailable');
      let text: string | undefined;
      for (let i = 0; i < 30 && !text; i++) {
        await new Promise(res => setTimeout(res, 2000));
        const s = await (await api(`/api/ocr?jobId=${encodeURIComponent(d.jobId)}`)).json();
        if (s.text) text = s.text;
        else if (s.status && /fail|error/i.test(s.status)) throw new Error('The photo is hard to read. Retake it in better light.');
      }
      if (!text) throw new Error('OCR is still processing — try again in a moment.');
      const book = { ...current };
      book.ocrText = { ...(book.ocrText || {}), [pageNum]: text };
      book.pendingPages = (book.pendingPages || []).filter(p => p !== pageNum);
      const sents = splitSentences(cleanText(text));
      // FUNC-013: insert scanned chapters by document page number, not append order.
      const scanned = { id: uid(), title: `Scanned page ${pageNum}`, order: pageNum - 1, sentences: sents };
      book.chapters = [...book.chapters.filter(c => c.title !== `Scanned page ${pageNum}`), scanned].sort((a, b) => a.order - b.order);
      setCurrent(book);
      if (book.id !== 'sample') await db.books.update(book.id, { chapters: book.chapters, pendingPages: book.pendingPages, ocrText: book.ocrText });
      setBooks(prev => prev.map(b => (b.id === book.id ? book : b)));
      showToast(`Page ${pageNum} read (${sents.length} sentences).`);
    } catch (e: any) { showToast(e?.message || 'Couldn’t read that page.', 'error'); }
    finally { setOcrBusy(null); }
  };

  /* ---------- derived ---------- */
  const sentences = current?.chapters[chapterIdx]?.sentences || [];
  const totalChars = sentences.reduce((a, s) => a + s.text.length, 0);
  const doneChars = sentences.slice(0, sentIdx).reduce((a, s) => a + s.text.length, 0);
  const streak = currentStreak(stats.days, prefs.dailyGoalMin);
  const sortedBooks = useMemo(() => [...books].sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : (b.lastOpened || 0) - (a.lastOpened || 0)), [books, sort]);
  const continueBook = [...books].sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0))[0];
  const nextVoice = VOICES.find(v => !unlocked(v.id));

  const show = (v: View) => { if (v !== 'reader' && v !== 'home') stop(); setView(v); setNavOpen(false); syncHash(v, undefined, true); };

  const previewVoice = async (vId: string, select = true) => {
    if (!unlocked(vId)) { showToast(`Locked — ${voiceById(vId).short}: ${unlockLabel(vId)}.`); return; }
    // FUNC-015: stop book playback first — cancelling its utterance would
    // otherwise fire onEnd and skip ahead to the next sentence.
    if (handleRef.current) { handleRef.current.stop(); handleRef.current = null; setPlaying(false); setPreparing(false); }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (select) persistPrefs({ ...prefs, voice: vId, sampleNarrator: voiceById(vId).gender });
    const v = voiceById(vId);
    const lang = prefsRef.current.language;
    const sentence = sampleBook(lang).chapters[0].sentences[0].text;
    const clearPreview = () => setPreviewingId(cur => (cur === vId ? null : cur));
    setPreviewingId(vId);
    try {
      // Preview = the exact Sakura/Arthur sample narrator clip for this language
      // (same voice as sample playback and, server-side, library playback).
      const blob = await fetchSampleAudio(lang, v.gender, 0).catch(() => null)
        || (await fetchTts(userIdRef.current, sentence, v, lang, prefsRef.current.demo).catch(() => null))?.blob
        || null;
      handleRef.current = speakSentence({
        blob, text: sentence, voice: v, speed: prefsRef.current.speed, lang,
        onEnd: clearPreview,
        onError: clearPreview,
      });
    } catch {
      clearPreview();
    }
  };

  const clearLocalData = async () => {
    // SEC-002: only the current identity's rows — other accounts on this device keep theirs.
    const uid = userIdRef.current;
    await db.books.where('userId').equals(uid).delete();
    await db.audioCache.where('userId').equals(uid).delete();
    await db.positions.filter(r => r.userId === uid).delete();
    setBooks([]); persistStats(emptyStats()); setCurrent(null); setView('home');
    showToast('Local data cleared.');
  };
  const clearData = () => askConfirm({
    title: 'Remove my books & progress?',
    message: 'This removes all books and listening progress from this device. This cannot be undone.',
    confirmLabel: 'Remove everything',
    onConfirm: clearLocalData,
  });

  const goPage = async (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileRef.current?.click(); } };

  const sample = useMemo(() => sampleBook(prefs.language), [prefs.language]);

  // Keep an open sample in sync when the reading language changes elsewhere (Settings).
  useEffect(() => {
    if (current?.id === 'sample' && current.chapters[0]?.sentences[0]?.lang !== prefs.language) {
      stop(); setPlaying(false); setHasStarted(false); setSentIdx(0); setChapterIdx(0);
      setCurrent(sampleBook(prefs.language));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.language]);

  const tr = (k: string) => translate(isUiLang(prefs.uiLanguage || 'en') ? (prefs.uiLanguage as UiLang) : 'en', k);

  const languageButton = (
    <div className="lang-wrap">
      <button type="button" className="lang-btn" aria-haspopup="menu" aria-expanded={langOpen} aria-label={tr('interfaceLanguage')} title={tr('interfaceLanguage')} onClick={() => setLangOpen(o => !o)}>
        <Icon name="globe" size={17} /> <span>{(prefs.uiLanguage || 'en').toUpperCase()}</span>
      </button>
      {langOpen && <>
        <button type="button" className="lang-backdrop" aria-label={tr('cancel')} onClick={() => setLangOpen(false)} />
        <div className="lang-menu" role="menu" aria-label={tr('interfaceLanguage')}>
          {UI_LANGS.map(l => (
            <button key={l.code} type="button" role="menuitemradio" aria-checked={prefs.uiLanguage === l.code} className={prefs.uiLanguage === l.code ? 'active' : ''} onClick={() => { applyPrefs({ uiLanguage: l.code }); setLangOpen(false); }}>
              <span className="lang-native">{l.native}</span><small>{l.label}</small>
              {prefs.uiLanguage === l.code && <span className="lang-check"><Icon name="check" size={15} /></span>}
            </button>
          ))}
        </div>
      </>}
    </div>
  );

  const themeButton = (
    <button type="button" className="icon-btn" aria-pressed={isDark} aria-label={isDark ? tr('optLight') : tr('optDark')} title={isDark ? tr('optLight') : tr('optDark')} onClick={() => applyPrefs({ theme: isDark ? 'light' : 'dark' })}>
      <Icon name={isDark ? 'sun' : 'moon'} size={19} />
    </button>
  );

  const previewJsx = pendingBook && (
    <div className="preview-card" role="group" aria-label="Upload preview">
      <strong>{tr('previewTitle')}</strong>
      <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginTop: 8 }}>{tr('titleField')}
        <input type="text" value={pendingTitle} onChange={e => setPendingTitle(e.target.value)} />
      </label>
      <p className="muted" style={{ marginTop: 8 }}>
        {pendingBook.format.toUpperCase()} · {pendingBook.chapters.length} {tr('chaptersWord')} · {tr('detectedLang')}{' '}
        {pendingBook.chapters.flatMap(c => c.sentences)[0]?.lang === 'hi-IN' ? tr('hindiWord') : tr('englishWord')}
        {pendingBook.pendingPages?.length ? ` · ${pendingBook.pendingPages.length} ${tr('scansReadOnReach')}` : ''}
      </p>
      {pendingBook.chapters.length > 1 && <ol className="muted">{pendingBook.chapters.slice(0, 8).map(c => <li key={c.id}>{c.title}</li>)}</ol>}
      <p style={{ marginTop: 6 }}>{pendingBook.chapters.flatMap(c => c.sentences).slice(0, 2).map(s => s.text).join(' ') || tr('noTextPreview')}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn primary small" onClick={() => void confirmPreview()}>{tr('addToLibrary')}</button>
        <button className="btn secondary small" onClick={cancelPreview}>{tr('cancel')}</button>
      </div>
    </div>
  );

  const isSampleCurrent = current?.id === 'sample';
  const sampleSentLen = sample.chapters[0].sentences.length;
  const sampleChars = sample.chapters[0].sentences.reduce((a, s) => a + s.text.length, 0);

  return (
    <div className={`app view-${view}`}>
      <a className="skip-link" href="#main">Skip to main content</a>
      <aside className={`sidebar ${navOpen ? 'open' : ''}`} aria-label="Primary">
        <div className="side-head">
          <div className="brand"><img className="brand-logo" src="/logo.svg" alt="" width="34" height="34" /><BrandName /></div>
          <button className="nav-close" aria-label="Close navigation" onClick={() => setNavOpen(false)}><Icon name="close" size={16} /></button>
        </div>
        <nav>
          {([['home', 'home', tr('navHome')], ['library', 'book', tr('navLibrary')], ['achievements', 'trophy', tr('navAchievements')], ['rewards', 'gift', tr('navRewards')], ['settings', 'settings', tr('navSettings')]] as [View, 'home' | 'book' | 'trophy' | 'gift' | 'settings', string][]).map(([v, icon, label]) => (
            <button key={v} className={`nav-item ${view === v ? 'active' : ''}`} aria-current={view === v ? 'page' : undefined} onClick={() => show(v)}><Icon name={icon} size={18} /> {label}{v === 'library' && <span className="count">{books.length}</span>}</button>
          ))}
        </nav>
        <div className="side-art" aria-hidden="true">
          <div className="side-art-img-wrap">
            <img className="side-art-light" src="/sidebar/dark.png" alt="" width="1024" height="1536" loading="lazy" decoding="async" />
            <img className="side-art-dark" src="/sidebar/dark.png" alt="" width="1024" height="1536" loading="lazy" decoding="async" />
          </div>
          <p>{tr('sideQuote')}</p>
        </div>
        <div className="privacy-note">{tr('privacyNote')}</div>
      </aside>

      <main id="main" tabIndex={-1}>
        <header className="topbar">
          <button className="hamburger" aria-label="Open navigation" aria-expanded={navOpen} onClick={() => setNavOpen(true)}><Icon name="menu" size={20} /></button>
          <div className="brand mobile-brand"><img className="brand-logo" src="/logo.svg" alt="" width="30" height="30" /> <BrandName /></div>
          <div className="top-actions">
            {languageButton}
            {themeButton}
            <span className="xp" title={tr('xpTitle')}>{stats.xp} XP</span>
            <button className="icon-btn bell-btn" aria-label={tr('notifications')} title={tr('notifications')} onClick={() => showToast(`${tr('streakToast')} ${streak} ${streak === 1 ? tr('dayWord') : tr('daysWord')} · ${tr('goalWord')} ${prefs.dailyGoalMin} ${tr('perDay')}`)}><Icon name="bell" size={19} /></button>
            <div className="profile-wrap" ref={profileRef}>
              <button
                className={`profile-btn${authIdentityState ? '' : ' profile-btn-guest'}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                aria-label={authIdentityState ? `Account: ${authIdentityState.email}` : 'Account'}
                title={authIdentityState ? `${authIdentityState.name} · ${authIdentityState.email}` : 'Account'}
                onClick={() => setProfileOpen(o => !o)}
              >
                {authIdentityState
                  ? (authIdentityState.avatarUrl
                      ? <img src={authIdentityState.avatarUrl} alt="" width="44" height="44" referrerPolicy="no-referrer" />
                      : <span aria-hidden="true">{(authIdentityState.name || authIdentityState.email || 'G').trim().split(/\s+/).map(w => w.charAt(0)).slice(0, 2).join('').toUpperCase() || 'G'}</span>)
                  : <Icon name="user" size={20} />}
              </button>
              {profileOpen && (
                <div className="profile-menu" role="menu" aria-label="Account menu">
                  <div className="profile-menu-head">
                    {authIdentityState?.avatarUrl
                      ? <img className="profile-menu-face" src={authIdentityState.avatarUrl} alt="" width="44" height="44" referrerPolicy="no-referrer" />
                      : <span className="profile-menu-face profile-menu-face-fallback" aria-hidden="true">{authIdentityState ? (authIdentityState.name || authIdentityState.email || 'G').trim().split(/\s+/).map(w => w.charAt(0)).slice(0, 2).join('').toUpperCase() || 'G' : <Icon name="user" size={20} />}</span>}
                    <span className="profile-menu-id">
                      <strong className="profile-menu-name">{authIdentityState ? authIdentityState.name : tr('guest')}</strong>
                      <span className="profile-menu-email">{authIdentityState ? authIdentityState.email : tr('notSignedIn')}</span>
                    </span>
                  </div>
                  {authIdentityState ? <>
                    <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setProfileOpen(false); show('settings'); }}><Icon name="user" size={17} /> {tr('myProfile')}</button>
                    <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setProfileOpen(false); show('settings'); }}><Icon name="settings" size={17} /> {tr('navSettings')}</button>
                    <button type="button" role="menuitem" className="profile-menu-item" autoFocus onClick={() => { setProfileOpen(false); askConfirm({ title: tr('signOutQ'), message: tr('signOutMsg'), confirmLabel: tr('signOut'), onConfirm: signOutAccount }); }}><Icon name="close" size={17} /> {tr('signOut')}</button>
                  </> : <>
                    {supabaseConfigured() && <GoogleSignInButton onClick={googleSignIn} />}
                    <button type="button" role="menuitem" className="profile-menu-item" onClick={() => { setProfileOpen(false); show('settings'); }}><Icon name="settings" size={17} /> {tr('navSettings')}</button>
                  </>}
                </div>
              )}
            </div>
          </div>
        </header>
        <input ref={fileRef} type="file" accept=".txt,.pdf,.epub,.docx,.jpg,.jpeg,.png" hidden onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />

        {view === 'landing' && (
          <div className="landing">
            <div className="landing-head">
              <div className="brand"><img className="brand-logo" src="/logo.svg" alt="" width="34" height="34" /><BrandName /></div>
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>{languageButton}{themeButton}</span>
            </div>
            <h1>{tr('landingHeadline')}</h1>
            <p>{tr('landingTagline')}</p>
            <div className="hero-cta">
              <button className="btn primary" autoFocus onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, 0), 120); }}><Icon name="play" size={15} /> <span className="sample-full">{tr('sampleChapter')}</span><span className="sample-short">{tr('sampleChapterShort')}</span></button>
              {supabaseConfigured()
                ? <GoogleSignInButton onClick={googleSignIn} />
                : <button className="btn secondary" onClick={() => setView('home')}>{tr('openApp')}</button>}
            </div>
            <p className="hero-note">{tr('landingNote')}</p>
            <ul className="landing-points">
              <li><span className="brand-mark" aria-hidden="true"><Icon name="book" size={18} /></span> {tr('pointDevice')}</li>
              <li><span className="brand-mark" aria-hidden="true"><Icon name="music" size={18} /></span> {tr('pointVoices')}</li>
              <li><span className="brand-mark" aria-hidden="true"><Icon name="check" size={18} /></span> {tr('pointFollow')}</li>
            </ul>
            <HeroCharacterArt voiceId={prefs.voice} className="landing-art" />
          </div>
        )}

        {view === 'home' && <>
          {continueBook && <div className="continue-card">
            <div><div className="eyebrow">{tr('continueReading')}</div><strong>{continueBook.title}</strong><span>{continueBook.chapters[continueBook.pos?.chapter || 0]?.title}</span></div>
            <button className="btn primary" onClick={() => { openBook(continueBook); setTimeout(() => void playFrom(continueBook, continueBook.pos?.chapter || 0, continueBook.pos?.sentence || 0), 120); }}><Icon name="play" size={15} /> {tr('resume')}</button>
          </div>}
          <div className={`hero ${continueBook ? 'returning' : ''}`}>
            <div className="hero-copy">
              <h1>{tr('heroHeadline1')}<br />{tr('heroHeadline2')} <em>{tr('heroHeadline3')}</em> {tr('heroHeadline4')}</h1>
              <p>{tr('heroSub')}</p>
              <div className="hero-cta">
                <button className="btn primary" onClick={() => fileRef.current?.click()}><Icon name="upload" size={18} /> {tr('uploadBook')}</button>
                <button className="btn secondary" onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, 0), 120); }}><Icon name="play" size={15} /> <span className="sample-full">{tr('sampleChapter')}</span><span className="sample-short">{tr('sampleChapterShort')}</span></button>
              </div>
              <p className="hero-note">{tr('landingNote')}</p>
            </div>
            <HeroCharacterArt voiceId={prefs.voice} className="hero-bg" />
          </div>

          <div className="grid-2">
            <div className="card">
              <h2>{tr('startReadingHead')}</h2>
              <div className="dropzone" tabIndex={0} aria-label={tr('uploadBook')} onKeyDown={goPage}
                onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('drag'); }}
                onDragLeave={e => e.currentTarget.classList.remove('drag')}
                onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('drag'); void handleFile(e.dataTransfer.files?.[0]); }}>
                <div className="dz-icon" aria-hidden="true"><Icon name="upload" size={36} /></div>
                <p>{tr('dragDrop')}<br />{tr('orWord')} <span className="link" role="button" tabIndex={0} onClick={() => fileRef.current?.click()} onKeyDown={e => { if (e.key === 'Enter') fileRef.current?.click(); }}>{tr('chooseFile')}</span></p>
                <p className="muted">{tr('formats')}</p>
              </div>
              {uploadState && <div className="progress"><div className="bar"><span style={{ width: `${uploadState.ratio * 100}%` }} /></div><span>{uploadState.text}</span>{uploadState.ratio < 1 && <button className="btn secondary small" style={{ marginLeft: 10 }} onClick={() => uploadAbortRef.current?.abort()}>{tr('cancel')}</button>}</div>}
              <p className="fine">{tr('uploadFine')}</p>
              {uploadError && <div className="error" role="alert">{uploadError}</div>}
              {previewJsx}
              <h3 className="subhead"><Icon name="music" size={16} /> {tr('chooseVoice')}</h3>
              <div className="voice-cards">
                {VOICES.slice(0, showAllVoices ? VOICES.length : 4).map(v => (
                  <button key={v.id} className={`voice-card ${prefs.voice === v.id ? 'selected' : ''} ${unlocked(v.id) ? '' : 'locked'} ${previewingId === v.id ? 'previewing' : ''}`} aria-pressed={prefs.voice === v.id} onClick={() => previewVoice(v.id)}>
                    <span className={`voice-face ${v.cls}`} aria-hidden="true">{unlocked(v.id) ? v.short.charAt(0) : <Icon name="lock" size={20} />}</span>
                    <span><strong>{v.name}</strong><small>{v.desc}{unlocked(v.id) ? '' : ` · ${unlockLabel(v.id)}`}</small></span>
                    {prefs.voice === v.id && <span className="vcheck"><Icon name="check" size={16} /></span>}
                  </button>
                ))}
              </div>
              {VOICES.length > 4 && <button className="btn secondary small" style={{ marginTop: 10 }} aria-expanded={showAllVoices} onClick={() => setShowAllVoices(v => !v)}>{showAllVoices ? tr('lessVoices') : tr('moreVoices')}</button>}
            </div>

            <div className="card reader-preview">
              <div className="rp-head"><strong className="crimson"><Icon name="book" size={16} /> {tr('reading')}</strong><span>{tr('sampleChapterLabel')}</span></div>
              <div className="sample-controls">
                <label>Language
                  <select aria-label="Sample language" value={prefs.language} onChange={e => { const v = e.target.value as LangCode; stop(); setPlaying(false); applyPrefs({ language: v }); if (isSampleCurrent) { setHasStarted(false); setSentIdx(0); setChapterIdx(0); setCurrent(sampleBook(v)); } }}>
                    {LANG_ORDER.map(code => { const ui = UI_LANGS.find(l => l.code === langToUi(code)); return <option key={code} value={code}>{ui ? `${ui.native} · ${ui.label}` : code}</option>; })}
                  </select>
                </label>
                <span className="narrator-toggle" role="group" aria-label="Narrator">
                  <button type="button" className={prefs.sampleNarrator === 'female' ? 'active' : ''} aria-pressed={prefs.sampleNarrator === 'female'} onClick={() => { applyPrefs({ sampleNarrator: 'female', voice: 'sakura' }); if (playing && isSampleCurrent) void playFrom(sample, chapterIdx, sentIdx); }} aria-label="Sakura, female narrator">Sakura</button>
                  <button type="button" className={prefs.sampleNarrator === 'male' ? 'active' : ''} aria-pressed={prefs.sampleNarrator === 'male'} onClick={() => { applyPrefs({ sampleNarrator: 'male', voice: 'arthur' }); if (playing && isSampleCurrent) void playFrom(sample, chapterIdx, sentIdx); }} aria-label="Arthur, male narrator">Arthur</button>
                </span>
              </div>
              <div className={`sample-text hl-${prefs.highlight}`}>
                {sample.chapters[0].sentences.map((s, i) => (
                  <span key={s.id} tabIndex={i === 0 ? 0 : -1} aria-current={isSampleCurrent && chapterIdx === 0 && sentIdx === i ? 'true' : undefined} className={`sent ${isSampleCurrent && chapterIdx === 0 && sentIdx === i && hasStarted ? 'current' : ''} ${preparing && isSampleCurrent && sentIdx === i ? 'loading' : ''}`}
                    onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, i), 120); }}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBook(sample); setTimeout(() => void playFrom(sample, 0, i), 120); } }}>{s.text} </span>
                ))}
              </div>
              <div className="mini-player">
                <button className="round" aria-label={tr('prevSentence')} onClick={() => void playFrom(sample, 0, Math.max(0, (isSampleCurrent ? sentIdx : 0) - 1))}><Icon name="rotateBack" size={18} /></button>
                <button className="round play" aria-label={playing && isSampleCurrent ? tr('pause') : tr('playSample')} onClick={() => { if (isSampleCurrent) togglePlay(); else void playFrom(sample, 0, 0); }}>{playing && isSampleCurrent ? <Icon name="pause" size={18} /> : <Icon name="play" size={18} />}</button>
                <button className="round" aria-label={tr('nextSentence')} onClick={() => void playFrom(sample, 0, Math.min((isSampleCurrent ? sentIdx : 0) + 1, sampleSentLen - 1))}><Icon name="rotateFwd" size={18} /></button>
                <div className="track"><span style={{ width: `${isSampleCurrent ? sentIdx / sampleSentLen * 100 : 0}%` }} /></div>
                <span className="time">{isSampleCurrent ? `${sentIdx + 1} / ${sampleSentLen}` : `~${fmtTime(sampleChars / DUR_HINT * 60)}`}</span>
                <button className="btn small secondary" onClick={() => openBook(sample)}>{tr('openReader')}</button>
              </div>
            </div>
          </div>

          <div className="grid-4">
            <div className="card stat">
              <h3><Icon name="flame" size={18} /> {tr('streakTitle')}</h3>
              <div className="stat-big"><span>{streak} {streak === 1 ? tr('dayWord') : tr('daysWord')}</span>
                <span className="bars" aria-hidden="true">{[...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); const m = stats.days[fmtDate(d)] || 0; const mx = Math.max(5, ...Object.values(stats.days)); return <i key={i} className={i === 6 ? 'today' : ''} style={{ height: `${Math.max(6, m / mx * 44)}px` }} />; })}</span></div>
              <p className="muted">{streak ? tr('keepGoing') : tr('listenStreak')}</p>
              <p className="muted">{tr('todayWord')} {Math.floor(stats.days[today()] || 0)} of {prefs.dailyGoalMin} {tr('minGoal')} · {Math.floor(stats.totalMinutes)} {tr('totalMinutes')}</p>
            </div>
            <div className="card stat">
              <h3><Icon name="trophy" size={18} /> {tr('yourAchievements')} <button className="linklike" onClick={() => show('achievements')}>{tr('viewAll')}</button></h3>
              <div className="badges">{ACH.map(a => <div key={a.id} className={`hex ${a.prog(stats, prefs.dailyGoalMin) >= a.max ? '' : 'locked'}`} title={`${a.name} — ${a.rule}`}><Icon name={a.icon} size={22} /></div>)}</div>
            </div>
            <div className="card stat">
              <h3>{tr('nextUnlock')}</h3>
              <div className="unlock-row">{VOICES.map(v => <span key={v.id} className={`unlock-face ${unlocked(v.id) ? 'open' : 'locked'} ${v.cls}`} title={`${v.short} — ${unlocked(v.id) ? 'unlocked' : unlockLabel(v.id)}`}>{unlocked(v.id) ? v.short.charAt(0) : <Icon name="lock" size={18} />}</span>)}</div>
              <p className="muted">{nextVoice ? `${tr('nextWord')} ${nextVoice.short} — ${unlockLabel(nextVoice.id)}` : tr('allUnlocked')}</p>
              <p className="muted">{stats.xp} XP · {Math.floor(stats.totalMinutes)} {tr('minutesListened')}</p>
              <button className="btn primary small" onClick={() => show('rewards')}>{tr('viewRewards')}</button>
            </div>
          </div>
        </>}

        {view === 'library' && <>
          <h1 className="page-title">{tr('navLibrary')}</h1>
          <p className="muted">{tr('libraryNote')}</p>
          <div className="lib-tools">
            <label>{tr('sort')} <select value={sort} onChange={e => setSort(e.target.value as 'recent' | 'title')}><option value="recent">{tr('recent')}</option><option value="title">{tr('titleOpt')}</option></select></label>
            <button className="btn secondary small" onClick={() => fileRef.current?.click()}><Icon name="plus" size={15} /> {tr('addBook')}</button>
          </div>
          {uploadState && <div className="progress"><div className="bar"><span style={{ width: `${uploadState.ratio * 100}%` }} /></div><span>{uploadState.text}</span>{uploadState.ratio < 1 && <button className="btn secondary small" style={{ marginLeft: 10 }} onClick={() => uploadAbortRef.current?.abort()}>{tr('cancel')}</button>}</div>}
          {uploadError && <div className="error" role="alert">{uploadError}</div>}
          {previewJsx}
          {books.length === 0
            ? <div className="empty"><p>{tr('emptyLibrary')}</p><div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}><button className="btn primary" onClick={() => fileRef.current?.click()}>{tr('uploadBook')}</button><button className="btn secondary" onClick={() => { openBook(sample); setTimeout(() => void playFrom(sample, 0, 0), 120); }}><Icon name="play" size={15} /> {tr('trySample')}</button></div></div>
            : <div className="library-grid">{sortedBooks.map(b => {
              const total = b.chapters.reduce((a, c) => a + c.sentences.length, 0);
              const done = b.chapters.slice(0, b.pos?.chapter || 0).reduce((a, c) => a + c.sentences.length, 0) + (b.pos?.sentence || 0);
              const pct = total ? Math.round(done / total * 100) : 0;
              const palette = ['#AE1F36', '#403A66', '#861529', '#21181B'];
              const cover = palette[Math.abs([...b.id].reduce((a, ch) => a + ch.charCodeAt(0), 0)) % palette.length];
              return <div key={b.id} className="book-card">
                <div className="book-cover" style={{ background: cover }}>{renamingId === b.id ? b.title : b.title}</div>
                <div className="book-body">
                  {renamingId === b.id ? (
                    <div className="actions">
                      <input type="text" value={renameValue} onChange={e => setRenameValue(e.target.value)} aria-label={tr('newTitle')} autoFocus onKeyDown={e => { if (e.key === 'Enter') (e.currentTarget.nextElementSibling as HTMLElement)?.click(); }} />
                      <button className="btn primary small" onClick={async () => { const t = renameValue.trim(); if (t) { const nb = { ...b, title: t }; await db.books.update(b.id, { title: t }); setBooks(books.map(x => x.id === b.id ? nb : x)); } setRenamingId(null); }}>{tr('save')}</button>
                      <button className="btn secondary small" onClick={() => setRenamingId(null)}>{tr('cancel')}</button>
                    </div>
                  ) : deletingId === b.id ? (
                    <div className="actions">
                      <span>{tr('deleteBookQ')}</span>
                      <button className="btn danger-ghost small" autoFocus onClick={async () => { await db.books.delete(b.id); await db.positions.delete(b.id); await db.audioCache.where('key').startsWith(b.fileHash).delete(); setBooks(books.filter(x => x.id !== b.id)); if (current?.id === b.id) setCurrent(null); setDeletingId(null); }}>{tr('delete')}</button>
                      <button className="btn secondary small" onClick={() => setDeletingId(null)}>{tr('cancel')}</button>
                    </div>
                  ) : <>
                    <strong>{b.title}</strong><br /><span className="muted">{b.format.toUpperCase()} · {pct}% {tr('readWord')} · {b.lastOpened ? new Date(b.lastOpened).toLocaleDateString() : ''}</span>
                    <div className="prog"><span style={{ width: `${pct}%` }} /></div>
                    <div className="actions">
                      <button className="btn primary small" onClick={() => openBook(b)}><Icon name="play" size={13} /> {tr('open')}</button>
                      <button className="btn secondary small" onClick={() => { setRenamingId(b.id); setRenameValue(b.title); }}>{tr('rename')}</button>
                      <button className="btn danger-ghost small" onClick={() => setDeletingId(b.id)}>{tr('delete')}</button>
                    </div>
                  </>}
                </div>
              </div>;
            })}</div>}
        </>}

        {view === 'achievements' && <>
          <h1 className="page-title">{tr('achievementsTitle')}</h1>
          <div className="ach-grid">{ACH.map(a => { const got = a.prog(stats, prefs.dailyGoalMin) >= a.max; return (
            <div key={a.id} className={`ach ${got ? '' : 'locked'}`}><div className={`hex ${got ? '' : 'locked'}`}><Icon name={a.icon} size={22} /></div><strong>{a.name}</strong><p className="muted">{a.rule}</p>
            <p className="muted">{got ? tr('earned') : `${a.prog(stats, prefs.dailyGoalMin)} of ${a.max}`}</p><div className="prog"><span style={{ width: `${a.prog(stats, prefs.dailyGoalMin) / a.max * 100}%` }} /></div></div>); })}
          </div>
        </>}

        {view === 'rewards' && <>
          <h1 className="page-title">{tr('rewardsTitle')}</h1>
          <div className="card">
            <p><strong>{stats.xp} XP</strong> · {Math.floor(stats.totalMinutes)} {tr('minutesListened')} · {stats.recallCorrect} {tr('recallAnswers')}</p>
            {VOICES.map(v => <div key={v.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--rule)' }}>
              <span className={`voice-face ${v.cls}`}>{unlocked(v.id) ? v.short.charAt(0) : <Icon name="lock" size={20} />}</span>
              <span><strong>{v.name}</strong><br /><small className="muted">{unlocked(v.id) ? tr('unlocked') : `${tr('lockedWord')} — ${unlockLabel(v.id)}`}</small></span>
              {unlocked(v.id) && <button className={`btn secondary small ${previewingId === v.id ? 'previewing' : ''}`} style={{ marginLeft: 'auto' }} onClick={() => previewVoice(v.id)}><Icon name="play" size={13} /> {previewingId === v.id ? tr('playingPreview') : tr('preview')}</button>}
            </div>)}
          </div>
        </>}

        {view === 'settings' && <>
          <h1 className="page-title">{tr('settingsTitle')}</h1>
          <form className="card form form-wide" onSubmit={e => e.preventDefault()}>
            {authIdentityState ? (
              <div className="account-card account-card-connected" role="status">
                {authIdentityState.avatarUrl
                  ? <img className="account-avatar" src={authIdentityState.avatarUrl} alt="" width="56" height="56" referrerPolicy="no-referrer" />
                  : <div className="account-avatar account-avatar-fallback">{(authIdentityState.name || authIdentityState.email || 'G').trim().charAt(0).toUpperCase()}</div>}
                <div className="account-details">
                  <div className="account-provider"><GoogleG size={18} /><span>{tr('googleAccount')}</span></div>
                  <strong className="account-name">{authIdentityState.name}</strong>
                  <span className="account-email">{authIdentityState.email}</span>
                </div>
                <span className="account-state">{tr('connected')}</span>
              </div>
            ) : (
              <div className="account-card account-card-guest" role="status">
                <strong>{tr('noAccount')}</strong>
                <span className="muted">{tr('syncProgress')}</span>
              </div>
            )}
            <div className="form-grid">
              <label>{tr('displayName')} <input name="name" type="text" defaultValue={prefs.name} onBlur={e => { const v = e.target.value.trim(); if (v && v !== prefs.name) applyPrefs({ name: v }); }} /></label>
              <label>{tr('whatYouRead')} <select value={prefs.readKind} onChange={e => applyPrefs({ readKind: e.target.value })}><option value="fiction">{tr('optFiction')}</option><option value="non-fiction">{tr('optNonfiction')}</option><option value="textbooks">{tr('optTextbooks')}</option><option value="research">{tr('optResearch')}</option><option value="reports">{tr('optReports')}</option></select></label>
              <label>{tr('prefLanguage')} <select value={prefs.language} onChange={e => { stop(); setPlaying(false); applyPrefs({ language: e.target.value as Prefs['language'] }); }}>{LANG_ORDER.map(code => { const ui = UI_LANGS.find(l => l.code === langToUi(code)); return <option key={code} value={code}>{ui ? `${ui.native} · ${ui.label}` : code}</option>; })}</select></label>
              <label>{tr('dailyGoal')} <select value={String(prefs.dailyGoalMin)} onChange={e => applyPrefs({ dailyGoalMin: Number(e.target.value) })}><option>5</option><option>10</option><option>20</option><option>30</option></select></label>
              <label>{tr('speed')} <select value={String(prefs.speed)} onChange={e => applyPrefs({ speed: Number(e.target.value) })}><option>0.8</option><option>1</option><option>1.2</option><option>1.5</option></select></label>
              <label>{tr('textSize')} <select value={String(prefs.textScale)} onChange={e => applyPrefs({ textScale: Number(e.target.value) })}><option value="0.85">{tr('optSmall')}</option><option value="1">{tr('optStandard')}</option><option value="1.15">{tr('optLarge')}</option><option value="1.35">{tr('optExtraLarge')}</option></select></label>
              <label>{tr('readingFont')} <select value={prefs.readingFont} onChange={e => applyPrefs({ readingFont: e.target.value as Prefs['readingFont'] })}><option value="serif">{tr('optSerif')}</option><option value="sans">{tr('optSans')}</option></select></label>
              <label>{tr('highlightStyle')} <select value={prefs.highlight} onChange={e => applyPrefs({ highlight: e.target.value as Prefs['highlight'] })}><option value="both">{tr('optBoth')}</option><option value="blush">{tr('optBlush')}</option><option value="underline">{tr('optUnderline')}</option></select></label>
              <label>{tr('theme')} <select value={prefs.theme} onChange={e => applyPrefs({ theme: e.target.value as Prefs['theme'] })}><option value="light">{tr('optLight')}</option><option value="dark">{tr('optDark')}</option><option value="system">{tr('optDevice')}</option></select></label>
              <label>{tr('volume')} <input type="range" min="0" max="1" step="0.05" value={prefs.volume ?? 1} aria-label={tr('volume')} onChange={e => applyPrefs({ volume: Number(e.target.value) })} /></label>
              <label>{tr('interfaceLanguage')} <select value={prefs.uiLanguage || 'en'} onChange={e => applyPrefs({ uiLanguage: e.target.value as UiLang })}>{UI_LANGS.map(l => <option key={l.code} value={l.code}>{l.native} ({l.label})</option>)}</select></label>
            </div>
            <label className="check"><input type="checkbox" checked={prefs.reduceMotion} onChange={e => applyPrefs({ reduceMotion: e.target.checked })} /> {tr('reduceMotion')}</label>
            <label className="check"><input type="checkbox" checked={prefs.recallOn} onChange={e => applyPrefs({ recallOn: e.target.checked })} /> {tr('recallAfter')}</label>
            <label className="check"><input type="checkbox" checked={prefs.continuous} onChange={e => applyPrefs({ continuous: e.target.checked })} /> {tr('continuousChapter')}</label>
            <label className="check"><input type="checkbox" checked={prefs.demo} onChange={e => applyPrefs({ demo: e.target.checked })} /> {tr('demoVoices')}</label>
            <p className="fine">{tr('changesAuto')} Listening allowance today: <strong>{allowance}</strong> ({tr('basicVoice')} is unlimited). Audio cache on this device: <strong>{storageMb === null ? '…' : `${storageMb.toFixed(1)} MB`}</strong>. {tr('settingsFine')}</p>
            {authIdentityState
              ? <button className="btn secondary" type="button" onClick={() => askConfirm({ title: tr('signOutQ'), message: tr('signOutMsg'), confirmLabel: tr('signOut'), onConfirm: signOutAccount })}>{tr('signOut')}</button>
              : <GoogleSignInButton onClick={googleSignIn} />}
            <button className="btn danger-ghost" type="button" onClick={clearData}>{tr('removeBooks')}</button>
            {!showDelete
              ? <button className="btn danger-ghost" type="button" onClick={() => setShowDelete(true)}>{tr('deleteAccount')}</button>
              : <div className="delete-box">
                  <strong>{tr('deleteAccountQ')}</strong>
                  <p className="muted">{tr('deleteDesc')}</p>
                  <label>{tr('typeDelete')} <input type="text" value={delText} onChange={e => setDelText(e.target.value)} autoFocus /></label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn danger-ghost" type="button" disabled={delText.trim().toLowerCase() !== 'delete'} onClick={async () => { const r = await api('/api/me', { method: 'DELETE' }).catch(() => null); if (!r || !r.ok) { showToast('Account could not be deleted. Please try again.', 'error'); return; } setShowDelete(false); setDelText(''); await browserSupabase()?.auth.signOut(); await clearLocalData(); showToast('Account deleted. Local books removed from this device.'); }}>{tr('deleteAccount')}</button>
                    <button className="btn secondary" type="button" onClick={() => { setShowDelete(false); setDelText(''); }}>{tr('cancel')}</button>
                  </div>
                </div>}
          </form>
        </>}

        {view === 'reader' && current && <>
          <div className="reader-top">
            <button className="btn secondary small" onClick={() => { stop(); void savePos(current, chapterIdx, sentIdx); show('library' as View); }}><Icon name="book" size={14} /> {tr('libraryBack')}</button>
            <div className="reader-title"><h1 className="reader-h1">{current.title}</h1><span className="muted">{current.format.toUpperCase()} · {current.chapters.length} {tr('chaptersWord')} · ~{Math.max(1, Math.round(current.chapters.flatMap(c => c.sentences).reduce((a, s) => a + s.text.length, 0) / DUR_HINT))} min listening</span></div>
            <select aria-label={tr('chapterAria')} value={chapterIdx} onChange={e => { const ci = +e.target.value; stop(); setHasStarted(false); userScrolledRef.current = false; setUserScrolled(false); setChapterIdx(ci); setSentIdx(0); void savePos(current, ci, 0); }}>
              {current.chapters.map((c, i) => <option key={c.id} value={i}>{c.title}</option>)}
            </select>
            <select aria-label={tr('textSizeAria')} value={String(prefs.textScale)} onChange={e => persistPrefs({ ...prefs, textScale: Number(e.target.value) })}>
              <option value="0.85">{tr('smallText')}</option><option value="1">{tr('standardText')}</option><option value="1.15">{tr('largeText')}</option><option value="1.35">{tr('extraLargeText')}</option>
            </select>
          </div>
          {!!(current.pendingPages?.length) && <div className="card">
            <strong>{tr('scannedTitle')}</strong>
            <p className="muted">{tr('scannedNote').replace('{n}', String(current.pendingPages.length))}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {current.pendingPages.map(p => <button key={p} className="btn secondary small" disabled={ocrBusy === p} onClick={() => void ocrPage(p)}>{ocrBusy === p ? tr('readingEllipsis') : `${tr('readScannedPage')} ${p}`}</button>)}
            </div>
          </div>}
          <div className="reader-layout">
            <article className="reader-body card">
              <div className={`reader-text hl-${prefs.highlight}`}>
                {(() => {
                  // UI-001: group sentences into paragraphs (para flag; older books = one block).
                  const paras: { i: number; s: (typeof sentences)[number] }[][] = [];
                  sentences.forEach((s, i) => { if (s.para || !paras.length) paras.push([]); paras[paras.length - 1].push({ i, s }); });
                  return paras.map((group, gi) => (
                    <p key={gi} className="reader-para">
                      {group.map(({ i, s }) => (
                        <span key={s.id} role="button" aria-label={`${tr('sentenceWord')} ${i + 1}`} tabIndex={i === sentIdx ? 0 : -1} aria-current={hasStarted && sentIdx === i ? 'true' : undefined} className={`sent ${hasStarted && sentIdx === i ? 'current' : ''} ${failedSent === i ? 'failed' : ''} ${preparing && playing && sentIdx === i ? 'loading' : ''}`}
                          ref={el => { if (playing && !userScrolledRef.current && sentIdx === i && el) el.scrollIntoView({ block: 'center', behavior: prefs.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}
                          onClick={() => { userScrolledRef.current = false; setUserScrolled(false); void playFrom(current, chapterIdx, i); }}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); userScrolledRef.current = false; setUserScrolled(false); void playFrom(current, chapterIdx, i); } }}>{s.text} </span>
                      ))}
                    </p>
                  ));
                })()}
                {!sentences.length && <p className="muted">{tr('noTextYet')}</p>}
              </div>
            </article>
            <aside className="reader-side" aria-hidden="true"><div className="side-portrait"><HeroCharacterArt voiceId={prefs.voice} className="side-character" /></div><p>{voiceById(prefs.voice).short} · {voiceById(prefs.voice).desc}</p></aside>
          </div>
          {userScrolled && playing && <button className="btn secondary small back-to-reading" onClick={scrollBackToSentence}>{tr('backToReading')}</button>}
          <div className={`player card ${playerExpanded ? 'expanded' : ''}`}>
            <button className="round" aria-label={tr('prevSentence')} onClick={() => { userScrolledRef.current = false; setUserScrolled(false); void playFrom(current, chapterIdx, Math.max(0, sentIdx - 1)); }}><Icon name="skipBack" size={19} /></button>
            <button className={`round play big ${preparing ? 'preparing' : ''}`} aria-busy={preparing || undefined} aria-label={playing ? tr('pause') : tr('play')} onClick={togglePlay}>{playing ? <Icon name="pause" size={22} /> : <Icon name="play" size={22} />}</button>
            <button className="round" aria-label={tr('nextSentence')} onClick={() => { userScrolledRef.current = false; setUserScrolled(false); void playFrom(current, chapterIdx, Math.min(sentIdx + 1, sentences.length - 1)); }}><Icon name="skipFwd" size={19} /></button>
            <div className="track grow" role="progressbar" aria-label={tr('progressAria')} aria-valuemin={0} aria-valuemax={sentences.length || 0} aria-valuenow={Math.min(sentIdx, sentences.length)}><span style={{ width: `${sentences.length ? sentIdx / sentences.length * 100 : 0}%` }} /></div>
            <span className="time">{fmtTime(doneChars / DUR_HINT * 60)} / ~{fmtTime(totalChars / DUR_HINT * 60)} · ~{Math.max(0, Math.round((totalChars - doneChars) / DUR_HINT))} {tr('minLeft')}</span>
            {voiceMode === 'basic' && <span className="basic-chip" title={tr('basicVoiceTitle')}>{tr('basicVoice')}</span>}
            <label className="p-optional">{tr('speed')} <select value={String(prefs.speed)} onChange={e => { const sp = +e.target.value; persistPrefs({ ...prefs, speed: sp }); e.currentTarget.blur(); if (playing) void playFrom(current, chapterIdx, sentIdx); }}><option>0.8</option><option>1</option><option>1.2</option><option>1.5</option></select></label>
            <select className="p-optional" aria-label={tr('voiceAria')} value={prefs.voice} onChange={e => { if (unlocked(e.target.value)) { persistPrefs({ ...prefs, voice: e.target.value, sampleNarrator: voiceById(e.target.value).gender }); e.currentTarget.blur(); if (playing) void playFrom(current, chapterIdx, sentIdx); } }}>
              {VOICES.map(v => <option key={v.id} value={v.id} disabled={!unlocked(v.id)}>{v.short}{unlocked(v.id) ? '' : ` (${tr('lockedWord')})`}</option>)}
            </select>
            <label className="p-optional">{tr('volume')} <input className="vol" type="range" min="0" max="1" step="0.05" value={prefs.volume ?? 1} aria-label={tr('volume')} onChange={e => { const v = Number(e.target.value); persistPrefs({ ...prefs, volume: v }); setPlayerVolume(v); }} /></label>
            <button className="round p-optional" aria-label={tr('fullscreen')} onClick={() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else void document.documentElement.requestFullscreen?.().catch(() => {}); }}><Icon name="expand" size={18} /></button>
            <button className="btn secondary small p-optional" onClick={() => void openRecall()}><Icon name="book" size={14} /> {tr('recallCheck')}</button>
            <button className="btn primary small p-optional" onClick={() => { stop(); void savePos(current, chapterIdx, sentIdx); showToast(`Done for today · ${Math.floor(stats.days[today()] || 0)} of ${prefs.dailyGoalMin} minutes`); show('home'); }}>{tr('doneToday')}</button>
            <button className="btn secondary small p-toggle" aria-expanded={playerExpanded} onClick={() => setPlayerExpanded(v => !v)}>{playerExpanded ? tr('lessControls') : tr('moreControls')}</button>
          </div>
          <p className="fine">{tr('playerFine')}</p>
        </>}
        {view !== 'home' && view !== 'library' && view !== 'landing' && previewJsx}
      </main>

      {navOpen && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}

      <nav className="bottom-nav" aria-label="Mobile">
        {([['home', 'home', tr('navHome')], ['library', 'book', tr('navLibrary')], ['achievements', 'trophy', tr('navAchievements')], ['rewards', 'gift', tr('navRewards')], ['settings', 'settings', tr('navSettings')]] as [View, 'home' | 'book' | 'trophy' | 'gift' | 'settings', string][]).map(([v, icon, label]) => (
          <button key={v} className={view === v ? 'active' : ''} aria-current={view === v ? 'page' : undefined} onClick={() => show(v)}><Icon name={icon} size={20} /><span>{label}</span></button>
        ))}
      </nav>

      {showOnboarding && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="obTitle" onKeyDown={modalKey(() => { persistPrefs({ ...prefs, onboardingDone: true }); setShowOnboarding(false); })}>
        <div className="modal-card">
          <h2 id="obTitle">{tr('welcomeTo')} {APP_NAME}</h2>
          <p className="muted">{tr('obIntro')}</p>
          <form onSubmit={e => { e.preventDefault(); const fd = new FormData(e.currentTarget); persistPrefs({ ...prefs, name: obName.trim() || String(fd.get('name') || prefs.name), voice: obVoice, dailyGoalMin: Number(fd.get('goal') || prefs.dailyGoalMin), onboardingDone: true }); setShowOnboarding(false); showToast('You’re all set. Try the sample chapter!'); }}>
            <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginBottom: 10 }}>{tr('obNameQ')} <input name="name" type="text" value={obName || prefs.name} onChange={e => setObName(e.target.value)} autoFocus /></label>
            <label style={{ display: 'grid', gap: 5, fontWeight: 600, marginBottom: 10 }}>{tr('obVoiceQ')}
              <select aria-label={tr('voiceAria')} value={obVoice} onChange={e => setObVoice(e.target.value)}>{VOICES.slice(0, 2).map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select><span className="muted">{voiceById(obVoice).desc}</span></label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
              <button type="button" className="btn secondary small" onClick={() => previewVoice(obVoice, false)}><Icon name="play" size={14} /> {previewingId === obVoice ? tr('playingPreview') : tr('preview')}</button>
              <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 600 }}>{tr('obReadEachDay')}
                <select name="goal" defaultValue={String(prefs.dailyGoalMin)}><option>5</option><option>10</option><option>20</option><option>30</option></select> {tr('obMin')}</label>
            </div>
            <div className="modal-actions" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn secondary" onClick={() => { persistPrefs({ ...prefs, onboardingDone: true }); setShowOnboarding(false); }}>{tr('skip')}</button>
              <button type="submit" className="btn primary">{tr('obStart')}</button>
            </div>
          </form>
          <button className="btn secondary small" onClick={() => { persistPrefs({ ...prefs, onboardingDone: true }); setShowOnboarding(false); openBook(sample); setTimeout(() => void playFrom(sample, 0, 0), 120); }} style={{ marginTop: 8 }}><Icon name="play" size={14} /> {tr('trySampleInstead')}</button>
          <GoogleSignInButton onClick={googleSignIn} className="small" style={{ marginTop: 8, marginLeft: 8 }} />
          <p className="fine">{tr('obPrivacy')}</p>
        </div>
      </div>}

      {recallQs && <div className="modal" role="dialog" aria-modal="true" aria-label={tr('recallCheck')} onKeyDown={modalKey(() => setRecallQs(null))}>
        <div className="modal-card">
          <h2>{tr('recallTitle')}</h2>
          <p className="muted">{tr('recallIntro')}</p>
          {recallIdx < recallQs.length ? <>
            <p className="muted">{tr('questionWord')} {recallIdx + 1} of {recallQs.length}</p>
            <p style={{ fontSize: '1.1rem' }}>{recallQs[recallIdx].q}</p>
            {recallQs[recallIdx].options.map(o => {
              const picked = (recallQs[recallIdx] as any)._picked;
              const cls = picked ? (o === recallQs[recallIdx].answer ? 'opt right' : o === picked ? 'opt wrong' : 'opt') : 'opt';
              return <button key={o} className={cls} disabled={!!picked} onClick={() => { (recallQs[recallIdx] as any)._picked = o; setRecallQs([...recallQs]); answerRecall(o, recallQs[recallIdx].answer); }}>{o}</button>;
            })}
            {!!(recallQs[recallIdx] as any)._picked && recallQs[recallIdx].explanation && <p className="muted">{recallQs[recallIdx].explanation}</p>}
          </> : <>
            <p><strong>{recallScore} of {recallQs.length} correct.</strong> {tr('recallFree')}</p>
          </>}
          <div className="modal-actions"><button className="btn secondary" autoFocus onClick={() => setRecallQs(null)}>{tr('recallClose')}</button></div>
        </div>
      </div>}

      {confirmState && <div className="modal" role="dialog" aria-modal="true" aria-label={confirmState.title} onKeyDown={modalKey(() => setConfirmState(null))}>
        <div className="modal-card confirm-card">
          <h2>{confirmState.title}</h2>
          <p className="muted">{confirmState.message}</p>
          <div className="modal-actions">
            <button className="btn secondary" autoFocus onClick={() => setConfirmState(null)}>{tr('cancel')}</button>
            <button className="btn primary" onClick={async () => { const action = confirmState.onConfirm; setConfirmState(null); await action(); }}>{confirmState.confirmLabel}</button>
          </div>
        </div>
      </div>}

      {unlockToast && !playing && (
        <button className="unlock-toast" onClick={() => { const id = unlockToast; setUnlockToast(null); setPetals([0, 1, 2, 3, 4, 5, 6, 7]); setTimeout(() => setPetals([]), 900); playChime(); previewVoice(id); }}>
          {petals.map(i => <span key={i} className="petal-bit" style={{ marginLeft: `${(i - 3.5) * 18}px`, animationDelay: `${i * 40}ms` }} aria-hidden="true" />)}
          {voiceById(unlockToast).name} {tr('unlockSuffix')}
        </button>
      )}

      <span className="sr-only" aria-live="polite">{srAnnounce}</span>
      {toast && <div className="toast" role={toastKind === 'error' ? 'alert' : 'status'}>{toast}{toastKind === 'error' && <button className="toast-x" aria-label="Dismiss" onClick={() => setToast('')}>×</button>}</div>}
    </div>
  );
}
