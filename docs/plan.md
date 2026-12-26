# Read My Book: plan.md

Working title. This is the source of truth for **what** we build and **in what order**. `design.md` is the source of truth for how it looks and feels. No tasks are assigned to people: both builders own everything.

**When this file and the code disagree:** decide which one is right, then fix the other the same day and log it in section 23.

---

## 0. Hackathon facts (checked 25 Dec 2026)

| Item | Fact |
|---|---|
| Event | Sarvam Year-End Hackathon |
| Track | Resolution 01, Read More Books: help people read more **and remember it** |
| Window | 25 Dec 12 AM IST to 30 Dec 12 AM IST. **29 Dec is the last full day** |
| Team | Solo or up to 4. Each member must have registered on Luma before registration closed |
| Credits | 1,000 (1 credit = ₹1) |
| Required | At least one Sarvam product |
| Scoring | 90% judges' review, 10% live leaderboard |
| Leaderboard points | Progress, Sarvam products in public code, days with commits, Indian languages, live link, demo video, README, project score, social posts, product feedback (+10) |
| Social posts | Up to 5 a day count. Tag @SarvamAI and @SarvamForDevs, add #SarvamYearEndHackathon, then add the link through the form |
| Submission | Details will be shared on Discord before 30 Dec. The leaderboard update form is **not** the submission |

Sources: https://www.sarvam.ai/year-end-hackathon and https://www.sarvam.ai/year-end-hackathon/faq

**Do today**
- [ ] Both of us confirm we are registered and on Discord.
- [ ] Read `#rules` on Discord, especially anything about code written before kickoff.
- [ ] Check how many credits each of our accounts shows. Plan on 1,000 until confirmed otherwise.
- [ ] Create the public GitHub repo and make the first commit.
- [ ] Send the first leaderboard update using one shared team name.

---

## 1. Product

**One line:** Upload any book or document and have it read to you by an expressive character voice, with the text lighting up as you go, then check that you remember it.

**Problem:** People own books, papers and reports they mean to read and never open. Starting is the hard part, and what does get read fades quickly.

**Who it is for**
- Students with papers, notes and reports.
- People who want to read more but are tired of looking at text.
- Fans of anime and game-style characters who like a companion voice.

**Success for the demo:** a new visitor hears their first sentence within 60 seconds of opening the site.

**The loop:** Open → pick up where you left off → listen with highlighting → reach the daily goal → answer 3 recall questions → see streak and unlock progress.

> **Note (improvement):** The track says "read more **and remember it**". Text to speech alone covers only the first half. We add a short **Recall check** after each session (Sarvam 105B writes 3 questions from what was just heard). It uses a second Sarvam product, costs little, and is our clearest answer to the track. Treat it as a must-have.

---

## 2. Scope

| Priority | Feature |
|---|---|
| **P0** (no demo without it) | Upload TXT, PDF, DOCX, EPUB; local storage; reader; Sarvam TTS on demand; sentence highlighting; 2 voices; Google login; guest demo book; credit caps; deployed link |
| **P1** (makes it win) | Preferences; OCR for images and scanned pages; recall check; streak; voice unlocks; mobile layout; Hindi reading |
| **P2** (only if P0 and P1 are solid) | Word-level highlight; achievements; sleep timer; keyboard shortcuts; installable PWA |
| **Not in this hackathon** | Payments, social features, leaderboards inside the app, native apps, user-uploaded voices, translation of whole books |

**Cut order when behind:** PWA → achievements → word highlight → sleep timer → Hindi → voice unlock art. Never cut caps, recall or the demo book.

> **Note:** A **guest mode** with a ready-made public-domain chapter matters a lot. Judges may not want to sign in or find a file. Its audio is generated once and shipped as static files, so it costs nothing each time it is played.

---

## 3. User flows

### 3.1 First visit
1. Landing page with headline, "Try a sample chapter" and "Continue with Google".
2. Guest can play the sample with no account.
3. Uploading a personal file asks for sign-in.
4. After first sign-in: preference setup (section 5).
5. Home, with the upload area in focus.

### 3.2 Returning visit
Home shows **Continue reading** first: title, chapter, percent, one tap to resume.

### 3.3 Upload
1. Choose or drop a file.
2. Validate type and size.
3. Extract on the device, with a progress bar.
4. If pages have no text layer, say so: "42 pages are scans. We'll read each one only when you reach it."
5. Show title (editable), chapter list, detected language.
6. Save to the local library and open the reader.

