# Read My Book: Technical, Functional and UI/UX Audit

| | |
|---|---|
| Repository | https://github.com/RameezHiro/Read-My-Book |
| Commit audited | `c33ea66` on `main` (27 Dec 2026), clean working tree |
| Live deployment | https://read-my-book-plum.vercel.app/ (reference only) |
| Audit date | 27 December 2026 |
| Scope | Analysis only. No application file was changed. |

**How to read the evidence labels**

| Label | Meaning |
|---|---|
| **Reproduced** | Observed at runtime: the unmodified commit was built and driven in Chrome, or run directly in Node |
| **Code** | Follows directly from the source; not executed (usually because it needs Supabase or Sarvam credentials) |
| **Theoretical** | A risk that is visible in the code but was not triggered |

Line numbers refer to commit `c33ea66`. `page.tsx` always means `app/page.tsx`.

---

## 1. Executive Summary

### Project overview

Read My Book is a Next.js application that turns a user's own document into a listen-along book. Files are parsed in the browser, split into sentences, stored in IndexedDB, and read aloud one sentence at a time with the current sentence highlighted. Speech comes from Sarvam Bulbul, or from the browser's built-in speech engine when Sarvam is unavailable. A recall quiz, streaks and unlockable voices sit around that loop.

### Implementation maturity

A **working prototype with real depth**, not a mock-up. The full loop (upload, extract, listen, highlight, recall, unlock) runs. It is not yet dependable: several everyday actions have defects that damage data or do not do what the interface says.

The clearest pattern is that `flaws.md` reports more as fixed than the code supports. Of its 46 numbered issues, 21 are resolved, 23 only partially, and 2 are out of date because the design changed again (section 6).

### Major strengths

1. **Good product instincts.** Sentence-level clips make highlighting exact by construction, and lazy OCR and one-ahead prefetching respect a small credit budget.
2. **Privacy by architecture.** Original files are parsed on the device and never uploaded whole.
3. **Honest fallback.** Without Sarvam, playback continues and is labelled "Basic voice".
4. **Server-only secrets.** The Sarvam key and Supabase service key are read only in server code. No credential pattern was found in the Git history.
5. **Broad format support** with content sniffing, cancellation and plain-language errors.
6. **Real accessibility work:** roving tab stops, dialog focus trapping, a skip link and a polite live region.

### Most significant weaknesses

1. **Resuming a book from Home, or renaming one after a reload, permanently erases its stored original file** (FUNC-001). A scanned book can then never have its remaining pages read.
2. **"Delete my account" reports success when the server refused** (SEC-001).
3. **Accounts on one device are not isolated.** Signing in inherits the guest's progress, and "Remove my books" erases every account's books (SEC-002, SEC-003).
4. **Changing voice or speed during playback does nothing** until the user makes another move (FUNC-002).
5. **Guests never hear Sarvam where sign-in is configured**, so the "Try a sample" path shows an error and a browser voice (SRV-001). For a Sarvam hackathon this is the most costly product gap.
6. **The reader has no paragraphs** and very long lines (UI-001), which works against its main purpose.
7. **The browser Back button leaves the application** (UI-002), although `flaws.md` records it as verified working.

### General assessment

The concept fits the hackathon resolution and the core loop is well chosen. Most of the serious defects have small, local causes. Fixing roughly ten of them would change the product's reliability far more than any new feature.

| Severity | Findings |
|---|---|
| Critical | 1 |
| High | 12 |
| Medium | 28 |
| Low | 14 |

---

## 2. Project Understanding

### Product purpose

Reduce the effort of starting and finishing books by letting people listen while following the text, then check what they remember.

### Hackathon context

- The project's own documents describe the entry as Resolution 01, "Read more books **and remember it**" (`README.md`, `docs/plan.md` section 0).
- The public hackathon page was checked through a text summary. It confirmed nine tracks, that each project must use at least one Sarvam product, 90% judges' review and 10% leaderboard, and that submissions close on 30 December. **It did not show the individual track names**, so the exact track wording is taken from the repository and is unverified here.
- No compliance claim is made in this audit beyond what is stated above.

### Core user workflows

| Workflow | Path through the code |
|---|---|
| Try the sample | `page.tsx:843` → `openBook` (597) → `playFrom` (399) |
| Upload | `handleFile` (613) → `fileToBook` (`lib/extract/extract.ts:230`) → preview (748) → `confirmPreview` (647) |
| Listen | `playFrom` → `fetchTts` (`lib/player.ts:25`) → `/api/tts` → `speakSentence` (84) → `onEnd` → next sentence |
| Read a scan | `ocrPage` (672) → `/api/ocr` submit and poll |
| Remember | `finishChapter` (460) → `openRecallFor` (569) → `/api/recall`, or a local quiz |
| Return | `continueBook` (709), positions table, streak and unlocks |

### Technology stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16.5.3 (App Router, webpack), React 19.3.1, TypeScript 5 |
| Device storage | Dexie 4 on IndexedDB; `localStorage` for preferences and statistics |
| Extraction | `pdfjs-dist` 4.10.38, `mammoth`, `jszip`, `Intl.Segmenter` |
| Accounts and data | Supabase Auth (Google, PKCE) and Postgres |
| AI services | Sarvam Bulbul v4 Flash, Sarvam 105B, Sarvam Document AI |
| Tests | Vitest 2.1.9 |

### Major features and their true status

| Feature | Status |
|---|---|
| TXT, PDF, EPUB, DOCX upload | Implemented, with content-loss defects |
| JPG/PNG and scanned PDF through OCR | Implemented; live operation not verifiable here |
| Sentence playback and highlighting | Implemented and working |
| Five voices, three unlockable | Implemented; enforcement has gaps |
| Recall quiz | Implemented; the local fallback is weak and unusable in Hindi |
| Streaks, XP, six achievements, unlocks | Implemented; rules are inconsistent |
| Google sign-in | Implemented; not testable here |
| Cross-device progress sync | **Claimed in Settings, not implemented** (SRV-007) |
| Landing page | **Written but unreachable** through the interface (UI-006) |
| Notifications | **Placeholder**: the bell only shows a streak message (UI-007) |
| Pre-recorded sample and voice previews | **Documented, not implemented** |
| Word-level highlight, offline/PWA, book sync | Documented as deferred |

---

## 3. Repository and Architecture Analysis

### Structure

```
app/page.tsx            1,180 lines: every screen, all state, all client logic
app/globals.css           268 lines: all styling
app/auth/callback/      OAuth return page
app/api/{tts,ocr,recall,activity,me}/route.ts
lib/db.ts               Dexie tables: books, audioCache, positions
lib/player.ts           TTS fetch and cache, audio element, speech fallback
lib/extract/            format extractors, cleanup, sentence and chapter splitting
lib/server/             auth, metering, state, Sarvam clients
lib/voices.ts           voice presets and unlock thresholds
supabase/schema.sql     six tables with row-level security
tests/                  3 files, 31 tests
docs/                   design.md, plan.md
```

### Overview and data flow

