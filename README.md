# Readora (Read-My-Book)

Upload a book and hear it read aloud — by a character voice, with the current
sentence highlighted — then check that you remember it.

Built for the **Sarvam Year-End Hackathon**, Resolution 01: *Read more books and remember it.*
Full spec: [`docs/plan.md`](docs/plan.md) · Visual spec: [`docs/design.md`](docs/design.md) · DB: [`supabase/schema.sql`](supabase/schema.sql)

## Stack

Next.js + TypeScript (App Router) · Dexie/IndexedDB on-device library · Supabase Auth (Google) + Postgres when configured · Sarvam Bulbul v4 Flash / 105B / Document AI behind server routes · Vercel-ready.

## Run

```bash
npm install
npm run dev          # http://localhost:3000  (guest mode works with zero config)
npm test             # cleanup/sentence tests
npm run build
```

- **Try a sample chapter** works with no account and no file — first sentence in <60s.
- **Upload** `.txt .pdf .epub .docx .jpg/.png` — extraction is on-device
  (pdf.js / mammoth / JSZip): errors are plain-language (“This PDF is password
  protected…”, “This book is copy protected…”). Scanned PDF pages are marked
  pending and OCR’d **one page at a time, only when reached**.
- Books, original files, Sarvam audio cache and positions persist in IndexedDB,
  keyed by user. **Recall check** after a chapter (default on): 3 questions, +20 XP each.
- Streaks count only heard minutes (replays once/day), unlocks are decided by
  `/api/activity` on the server; Settings has a judge “preview all voices” switch.

## Enabling Sarvam (paid APIs — pay only for what is heard)

1. Deploy to Vercel (root is the Next app; `app/api/*` become functions).
2. Set server env (never commit a real key — repo is public): `SARVAM_API_KEY`, `PAID_APIS_ENABLED=true`.
   See [`.env.example`](.env.example).
3. Client then calls `/api/tts` **once per sentence, on play**, prefetches one ahead,
   caches every clip (replays free), speed applied in-browser. Caps: 600 chars/call,
   8,000 chars/user/day (~9 min), ₹80/day global guard, 30 calls/min, kill switch.
   Without a key: free browser **Basic voice**, honestly labelled.
4. Recall uses Sarvam 105B on only the heard sentences; client falls back to local
   questions on any failure. OCR uses Document AI per page (20 pages/day cap);
   without a key the reader says so plainly.

## Enabling Google login + metering DB (Supabase)

1. Create a Supabase project; run [`supabase/schema.sql`](supabase/schema.sql) (RLS: users read own rows; only service role writes activity/unlocks/usage).
2. Google Cloud OAuth client → Supabase Auth Google provider (redirect `https://<project>.supabase.co/auth/v1/callback`); add `localhost:3000` + prod URL to redirect allow-list; publish consent screen.
3. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (Vercel env / `.env.local`).
4. Paid routes then require a verified Bearer session; metering writes to `usage_ledger`.
   Without Supabase env the app runs as a local **guest** — no fake sign-in claims.

## Privacy

Your file stays on this device. The sentences you listen to are sent to Sarvam to
create audio. Scanned pages you open are sent to Sarvam to read the text. Book
text/audio are never stored on our server. Only upload material you have the right to use.

## Structure (plan.md §17)

```
app/            page + api routes (tts, recall, ocr, me, activity)
lib/extract/    pdf, epub, docx, txt, image handling, cleanup, sentences
lib/player.ts   queue, cache, highlight playback (prefetch-one-ahead)
lib/server/     sarvam clients, auth, metering, state
lib/db.ts       Dexie (books, audioCache, positions)
public/         (sample text is built-in; add pre-generated preview clips here)
docs/           plan.md, design.md
supabase/       schema.sql
tests/          cleanup + sentence-splitting tests
```

## Known limits in this build

- Voice presets are from plan.md's audition candidate list — freeze after listening tests (₹50 budget).
- Word-level highlight deferred (Bulbul REST returns no timestamps) — sentence highlight ships instead.
- PWA/offline, cross-device sync, whole-book translation: post-hackathon (plan.md §5/Phase 5).