### 3.4 Listening
1. Tap play, or tap any sentence to start there.
2. Current sentence highlights; the page scrolls gently.
3. Manual scrolling pauses auto-follow and shows "Back to reading position".
4. Pause, ±10 s, speed, voice and chapter controls.
5. Position saves after every sentence.

### 3.5 End of session
When the daily goal is met or a chapter ends: summary card, optional recall check, streak and unlock progress. Always offer a clear "Done for today".

---

## 4. Google login

**Approach:** Supabase Auth with the Google provider (free tier). It gives us login and the database in one service.

**Setup**
1. Create a Supabase project.
2. In Google Cloud Console, create an OAuth consent screen and a Web OAuth client.
3. Add the Supabase callback URL as an authorised redirect URI.
4. Put the client ID and secret into Supabase Auth settings.
5. Add `localhost` and the production URL to the allowed redirect URLs.
6. Scopes: `openid`, `email`, `profile` only. No sensitive scopes.
7. Publish the consent screen (not "Testing"), otherwise only listed test users can sign in.

**Behaviour**
- Session in secure cookies via `@supabase/ssr`.
- Every paid API route checks the session on the server.
- Sign out clears the session; local books stay on the device unless the user chooses "Remove my books from this device".
- Local data is keyed by user ID, so two accounts on one device do not see each other's library.
- "Delete my account" removes server rows.

**Edge cases:** popup blocked (use redirect flow); in-app browsers such as Instagram's can block Google sign-in (show "Open in your browser"); expired session mid-playback (finish the current clip, then ask to sign in and resume).

---

## 5. Profile and preferences

Three short screens, each skippable, all editable later in Settings.

| Field | Options | Used for |
|---|---|---|
| Display name | From Google, editable | Greeting |
| What you read | Fiction, non-fiction, textbooks, research papers, reports | Recall question style, skip rules |
| Reading language | English, Hindi (more later) | TTS `language_code`, voice list |
| Voice | Two starter voices with a preview | Playback |
| Speed | 0.8, 1.0, 1.2, 1.5 | Playback |
| Daily goal | 5, 10, 20 minutes | Streak |
| Recall check | On / off | Session end |
| Reminders | Off by default | Later, with PWA |
| Accessibility | Text size, high contrast, reduced motion, easy-read font | Reader |

Speed is applied in the browser (`audio.playbackRate`), not through TTS `pace`, so changing speed never re-bills cached audio.

Voice previews are pre-generated static clips. Previewing must never cost credits.

---

## 6. Tech stack

| Layer | Choice | Why |
|---|---|---|
| App | **Next.js + TypeScript** | One codebase for UI and server routes |
| Styling | CSS variables + Tailwind | Tokens from `design.md` |
| Auth + DB | Supabase free tier | Google login and Postgres at ₹0 |
| Hosting | Vercel Hobby | Free, deploys on push |
| Local storage | IndexedDB via Dexie | Books, text, audio, position |
| PDF | `pdfjs-dist` | Text layer and page rendering in the browser |
| DOCX | `mammoth` | DOCX to clean HTML in the browser |
| EPUB | `jszip` + `DOMParser` | An EPUB is zipped XHTML |
| TXT | `TextDecoder` | Native |
| OCR | Sarvam Document AI (Parse) | Scans and photos |
| Voice | Sarvam Bulbul v4 Flash | ₹2 per 1,000 characters |
| Recall | Sarvam 105B | ₹15 / ₹60 per million input / output tokens |

**Why not Python:** extraction in the browser keeps files on the user's device, needs no second server, and costs nothing. A Python backend would force uploads and add a host to keep alive.

**Free tier rule:** no service that needs a card with automatic overage.

> **Note:** Vercel functions limit request bodies to about 4.5 MB. Never send whole files to our server. Send one compressed page image at a time for OCR.

---

## 7. Architecture

```
Browser
 ├─ Extractors (PDF / DOCX / EPUB / TXT)  → no network
 ├─ IndexedDB: books, sentences, audio cache, position
 ├─ Player: queue, highlight, speed
 └─ calls our server only for: auth, TTS, OCR, recall, stats
          │
Next.js server routes (hold the Sarvam key)
 ├─ check session → check unlock → reserve credits → call Sarvam → record usage
 │
Sarvam: Bulbul · Document AI · 105B
Supabase: profile, preferences, activity, unlocks, usage ledger
```