```
Browser
  file → extract.ts → cleanup.ts → Book (chapters → sentences) → IndexedDB
  play → fetchTts: cache hit? ──yes──────────────→ <audio>
                  └─no→ POST /api/tts → unlock check → meter → Bulbul → cache → <audio>
                                    └ failure → speechSynthesis ("Basic voice")
  sentence ends → statistics (localStorage) → POST /api/activity once per minute
Server
  getUser → in-memory Maps (per process) ⇄ Supabase (best effort)
```

### External integrations

Sarvam (three products), Supabase, Google OAuth through Supabase, and Google Fonts loaded at runtime (`app/layout.tsx:20-21`).

### Architectural observations

- The **client/server boundary is sound**: secrets, metering and unlock decisions are on the server.
- **There are two sources of truth.** The client computes XP, streaks and unlocks from `localStorage`; the server computes its own version. The client never reads the server's (`page.tsx:308-310`), so they can disagree permanently.
- **Server state is per process.** Module-level `Map`s hold metering, activity de-duplication, recall credit, OCR caps and job ownership. On serverless hosting these reset on cold start and are not shared between instances.

---

## 4. Feature Implementation Audit

### 4.1 File uploads

`handleFile` checks the extension, then the size (25 MB, or 10 MB for images), then `sniffFile` checks the content. An `AbortController` supports cancelling. Duplicates are detected by a SHA-1 of the first 1 MB (`cleanup.ts:102-106`).

Limits seen:

- **Most larger Hindi TXT files are refused** (FUNC-003).
- UTF-16 and Windows-1252 text files are refused as "not supported", though they are common exports.
- Files can only be dropped on the Home drop zone. A file dropped elsewhere is not handled by the app.

### 4.2 Document processing and text extraction

| Format | What works | What does not |
|---|---|---|
| TXT | Blank-line paragraphs, "Chapter N" headings | Encodings above |
| PDF | Text layer, outline to chapters, scanned-page detection | Running headers and page numbers are read aloud; hyphenated words stay broken (FUNC-005) |
| EPUB | Spine order, path normalising, size guard | Quotations, sub-headings and `<div>` prose are lost; list items are read twice (FUNC-004); title and author metadata are ignored |
| DOCX | Heading styles to chapters | A list item that contains a nested list loses its own text (`extract.ts:91`); no expansion-size guard, unlike EPUB |
| Images, scans | One page at a time | Large photos fail, page order is lost, language is fixed (FUNC-012 to FUNC-014) |

### 4.3 Audio generation and playback

- One sentence is requested at a time, with one prefetched. Clips are cached under a SHA-1 of text, voice, language and model.
- Speed is applied in the browser, so it never causes new charges.
- Pause and resume work within a sentence for both engines.
- Failures fall back to browser speech.

Problems: in-flight requests are not shared, so a sentence can be bought twice (FUNC-006). Voice and speed changes are ignored during continuous playback (FUNC-002). A browser speech **error is treated as a normal finish** (`player.ts:114`), so a failing engine would run through the book silently while marking it heard (FUNC-016).

### 4.4 Text and audio synchronisation

This is the strongest part of the design. Each clip *is* one sentence, so highlight and speech cannot drift. A token (`tokenRef`) discards results from superseded requests, which protects against rapid skipping.

Remaining edges:

- **Sentence boundaries are the only risk to accuracy.** "He met Dr. Smith at the gate." becomes two units, spoken with a full stop after "Dr." (FUNC-017).
- Previewing a voice while a book is playing cancels the current sentence, and playback then **skips ahead** (FUNC-015, reproduced).
- Auto-scroll centres the sentence; `docs/design.md` section 10.4 asks for the upper third. Manual scrolling is detected only from wheel and touch, so keyboard or scrollbar scrolling is pulled back at the next sentence.
- Playback stops at the end of every chapter and never continues to the next (FUNC-010).

### 4.5 Voice selection

Five presets combine a Sarvam speaker, pitch and temperature with a name and unlock rule (`lib/voices.ts`). Selection exists on Home, in the reader and in onboarding.

- **Previews use the browser voice, never Sarvam** (`page.tsx:714-730`). The user is not hearing the voice being chosen, and the preview does not say so.
- Home lists only the first four voices (`page.tsx:867`), so Sensei appears only in Rewards and the reader.
- The pace a preset defines (`rate`) is used only by browser speech. It is not sent to Sarvam, so Sensei's "slow" character does not exist in the Sarvam voice.

### 4.6 Library and progress

- Rename, delete, sort and percentage read are present. There is no search or filter.
- Position is saved after each sentence, and restoring it after a reload worked in testing.
- Saving rewrites the entire book record each time (PERF-001), and two paths write back a copy without the file (FUNC-001).
- Deleting a book leaves its row in `positions` (reproduced: 0 books, 1 position), and its audio clips remain.
- Playing the sample writes it into the library table as a guest book.

### 4.7 Achievements and rewards

| Rule in `docs/design.md` 13 | In code |
|---|---|
| 10 XP per minute | Yes |
| 100 XP per chapter | Yes, earnable by tapping the last sentence (FUNC-009) |
| 20 XP per correct recall | Yes |
| **50 XP for meeting the daily goal** | **Missing** |
| **500 XP for finishing a book** | **Missing** |
| **Minutes count only when volume is above zero** | **Missing** |
| **120-minute daily cap** | **Missing** |

XP has no effect anywhere: voices unlock from minutes, streaks and recall. It is a number without a purpose.

### 4.8 Authentication

PKCE through Supabase, with a careful callback page that handles duplicate exchange. Sensible messages exist for offline and in-app browsers. Weaknesses are in what happens afterwards: state leaks between identities (SEC-003), and guests see "Sign out" (SRV-008).

### 4.9 Database interactions

`supabase/schema.sql` enables row-level security on all six tables, with owner-only reads and no client writes to activity, unlocks, usage or recall. That is a good model. All server writes go through the service role and are "best effort": errors are swallowed throughout, so a failing database would be invisible in both logs and interface.

---

## 5. UI/UX and Design Audit

> **Limitation:** Google Fonts could not be reached from the audit environment, so typefaces were judged from code, not from rendering. Layout, colour and behaviour were checked at 360, 390, 768, 1024 and 1440 px.

### 5.1 Landing page

A separate landing view exists (`page.tsx:811-830`), but no control leads to it; it opens only at the address `#/landing`. New visitors meet the dashboard with an onboarding dialog over it after 0.6 seconds (`page.tsx:339`).

- **Strengths:** a clear headline, two well-ranked actions, a visible character, and a sample without an account.
- **Weaknesses:** the dialog interrupts the first impression. The reading experience, which is the most persuasive thing the product has, sits below the fold as static text. Neither remembering nor Sarvam is mentioned in the hero.

### 5.2 Dashboard

- "Continue reading" correctly comes first for returning readers, but shows only the title and chapter. There is no progress, time left or excerpt.
- The full marketing headline, drop zone and complete sample text **remain for returning users**, so their own books never appear on Home beyond one line.
- Statistics are present but low on the page, and "Listen for 5 minutes to start a streak" is fixed text even when the goal is 20 minutes (`page.tsx:902`).

### 5.3 Navigation

- Five equal destinations; Achievements and Rewards overlap. On phones Achievements has its own tab **and** is a tab inside Rewards.
- Signed-in users see two avatars that both open Settings (`page.tsx:799-806`).
- The Back button leaves the site (UI-002).

