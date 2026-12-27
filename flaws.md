# Read My Book — QA flaws report

Cloned from https://github.com/RameezHiro/Read-My-Book (`main` @ `80e864b`) and tested
against `docs/design.md` and `docs/plan.md` alongside the codebase.
Skills used: `qa-game` / `game-qa` (browser/CDP patterns), `web-game-playtest`
(real-input browser playtest), `review-game` (architecture), `design-game` /
`game-designer` (visual audit), `game-ui-ux` (focus/anchors/scaling).

> **Maintenance rule (owner instruction, 26 Dec 2026):** whenever a flaw listed here
> is fixed, mark it `FIXED` in this file in the same commit, with date + commit hash.

**Scope of fixes in this pass:** design/UI/UX flaws only, plus one client-side
drive-by (PDF worker, §2 F-01) that blocked verifying everything else. **No backend
files were changed** (`lib/server/**`, `app/api/**`, `supabase/**` untouched) — those
flaws are listed for the backend owner. Nothing was pushed/committed.

## How everything was tested

| Method | Evidence |
|---|---|
| Unit probes (temporary vitest file, deleted after; shipped `npm test` still 9/9) | `cleanText`/`splitSentences`/`toChapters`/`cacheKey` behaviour on crafted inputs |
| API tests (curl/urllib) vs prod server (no key, guest) and a dummy-key server (`SARVAM_API_KEY=dummy…`, upstream 401s, no real credits spent) | status codes + bodies quoted inline |
| Browser QA (Playwright-core + installed Chrome, headless, 1440/1024/768/360px) | screenshots, DOM state, localStorage before/after, keyboard, uploads of generated fixtures (TXT/PDF×3/DOCX/EPUB/JPG/MD/empty/binary) |
| Contrast maths (WCAG luminance script) | ratios inline |
| Static audit (grep/read of every source file) | file:line refs |
| `npm run build`, `npm test`, `npm audit --omit=dev` | output inline |

Legend: **Severity** P0 demo-breaking · P1 major spec/behaviour fail · P2 noticeable ·
P3 minor. **Status** OPEN = not fixed in this pass · FIXED = fixed & re-verified (§9) ·
CODE = code-verified only (no live repro possible without keys/accounts) ·
UNTESTED = needs real Sarvam key / Supabase project / physical device.

## 1. Critical functional flaws

### F-01 · PDF upload was completely broken in production build — FIXED (drive-by)
- **Severity P0.** Every PDF (incl. a valid Chrome-generated text PDF) failed with
  `Couldn't read that file…`. Console: `Error: Invalid workerSrc type` at
  `pdfjs.GlobalWorkerOptions.workerSrc` — `pdf.worker.min.mjs?url` resolves to a
  non-string under Next/webpack. Scanned-PDF→OCR flow was unreachable via PDF.
  Fix: serve worker verbatim from `public/pdf.worker.min.mjs`, set
  `workerSrc='/pdf.worker.min.mjs'`. Re-verified live (worker 200, PDF extracts).
  Keep the public copy in sync with the `pdfjs-dist` version (comment in `extract.ts`).

### F-02 · Cleanup deletes legitimate repeated lines (data loss) — FIXED
- **FIXED 26 Dec (d98a297):** headers/footers stripped only at real page edges (`\f` pages, ≥60% of pages); no page boundaries → nothing stripped. Regression tests added (`tests/cleanup.test.ts`, 13 tests).- **P0/P1.** `cleanText` strips any line <80 chars repeated >3× because
  `totalPages` is computed from `\f` formfeeds the PDF path never emits (=1), so
  `count >= totalPages*0.6` is almost always true. Probe: 6× `He nodded slowly.` →
  **all six deleted**. Live: uploaded `chapters.txt` with that line ×5 — reader
  shows none of them. Any repeated short line ( dialogue beats, refrains, list items)
  silently vanishes from the book. `lib/extract/cleanup.ts:16-20`.

### F-03 · Sentences over the 400-char split target can exceed the 600-char server limit — FIXED
- **FIXED 26 Dec (d98a297):** hard-split fallback at last space ≤380 when no punctuation cut exists; every sentence ≤400 chars (test-verified).- **P1.** Probe: 700-char sentence with no `,;—` → returned as one 700-char sentence
  (cut search gives up below index 80). Server rejects >600 (`TOO_LONG`), client
  silently fell back to Basic voice. `cleanup.ts:39-43`. Needs a hard split fallback
  (spaces/word-boundary) guaranteeing ≤~500.

### F-04 · Chapter detection fails for flowing PDF/DOCX/EPUB text — FIXED
- **FIXED 26 Dec:** PDF outline → chapters by page range; DOCX heading styles (H1–H3 via mammoth HTML) → chapters; EPUB spine documents → chapters with doc titles; glued headings in flowing text de-glued in `toChapters` (incl. `Chapter 1The…`). Regression-tested (`tests/cleanup.test.ts`).
- **P1.** (a) Unit probe P6/P7: heading glued to following text (single `\n`, or
  items joined by spaces) never splits chapters. (b) Docx live: heading
  `Chapter One Heading` became a spoken sentence, 1 chapter. (c) EPUB live: `Chapter 1`
  glued to first sentence (`Chapter 1The lighthouse…`), `Chapter 2…` similar.
  (d) PDF live (post F-01 fix): Chrome PDF with two `Chapter N` headings → 1 chapter,
  headings read aloud as sentences. Heading styles (DOCX), PDF outline, EPUB spine/nav
  are never used (`extract.ts`), contrary to plan §8.2.

