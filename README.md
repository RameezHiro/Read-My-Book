<div align="center">

<img src="public/logo.png" alt="Read My Book logo" width="120" />

# Read My Book

**Upload a book. Listen. Fall in love with books again.**

Upload a book, paper or report and have it read aloud by a character voice —
with the current sentence lighting up as it speaks — then check that you remember it.

Built for the **Sarvam Year-End Hackathon** · Resolution 01: *Read more books and remember it.*

[![Next.js](https://img.shields.io/badge/Next.js-16.5-black?logo=nextdotjs)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Sarvam Bulbul](https://img.shields.io/badge/Sarvam-Bulbul%20TTS-ae1f36)](https://docs.sarvam.ai/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%2B%20Postgres-3ecf8e?logo=supabase&logoColor=black)](https://supabase.com/)
[![Vercel](https://img.shields.io/badge/Deployed-Vercel-black?logo=vercel)](https://read-my-book-plum.vercel.app/)

[**Live demo**](https://read-my-book-plum.vercel.app/) · [Product plan](docs/plan.md) · [Design spec](docs/design.md) · [Audit](Audit.md) · [E2E test log](E2E-ERROR-LOG.md)

<img src="public/characters/girl.png" alt="Sakura, the female narrator" width="210" />
<img src="public/characters/boy.png" alt="Arthur, the male narrator" width="210" />

</div>

## Demo

<video width="720" controls preload="metadata" poster="docs/screenshots/home-desktop.png">
  <source src="docs/demo/read-my-book-demo-launch-video-enhanced.mp4" type="video/mp4">
  Your browser does not support HTML5 video. <a href="docs/demo/read-my-book-demo-launch-video-enhanced.mp4">Download the demo (MP4, 2 min 08 s)</a>.
</video>

▶️ **[Watch the demo video](docs/demo/read-my-book-demo-launch-video-enhanced.mp4)** (2 min 08 s) — or open [the live app](https://read-my-book-plum.vercel.app/) and press play on the sample chapter; no account needed.

## Overview

Many people own more books than they can sit down and read. **Read My Book** turns a document you already have into a listen-along audiobook inside the browser:

1. **Upload** a TXT, PDF, EPUB, DOCX or scanned image. Extraction happens on your device — the file is never uploaded whole.
2. **Listen** with sentence-by-sentence highlighting, chapter navigation, speed/volume controls and keyboard shortcuts.
3. **Recall** — after each chapter (or on demand), a short quiz checks what you retained.

Two narrators, **Sakura** (female) and **Arthur** (male), read in **11 languages**. The built-in sample chapter is available in every language with pre-generated Sarvam narration, so a first-time visitor hears a real character voice in under a minute — no account needed.

Without any API key the app still works: playback falls back to the browser’s built-in voice, honestly labelled **“Basic voice.”**

## Screenshots

| Desktop home | Reader (Hindi sample) | Mobile home |
|:---:|:---:|:---:|
| <img src="docs/screenshots/home-desktop.png" width="340" /> | <img src="docs/screenshots/reader.png" width="340" /> | <img src="docs/screenshots/home-mobile.png" width="150" /> |

## Features

- **Upload & extract on-device** — TXT, PDF (text layer + outline chapters + scanned-page detection), EPUB (spine order + metadata title), DOCX (heading chapters), JPG/PNG scans. Content sniffing (magic bytes + strict UTF-8), 25 MB / 10 MB limits, cancellation, plain-language errors, preview-before-save.
- **Listen-along reader** — sentence highlighting (blush/underline styles), paragraph layout, auto-scroll that yields to the reader, chapter/sentence navigation, speed (0.8–1.5×), volume, fullscreen, Space/←/→/F shortcuts.
- **Two narrator voices everywhere** — Sakura and Arthur are the same voices in the sample chapter, voice previews, and library playback, in all 11 languages (see [Sarvam integration](#sarvam-ai-integration)).
- **Multilingual sample chapter** — “The Girl Who Read” localized into 11 languages, each with female + male narration (22 combinations, pre-generated clips).
- **Recall check** — 3 questions from what you actually heard (Sarvam 105B when configured, local fallback otherwise), explanations shown, +20 XP per correct answer.
- **Reading habits** — streaks that only count goal-meeting days (with a freeze day), daily goals, XP rules (minutes, chapters, goal bonus, book finish), achievements/rewards, listening statistics. Muted playback earns nothing; daily credited minutes are capped.
- **Google sign-in** (Supabase Auth, PKCE) with a single profile-avatar menu (picture/name/email, My Profile, Settings, Sign Out). Progress and preferences sync server-side when configured.
- **Per-user device storage** — books, original files, read positions and audio cache in IndexedDB keyed by user; preferences/stats keyed per user in localStorage. No cross-account leakage.
- **Responsive & accessible** — desktop sidebar dashboard, tablet drawer + bottom bar, mobile bottom navigation; dark “night reading” theme, roving-tabindex sentences, focus-trapped dialogs, live-region announcements, reduced-motion support.
- **11-language UI** — interface chrome translated into English, Hindi, Marathi, Bengali, Gujarati, Punjabi, Odia, Malayalam, Kannada, Tamil and Telugu (header language menu).

## Sarvam AI Integration

Sarvam is central to all three Delightful loops — listening, scanning, and remembering. Every call goes through the server-side client in [`lib/server/sarvam.ts`](lib/server/sarvam.ts); keys never reach the browser.

| Product | Role in Read My Book | Where |
|---|---|---|
| **Bulbul Text-to-Speech** (`bulbul:v4-flash`, `bulbul:v3`) | Narrates books sentence by sentence; also pre-generated the 330 static sample clips | `sarvamTts()` → `POST /api/tts` |
| **Sarvam 105B** (chat completions) | Generates recall questions (with explanations + source sentence) from heard text only | `sarvamRecall()` → `POST /api/recall` |
| **Document AI / Sarvam Vision** (Parse) | OCRs scanned pages on demand, one page per job: submit → poll → download ZIP → extract Markdown | `ocrSubmit()`/`ocrStatus()` → `POST/GET /api/ocr` |

Docs: [Bulbul voices](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/voices) · [105B chat](https://docs.sarvam.ai/api/token-factory/chat-completions) · [Document AI](https://docs.sarvam.ai/doc-ai/getting-started/overview)

### How narration works

- One API call per sentence, on play, with exactly one sentence prefetched; clips are cached in IndexedDB (keyed by text+voice+language), so replays are free. Speed is applied in-browser and never re-bills.
- **Canonical narrators:** Sakura/Arthur always resolve to the same speaker per language — English uses the v4 pair `sanchita_en_companion`/`shubh_enhi_companion`; the other ten languages use the documented all-language v3 pair `ishita` (female) / `shubh` (male). The same mapping drives sample clips, previews, and library playback.
- **Cost discipline:** 600 chars/call server cap, 8,000 chars/user/day (~9 min), ₹80/day global guard, 30 calls/min rate limit, ledger rows reserved→committed only after successful synthesis. Recall generation is capped at 30/day/user; OCR at 20 pages/day/user, counted only on successful submit.
- **Dual-key failover:** `SARVAM_API_KEY_PRIMARY` handles normal traffic; `SARVAM_API_KEY_SECONDARY` takes over automatically on 429, 401, 5xx, network/timeout errors (and key-specific 403s) — never on 400-style bad requests. Logs record only slot/service/status, never keys or payloads. (Legacy `SARVAM_API_KEY` still works as the primary.) The static sample clips are unaffected either way.
- **Graceful degradation:** no key / quota / failure → free browser “Basic voice”, clearly labelled; recall falls back to local questions; OCR tells you plainly that a key is needed.

### Multilingual sample

| Language | Native name | Female | Male |
|---|---|---|---|
| English | English | Sakura | Arthur |
| Hindi | हिन्दी | Sakura | Arthur |
| Marathi | मराठी | Sakura | Arthur |
| Bengali | বাংলা | Sakura | Arthur |
| Gujarati | ગુજરાતી | Sakura | Arthur |
| Punjabi | ਪੰਜਾਬੀ | Sakura | Arthur |
| Odia | ଓଡ଼ିଆ | Sakura | Arthur |
| Malayalam | മലയാളം | Sakura | Arthur |
| Kannada | ಕನ್ನಡ | Sakura | Arthur |
| Tamil | தமிழ் | Sakura | Arthur |
| Telugu | తెలుగు | Sakura | Arthur |

Texts live in [`lib/sample-texts.ts`](lib/sample-texts.ts); clips in `public/sample-audio/<lang>/<gender>/`. Every combination was verified by transcribing the generated audio back with Sarvam STT (correct detected language + transcript match).

## Technology Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router, webpack-pinned for the pdf.js worker) · React 19 · TypeScript · custom CSS design system (`docs/design.md`) |
| On-device data | Dexie (IndexedDB): books, audio cache, positions · localStorage prefs/stats (per user) |
| Extraction | pdfjs-dist · mammoth (DOCX) · JSZip (EPUB, OCR results) · Intl.Segmenter |
| Backend | Next.js route handlers (`app/api/*`) · server-side metering/state (`lib/server/`) |
| AI services | Sarvam Bulbul TTS · Sarvam 105B · Sarvam Document AI (Parse) |
| Database & auth | Supabase Auth (Google, PKCE) + Postgres with row-level security (`supabase/schema.sql`) |
| Deployment | Vercel (production: https://read-my-book-plum.vercel.app) |

**Architecture in one paragraph:** the browser extracts and stores the book locally, then requests audio one sentence at a time. Server routes verify the Supabase session (when configured), enforce unlocks/caps, call Sarvam with dual-key failover, and meter usage into Postgres; the client caches every clip and drives highlighting from sentence boundaries, so text and audio cannot drift. Without Supabase/Sarvam env the same code runs as an honest local guest app.

## Local Setup

### Prerequisites

- Node.js 20+
- (Optional) a [Sarvam](https://dashboard.sarvam.ai/) API key for character voices/OCR/recall generation
- (Optional) a [Supabase](https://supabase.com/) project for Google sign-in + synced progress

### Run

```bash
git clone https://github.com/RameezHiro/Read-My-Book.git
cd Read-My-Book
npm install
cp .env.example .env.local   # then fill in what you have (see below)
npm run dev                  # http://localhost:3000 — guest mode works with zero config
```

```bash
npm test        # 62 Vitest tests (cleanup, extraction, economy, security, failover, sample matrix)
npm run build   # production build (webpack is pinned — Turbopack breaks the pdf.js worker)
npm start       # serve the production build
```

### Environment variables

| Variable | Required | Notes |
|---|---|---|
| `SARVAM_API_KEY_PRIMARY` | For paid voices | Primary Bulbul/105B/Document AI key (server-only) |
| `SARVAM_API_KEY_SECONDARY` | No | Failover key, used only when primary fails retryably |
| `SARVAM_API_KEY` | No | Legacy single-key fallback (treated as primary) |
| `PAID_APIS_ENABLED` | No | Set `false` to force Basic voice everywhere |
| `ALLOW_DEMO_VOICES` | No | Set `1` on a demo server to let the in-app “preview all voices” switch bypass unlocks (off by default) |
| `NEXT_PUBLIC_SUPABASE_URL` | For sign-in | e.g. `https://<project-ref>.supabase.co` — base URL only, no `/rest/v1` suffix |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | For sign-in | Publishable key (`sb_publishable_…`) |
| `SUPABASE_SERVICE_ROLE_KEY` | For persistence | Secret key — server-only, never commit |

### Supabase setup (optional)

1. Create a project and run [`supabase/schema.sql`](supabase/schema.sql) in the SQL editor (RLS: users read only their own rows; only the service role writes activity/unlocks/usage).
2. Authentication → Providers → Google: add your Google OAuth client. Callback: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Authentication → URL Configuration: Site URL = your production URL; Redirect URLs include the production **and** local callbacks:
   `https://read-my-book-plum.vercel.app/auth/callback`, `http://localhost:3000/auth/callback`, `http://127.0.0.1:3000/auth/callback`.
4. Set the three Supabase env vars above (locally in `.env.local`, in production in Vercel).

Without Supabase env the app runs as a guest: books stay on the device, paid routes stay closed, and nothing pretends to be signed in.

## Repository Structure

```
app/                  # Next.js App Router: page.tsx (all views) + api routes (tts, recall, ocr, me, activity)
app/auth/callback/    # Google OAuth PKCE callback (code exchange)
lib/extract/          # On-device extraction: txt/pdf/epub/docx/image, cleanup, sentence/chapter splitting
lib/server/           # Sarvam client (dual-key failover), auth, metering, persisted state
lib/player.ts         # TTS fetch/cache, audio playback, Basic-voice fallback
lib/sample-texts.ts   # 11 localized sample chapters + canonical narrator map
lib/i18n/             # UI translations (11 locales)
lib/db.ts             # Dexie/IndexedDB store (books, audioCache, positions)
components/icons.tsx  # SVG icon set (incl. the Google “G”)
public/characters/    # Sakura (girl.png) & Arthur (boy.png) artwork
public/sample-audio/  # Pre-generated sample narration (11 languages × 2 voices × 15 sentences)
public/sidebar/       # Sidebar illustrations (light/dark)
docs/                 # plan.md (product/architecture), design.md (visual spec), screenshots/
e2e-books/            # Real per-language test books used for OCR/TTS verification
supabase/schema.sql   # Postgres schema + RLS policies
tests/                # Vitest suites
```

## Security & Privacy

- **Your file stays on your device.** Extraction is local; only sentences you play are sent to Sarvam for audio, scanned pages you open go to Document AI, and a few heard sentences may go to 105B for recall questions. Book text/audio are never stored on our server.
- API keys live only in server env vars; the client holds only the Supabase publishable key. Upstream errors are replaced with generic user-facing messages.
- Paid routes require a verified Supabase session when Supabase is configured; metering/unlocks are decided server-side; security headers (nosniff, framing, referrer, permissions policies) are set in `next.config.mjs`.
- Only upload material you have the right to use.

## Known Limits

- Sentence-level highlighting (Bulbul REST returns no word timestamps) — by design, sentences are the sync unit.
- Character voices in the 10 non-English sample languages use Bulbul v3 speakers (the documented all-language pair); English uses Bulbul v4 Flash personas.
- Production character voices/OCR/recall generation require Sarvam keys configured in the server environment; otherwise the app honestly falls back to Basic voice / local recall.
- OCR sanitises scanned pages on demand (one page at a time) rather than the whole file up front.
- No PWA/offline mode, lock-screen controls, or cross-device book-file sync yet (see Future Work).

## Future Improvements

From `docs/plan.md` Phase 5: PWA with offline cached audio, optional encrypted book sync, more languages via Bulbul, translate-as-you-listen, EPUB images, a spaced-repetition recall deck, and native app wrappers.

## Acknowledgements

- **Sarvam AI** — Bulbul TTS, 105B, and Document AI power the narration, recall, and scanning features.
- **Supabase** — authentication and Postgres persistence.
- Test texts in `e2e-books/` are drawn from public-domain/Wikipedia sources (Project Gutenberg, Ramayana/Mahabharata/Tirukkural/Bhagavad Gita articles) for verification only.
- Open-source libraries: Next.js, React, pdf.js, mammoth, JSZip, Dexie, Vitest.

## Documentation

- [`docs/plan.md`](docs/plan.md) — product & architecture plan
- [`docs/design.md`](docs/design.md) — visual design specification
- [`Audit.md`](Audit.md) — technical/UI audit with remediation status
- [`E2E-ERROR-LOG.md`](E2E-ERROR-LOG.md) — end-to-end test results incl. real-book OCR/TTS verification
- [`flaws.md`](flaws.md) — historical QA flaw register