### 5.4 Upload interface

Good: formats, limits, rights notice, progress, cancel, editable title and chapter preview. Weak: the drop zone is a focusable `<div>` without a role, "choose a file" is a 17 px-high target, and a corrupt EPUB is reported as "copy protected" (reproduced).

### 5.5 Voice selection

"Cute Anime Girl" and "Cool Anime Boy" describe a genre rather than a reader's needs. Character art exists for two of five voices; the others show initials, and Mio, Sensei and Hana all share one portrait in the hero and reader. Locked cards are dimmed to 65% opacity, which reduces their description text to about 3.0:1 contrast.

### 5.6 Reader

| Area | Assessment |
|---|---|
| Highlighting | Clear, uses background and marker, persists on pause, three styles |
| Hover style | **Identical to the current-sentence colour** (`globals.css:115-116`), so a resting mouse creates a second "current" sentence |
| Paragraphs | **None.** The test page contained 0 `<p>` elements and 15 inline spans |
| Line length | Text column measured 884 px wide at 17.3 px on a 1440 px screen, far beyond a comfortable line |
| Player on desktop | The progress bar is squeezed to a sliver and "Done for today" wraps to a second row |
| Player on phones | Covers about 150 px plus the tab bar; voice and speed are hidden behind "More controls" |
| Progress bar | Display only: it cannot be dragged or tapped |
| Dark theme | Text is comfortable, but **previous, next and full-screen icons are near-black on near-black**, about 1.2:1 (UI-003) |
| Footer | Shows developer text to readers, including the variable name `SARVAM_API_KEY` (`page.tsx:1102`) |
| Appearance settings | Text size is in the reader; font, theme and highlight require leaving for Settings |

### 5.7 Library

Covers use a stable colour and the title, which is a sensible answer to missing cover art. The colours are hard-coded (`page.tsx:935`) and one of four is close to the dark theme's background. Every card carries three permanent buttons, so management outweighs reading.

### 5.8 Achievements and rewards

Clear rules and progress. Presentation is a plain list and grid with grey hexagons. There is no reading history, no calendar and no list of finished books.

### 5.9 Settings

Instant saving is good. The page is one long ungrouped form that mixes account, reading, habit and destructive actions. On phones the "No account connected" card **overlaps its own text** (UI-004).

### 5.10 Responsive design

No horizontal overflow at any tested width. Breakpoints at 520, 640, 768 and 1100 px are consistent. The defects are the overlap above and the tall phone player.

### 5.11 Accessibility

**Working:** labels on icon buttons, visible focus, dialog trapping and Escape, focus return, live announcements, reduced motion. Secondary text measures 6.3:1 on the light page and 7.6:1 on dark panels.

**Gaps (A11Y-001):** the reader has no `<h1>`; the active navigation item has no `aria-current`; progress bars have no role or value; the Rewards tabs have no tab panels or arrow-key support; sentences are clickable `<span>`s without a button role.

### 5.12 Visual consistency and overall impression

Colours are tokenised and mostly cohesive. The identity depends almost entirely on one illustration: remove it and the screen is a pink serif upload page with a standard sidebar, equal bordered cards and pill buttons. Nothing in the interface draws on books, pages, shelves or place-keeping. It is **pleasant and coherent, but not yet distinctive**, and the least designed surface is the one people should spend the most time in, the reader.

Unused style rules remain (`.pagoda`, `.gift`, `.cat`, `.spark`, `.view`, and a stray `sentence` selector). There are 27 inline style blocks in `page.tsx`.

---

## 6. Flaws.md Verification

The file is named `flaws.md` in the repository. Status describes the current code, not what the file claims.

### 6.1 Extraction

| ID | Original problem | Status | Evidence and remaining work |
|---|---|---|---|
| F-01 | PDF upload broken | **Already resolved** | PDFs extracted in testing. The vendored worker is byte-identical to `pdfjs-dist` 4.10.38 |
| F-02 | Repeated lines deleted | **Partially resolved** | Data loss is fixed. But stripping needs `\f` page breaks, which the PDF path never emits (`extract.ts:33-36`), so headers are now never removed. See FUNC-005 |
| F-03 | Sentences over 600 characters | **Already resolved** | Hard split at 380 (`cleanup.ts:59-68`), covered by a test |
| F-04 | Chapters not detected | **Partially resolved** | Outline, headings and spine now work. The heading is still spoken as part of the first PDF sentence |
| F-05 | Second EPUB document dropped | **Partially resolved** | Both documents load. The wrong "copy protected" message for damaged files, also in this issue, remains |
| F-06 | Extension-only validation | **Partially resolved** | Sniffing works but introduced FUNC-003, which refuses valid Hindi files |
| F-07 | Abbreviations split | **Partially resolved** | Fixed only when the fragment is two words or fewer (`cleanup.ts:53`). "...he met Dr. / Smith at the gate." still splits |
| F-08 | Cannot cancel extraction | **Already resolved** | Signal checked per page or document. A single long DOCX conversion still cannot be interrupted |

### 6.2 Backend

| ID | Original problem | Status | Evidence and remaining work |
|---|---|---|---|
| B-01 | Locked voices usable | **Partially resolved** | Check exists, but any client can send `x-demo-voices: 1` (SRV-004), and it can wrongly reject earned voices (SRV-003) |
| B-02 | State only in memory | **Partially resolved** | Activity persists. Caps never read `usage_ledger`, so spending limits remain per process (SRV-002) |
| B-03 | Activity trusts the client | **Partially resolved** | Ranges validated. Recall answers are still self-reported; `counted` still survives account deletion |
| B-04 | Mass assignment | **Already resolved** | Allow-list tested. `a11y_json` accepts an object of any size |
| B-05 | Incomplete deletion | **Partially resolved** | All tables and the auth user are targeted, but failures are swallowed and success is always reported (SEC-001) |
| B-06 | OCR broken by design | **Partially resolved** | New endpoints, per-user counting and ownership exist. Counters are in memory, language is fixed, and job IDs are not validated. Live operation is unverified here |
| B-07 | Book text in activity calls | **Already resolved** | Replaced with a short hash (`page.tsx:51`). Heard text is still sent for recall without being disclosed (SEC-004) |
| B-08 | Inconsistent error codes | **Partially resolved** | TTS fixed. Invalid seconds and an empty recall still return `TOO_LONG`; a missing job ID returns `UPSTREAM_FAILED`; unknown languages are silently treated as English |
| B-09 | Session model | **Partially resolved** | Keys are per user, but in-memory state leaks at sign-in (SEC-003). Cookie sessions remain a known deviation |
| B-10 | Recall drops fields | **Partially resolved** | The server keeps `explanation` and `sourceIndex`; the client never uses either |
| B-11 | Vulnerable dependencies | **Already resolved** | 0 production vulnerabilities. The development toolchain has 6 (DEP-001) |
| B-12 | Dead plumbing | **Partially resolved** | De-duplication and position reading work. Unused items remain: `memActivity`, `userEmail`, `landingSeenRef`, `SpeakResult` |

### 6.3 Habit loop