### F-05 · EPUB: second spine document silently dropped (observed live) — FIXED
- **FIXED 26 Dec (d98a297):** OPF parsed as XML (not regex), hrefs path-normalised (`./`, `../`, %-encoding), all-documents fallback if spine unresolved. Verified end-to-end with a generated 2-document EPUB fixture (both documents in reader).- **P1.** Minimal 2-document EPUB fixture → reader shows only doc 1 (2 sentences).
  Cause not isolated (silent `continue`s in `extractEpub` on missing file/body);
  either way a whole chapter can vanish with no error. Also corrupt/non-EPUB zip
  reports “This book is copy protected” (wrong message).

### F-06 · File-type validation is extension-only — FIXED
- **FIXED 26 Dec (batch):** content sniffing before extraction — magic bytes for PDF/ZIP(images)/DOCX/EPUB, strict UTF-8 + control-char sanity for TXT; binary renamed `.txt` rejected. Tests in `tests/economy.test.ts`.
- **P2.** A binary `.exe` renamed `.txt` is accepted and “read” as one garbage
  sentence (live). No content sniffing / decode sanity check. `.md` correctly rejected.

### F-07 · Sentence splitter fragments abbreviations — FIXED
- **FIXED 26 Dec (d98a297):** abbreviation/initial fragments (`Dr.`, `e.g.`, single capital) re-joined to the following sentence (test-verified).- **P2.** Probe (Node ICU): `Dr. Smith paid…` → `Dr.` is its own sentence, spoken
  alone (merge rule exempts terminal punctuation). Verify in Chrome ICU too; likely same.

### F-08 · Mid-extraction cancel still impossible — FIXED
- **FIXED 26 Dec:** AbortSignal threaded through all extractors (checked per PDF page / EPUB doc / stage) + Cancel button on the upload progress; abort shows a quiet “Upload cancelled” toast.
- **P2.** No AbortSignal through extractors; a 25 MB / 300-page file cannot be
  cancelled (design §10.2). The new preview step adds cancel *after* extraction (§9).

## 2. Backend / API / metering / auth flaws — OPEN, for the backend owner

### B-01 · Server TTS does not check voice unlocks — FIXED
- **FIXED 26 Dec (d98a297):** `/api/tts` now rejects locked voices server-side (`403 VOICE_LOCKED`, unlocks from server state); the Settings “preview all voices” demo switch sends an explicit `x-demo-voices: 1` header (documented exception).
- **P0 (monetisation/integrity).** `POST /api/tts` with locked `mio`/`sensei` as a
  fresh guest reached upstream (dummy-key test: `502 UPSTREAM_BUSY`), identical to
  starter `hana`; unknown voice correctly got `403 VOICE_LOCKED`. Plan §10.3/§19
  requires server-side unlock rejection. Anyone with a key-holder deployment can
  use all voices free.

### B-02 · All metering/state is in-memory; Supabase tables are dead letter — FIXED
- **FIXED 26 Dec (code):** activity persists to `daily_activity` (upsert) + `unlocks` + `recall_attempts` via service role when configured, rehydrated on `/api/me` + activity POST; usage ledger rows flip reserved → committed after successful TTS. In-memory remains the fallback when Supabase env is absent. (Live verification requires a signed-in session.)
- **P0.** `reserveChars`, activity, unlocks, OCR cap live in process memory:
  reset on restart/cold-start, bypassable across serverless instances/tabs.
  `daily_activity`/`unlocks`/`recall_attempts`/`profiles` are **never written** by any
  route (grep: zero writes); `usage_ledger` rows are inserted as `reserved` and never
  committed/released in DB. Client unlocks are decided from `localStorage`, ignoring
  the server's `newUnlocks` — two divergent sources of truth. Plan §14 not met.

### B-03 · `/api/activity` trusts the client — FIXED (validation/caps)
- **FIXED (validation) 26 Dec (d98a297):** strict type/range validation (400 on invalid), `recallCorrect` ≤3/request and ≤30/day/user credited. Server-issued recall tokens (full verification) still future work.
- **P1.** `recallCorrect` accepted uncapped with invented IDs (live: 3/3 accepted,
  no questions ever issued). Seconds are wall-clock capped per call (3600→60 first
  call ✓) but a 0-second post still creates a streak day (see E-02). Dedup map also
  survives `DELETE /api/me`, so re-posting a pre-delete `sectionId` credits 0 forever.

### B-04 · `/api/me` PATCH is mass-assignment — FIXED
- **FIXED 26 Dec (d98a297):** `sanitizePrefs` allow-list (language/voice_id/speed/daily_goal_min/recall_on/display_name/a11y_json) with type + range validation; unknown fields dropped, never stored. Unit-tested (`tests/security.test.ts`).
- **P1.** Arbitrary JSON keys are stored (live: `{"speed":99,"evil":"field","role":"admin"}`
  persisted). With Supabase service-role upsert `{user_id, ...body}` the body can even
  override `user_id`. Needs an allow-list + validation.