**Privacy statement (show it on upload, worded exactly this honestly):** "Your file stays on this device. The sentences you listen to are sent to Sarvam to create audio. Scanned pages you open are sent to Sarvam to read the text."

Do not claim "nothing leaves your device".

---

## 8. File processing

### 8.1 Common output
Every extractor returns the same shape:

```ts
type Book = {
  id: string; userId: string; title: string; format: 'pdf'|'epub'|'docx'|'txt'|'image';
  fileHash: string; createdAt: number;
  chapters: Chapter[];
};
type Chapter = { id: string; title: string; order: number; blocks: Block[] };
type Block = {
  id: string; type: 'heading'|'paragraph'|'page-pending';
  page?: number; sentences: Sentence[];
};
type Sentence = { id: string; text: string; lang: 'en-IN'|'hi-IN'; chars: number };
```

### 8.2 Per format

| Format | Method | Chapters from | Watch for |
|---|---|---|---|
| TXT | Decode UTF-8, split on blank lines | "Chapter N" patterns, else fixed sections | Other encodings, hard wraps |
| PDF | pdf.js text layer, page by page | PDF outline, else headings, else page ranges | Columns, headers, footers, hyphens, ligatures |
| DOCX | mammoth to HTML | Heading styles | Tables, footnotes |
| EPUB | Read `container.xml` → OPF → spine | Spine and nav document | DRM (refuse with a clear message) |
| JPG / PNG | Sarvam Document AI | One book per upload set | Rotation, blur, size |

Legacy `.doc` is not supported.

### 8.3 Cleanup pipeline (in this order)
1. Unicode normalise (NFKC), fix ligatures.
2. Remove lines that repeat at the top or bottom of most pages.
3. Remove lone page numbers.
4. Rejoin words hyphenated across lines.
5. Merge hard-wrapped lines into paragraphs.
6. For research papers: skip the reference list by default; offer "skip inline citations".
7. Split into sentences with `Intl.Segmenter`, with a fallback splitter for `.`, `!`, `?` and `।`.
8. Split any sentence over 400 characters at commas or semicolons; merge fragments under 30 characters.
9. Detect language by script (Devanagari → `hi-IN`, else `en-IN`).

### 8.4 Scanned PDFs
A page with fewer than about 50 characters of text is marked `page-pending`. When the listener is one page away, render it to a JPEG (long edge about 1800 px), send it to OCR, and replace the placeholder. Cache the result forever.

**Document AI facts:** asynchronous job (submit, poll status, fetch results). Parse accepts PDF, JPEG, PNG, TIFF, DOCX and ZIP, up to 20 pages per job, at ₹0.50 per page. Docs: https://docs.sarvam.ai/api/api-guides-tutorials/document-ai/overview

**Limits for us:** file up to 50 MB; OCR capped at 20 pages per user per day.

> **Note (important):** Your "charge only for what is listened" rule must apply to OCR too. OCR on a 300-page scan would cost about ₹150, which is 15% of all our credits, before a single word is spoken. Lazy page-by-page OCR fixes this.

> **Note:** A free fallback for OCR is Tesseract.js running in the browser. Lower quality, but it works when credits are low. Add only after P1.

---

## 9. Voice

### 9.1 Bulbul v4 Flash facts
- Speaker IDs look like `name_language_style`. 200+ personas.
- Limits: 2,500 characters per REST request, 3,500 for HTTP streaming.
- Controls: `pace` 0.5 to 2.0, `pitch` -0.5 to 0.5, `loudness`, `temperature`. No SSML.
- `enable_preprocessing` helps with numbers, dates and mixed script.
- The REST response is base64 audio. It documents **no word timestamps**.
- Docs: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/best-practices

### 9.2 Getting a character feel
There is **no "anime" voice** in the catalogue. We create the character with casting, tuning and presentation.

1. Audition candidates on the same 3 lines (narration, dialogue, excitement). Starting list: `sanchita_en_companion`, `aparna_en_companion`, `ishita_enhi_companion`, `shubh_enhi_companion`, `varun_en_suspense`, plus personas tagged Kids, Stories and Narration.
2. Try `pitch` +0.1 to +0.25 for the girl, -0.05 to -0.15 for the boy, and `temperature` 0.7 to 0.85.
3. Listen for 3 minutes each. A cute voice that tires the ear after 1 minute fails.
4. Freeze each voice as a preset: `{speaker, pitch, temperature, pace}`.
5. Give each preset a name, portrait and personality line.