| ID | Original problem | Status | Evidence and remaining work |
|---|---|---|---|
| E-01 | Minutes from character count | **Partially resolved** | Real time is used. Muted playback still counts, the 120-minute cap is absent, the sub-minute remainder is lost on reload, and de-duplication still uses an 80-character prefix (`page.tsx:443`) |
| E-02 | Streak at 1 minute | **Partially resolved** | Goal-based now. The displayed streak contradicts the rest-day rule (FUNC-011) |
| E-03 | XP farming | **Partially resolved** | Repeats blocked. One tap on the last sentence still earned 100 XP (FUNC-009). Goal and book XP are still missing |
| E-04 | Sample earns nothing | **Already resolved** | The sample is about 85 seconds and can credit a minute. It still cannot start a streak alone |
| E-05 | Unlock rules disagree | **Already resolved** | Settled in the decision logs. The table in `design.md` 13.3 still shows superseded values |
| E-06 | Missing badges | **Already resolved** | Six badges present |
| E-07 | Auto-recall unreliable | **Already resolved** | It opened after the sample. It can open with no questions (FUNC-007) |
| E-08 | Pause restarts sentence | **Already resolved** | Works with the audio element and a simulated speech engine. Android browser speech is unverified |

### 6.4 Design

| ID | Original problem | Status | Evidence and remaining work |
|---|---|---|---|
| D-01 | No dark theme | **Partially resolved** | Tokens work; several control icons are unreadable (UI-003) |
| D-02 | No landing screen | **Potentially outdated** | Built, then disconnected in favour of the dashboard. Now unreachable code |
| D-03 | Onboarding | **Potentially outdated** | Deliberately returned to one screen; preview included |
| D-04 | Missing settings | **Already resolved** | Listed controls present |
| D-05 | Player controls and keys | **Already resolved** | Volume, full screen and keys exist |
| D-06 | Auto-scroll fights user | **Already resolved** | Wheel and touch only |
| D-07 | No upload preview | **Already resolved** | Present |
| D-08 | States and wording | **Partially resolved** | Corrupt EPUB wording remains wrong; guests get a repeated error (SRV-001) |
| D-09 | Dialog focus | **Already resolved** | Trap, Escape and focus return present |
| D-10 | Every sentence a tab stop | **Already resolved** | Roving index and announcements present |
| D-11 | Highlight lost on pause | **Already resolved** | Persists |
| D-12 | Small touch targets | **Partially resolved** | "Choose a file" is 17 px high and the Settings volume slider 16 to 28 px |
| D-13 | Home for returning users | **Partially resolved** | Continue is first; the hero keeps nearly full size (`globals.css:229-230`) |
| D-14 | Achievements unreachable on phones | **Already resolved** | Fixed twice, so it now appears in two places |
| D-15 | Native prompts | **Partially resolved** | Replaced, but the new rename path causes FUNC-001 |
| D-16 | Dead mini-player | **Already resolved** | Controls the sample |
| D-17 | Covers change colour | **Already resolved** | Stable per book |
| D-18 | Routing and other items | **Partially resolved** | Refresh and deep links work. **Back does not** (UI-002) |

Totals across 46 issues: **21 already resolved, 23 partially resolved, 2 potentially outdated.**

### 6.5 Unnumbered observations in flaws.md

| Item | Status | Note |
|---|---|---|
| Section 5.1, one accented headline word | Partially resolved | Colour removed; "books" is still singled out in italics (`page.tsx:839`) |
| Section 5.2, identical cards | Partially resolved | Statistics changed; Achievements, Rewards and Library remain card grids |
| Section 5.3, sparkles | Partially resolved | The sparkle icon is still the Night Owl badge |
| Sections 5.4, 5.5, 5.7 | Already resolved | Gradients, emoji icons and filler copy gone |
| Section 5.6, generic pictograms | Partially resolved | Art for two of five voices |
| Section 5.8, title case | Partially resolved | "My Library", "First Page", "Cute Anime Girl" remain |
| Section 5.9, dead styles | Partially resolved | See 5.12 above |
| Section 5.10, showcase Home | Partially resolved | See D-13 |
| Section 6, external blocking fonts | Confirmed | Unchanged |
| Section 7, `putAudio` memory use | Partially resolved | No longer loads all clips at once, but scans every row after each new clip |
| Section 7, `listBooks` payload | Partially resolved | Files removed from state, but every full record is still read. This projection is what enables FUNC-001 |
| Section 7, weak cache key | Already resolved | SHA-1 |
| Section 7, repeated 503 | Already resolved | Remembered for the session |
| Section 10.5, real services and devices | Unverified | Also not possible in this audit |

**Reliability of the file itself.** Its rule requires a date and commit hash for every fix; many entries have no hash. Later sections still list items as open that earlier sections mark as fixed.

---

## 7. Technical Quality Audit

**Architecture and component quality.** `page.tsx` is 86 KB and one component with about 46 state values and 17 refs. Every state change re-renders everything, including all sentences of the open chapter. Achievement cards, progress bars and voice rows are duplicated inline. The `lib/` modules, by contrast, are small and focused.

**TypeScript.** Strict checking passes. There are 27 uses of `any`, mostly for third-party responses. Two hide real gaps: the recall question's `_picked` flag is attached by casting (`page.tsx`, recall dialog), and the recall type omits the two fields the server returns.

**State management.** Three recurring faults explain many findings:

1. **Stale closures.** `playFrom` captures `prefs` and then calls itself, so old settings live on (FUNC-002). Several `exhaustive-deps` warnings are suppressed, which hid this.
2. **Side effects inside state updaters.** `markHeard` makes network calls and mutates a ref inside `setStats` (`page.tsx:444-456`). React may run updaters twice in development.
3. **Reading a value before the updater has set it.** `finishChapter` shows its message before `firstTime` is assigned (463-471). Reproduced: XP was granted, but the message never says "+100 XP".

**Performance.** No timing benchmarks were taken. Build output contains about 2.0 MB of JavaScript chunks in total before compression, including on-demand parsers. Specific concerns are PERF-001 to PERF-004.

**Dependencies.** Few and appropriate. `pdfjs-dist` is two major versions behind (4.10.38 against 6.5.438), and its worker must be copied by hand. See DEP-001.

**Maintainability.** Comments explain why, and tie to issue IDs, which is unusually helpful. There is no linter, no continuous integration and no component boundary to test against.

---

## 8. Security and Privacy Audit

| Area | Assessment |
|---|---|
| API keys | Server-only. No secrets found in the working tree or history by pattern search |
| Authentication | Bearer token verified with Supabase on each call; required for paid routes when configured |
| Without Supabase | All visitors share one `guest` identity, and paid routes are open to anyone if a Sarvam key is set. Caps are the only protection |
| Database | Row-level security on all tables; suitable policies |
| Input validation | Good for activity and preferences; weak for OCR job IDs and `lang` |
| Error leakage | Good: upstream errors are replaced with generic messages |
| Rendering | Extracted text is rendered as text, not HTML. No injection route was found |
| Transport headers | None configured (`next.config.mjs`) |
| Retention | Book text is not stored on the server |

**Confirmed problems:** SEC-001, SEC-002, SEC-003, SRV-004.
**Need further verification:** SRV-002, SRV-003 and SRV-006 against a real multi-instance deployment.

---