### B-05 · Delete-account is incomplete server-side — FIXED
- **FIXED 26 Dec (code):** `DELETE /api/me` now deletes daily_activity/unlocks/recall_attempts/usage_ledger/preferences/profiles rows and the auth user (`auth.admin.deleteUser`).
- **P1.** `DELETE /api/me` deletes profiles/preferences/usage but not
  `daily_activity`/`unlocks`/`recall_attempts`, and never deletes the auth user.
  (UI now exists — §9 D-15 — but server completeness is the backend owner's.)

### B-06 · OCR submit/cap/polling are broken-by-design — FIXED
- **P1.** (a) Failed submits burn the daily allowance: `pages++` before upstream;
  dummy-key test hit `429 DAILY_CAP` after 20 failed calls. (b) Cap is **global**,
  not per-user (plan: 20/user/day). (c) `ocrSubmit` primary path creates a job with
  no file/URL (`job_type:'url'`, no url), fallback sends `file:undefined` + base64 —
  shape does not match Document AI Parse (multipart file upload); UNTESTED with a real
  key, but as written it cannot be sending the page image. (d) `GET /api/ocr` doesn't
  check `sarvamConfigured` (500 generic vs POST's clean 503) and has no job ownership.
  (e) Client polls only 24 s then tells the user to retry — each retry burns another page.
- **FIXED 27 Dec (verified live with real key, local only):** correct Document AI surface is `POST /doc-ai/v1/job/parse` (multipart file + `language` + `output_format=md`) → `GET /doc-ai/v1/job/<id>/status` → `download-url` ZIP (.md extracted via JSZip). Cap is per-user 20/day counted only after successful submit; jobs owner-checked; GET without key returns clean 503; client polls up to 60 s. One-page test job completed with exact text. TTS (Bulbul v4 Flash, Hana+Ren speakers) and recall (sarvam-105b) also verified live locally in the same session.

### B-07 · Client pollutes the activity API with book text — FIXED
- **FIXED 26 Dec (d98a297):** activity `sectionId` is now a djb2 hash of the sentence; no book text leaves the device via this route.
- **P2 (privacy).** Every credited minute POSTs `sectionId: text.slice(0,80)` — book
  text leaves the device undisclosed (privacy statement covers TTS/OCR only) and can
  land in server logs, against plan §16.

### B-08 · Error-code contract is inconsistent — FIXED
- **FIXED 26 Dec (d98a297):** metering returns `TOO_LONG` (was `DAILY_CAP`) for >600 chars; `/api/tts` validates input before the not-configured 503, so codes are branchable per plan §15.
- **P2.** >600 chars returns `DAILY_CAP` from metering (route's own check returns
  `TOO_LONG`); empty recall → `TOO_LONG`; not-configured → `UPSTREAM_FAILED`; OCR
  oversize → `TOO_LONG`. Plan §15 defines the code set; clients can't branch reliably.
  Also bad `lang` is silently coerced to en-IN upstream.

### B-09 · Auth/session model diverges from plan — FIXED (except SSR cookies)
- **P1.** Uses `@supabase/supabase-js` (localStorage session), not `@supabase/ssr`
  secure cookies (plan §4). Prefs/stats `localStorage` keys are **not keyed by user**
  (`readora-prefs`/`readora-stats`) — a second account on the same device inherits the
  first account's name/voice/XP/unlocks. Init effect refreshes books with the stale
  `userId` state (`'guest'` closure) before the session resolves. Sign-out doesn't
  refresh the library to the guest/empty set. Popup-blocked/offline/in-app-browser
  states (design §5) unhandled; expired session mid-playback now toasts (401) but
  playback silently continues in Basic voice forever. Guest mode (no Supabase env)
  shares one `guest` metering bucket for all visitors — protects the key only via the
  in-memory global cap (B-02).
- **FIXED 26 Dec (OAuth redirect):** with new `sb_publishable_` keys the authorize
  redirect must carry `?apikey=` (supabase-js 2.121 doesn't append it → “No API key
  found in request” at `/rest/v1/auth/v1/authorize`). Sign-in now appends it and
  normalises the path back to `/auth/v1/authorize` (the `/rest/v1/` rewrite is
  misrouted to PostgREST, PGRST125); verified live redirect reaches
  `accounts.google.com` with the project's client_id.

- **FIXED 26 Dec (except SSR):** prefs/stats keyed per user (`readora-*:userId`, legacy migrated to guest bucket); stale-userId init fixed (resolved uid used); sign-out refreshes to guest library; offline + in-app-browser sign-in states handled. Remaining deviation: `@supabase/supabase-js` localStorage session instead of `@supabase/ssr` cookies (functional, noted).
- **FIXED 27 Dec (PKCE callback residue):** callback checked for the client-auto-exchanged session before manually exchanging the code (double-exchange reported a false `exchange_failed`), and stale `auth_error` is now stripped from the hash query on successful session restore. User confirmed fresh-incognito Google sign-in works; env URL `/rest/v1` corrected manually in Vercel (code also normalizes).

### B-10 · Recall server path strips fields the plan requires — FIXED
- **FIXED 26 Dec (code, untested live — needs Sarvam key):** explanation + sourceIndex preserved and validated, prompt capped at ~6,000 chars, one retry on bad output, out-of-range answerIndex rejected (no silent option-0 fallback).
- **P2.** `sarvamRecall` drops `explanation` + source sentence ID, no 6,000-char cap
  (40 long sentences can be ~16k chars of prompt), no retry-once, `answerIndex` out of
  range silently falls back to option 0. UNTESTED with a real key.

### B-11 · Dependencies — FIXED
- **FIXED 26 Dec:** upgraded to Next 16.5.3 + React 19 (webpack build pinned); `npm audit --omit=dev` → **0 vulnerabilities**. Full suite 31/31 + build green.
- **P2.** `npm audit --omit=dev`: **1 critical + 1 high** (next 14.2.5 / postcss).
  Upgrade path is a major Next bump — backend owner's call.

### B-12 · Dead server/client plumbing — FIXED
- **FIXED 26 Dec (batch, dedupe/positions):** uploads deduped by `fileHash` in preview-confirm (reopens existing book); `positions` table now read on book open. (`memActivity` stub remains harmless dead code.)
- **P3.** `positions` table written but never read; `storageBytes()` was unused
  (now used by Settings UI, §9); `memActivity` unused; `fileHash` computed but never
  used for dedupe (same file uploads twice = two books); Dexie DB/version named
  `readora` while product is “Read My Book” (intentional, documented in `brand.ts`).

## 3. Economy / habit-loop flaws (design-intent failures) — OPEN

### E-01 · Minutes are credited by character count, not listened time — FIXED
- **FIXED 26 Dec (batch):** minutes credited from real elapsed playback time per sentence (capped vs. estimate), speed-aware; server still wall-clock caps.
- **P1.** `markHeard` adds `chars/900*60` seconds per finished sentence: 1.5× speed
  over-credits ~50%, muted/background playback still counts (design §13.1/plan §13.1
  require actual playing time, volume > 0, replays once — replays-once is the only
  part honoured, keyed by first 80 chars so distinct sentences sharing a prefix
  under-count). Sub-minute remainder (`secAccRef`) is not persisted — reload loses it.
  No 120-min/day cap (design §13.1) anywhere.

### E-02 · Streak day counts at 1 minute — FIXED
- **FIXED 26 Dec (batch):** streak day = daily goal met (`dailyGoalMin`, validated server-side); one missed day bridged by a freeze (reusable after 7+ days), client + server mirrored, unit-tested.
- **P1.** Live API: first 60s credit → `days:{today:1}`, `streak:1`. Worse, any
  activity POST (incl. `seconds:0` recall posts) creates a `days[today]=0` entry and
  `longestStreak` counts keys, so a 0-minute day extends a streak. Design/plan:
  day counts at 5 min / at daily goal. No streak freeze/rest day (design note, plan §13.2).

### E-03 · XP is farmable without listening — FIXED
- **FIXED 26 Dec (batch):** chapter XP (+100) once per chapter per book; recall check requires actually-heard sentences this session (no zero-listening farm), server caps 3/request + 30/day (B-03).
- **P1.** Live: fresh profile → open sample → **Recall check button with zero
  listening** → answer by always clicking option 1 → `xp:60, recallCorrect:3,
  totalSentences:0` in one round, repeatable forever (also unlocks Sensei at 10).
  Local cloze always computes a “correct” answer from unread text; options are
  shuffled with `sort(()=>Math.random()-0.5)` (biased — answer often stays first;
  observed 3/3 by always-first). Chapter-end `+100 XP` fires every time the last
  sentence ends: tap last sentence (5 s of audio) → +100, repeat → +100 again.
  Missing per design §13.2: daily-goal-met +50, book-finished +500.

### E-04 · Finishing the whole sample book earns 0 minutes / no streak day — FIXED
- **FIXED 26 Dec (batch):** sample lengthened to >900 chars (>1 min listening) + real-time crediting (E-01), so finishing it credits minutes.
- **P2.** Live playthrough (mock TTS): 7/7 sentences heard → `totalMinutes:0, days:{},
  xp:100` (chapter bonus only). The demo book can never start a streak or progress
  Mio (15 min) — judges' first loop under-rewards exactly what design §13 wants.

### E-05 · Unlock rules disagree across design.md, plan.md and code — FIXED
- **FIXED 26 Dec:** settled in docs/plan.md §23 + docs/design.md §18 row 8 — Mio 30 min, Kaito 3 goal-streak days, Sensei 10 recall correct; `lib/voices.ts` is the single source of truth.
- **P2.** Design: Mio 30 min, Kaito 3-day streak, Sensei 7-day+90 min, night theme
  at 5 chapters. Plan: 15 min / 3 days / 10 recall / theme at first chapter, 4 voices
  total. Code: 15 min / 3-day *longest* streak / 10 recall, 5 voices, no theme.
  Decision log (§18/§23) is empty. Pick one table and log it.

### E-06 · Achievements: 2 of design's 6 badges missing — FIXED
- **FIXED 26 Dec:** Seven Days (goal-met streak) and Night Owl (5 distinct nights) badges added — all six design.md §13.4 badges now implemented.
- **P2.** Code has First Page, Bookworm (60 min), Finisher, Good Memory. Missing:
  Seven days (7-day streak) and Night owl (5 sessions after 10 PM) (design §13.4).
  Plan's P2 list differs again (First chapter, Perfect recall) — docs/code mismatch.

### E-07 · Auto-recall after chapter end is unreliable (stale closure) — FIXED
- **FIXED 26 Dec (batch):** `openRecallFor(book, ci)` takes explicit args (no stale state closure); chapter-end auto-recall uses the finished book/chapter directly.
- **P2.** Live: “Try a sample” → play to end → no recall modal (toast says
  “Open a book first…” because `openRecall` closes over pre-`openBook` state).
  The reader-press-play path works. Needs refs or passing the book explicitly.

### E-08 · Pause is stop-and-restart-the-sentence — FIXED
- **FIXED 26 Dec:** true pause/resume for both engines (Sarvam <audio> pause/play; speechSynthesis pause/resume with restart fallback); paused time excluded from credited minutes.
- **P2.** Pause cancels audio/utterance; resume replays the sentence from the top
  (no offset kept for either engine). Acceptable for TTS units, but the button says
  Pause and the highlight vanishes on pause (see D-11, now marker kept).

## 4. Design / UI / UX flaws — see Fixed section (§9) for status

### D-01 · No dark theme — FIXED
Design §8.2 specifies a full “night reading” palette; CSS had zero dark rules and no
setting. Now: tokens + `prefers-color-scheme` + Settings theme select (local pref).

### D-02 · No distinct landing screen — FIXED
Design §3/§10.1 routes (`/`, `/login`, `/home`, …) didn't exist; signed-out visitors
landed in the full app shell with an onboarding modal over the hero. Now first visit
shows a landing view (sample-first, Google/Open-app, §10.1's three points); app uses
view-state, not real routes (deep-linking/back-button still absent — see D-18).

### D-03 · Onboarding was one cramped form, not 3 steps; no voice preview — FIXED
Design §6/plan §5: three skippable steps with pre-recorded preview. Was a single
modal form, auto-popped over Home at 600 ms. Now a 3-step wizard (name → voice
+ preview → daily goal) with Back/Next/Skip and a “Try the sample instead” path.

### D-04 · Settings missing most specified controls — FIXED
§6/§10.8 require: reading language, speed, text size, theme, highlight style,
reading font, motion, sounds, genres, what-you-read, storage used, delete books,
delete account. Only 6 controls existed. Now added: language, theme, reading font
(Atkinson Hyperlegible), highlight style, reduce-motion, what-you-read, storage-used
display, delete-account (typed confirmation). Sounds toggle deliberately not added
(there are no UI sounds to toggle). Favourite genres skipped per design's own note
(“nothing uses them”). New prefs are local-only until backend adds columns (B-02).

### D-05 · Reader player missing controls; keyboard shortcuts advertised but absent — FIXED
Design §10.5: volume, full screen, Space/←/→/F. None existed — yet the footer
claimed “Keys: Space play/pause, ←/→ sentence” (false affordance, live-verified:
keys did nothing, F never fullscreened). Now: volume slider (live, both engines),
fullscreen button + F, Space/arrows global handler (arrows move selection when
paused, skip when playing), footer text is now true.

### D-06 · Auto-scroll fought the user; no “Back to reading” — FIXED
§10.4 requires manual scroll to pause auto-follow with a return button. Was:
`scrollIntoView` on every render, yanking the page back. Now wheel/touch during
playback pauses follow and shows “Back to reading position”.

### D-07 · No choose-preview step in upload; straight-to-reader save — FIXED
§4/plan §3.3: preview first paragraphs + chapters, editable title, then
“Add to library”. Was: extract → save → open reader. Now a preview card (title
editable, format/language/chapters, first text, Add/Cancel) in Home and Library.

### D-08 · Empty/loading/error states incomplete or off-copy — FIXED (mostly)
§11 table vs reality: empty library had no sample button (added); voice-failed copy
never shown (now: failed-sentence style + spec toast when no engine can speak);
allowance-reached was silent (now 429 toast + “Basic voice” chip tells the truth
about fallback, which was previously invisible); blurry-image/no-text copy aligned to
§11; storage-full copy added (QuotaExceededError); error toasts now persist with a
dismiss button instead of vanishing at 4 s. Remaining: sentence “loading audio”
indicator exists (pulsing current sentence + play-button ring, §14) but there is no
per-sentence spinner in the margin.

### D-09 · Dialogs: no focus-on-open, no trap, no Escape — FIXED
Live: onboarding opened with focus on `<body>`; first Tab escaped behind the modal;
Escape did nothing. Now: autofocus first control, Tab trapped, Escape closes
(onboarding Escape = Skip), recall modal likewise. Screen-reader return-focus to the
opener is still not implemented.

### D-10 · Every sentence was a Tab stop — FIXED
Reader sentences all had `tabIndex=0` (a 300-page book = thousands of stops).
Now roving tabindex (current sentence only) + `aria-current`. Home sample sentences
were mouse-only; now first is tabbable with Enter/Space. Remaining: sentence changes
aren't announced to screen readers during playback.

### D-11 · Highlight disappears on pause; progress starts at “1/n done” — FIXED
Current-sentence style required `playing`, so pausing erased your place; progress
width used `(sentIdx+1)/n` (first sentence pre-completed). Now marker persists while
paused, progress counts completed sentences.

### D-12 · Touch targets below 44px — FIXED
Measured live: small buttons 38px, icon/avatar 40px, nav-close 36px, “View all” 31px,
sidebar items 43px, selects ~38px (design §15: ≥44px). All raised to ≥44px
(bottom-nav items 52px).

### D-13 · Home hierarchy ignored returning users — FIXED
Design §9 note: Continue-reading first, hero shrinks after first book. Was: hero →
continue card → showcase grid. Now Continue card is first and the hero compacts
(no art slot) when a book exists. “Unlock more characters” + “Collect rewards” merged
into one “Next unlock” block per the same note.

### D-14 · Mobile: Achievements unreachable — FIXED
Bottom bar has 4 items (design §3); desktop sidebar link is hidden on phones.
Now Rewards on mobile is the two-tab screen the §3 note recommends
(Rewards | Achievements, `role=tablist`).

### D-15 · Library used native prompt()/confirm() — FIXED (rename/delete)
Rename via `prompt()`, delete via `confirm()`. Now inline rename (input+Save/Cancel)
and inline two-step delete. Still native `confirm()` for clear-data/sign-out in
Settings (minor, noted OPEN in §10).

### D-16 · Mini-player on Home was dead — FIXED
Before opening any book: prev/next did nothing, Play just opened the reader,
time read `0:00 / 0:00` despite the sample text beside it. Now the mini-player
always drives the sample, shows `~0:36` total estimate, and reflects position.

### D-17 · Book covers changed colour when sorting/deleting — FIXED
Cover colour was `colors[i % len]` (index in current sort) from an off-palette set
(greens/browns/purples not in §8.1 tokens). Now stable per book (hash of book id)
from token colours only.

### D-18 · Still open (design, not addressed this pass) — FIXED
- **FIXED 26 Dec (routing):** hash routing (`#/library`, `#/read/:id`, …) — Back button, refresh-into-reader and deep links work (verified live). Character/hero art slots remain placeholders by owner request (artwork pending).
- Real routes (`/library`, `/read/:id`, …): still single-page view-state. Back
  button, deep links, refresh-into-reader don't work. Structural — recommend routing pass.
- Character portrait art & hero art: placeholder slots remain **by owner request**
  (no image made yet); see §5. Voice faces are now monogram tiles (mitigation, not art).
- Reader text-settings (§10.4) exists now as a select; highlight-style/font controls
  live in Settings only (acceptable, but §10.4 implies in-reader access).
- Word-level highlight: deferred by design/plan (no timestamps) — not a flaw.
- PWA/offline/sync: post-hackathon per plan Phase 5 — not flaws.

## 5. “AI-generated look” audit (design.md §7's own anti-tells)

Scored 1–5 per `design-game`/`game-designer` (adapted for a reading app):

| Area | Before | Notes |
|---|---|---|
| Background & atmosphere | 2 | Flat paper + dashed placeholder box where the character should be |
| Colour palette | 3 | Token core is cohesive; off-palette book covers + gradient washes undermined it |
| Responsive layout | 3 | No h-overflow at 360/768/1024/1440 (live ✓); tablet breakpoint differs from §9 (sidebar from 768px, not 1100px) |
| Animations & transitions | 2 | Highlight fade only; hard view swaps; petal keyframes shipped as dead CSS |
| Particles / juice | 1 | None. Unlock moment (petal burst + chime, §14) didn't exist (burst added; chime needs an asset) |
| Typography | 3 | Serif pairing per spec; but Title Case everywhere (§8.3 wants sentence case) |
| Habit feedback / juice | 2 | Static XP pill; unlocks happened silently (now: pause-time toast + preview) |
| Chapter/session end | 2 | Toast only; no summary card (plan §3.5); auto-recall unreliable (E-07) |
| Character expression | 1 | Reader “portrait” was a generic flower pictogram that never reacts |
| First impression | 2 | Modal over hero at 600 ms + empty artwork slot (landing + wizard now fix the modal part) |
| **Thematic identity (screenshot test)** | **1** | A screenshot showed “pink serif upload page”: no anime character, no reader identity — voice cards used stock pictograms (flower/sword/sparkle/sun) |

Specific tells found (each checked against §7's list):
1. **One coloured word in the headline** — literally called out in §7; hero had
   crimson “Books”. → FIXED (whole headline ink, italic serif only).
2. **Every block an identical rounded card** — Home was 6 same-radius/border cards
   incl. non-actionable stat blocks. → FIXED for stats (space + top rule); actionable
   cards (upload, preview, player) kept per §7.
3. **Sparkles/ornaments everywhere** — sunburst “sparkle” icon on XP pill, headings,
   Recall button; pagoda pictogram + quote in sidebar; “— on a stack of books” filler
   caption. → FIXED (removed; quote text kept, pagoda icon gone).
4. **Gradient washes behind text** — continue-card, rewards-card, hero-art all had
   blush gradients. → FIXED (flat fills).
5. **Emoji/glyph icons** — 🔒 in the voice `<select>`, `＋`, `→`/`←` text arrows,
   `✓` text checks (the app had just replaced emoji with SVG, then reintroduced
   glyphs). → FIXED (SVG icons, “(locked)” text).
6. **Generic pictograms instead of characters** — flower = “Cute Anime Girl”, sword =
   “Cool Anime Boy”, giant flower as reader portrait. → MITIGATED (monogram tiles +
   name/descriptor); real commissioned/Own art still needed (design §7 art rights).
7. **Filler marketing copy** — “Turn your books into captivating audio experiences…”,
   “Earn points, unlock rewards and more!”, “Read more to unlock new voices!”.
   → FIXED (plain, says what the button does, §16).
8. **Title Case headings** — every heading/button. §8.3: sentence case everywhere.
   → FIXED (incl. “My library”, “Upload a book”, hero H1 now matches §10.1 text).
9. **Dead ornament system** — `.petal`/`.moon`/`.hero-figure` CSS with no elements.
   → FIXED (removed; a small petal burst now exists only on unlock tap, per §14).
10. **Template showcase Home** — §9's own warning (“mockup Home is a showcase”).
    → FIXED for returning users (Continue first, compact hero, merged unlock block).

**Kept intentionally:** the top-right hero artwork placeholder slot (and the landing
art slot) remain, per the owner's instruction that the image isn't made yet. They are
now quiet flat slots (“Character artwork coming soon”) instead of gradient boxes —
but a screenshot still won't show a character until real art lands. That's the
single biggest remaining design gap.

## 6. Accessibility — summary

Passing (verified): text contrast — ink/paper 16.2:1, ink-soft/paper 6.26:1,
crimson/paper 6.45:1, white/crimson 6.89:1, error text 9.29:1 (all ≥4.5);
2px crimson focus outline; icon buttons labelled; decorative icons `aria-hidden`;
highlight has background **and** left bar (not colour alone, §15); reduced-motion
media query existed.
Fixed: D-09/D-10/D-12 above, skip-link added, roving tabindex.
Still open: streak bars use sakura at 2.04:1 (aria-hidden, values duplicated in text —
low risk); no screen-reader announcement of sentence changes; modal return-focus;
`confirm()` dialogs (Settings) aren't custom-labelled; Google Fonts is render-blocking
and external (offline = Georgia fallback, by design §8.3 fallback stack).

## 7. Responsive & performance

Passing: no horizontal overflow at 360/768/1024/1440 (live); bottom-nav offsets the
sticky player; first-load JS 207 kB (build output).
Open:
- **Sticky player height**: FIXED 26 Dec — mobile player collapses secondary
  controls (speed/voice/volume/fullscreen/recall/done) behind a “More controls”
  toggle (152px at 390px wide, verified live).
- **`putAudio` loads every cached blob into memory on every sentence** to total
  bytes (`orderBy().toArray()` materialises Blobs) — O(cache) per sentence, up to
  the 200 MB cap. Sum sizes without loading payloads.
- **`listBooks` loads full books incl. original file Blobs** to render a list —
  should project metadata only.
- Every Basic-voice sentence first POSTs `/api/tts` and logs a red 503 in the
  console (expected in guest mode; visible in DevTools/network for judges).
- Tablet breakpoint: sidebar appears at ≥768px (design: desktop ≥1100px);
  content is squeezed but usable (verified 768px).
- Weak audio-cache key (32-bit djb2 + length): a 400k same-length structured probe
  found no collision, so this is theoretical — but a wrong-audio collision would
  break “highlight matches speech every time” (§17). Prefer SHA-1 like `fileHash`.


> **Update 26 Dec:** SR sentence announcements (aria-live), modal return-focus, streak-bar contrast (ink-soft), `listBooks` metadata projection (file blobs loaded on open), SHA-1 audio-cache keys, and the 1100px desktop breakpoint (tablet = drawer + bottom bar, verified at 900px) are FIXED. `putAudio` cursor eviction done earlier.
> **Update 27 Dec:** unlock-moment chime (WebAudio-synthesized on tap, design §14), reader side portrait reusing girl/boy hero art by voice gender, and the last native `confirm()`s (sign-out, remove-books) replaced with the shared custom confirm modal — FIXED, verified live.
> **Update 27 Dec (Audit.md Immediate list):** FUNC-001 field-level book updates (no file-less put() writes on savePos/open/rename/OCR), SEC-001 honest delete-account failure + client status check/sign-out, SEC-002 per-user local deletion, SEC-003 identity reset before loading stored prefs/stats, FUNC-002 live prefs ref in playFrom (voice/speed changes apply mid-playback), FUNC-003 streaming UTF-8 sniff for Hindi TXT (+ regression test), UI-002 pushState navigation (Back stays in app, verified), UI-003 ink colour on round/icon buttons, UI-004 guest account-card scope fix, SRV-001 pre-generated Sarvam sample clips (guest-safe, no per-play cost), SRV-008 guests no longer see Sign out in Settings — FIXED, verified live. `Audit.md` committed alongside.

## 8. What actually passes (keep doing these)

- `npm test` 9/9; `npm run build` clean (after F-01 fix).
- TXT upload end-to-end (chapters, Hindi sentences detected + rendered), DOCX and
  EPUB text extraction, JPG → pending-OCR book, unsupported-type copy exact (§11),
  password/DRM copy paths exist, empty/blank handling, global rate limit 30/min
  (live 429 after 30), >600-char rejection, reserve/release on upstream failure
  (allowance restored), replay-from-cache costs 0 TTS calls (live mock count),
  prefetch is exactly one ahead (live mock count: 7 calls / 7 sample sentences),
  jump-to-sentence only fetches from the new point, voice preview now picks the
  right gendered browser voice live (Hana→Heera/pitch 1.4, Ren→David/pitch 0.62 —
  the recent `9b54ee9` fix works on Chrome/Windows; no `voiceschanged` listener
  remains a first-load race on some browsers), sentence-case… see §9, contrast (§6),
  no h-overflow (§7), upload size limits (25 MB / 10 MB images) enforced.

## 9. FIXED in this pass (design-related + F-01 drive-by)

Verified by `npm run build` ✓, `npm test` 9/9 ✓, and a live smoke run
(landing → sample → dark settings → PDF preview → reader → Space-pause) ✓.
Files: `app/page.tsx`, `app/globals.css`, `app/layout.tsx`, `app/icon.svg` (new),
`components/icons.tsx`, `lib/types.ts`, `lib/player.ts`, `lib/extract/extract.ts`,
`public/pdf.worker.min.mjs` (new, vendored from pdfjs-dist). No backend files touched.

- F-01 PDF worker (public/ verbatim worker; both extractor + page-render call sites).
- Favicon 404 → `app/icon.svg` (also fixes the recurring console 404).
- D-01 dark theme tokens + device/light/dark setting; dark-safe overrides (buttons
  use `--paper` text on crimson per §8.2, error/voice-tile/toast colours).
- D-02 landing view (§10.1 headline/points/sample-first); chrome hidden there.
- D-03 onboarding wizard (3 steps, voice preview, sample-first escape hatch).
- D-04 settings: language, theme, reading font (Atkinson + Noto Devanagari subsets
  in layout), highlight style, reduce-motion, what-you-read, storage used,
  delete-account with typed confirmation (calls existing `DELETE /api/me`).
- D-05 volume (live, persisted, both engines), fullscreen button + F, Space/←/→.
- D-06 manual-scroll pauses auto-follow + “Back to reading position”.
- D-07 upload preview (editable title, chapters, language, first text, Add/Cancel).
- D-08 spec copy alignment (§11), Basic-voice chip, 401/429 toasts, persistent
  error toasts, quota-exceeded copy, empty-library sample button, sentence
  loading/failed states, play-button preparing ring.
- D-09 modal focus-on-open/trap/Escape (both dialogs).
- D-10 roving tabindex + `aria-current`; sample sentences keyboard-operable.
- D-11 highlight persists on pause; progress counts completed sentences.
- D-12 all interactive targets ≥44px.
- D-13 Continue-first + compact returning hero; merged Next-unlock block.
- D-14 mobile Rewards/Achievements two-tab screen.
- D-15 inline rename/delete in Library (no prompt/confirm there).
- D-16 mini-player drives the sample; honest `~0:36` estimate.
- D-17 stable token-colour book covers.
- §5 tells 1–5, 7–10 fixed; #6 mitigated with monograms (art still owed).
- Reader text-size select (§10.4); chapter change now saves position;
  previewing-voice visual state; unlock toast at pause with petal burst (§14);
  hero `em` italic-only; flat surfaces (gradients removed); dead petal CSS removed;
  supported-formats copy now includes PNG (matches `accept`).

- Round 2 (owner follow-up): default theme is now **light** (was Match-device);
  Settings apply instantly on change (Save button removed, two-column compact
  layout); onboarding collapsed to one screen (name + voice/preview + goal,
  Skip/Start); Home “Resume” now opens **and plays** in one tap; topbar upload
  button (preview card renders on any view); tighter spacing/heights to reduce
  scrolling. Re-verified: build ✓, tests 9/9 ✓, fresh-browser smoke (light
  default, no Save button, theme flips instantly without clicking Save) ✓.

## 10. Still open / recommended next (priority order)

1. **Backend owner:** B-01 unlock check, B-02 persistence/metering, B-03 activity
   validation, B-04 PATCH allow-list, B-05 delete completeness, B-06 OCR rewrite
   (real Document AI multipart + per-user cap + refund on failure), B-07 stop
   sending book text in `sectionId`, B-11 Next upgrade.
2. **Extraction:** F-02 repeated-line deletion (guard with page-count/formfeed or
   positional header/footer detection), F-03 hard ≤500 split, F-04 heading/outline/
   spine chapter sources, ~~F-05 EPUB silent-drop~~ FIXED (d98a297), ~~F-07 abbreviation handling~~ FIXED (d98a297).
   Add the plan §19 fixture matrix (two-column paper, 300-page book, angled photo…)
   as automated tests — currently only cleanup unit tests exist (9).
3. **Economy:** E-01 credit real playback time (audio `currentTime`/utterance timing,
   speed-aware), E-02 streak = goal day + freeze, E-03 remove farmable recall/XP
   (server-issued questions, chapter XP once per chapter per book), E-04 lengthen
   sample or credit its minutes, E-05/E-06 settle the unlock/badge tables in the
   decision logs, E-07 fix stale-closure auto-recall.
4. **Design debt:** real character/hero art into the kept placeholder slots
   (top-right hero + landing + reader side), real routes/deep-linking (D-18),
   collapse mobile player controls, replace remaining native `confirm()`s,
   screen-reader sentence announcements, custom hexagon badge art (§8.5).
5. **Untested here:** real Sarvam TTS/OCR/105B (needs key + ₹50 audition budget per
   plan), real Google/Supabase auth (needs project), iPhone Safari autoplay,
   Android Chrome, Firefox, network-loss/tab-background/phone-lock playback,
   two-tab overspend across serverless instances, physical screen readers.

## Appendix — reproduction pointers

- Servers: `npm run build && npm start` (guest, no env) on :3100; dummy-key on
  :3101 for API-negative tests. Fixtures were generated in a temp dir (valid PDF via
  Chrome `page.pdf()`, hand-built DOCX/EPUB/zips, 1×1 JPEG) and uploaded via
  `<input type=file>`; TTS/OCR were mocked by route interception for client-flow
  tests (request counts asserted). Unit probes ran under vitest against
  `lib/extract/cleanup.ts` and were removed after use.
- Key commands: `npm test` (9 passed), `npm run build`, `npm audit --omit=dev`
  (1 critical, 1 high), contrast script (WCAG ratios in §6).