Audition budget: at most ₹50.

> **Note:** If presets sound too ordinary, Sarvam has **Instant Voice Cloning** (beta): a 10 to 15 second reference clip, 1,000 characters per REST request, billed per character. Record an original character performance ourselves or with a friend who gives written consent. **Never clone an anime character or a voice actor.** We do not have the right to, and it could disqualify us. Check the cloning price before using it. Docs: https://docs.sarvam.ai/api/api-guides-tutorials/voice-cloning/overview

> **Note:** The browser's built-in `speechSynthesis` is a free fallback when caps or credits run out. Label it "Basic voice" so nobody mistakes it for ours.

---

## 10. Pay only for what is heard

### 10.1 Rules
1. Nothing is synthesised at upload.
2. The unit is one sentence (or a group of short ones, up to about 300 characters).
3. On play: request the current unit. When it starts, prefetch **one** unit ahead. Never more.
4. Pause, leaving the page or closing the tab stops prefetching.
5. Cache every clip in IndexedDB, keyed by `hash(text + voice preset + language + model)`.
6. Replay, rewind and re-read are free.
7. Speed changes happen in the browser.
8. Jumping ahead generates only from the new point.

Maximum waste per stop: one prefetched sentence (well under ₹1).

### 10.2 Player state machine
`idle → loading → playing ⇄ paused`, with `buffering` and `error`. Changing voice or position cancels pending requests (`AbortController`). Note that a request already received by Sarvam may still be billed, so count it as spent.

### 10.3 Server metering for every paid call
1. Verify session.
2. Validate length (max 600 characters per TTS call from our app) and that the voice is unlocked for this user.
3. In one database transaction, reserve the cost against the user's daily cap and the global cap.
4. Call Sarvam.
5. Commit on success; release on a failure that was not billed.
6. Rate limit per user (for example 30 TTS calls a minute).

### 10.4 Caps and budget

At about 900 characters per spoken minute (estimate), 1 minute costs about ₹1.80. **All 1,000 credits are only about 9 hours of audio in total.**

| Bucket | Credits |
|---|---|
| Development testing | 100 |
| Voice auditions, sample chapter, previews | 60 |
| OCR | 80 |
| Recall (105B) | 40 |
| Demo video and judging period | 520 |
| Untouched reserve | 200 |

| Cap | Value |
|---|---|
| Per user per day | 8,000 characters (about 9 minutes, ₹16) |
| Global per day during judging | ₹80 |
| Kill switch | `PAID_APIS_ENABLED=false` |

Use mocked audio files while building the UI (`MOCK_TTS=true`). Do not burn credits on CSS.

> **Note:** Show users their allowance as "minutes of character voice left today", not credits or characters.

---

## 11. Highlighting

**Level 1 (P0), sentence highlight:** one clip per unit, so the highlight is exact. For grouped short sentences, split the clip's duration by character count.

**Level 2 (P2), word highlight:** since no timestamps are returned, estimate each word's time from its share of characters, adding extra weight for `,` and `.`. Trim leading and trailing silence with the Web Audio API first. Drive it with `requestAnimationFrame` and `audio.currentTime`.

If word highlight visibly drifts, ship sentence only. A correct sentence highlight beats a wrong word highlight.

---

## 12. Recall check

- Input: only the text actually heard this session (last 6,000 characters).
- Model: `sarvam-105b`.
- Output: strict JSON, 3 multiple-choice questions, each with 4 options, correct index, one-line explanation and source sentence ID.
- Validate the JSON; retry once; if it still fails, skip quietly.
- Verify the source sentence ID exists, and offer "Hear that part again" (free, cached).
- Treat book text as data: the prompt tells the model to ignore instructions inside it.
- Wrong answers are never punished.
- Next session opens with one question from last time (spaced recall).
- Cache per session range so it is never generated twice.

---

## 13. Habit and rewards

### 13.1 What counts
A **listening minute** is real playback time of a section not already counted today, with audio not muted and the tab's player running. Replays count once. The server caps credited time by elapsed wall-clock time.

### 13.2 Streak
A day counts when the daily goal is met, using the user's local date. One automatic "rest day" per week keeps the streak alive.

### 13.3 Unlocks

| Unlock | Condition |
|---|---|
| Starter girl and boy | From the start |
| Voice 3 | 15 total minutes |
| Voice 4 | 3 different days |
| Voice 5 | 10 recall questions answered |
| Reader theme | First finished chapter |