## 9. Sarvam Integration Audit

| Service | Use | Status |
|---|---|---|
| **Bulbul v4 Flash** | One request per sentence | Implemented. The repository records a successful live test; **not re-verified here** |
| **Sarvam 105B** | Three questions from heard text, retried once, validated | Implemented. Same caveat |
| **Document AI** | Submit, poll, download, unzip | Implemented. Same caveat |

**Relevance.** The integration is **central by design**: voice, scanned pages and recall are each a Sarvam product, and all serve the reading goal. That is a stronger case than a single added feature.

**In practice it is often absent.** Guests cannot reach it (SRV-001), previews never use it, and the daily limit is about nine minutes (SRV-005). A visitor can explore the whole product without hearing Sarvam once.

**Request construction (SRV-009).** The text-to-speech body uses `inputs` and `target_language_code`, while current Sarvam examples use `text` and `language_code`. Sarvam's own pages also disagree on `pitch`: the best-practice guide lists it for v4 Flash, while the REST reference says it is not supported. Character voices depend on it, so this needs one live comparison.

References:
- https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/best-practices
- https://docs.sarvam.ai/api-reference/text-to-speech/convert.md

**Language.** The product handles English and Hindi. Any other script falls through to English settings (`cleanup.ts:4`), although Bulbul covers more Indian languages. That is a natural opportunity.

---

## 10. Testing and Verification

### Existing tests

31 unit tests in 3 files cover cleanup, sentence splitting, chapter detection, sniffing, server streaks, preference filtering and some route validation. There are no component, integration or end-to-end tests, and no mocks for Sarvam or Supabase.

One test cannot fail for the right reason: the locked-voice test accepts either 403 or 503 (`tests/security.test.ts`), so it would still pass if the unlock check were removed.

### Checks performed

Checks ran in a disposable copy outside the repository. Dependencies had been installed for an earlier task, so nothing was installed for this audit. That copy's `node_modules` also held some unrelated extra packages; the application's own were at the lockfile versions listed in section 2.

| Check | Result |
|---|---|
| `tsc --noEmit` | **Passed** |
| `npm test` | **Passed**, 31 of 31 |
| `npm run build` | **Passed** |
| `npm audit --omit=dev` | **0 vulnerabilities** |
| `npm audit` (all) | **6**: 3 critical, 3 moderate, all in the Vitest toolchain |
| Lint | **Not performed**: no lint configuration exists |
| Browser checks (about 30 scenarios) | Results are the "Reproduced" findings below |
| Overflow at five widths, six screens | **Passed** |

Browser method: the speech engine was simulated, Sarvam responses were mocked, and a second build with dummy Supabase settings was used for signed-out and signed-in states.

### Missing coverage, by importance

1. Preserving the stored file through open, resume and rename.
2. Changing voice and speed during playback.
3. Switching identity and deleting data.
4. Real EPUB, PDF, DOCX and Hindi fixtures.
5. Caps and unlocks across a cold start.
6. Client streak and reward rules, which are untested because they live in `page.tsx`.

### Could not be verified

- Any live Sarvam, Supabase or Google sign-in behaviour.
- Whether the deployment has a Sarvam key. It does show Google sign-in, which suggests Supabase is configured.
- Final typography, real devices, iPhone Safari audio, Android speech, and screen readers.
- Rights to the character artwork. `design.md` 18 still lists its source as pending.

---

## 11. Consolidated Findings

Each entry gives location, observation and evidence, impact, and a recommendation for later. Confidence is High unless stated.

### Critical

#### FUNC-001: Resuming or renaming a book erases its original file
- **Category:** Library, data integrity. **Evidence:** Reproduced.
- **Location:** `lib/db.ts:33-36`; `page.tsx:835`, `943`, `393-395`
- **Observation:** `listBooks` returns books without `file`. Home's Resume passes that partial record to `playFrom`, and `savePos` writes it back with `put`, which replaces the whole record. Library rename does the same.
- **Test:** after a reload, the stored file was present before each action and absent after it.
- **Impact:** Silent, permanent loss. Extracted text survives, but unread scanned pages can never be read, because `ocrPage` needs the file.
- **Recommendation:** Never write list rows back. Update only the changed fields, and keep position solely in the `positions` table.

### High

#### FUNC-002: Voice and speed changes are ignored during playback
- **Category:** Player. **Evidence:** Reproduced.
- **Location:** `page.tsx:412`, `426`, `436`, `440`, `1092-1093`
- **Observation:** The handlers save the preference, then call a `playFrom` that still holds the old value. That version keeps calling itself.
- **Test:** after choosing Ren, later requests stayed on `hana` while the selector showed Ren. Speech stayed at 1x after choosing 1.5x. Tapping a sentence applied the change.
- **Impact:** Two main controls appear broken, and credits are spent on the wrong voice.
- **Recommendation:** Read current preferences from a ref; change speed on the live audio element.

#### FUNC-003: Valid Hindi text files are rejected
- **Category:** Upload. **Evidence:** Reproduced.
- **Location:** `lib/extract/extract.ts:209`, `222`
- **Observation:** The first 4,096 bytes are decoded strictly. Devanagari letters use three bytes, so the cut usually falls inside a letter and decoding fails.
- **Test:** 2 of 3 byte alignments of a valid Hindi file were rejected.
- **Impact:** Roughly two thirds of larger Hindi TXT files are refused as "not supported", in one of the app's two languages.
- **Recommendation:** Decode the sample in streaming mode; add a Hindi fixture over 4 KB.

#### FUNC-004: EPUB content is lost and duplicated
- **Category:** Extraction. **Evidence:** Reproduced.
- **Location:** `lib/extract/extract.ts:151-154`
- **Observation:** If a chapter has any `p` or `li`, only those are kept, and a `p` inside an `li` is read twice.
- **Test:** a quotation, a `<div>` paragraph and an `h3` vanished; a list item appeared twice.
- **Impact:** Readers miss passages with no warning.
- **Recommendation:** Collect innermost block elements in order.

#### SEC-001: Account deletion reports success after failure
- **Category:** Privacy. **Evidence:** Reproduced.
- **Location:** `page.tsx:1045`; `app/api/me/route.ts:53-59`
- **Observation:** The client ignores the HTTP status, and the server swallows each deletion error and returns `ok`. The client also does not sign the user out.
- **Test:** the server returned 401 and the interface said "Account deleted."
- **Impact:** Someone may believe their data is gone when it is not.
- **Recommendation:** Return failure if any step fails, check the response, and sign out only on success.

#### SEC-002: "Remove my books" erases every account on the device
- **Category:** User isolation. **Evidence:** Reproduced.
- **Location:** `page.tsx:732-736`
- **Observation:** All three tables are cleared without a user filter. Account deletion uses the same function.
- **Test:** a book belonging to a second user ID was also removed.
- **Impact:** One person can destroy another's library on a shared device.
- **Recommendation:** Delete by `userId`. The confirmation text does say it removes all books from the device, so confirm the intended scope.

