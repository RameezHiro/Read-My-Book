# Readora (Read-My-Book)

Upload a book and hear it read aloud — by a character voice, with the current
sentence highlighted — then check that you remember it.

Built for the **Sarvam Year-End Hackathon**, Resolution 01: *Read more books and remember it.*
Full spec: [`plan.md`](plan.md) · Visual spec: [`design.md`](design.md)

## Try it (60 seconds, no login)

```bash
npx serve .        # or: python -m http.server 8000
# open the printed URL, press ▶ on the sample — first sentence plays immediately
```

- **Try a sample chapter** works with no account and no file.
- **Upload** a `.txt`, `.pdf`, `.epub`, `.docx` or `.jpg` on the Home/Library screen.
  Extraction runs on your device (pdf.js / mammoth / JSZip): errors are plain-language
  (“This PDF is password protected…”, “This book is copy protected…”).
- Books, progress and stats persist in IndexedDB/localStorage on this device.
- **Recall check** after a chapter (Settings → on by default): 3 questions, +20 XP each.

## How Sarvam is used

| Product | Where | Cost control |
|---|---|---|
| Bulbul v4 Flash (TTS) | `api/tts.js`, one sentence per call, only on play | Nothing is synthesised at upload; replays are cached by the client; 600-char max per call; daily cap guard |
| Sarvam 105B (recall) | `api/recall.js`, only heard sentences (≤ last 40) | Generated once per session; client falls back to local questions on failure |
| Document AI (OCR) | Scanned/photo pages — *not enabled in this demo build* (see below) | Lazy, per-page only, when a key is set |

Without a key, playback uses the browser **Basic voice** (free, unlimited) and recall
uses local cloze questions. The UI labels this honestly.

## Enabling Sarvam

1. Deploy to Vercel (repo root is the site; `api/` becomes serverless functions).
2. Set `SARVAM_API_KEY` in Vercel → Settings → Environment Variables (never commit it —
   this repo is public). See [`.env.example`](.env.example).
3. Audition voices (plan.md §9.2): the two starters are preset in `api/tts.js`
   (`sanchita_en_companion` pitch +0.15, `shubh_enhi_companion` pitch −0.1).
   Budget ≤ ₹50; freeze once chosen.

## Not in this demo build (plan.md P1/P2)

- Google login via Supabase Auth (`profiles`/`preferences`/`usage_ledger` tables, RLS) — keys/accounts not available yet; local user keying is stubbed by prefs.
- OCR for scanned pages/photos (Document AI async job, lazy per page, ₹0.50/page cap 20/day).
- Word-level highlighting (no timestamps from Bulbul REST — sentence highlight only, per plan §11).
- Achievements beyond the five wired badges, PWA/offline, cross-device sync.

## Privacy

Your file stays on this device. Sentences you listen to are sent to Sarvam to create
audio. Scanned pages you open are sent to Sarvam to read the text. Book text and audio
are never stored on our server. Only upload material you have the right to use.

## Verify locally

```bash
node --check app.js && node --check api/tts.js && node --check api/recall.js
```