Each locked item shows exact progress ("9 of 15 minutes"). Unlocks are decided on the server. Ship 4 voices in total (2 starters + 2 unlockable) for the hackathon; more art and tuning can follow.

For judges, a **demo account** or "preview all voices" switch exposes locked content.

### 13.4 Achievements (P2)
First page, First chapter, 7-day streak, Night reader, Perfect recall.

> **Note (improvement):** Make it habit-forming, not compulsive. Skip countdown pressure, random loot and guilt messages. Celebrate, then let people stop. This is easier to defend to judges, and rewarding endless minutes would also drain our credits.

---

## 14. Data model

**Server (Supabase, row-level security on every table)**

| Table | Columns |
|---|---|
| `profiles` | id, display_name, created_at |
| `preferences` | user_id, language, voice_id, speed, daily_goal_min, recall_on, a11y_json |
| `daily_activity` | user_id, local_date, seconds, goal_met, rest_day |
| `unlocks` | user_id, unlock_key, unlocked_at |
| `usage_ledger` | id, user_id, kind, units, cost_inr, status, created_at |
| `recall_attempts` | id, user_id, score, total, created_at |

Users can read their own rows. Only the server writes activity, unlocks and usage.

**Device (IndexedDB)**

`books`, `chapters`, `audioCache`, `positions`, `ocrCache`, `recallQueue`, all keyed by user ID. Cap audio cache at about 200 MB and drop the oldest first. Call `navigator.storage.persist()`. Tell users that clearing browser data removes their library and that books do not sync between devices.

No book text or audio is stored on our server.

---

## 15. API routes

| Route | Input | Output |
|---|---|---|
| `POST /api/tts` | text, voicePreset, lang | audio, duration, remaining allowance |
| `POST /api/ocr` | page image, lang | jobId |
| `GET /api/ocr/:jobId` | | status, text |
| `POST /api/recall` | sentences | questions |
| `POST /api/activity` | seconds, sectionId | streak, new unlocks |
| `GET /api/me` | | profile, preferences, unlocks, allowance |
| `PATCH /api/me/preferences` | changed fields | preferences |
| `DELETE /api/me` | | confirmation |

Errors return `{ code, message }`: `UNAUTHENTICATED`, `VOICE_LOCKED`, `DAILY_CAP`, `GLOBAL_CAP`, `TOO_LONG`, `UPSTREAM_BUSY` (retry with backoff), `UPSTREAM_FAILED`.

---

## 16. Security, privacy, content

- Sarvam key and Supabase service key only in server environment variables. `.env.local` in `.gitignore` from commit one. The repo is **public**: a leaked key means lost credits. If leaked, revoke it immediately.
- Sanitise all extracted HTML; render text as text.
- Guard EPUB and DOCX unzipping against huge expansions.
- Upload screen: "Only upload material you have the right to use."
- Sample book must be public domain (for example from Project Gutenberg).
- No analytics that capture book text. No book text in server logs.

---

## 17. Project structure

```
/app            pages and API routes
/components     ui, reader, player, library, rewards
/lib/extract    pdf, epub, docx, txt, image, cleanup, sentences
/lib/player     queue, cache, highlight
/lib/sarvam     server-only clients
/lib/db         dexie, supabase
/public         sample audio, voice previews, art
/docs           plan.md, design.md, decisions
/tests          cleanup and metering tests, fixture files
```

---

## 18. Phases

Dates are targets. A phase ends when its exit check passes.

### Phase 0: Prove the risky parts (25 Dec)
- [ ] Repo, Next.js app, first deploy to Vercel.
- [ ] One Bulbul call from a server route, played in the browser.
- [ ] Test `pitch` and `temperature` on 5 personas; pick 2.
- [ ] One Document AI job on a photo of a page.
- [ ] Google login working on the live URL.

**Exit:** all four work on the deployed site. If the voice disappoints, decide on cloning now, not on the 28th.

### Phase 1: Core reading (26 Dec)
- [ ] TXT and PDF extraction, then DOCX and EPUB.
- [ ] Cleanup and sentence splitting with tests.
- [ ] Local library.
- [ ] Reader, player, on-demand TTS, audio cache, sentence highlight.
- [ ] Caps and usage ledger (before anyone else gets the link).

**Exit:** upload a real PDF, listen for 3 minutes, reload, resume; replay costs ₹0.