#### SEC-003: Signing in inherits the previous identity's data
- **Category:** User isolation. **Evidence:** Reproduced with a simulated session.
- **Location:** `page.tsx:186-189`
- **Observation:** `loadUserLocal` sets state only if stored data exists. For a new account, the current values remain and are saved under it.
- **Test:** a guest's 777 XP appeared on, and was saved to, a new account.
- **Impact:** Wrong progress and unlocks, and one person's activity shown to another.
- **Recommendation:** Reset to defaults first. Decide separately whether guest progress should be offered for import.

#### SRV-001: Guests never hear Sarvam and see an error
- **Category:** Product, Sarvam. **Evidence:** Reproduced on a build with Supabase settings. It is inferred, not confirmed, that the live site behaves the same.
- **Location:** `lib/server/auth.ts:29-31`; `page.tsx:422`
- **Observation:** Without a session, `/api/tts` returns 401 and playback falls back to browser speech with an error reading "Sign in to continue."
- **Impact:** The advertised no-account sample starts with an error and omits the technology being showcased. Judges are likely to use this path.
- **Recommendation:** Ship pre-generated Sarvam audio for the sample, as `plan.md` section 2 specifies, and skip paid calls for guests.

#### SRV-002: Spending caps reset with each server process
- **Category:** Cost control. **Evidence:** Code. **Confidence:** High on code, Medium on real impact.
- **Location:** `lib/server/metering.ts:12-20`, `26-43`
- **Observation:** The per-user, global and rate limits live in memory. `usage_ledger` is written but never read.
- **Impact:** The ₹80 daily guard is not a true ceiling on serverless hosting.
- **Recommendation:** Enforce caps in the database, ideally in one transaction.

#### SRV-003: Earned voices can be refused
- **Category:** Voices. **Evidence:** Code. **Confidence:** Medium.
- **Location:** `app/api/tts/route.ts:21`
- **Observation:** TTS checks unlocks without calling `loadPersistedState`, which only the `me` and `activity` routes do. A fresh process treats everyone as new.
- **Impact:** A reader's unlocked voice may silently become the browser voice.
- **Recommendation:** Load saved state before refusing a voice.

#### UI-001: The reader has no paragraphs and very long lines
- **Category:** Reading comfort. **Evidence:** Reproduced.
- **Location:** `lib/types.ts` (`Sentence`); `lib/extract/cleanup.ts:36-38`; `page.tsx:1073-1078`; `globals.css:156`
- **Observation:** Paragraph breaks are discarded at extraction, so each chapter is one continuous block. The desktop column measured 884 px.
- **Impact:** Long sessions are tiring and it is hard to find one's place, in the product's most important screen.
- **Recommendation:** Keep a paragraph marker per sentence, with a fallback for saved books, and limit line length.

#### UI-002: The Back button leaves the application
- **Category:** Navigation. **Evidence:** Reproduced.
- **Location:** `page.tsx:218-221`
- **Observation:** Navigation uses `history.replaceState`, so no history is created.
- **Test:** three screen changes left history length at 2, and Back opened `about:blank`.
- **Impact:** On phones, the most natural gesture exits the app. This contradicts D-18.
- **Recommendation:** Use `pushState` for user navigation, and handle the empty Home route in `applyHash`.

#### UI-003: Dark mode hides player controls
- **Category:** Accessibility. **Evidence:** Reproduced.
- **Location:** `globals.css:46`, `118`
- **Observation:** `.round` and `.icon-btn` set no text colour, so icons use the browser default black.
- **Impact:** Previous, next, full screen, upload and notification icons are about 1.2:1 against the background, in the theme meant for night reading.
- **Recommendation:** Inherit colour on buttons.

### Medium

| ID | Location | Observation and impact | Recommendation | Evidence |
|---|---|---|---|---|
| **FUNC-005** PDF headers read aloud | `extract.ts:33-36`, `62` | Text items are joined with spaces, so lines and pages are lost. "RUNNING HEADER Page 1" and "har- bour" were kept in chapters | Rebuild lines and page breaks before cleaning | Reproduced |
| **FUNC-006** Sentences bought twice | `player.ts:25-47` | In-flight requests are not shared. 3 of 8 sentences were requested twice when prefetch was slower than playback | Share the pending request | Reproduced |
| **FUNC-007** Local recall is weak | `page.tsx:556-566` | Wrong options come from the question itself and are visible in it. Hindi produced no gap and English options. Short text opened "0 of 0 correct" | Unicode-aware words, options from other sentences, no dialog without questions | Reproduced |
| **FUNC-008** Recall mixes books | `page.tsx:144`, `570` | Heard text is kept for the session across books. Recall for a second book sent 15 sentences from the first | Track heard text by book and chapter | Reproduced |
| **FUNC-009** Rewards without reading | `page.tsx:460-470` | One tap on the last sentence earned 100 XP and marked the book finished | Require most of the chapter to be heard | Reproduced |
| **FUNC-010** Listening stops each chapter | `page.tsx:435` | No automatic next chapter, which breaks hands-free use | Continue, or offer it as an option | Reproduced |
| **FUNC-011** Streak contradicts rest day | `page.tsx:73-84` | After four goal days and one missed day, Home showed "0 days" though the rule bridges one | Share one streak function with the server | Reproduced |
| **FUNC-012** Large photos cannot be scanned | `page.tsx:676-679`; `ocr/route.ts:19` | Photos up to 10 MB are accepted but sent unreduced, while the route refuses over 6 MB encoded. `plan.md` also notes a host limit near 4.5 MB | Resize before sending | Code |
| **FUNC-013** Scanned pages out of order | `page.tsx:694` | Each page is added as a chapter at the end, in the order requested | Insert by page number | Code |
| **FUNC-014** OCR language fixed to English | `sarvam.ts:75` | Hindi scans are submitted as `en-IN` | Pass the book or preferred language | Code |
| **FUNC-015** Preview disturbs playback | `page.tsx:714-730` | Previewing during play cut the sentence short and moved on | Pause first | Reproduced (simulated speech) |
| **FUNC-016** Speech errors count as finished | `player.ts:114` | A failing engine would advance silently and mark sentences heard | Report the failure and stop | Code |
| **SRV-004** Unlock bypass | `tts/route.ts:20-21` | Any client can send the demo header. Documented, but it defeats B-01 | Tie to a demo account or server setting | Code |
| **SRV-005** Allowance is below most goals | `metering.ts:7`; Settings goals | About 9 Sarvam minutes a day against goals of 10, 20 and 30 | Explain it, or align the two | Code |
| **SRV-006** OCR job ID not validated | `ocr/route.ts:34-38`; `sarvam.ts:88` | The ID is inserted into a Sarvam URL. A crafted value resolved to another path on that host. Unknown owners are allowed. Little is returned, which limits harm | Strict pattern and stored ownership | URL behaviour reproduced; exploit not tested |
| **SRV-007** Sync promised, not built | `page.tsx:1015`, `308-310` | The client ignores the progress and preferences the server returns | Merge on sign-in, or change the text | Code |
| **SRV-008** Guests see "Sign out" | `page.tsx:1034-1036` | Settings tests whether sign-in is configured, not whether the user is signed in | Test the identity | Reproduced |
| **SRV-009** TTS contract uncertain | `sarvam.ts:13-17` | See section 9. **Confidence: Low** | One live comparison | Code and docs |
| **SRV-010** Recall is not metered | `recall/route.ts` | No cap or rate limit on a paid model | Apply per-user limits | Code |
| **SRV-011** Server day is UTC | `activity/route.ts:27` | In India, listening before 5:30 AM counts for the previous day, unlike the client | Send and validate the local date | Code |
| **UI-004** Settings card overlaps on phones | `globals.css:152-154` | A later rule restores two columns for the guest card | Scope the rule | Reproduced |
| **UI-005** Desktop progress bar collapses | `page.tsx:1085-1101` | Ten controls share one row; the bar shrinks to a sliver | Give progress its own row; allow seeking | Reproduced |
| **UI-006** Landing page unreachable | `page.tsx:336-339`, `811` | Maintained but not shown | Decide to use or remove it | Reproduced |
| **A11Y-001** Semantic gaps | `page.tsx:782`, `976`, `1089` | See section 5.11 | Add heading, current state and roles | Reproduced and Code |
| **PERF-001** Whole book saved per sentence | `page.tsx:393-397` | Record includes the original file, up to 25 MB | Save only the position row | Code; cost not measured |
| **ARCH-001** Single-component client | `page.tsx` | Causes stale state and blocks testing | Split screens; extract player and statistics | Code |
| **ARCH-002** Effects inside updaters | `page.tsx:444-456`, `463-471` | Duplicate calls possible; reward message lost | Compute, then set | Partly reproduced |
| **TEST-001** Critical paths untested | `tests/` | None of the Critical or High findings is covered | See section 10 | Code |

### Low

| ID | Location | Observation and impact | Recommendation | Evidence |
|---|---|---|---|---|
| **FUNC-017** "Dr." splits sentences | `cleanup.ts:48-55` | Unnatural pause mid-sentence | Join titles anywhere | Reproduced |
| **FUNC-018** Unlock message unreliable | `page.tsx:354-361` | Shown wrongly on every load with an earned voice; not shown when earned while playing | Compare after loading; queue until pause | Reproduced |
| **FUNC-019** Leftover records | `page.tsx:949`, `395` | Positions outlive books; the sample enters the library table | Clean up together | Reproduced |
| **FUNC-020** EPUB metadata and wording | `extract.ts:103-112`, `235` | File name used as title; damaged files called "copy protected" | Read metadata; separate the errors | Reproduced |
| **FUNC-021** Resume timing | `page.tsx:835` | Play starts after a fixed 120 ms; a slower read could cancel it | Await opening | Theoretical |
| **SRV-012** Ledger accuracy | `metering.ts:47-60` | The newest row is committed, not the matching one; released charges stay "reserved" | Track the row ID | Code |
| **SEC-004** Recall not disclosed | `page.tsx:786`, `575` | The privacy note covers audio and scans, not sending heard text for questions | Add one sentence | Code |
| **SEC-005** No security headers | `next.config.mjs` | Framing and content-type protections absent | Add basic headers | Code |
| **UI-007** Placeholder and duplicate controls | `page.tsx:799-806` | Notification bell with no notifications; two avatars | Remove or implement | Reproduced and Code |
| **UI-008** Developer text shown to readers | `page.tsx:1102`, `1065` | Mentions server keys | Rewrite for readers | Reproduced |
| **PERF-002** Unbounded history | `page.tsx:443-446` | One key per heard sentence is kept forever; `localStorage` errors are swallowed, so statistics could stop saving | Keep today only | Theoretical |
| **PERF-003** Cache scan per clip | `db.ts:25` | Every row visited after each new sentence | Keep a running total | Code |
| **PERF-004** Heavy images | `public/characters/` | Two PNGs of 493 KB each, both on Home; a 42 KB logo SVG that wraps a bitmap | Use a modern format; load one | Code |
| **DEP-001** Development toolchain | `package.json` | 3 critical and 3 moderate advisories through Vitest and Vite. Not shipped to users | Plan a Vitest upgrade | `npm audit` |

---

## 12. Recommendations and Future Development Priorities

### Immediate

1. Stop file loss: FUNC-001.
2. Correct deletion and isolation: SEC-001, SEC-002, SEC-003.
3. Give guests a real Sarvam sample: SRV-001.
4. Make voice and speed controls work: FUNC-002.
5. Accept Hindi files: FUNC-003.
6. Fix three small, visible faults: UI-002, UI-003, UI-004.

### High priority

1. Reader comfort: paragraphs, line length, player layout (UI-001, UI-005).
2. Complete extraction: FUNC-004, FUNC-005.
3. Cost safety: SRV-002, FUNC-006, SRV-010.
4. Earned voices honoured: SRV-003.
5. Tests for each of the above.

### Medium priority

1. Recall quality, including explanations and "hear that part again": FUNC-007, FUNC-008, B-10.
2. One set of streak and reward rules, shared by client and server: FUNC-009, FUNC-011, SRV-011.
3. Continuous chapters: FUNC-010.
4. OCR for real photos and Hindi: FUNC-012 to FUNC-014.
5. Split `page.tsx`, starting with the player and statistics.

### Long-term

1. A distinctive visual identity rooted in books rather than one illustration.
2. More Indian languages through Bulbul.
3. Lock-screen controls, a sleep timer and offline listening.
4. Reading history and spaced recall across sessions.

### Decisions needed from the owner

| Question | Options and trade-offs |
|---|---|
| Is there a landing page? | Showing it explains the product first; going straight to the dashboard is faster but needs a gentler introduction |
| What happens to guest books at sign-in? | Importing avoids apparent loss; keeping them separate protects shared devices |
| Should judges bypass unlocks? | An open switch is convenient; a demo account keeps enforcement meaningful |
| Is nine minutes a day enough? | Raising it costs credits; lowering goals or explaining the switch to Basic voice is free |
| What is XP for? | Give it a purpose, or remove a number that means nothing |
| What should chapter end do? | A recall pause helps memory; continuous play suits commuting. A setting could offer both |
| Is the character art cleared for use? | Unresolved in `design.md` 18 |

---

## 13. Hackathon Objective Alignment

**Objective, as recorded in the repository: read more books, and remember them.**

| Question | Assessment |
|---|---|
| Does it address the problem? | Yes. Starting is easy, and listening removes a real barrier |
| Does it encourage reading *more*? | Partly. Resume and streaks help, but stopping at each chapter, a short allowance and no view of finished books work against it |
| Does audio improve access and convenience? | Yes on screen. Less so away from it: no lock-screen controls and no continuous play |
| Are the workflows intuitive? | Mostly. The Back button and ignored controls break trust |
| Is gamification healthy? | Yes in spirit: no pressure or paid rewards. Rules need to reward actual listening |
| Is the purpose clear? | The listening half is. The "remember it" half is missing from the hero |
| Is Sarvam meaningful? | Yes in design, but guests do not experience it |

**Strengths:** three Sarvam products serving one loop; recall directly answers "remember it"; Hindi support; cost discipline.

**Gaps:** guest audio, reader comfort, Hindi upload and recall, and dependable progress.

**Potential:** high. The concept already fits. The distance to a convincing entry is mostly correctness on the first five minutes of use.

---

## 14. Overall Assessment