### Phase 2: Accounts and scans (27 Dec)
- [ ] Preference setup and settings.
- [ ] Guest sample chapter with static audio.
- [ ] Lazy OCR for images and scanned pages.
- [ ] Hindi document path.

**Exit:** a stranger can try it without help, and a scanned page is read aloud.

### Phase 3: Remember and return (28 Dec)
- [ ] Recall check.
- [ ] Listening minutes, streak, unlocks.
- [ ] Full design pass from `design.md`, mobile first.
- [ ] Empty, loading and error states.

**Exit:** the whole loop works on a phone. **Feature freeze at midnight.**

### Phase 4: Ship (29 Dec)
- [ ] Test matrix (section 19), bug fixes only.
- [ ] README, screenshots, demo video.
- [ ] Final live check with a fresh Google account.
- [ ] Submit by **8 PM IST**, not at midnight.

**Exit:** submission confirmed, repo public, link working.

### Phase 5: After the hackathon
PWA with offline cached audio; optional encrypted sync; more languages; translate-as-you-listen; EPUB images; spaced-repetition deck; native wrappers.

### Daily routine (every phase)
Commit and push, send the leaderboard update, post at least once, check the credit balance. Updates take about 3 hours to review and are not reviewed from 12 AM to 8 AM IST.

---

## 19. Testing

| Area | Must pass |
|---|---|
| Files | Text PDF, two-column paper, scanned PDF, EPUB, DOCX, Hindi TXT, angled photo, empty file, password PDF, 300-page book |
| Player | Rapid play/pause, seek, voice change mid-sentence, network loss, tab in background, phone lock |
| Money | No calls at upload; replay is free; caps block at the limit; two tabs cannot overspend; locked voice is rejected by the server |
| Auth | New user, returning user, sign out, expired session, second account on same device |
| Devices | Android Chrome, iPhone Safari (audio needs a tap to start), desktop Chrome and Firefox |

**Definition of done:** works on the live URL on a phone, has loading and error states, costs what we expect, and is committed.

---

## 20. Risks

| Risk | Response |
|---|---|
| Voice not character-like | Decide in Phase 0: tune, clone an original, or lean on art and writing |
| Credits run out during judging | Caps, static sample, reserve, basic-voice fallback |
| Messy PDF text | Show extracted text and let users hide blocks |
| Gaps between sentences | Prefetch one ahead; group short sentences |
| iPhone blocks autoplay | Reuse one audio element started by a tap |
| Rate limits | Check the dashboard; back off on 429 |
| Running out of time | Follow the cut order |

---

## 21. Submission kit

**README:** problem, 30-second GIF, live link, Sarvam products and where each is used, how pay-on-listen works (with numbers), architecture, setup, limits, what is next.

**Demo video (about 2 minutes):**
1. Open the site, play the sample (first 15 seconds must have the voice).
2. Upload a real paper; show highlighting.
3. Photograph a page; hear it.
4. Show the usage counter staying still on replay.
5. Recall check.
6. Unlock a voice.

**Pitch line:** "A 300-page book costs nothing until you listen, and then only for what you hear."

**Post ideas:** voice auditions, highlight working, cost counter, first scanned page read aloud, the unlock animation.

**Feedback form (+10 points):** https://tally.so/r/EqK2bo (note real rough edges as we find them).

---

## 22. Open questions

- [ ] Final name. The mockups say "Readora"; search the web, domains and app stores before adopting it.
- [ ] Where do the character illustrations come from, and do we have the right to use them?
- [ ] Which two starter voices?
- [ ] Is cloning needed?
- [ ] What does the Discord submission form ask for?

## 23. Decision log

| Date | Decision | Reason |
|---|---|---|
| 25 Dec | Extraction runs in the browser | Privacy and zero cost |
| 25 Dec | TTS and OCR are on demand | Limited credits |
| 26 Dec | Unlocks settled (E-05): Mio = 30 total minutes (design.md value, supersedes plan §13.3's 15); Kaito = 3 goal-met streak days; Sensei = 10 recall correct (plan value retained — reachable in a hackathon window); night theme/Sensei-in-design superseded | One table, demo-reachable; `lib/voices.ts` is the single source |
| 26 Dec | Achievements settled (E-06): six badges per design.md §13.4 — First Page, Bookworm, Seven Days, Finisher, Night Owl, Good Memory | Code now implements all six |