| Dimension | Judgement |
|---|---|
| Project maturity | Advanced prototype |
| Technical reliability | Fair: the core loop holds, but stored data and account handling are unsafe |
| Functional completeness | Good breadth, uneven depth |
| Design quality | Coherent and pleasant, not yet distinctive |
| User experience | Good first idea, weakened by controls that do not respond and a dense reader |
| Security posture | Sound foundations (secrets, row-level security, validation) with serious faults in deletion, isolation and spending limits |

**Most important next steps:** protect stored books, tell the truth about deletion, separate accounts, let every visitor hear Sarvam, and make the reader a comfortable place to spend an hour.

The project's documentation and testing notes show real care. The main lesson is that "fixed" should mean reproduced, corrected and covered by a test. Several entries marked fixed were correct in intent but did not hold in use.

---

## 15. Post-Audit Remediation (27 December 2026)

This section records fixes applied after the 27 December audit. It supersedes the findings it names; `FIXED` means the source was changed, a build/test was run, and where practical the live route was exercised. Items marked **MITIGATED** remain dependent on real credentials or third-party account settings.

| Audit finding | Status | Change | Verification |
|---|---|---|---|
| FUNC-001 | FIXED | Save position with `db.books.update()`/`positions`; no file-less `put()` overwrites. | Build + code paths |
| FUNC-002 | FIXED | Voice/speed/demo read through `prefsRef`, live sentence restart uses current speed/voice. | Build |
| FUNC-003 | FIXED | Streaming UTF-8 decode in TXT sniffing. | 33 tests incl. 4096-byte Devanagari fixture |
| FUNC-004 | FIXED | EPUB innermost block collection; nested list text and ancestor/descendant duplicates removed. | Build |
| FUNC-005 | FIXED | PDF text items rebuilt into y-positioned lines; form-feed page boundaries; hyphenated/hard-wrap cleanup. | Build |
| FUNC-006 | FIXED | Pending TTS map shares concurrent in-flight requests for the same clip. | Build |
| FUNC-007 | FIXED | Unicode-aware local recall with cross-sentence distractors; no 0-of-0 dialog. | 33 tests/build |
| FUNC-008 | FIXED | Recall pool is scoped by `${bookId}:${chapterIdx}`. | Build |
| FUNC-009 | FIXED | Chapter XP requires 80% heard coverage; one-tap final-sentence farming removed; 500 XP finish once. | Build |
| FUNC-010 | FIXED | Settings `Continue to next chapter automatically`; chime/recall rules remain available. | Build |
| FUNC-011 | FIXED | Streak logic keeps a contiguous run and one freeze bridge consistently. | Economy tests/build |
| FUNC-012 | FIXED | Large photos resized to max 1600px and JPEG-compressed before OCR route. | Build |
| FUNC-013 | FIXED | Scanned OCR chapters sorted/inserted by page number. | Build |
| FUNC-014 | FIXED | OCR language comes from the selected app language (`en-IN`/`hi-IN`). | Build |
| FUNC-015 | FIXED | Voice preview stops active playback first, so preview cannot trigger onEnd/skipping. | Build |
| FUNC-016 | FIXED | Browser `speechSynthesis` error reports failure and stops; it no longer counts as heard. | Build |
| FUNC-017 | FIXED | Abbreviation rejoin uses any trailing abbreviation token. | Cleanup tests/build |
| FUNC-018 | FIXED | Unlock toast initializes once and announces only newly earned voices. | Build |
| FUNC-019 | FIXED | Library delete removes the book, position row and matching audio cache; account clear remains per-user. | Build |
| FUNC-020 | FIXED | EPUB metadata title preferred; damaged EPUB copy rewritten plainly. | Build |
| SEC-001 | FIXED | Account DELETE checks every table/auth deletion, returns 500 on failure, signs out only on success. | Build |
| SEC-002 | FIXED | “Remove my books” deletes only current identity's IndexedDB rows. | Build |
| SEC-003 | FIXED | Load-user-local resets prefs/stats to defaults before reading identity-specific storage. | Build |
| SEC-004 | FIXED | Privacy text discloses sending heard sentences to 105B recall. | Build |
| SEC-005 | FIXED | Added X-Content-Type-Options, Referrer-Policy, X-Frame-Options and Permissions-Policy headers. | Build |
| SRV-001 | FIXED | 30 pre-generated Hana/Ren Sarvam MP3s for the sample; guests play static clips with no API call or Basic chip. | Live guest route check (200 clips), build |
| SRV-002 | FIXED | Usage-ledger queries now seed durable per-user/global counters on cold starts; reserve/commit/release remain in the flow. | Build |
| SRV-003 | FIXED | TTS rehydrates persisted state before unlock decision. | Build |
| SRV-004 | FIXED | Demo unlock header bypass requires `ALLOW_DEMO_VOICES=1` server-side. | Build |
| SRV-006 | FIXED | OCR job ID strict allow-list + ownership check. | Build |
| SRV-007 | FIXED | `/api/me` preferences/state are merged into client prefs/stats on sign-in. | Build |
| SRV-008 | FIXED | Settings chooses Sign Out vs Google sign-in by auth identity, not merely configured env. | Live profile/menu checks/build |
| SRV-010 | FIXED | Recall 30-generation/day cap + usage ledger record. | Build |
| SRV-011 | FIXED | Activity accepts validated localDate within one UTC-day and keeps other validation. | Build |
| SRV-012 | FIXED | TTS commit/release target exact ledger ID, with newest-row fallback. | Build |
| UI-001 | FIXED | Reader paragraphs rendered as `<p>`, max 72ch line width. | Build |
| UI-002 | FIXED | Nav pushes hash history entries; Back returns inside app; Home handles empty hash. | Live Back check |
| UI-003 | FIXED | Round/icon controls inherit ink colour in light/dark themes. | Build |
| UI-004 | FIXED | Guest account card no longer participates in the connected-card mobile 2-column rule. | Live viewport checks/build |
| UI-005 | FIXED | Desktop track moved to its own row; mobile already owns full-width progress row. Progress bar has ARIA role/value. | Build |
| UI-006 | FIXED | Landing remains addressable and no longer interrupts first visit; dashboard is the primary route. | Build |
| UI-008 | FIXED | Reader footer no longer exposes server key names or developer internals. | Build |
| A11Y-001 | FIXED | Reader h1, sentence button role, progressbar role/value, sidebar/bottom navigation aria-current, Rewards tab roles and arrow-key handling. | Build |
| B-06 | FIXED + LIVE | Real Sarvam Parse job tested locally; app now submits multipart Parse, polls status, downloads ZIP and extracts `.md`. | One-page live OCR test |
| B-10 | FIXED + LIVE | Sarvam 105B recall test returned 3 questions locally. | Live recall test |
| Bulbul TTS | FIXED + LIVE | Hana/Ren + app `/api/tts` live tested; static guest sample added. | Live HTTP 200 audio tests |

Remaining external-only requirements:
- Put `SARVAM_API_KEY` in Vercel production and redeploy only if you want paid character voices/paid OCR/paid recall outside your local machine; Basic voice is the intentional fallback.
- Set `ALLOW_DEMO_VOICES=1` only on an explicitly approved demo server, as the flag remains off by default.
- Real-device Safari/Android testing, serverless multi-instance load testing and Google Cloud/Supabase account configuration need manual verification.

