# Read My Book: design.md

> Product and design source of truth. Architecture, APIs and build phases are in `plan.md`.
> Status: draft for both of us to review. The name is a placeholder.

**How to use this file**

- The main text is what we asked for. Each **Note** block is a suggested improvement: accept or reject it, then record the choice in section 18.
- If code and this file disagree, either fix the code or change this file in the same commit.
- If a feature isn't here or in `plan.md`, it isn't in scope.

---

## 1. Product

**One line:** Upload your own book, paper or report, and have an anime-style character read it to you while the text is highlighted.

**Hackathon:** Sarvam Year-End Hackathon, track "Read More Books": *build something that helps people read more and remember it.*

**Who it is for**

| Person | Situation | What they need |
|---|---|---|
| Student | Long PDF notes, low focus | Listen and follow along |
| Lapsed reader | Owns ebooks, never finishes them | A reason to come back daily |
| Professional | Reports and papers | Listen while doing light tasks |
| Low-vision or tired-eyes reader | Screen reading is hard | Large text, audio, keyboard and screen reader support |

**Product principles (tie-breakers)**

1. Reading comes first. Game elements never cover the text or interrupt audio.
2. Spend credits only on what gets heard.
3. The book file stays on the user's device.
4. It should look made by someone, for readers.
5. A working loop beats ten half-features.

### Note
The track says "read more **and remember it**". Listening alone covers only the first half. Add a light **Recall** feature: after each chapter or about 10 minutes, offer "Remember this?" with a 3-line recap and 2 questions. It is optional, skippable and earns XP. It is probably the strongest addition we can make for judging, and it adds a second Sarvam product.

---

## 2. Scope

**Must have**

- Google login
- Preferences profile
- Upload TXT, PDF, EPUB, DOCX, JPG
- Local storage and text extraction
- Sarvam voice playback with highlighting
- Pay-only-for-what-you-hear metering
- Two starter voices, locked voices, streak, achievements
- Mobile and desktop layouts

**Should have:** Recall (see Note above), rewards screen, sample book.

**Later:** PWA, offline listening, cross-device sync, social features, more file types.

---

## 3. Information architecture

| Route | Screen | Login needed |
|---|---|---|
| `/` | Landing | No |
| `/login` | Sign in | No |
| `/onboarding` | Preferences | Yes, first time |
| `/home` | Dashboard (matches the mockups) | Yes |
| `/library` | All books | Yes |
| `/read/:bookId` | Reader and player | Yes |
| `/achievements` | Badges and progress | Yes |
| `/rewards` | Points and unlocks | Yes |
| `/settings` | Profile, voices, data, logout | Yes |

**Navigation**

- Desktop: left sidebar with Home, My Library, Achievements, Rewards, Settings.
- Mobile: bottom bar with Home, Library, Rewards, Settings.

### Note
The mobile mockup has no route to Achievements from the bottom bar. Make Rewards on mobile a two-tab screen (Rewards, Achievements) rather than adding a fifth tab.

---

## 4. Core user flows

**First visit**
Landing → "Continue with Google" → 3 preference steps → Home with an empty library → upload or open the sample book → press play.

**Returning visit**
Home → "Continue reading" card → audio resumes from the last sentence.

**Upload**
Pick file → check type and size → extract on device → preview first paragraphs and detected chapters → "Add to library".

**Listen**
Press play → current sentence highlights → audio plays → next sentence is prepared → progress and minutes are recorded.

**Unlock**
Threshold reached → small toast at the next pause → unlock screen when the user taps it → preview the new voice.

### Note
Target: first audio within 60 seconds of landing. A **"Try a sample" button before login**, playing pre-generated audio, costs no credits and lets judges hear the product immediately.

---

## 5. Login

- Provider: Google, through Firebase Authentication.
- Button text: "Continue with Google", following Google's branding rules.
- Line under the button: "Your books stay on this device. We only send the sentences you listen to, so they can be voiced."
- We store: user ID, name, email, photo URL, preferences, progress.
- Session persists until logout.
- Logout asks: "Keep books on this device?" Default is keep.
- "Delete my account" removes cloud data and local books, with a typed confirmation.

| State | What the user sees |
|---|---|
| Popup closed | "Sign-in was cancelled. Try again." |
| Popup blocked | "Your browser blocked the sign-in window. Allow popups, or use the redirect option." |
| Offline | "You're offline. Connect to sign in." |
| In-app browser (Instagram and similar) | "Open this page in Chrome or Safari to sign in." |

### Note
Google sign-in is often blocked inside in-app browsers, and many people will open our link from social posts. Handle that state early. Local books must be keyed by user ID so two accounts on one laptop don't see each other's library.

---

## 6. Profile and preferences

Three short steps, all skippable, all editable in Settings.

| Step | Question | Options | Used for |
|---|---|---|---|
| 1 | What should we call you? | Prefilled from Google | Greeting |
| 2 | Who should read to you? | Girl or boy character, with play preview | Default voice |
| 3 | How much do you want to read each day? | 5, 10, 20, 30 minutes | Streak and goal ring |

**Settings only:** reading language, speed (0.8x to 1.5x), text size, theme (light or dark), highlight style, reading font, motion on/off, sounds on/off, favourite genres.

Previews are **pre-recorded files**, so auditioning voices costs nothing.

### Note
Ask for genres only if something uses them. Today nothing does, so it stays in Settings and out of onboarding.

---

## 7. Visual direction

**Concept: "a quiet library in sakura season."** Paper, ink, crimson ribbon, falling petals, one character as companion. The references are the two Readora mockups (mobile and desktop).

**Keep from the mockups**

- Blush and paper backgrounds with crimson as the action colour
- Serif typography with a literary feel
- One large character illustration in the hero
- Highlighted current passage
- Sidebar (desktop), bottom bar (mobile)
- Streak bars, hexagon badges, gift-box rewards card

**The one memorable thing:** the reader and its highlight, with the character beside it. Everything else stays quiet.

### Note
"Must not look AI generated" needs concrete rules, because the mockups use several habits people read as generated:

- Every block is a rounded card with the same border and radius. Use cards only for things you can act on; separate the rest with space and thin rules.
- Petals, sparkles and ornament dividers are everywhere. Allow petals in the hero and unlock moments only. Remove the four-point sparkles.
- One coloured word in the headline is a very common tell. Try the whole headline in ink.
- No gradient washes behind text, no emoji as icons, no default component-library look.

**Art rights:** we need permission to use every character image and every font. If the mockup art came from an image generator, check that tool's terms, then fix hands, hair and ribbon by hand and keep one consistent character sheet. Commissioned or self-drawn art would be better. Never use characters from real anime.

---

## 8. Design tokens

### 8.1 Colour (light)

| Token | Hex | Use |
|---|---|---|
| `--paper` | `#FDF6F4` | Page background |
| `--surface` | `#FFFBFA` | Panels |
| `--blush` | `#F9DDE0` | Active nav, current sentence |
| `--crimson` | `#AE1F36` | Primary actions, progress |
| `--crimson-deep` | `#861529` | Pressed and hover |
| `--sakura` | `#E99AA9` | Decoration only, never text |
| `--ink` | `#21181B` | Text |
| `--ink-soft` | `#6B575C` | Secondary text |
| `--rule` | `#EBD3D6` | Borders and dividers |
| `--gold` | `#B9821F` | Rewards only |
| `--indigo` | `#403A66` | Rare badges only |

### 8.2 Colour (dark, "night reading")

| Token | Hex |
|---|---|
| `--paper` | `#181215` |
| `--surface` | `#221A1E` |
| `--blush` | `#4A222B` |
| `--crimson` | `#E5637A` |
| `--crimson-deep` | `#F08496` |
| `--ink` | `#F4E9EA` |
| `--ink-soft` | `#BCA8AD` |
| `--rule` | `#3A2C31` |

On dark, text on a crimson button uses `--paper`.

### 8.3 Type

| Role | Font | Size / line height |
|---|---|---|
| Hero | Cormorant Garamond 700 | clamp(2rem, 5vw, 3.5rem) / 1.1 |
| Section heading | Cormorant Garamond 700 | 1.5rem / 1.25 |
| Reading text | Source Serif 4 400 | 1.125rem / 1.7 |
| UI text and buttons | Source Serif 4 600 | 1rem / 1.4 |
| Meta | Source Serif 4 400 | 0.875rem / 1.4 |

- Fallback: `Georgia, serif`.
- Indian scripts: Noto Serif Devanagari and matching Noto Serif families, loaded only when needed.
- Reading line length: 60 to 72 characters.
- Sentence case everywhere. No all-caps labels.
- Offer a sans option (Atkinson Hyperlegible) in Settings.

### 8.4 Space, shape, depth

- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64 px.
- Radius: 6 px inputs, 12 px panels, full for play button and primary pill.
- Borders: 1 px `--rule`.
- Shadow: only on floating things (player bar, dialogs, toasts).

### 8.5 Icons
One line-icon set (Lucide), 1.75 px stroke. Badges are custom hexagon art.

---

## 9. Layout

**Breakpoints:** mobile below 768 px, tablet 768 to 1099 px, desktop 1100 px and up. Design mobile at 360 px first.

**Desktop Home**

```
┌────────┬─────────────────────────────────────┐
│ Logo   │ Headline, Upload      [character]   │
│ Nav    ├──────────────────┬──────────────────┤
│        │ Upload           │ Reader preview   │
│        │ Voice picker     │ Player           │
│        ├─────────┬────────┴───┬──────────────┤
│ art    │ Streak  │ Badges     │ Next unlock  │
└────────┴─────────┴────────────┴──────────────┘
```

**Mobile Home**

```
Logo                    bell  avatar
Headline + character
Continue reading (if any)
Upload
Voice picker
Streak | Badges
Next unlock
[ mini player, when audio is active ]
Home  Library  Rewards  Settings
```

### Note
The mockup Home is a showcase. For a returning user, **"Continue reading" should be the first thing**, and the big hero should shrink to a small greeting after the first book. Mobile has no drag and drop, so show a "Choose a file" button there. Merge "Unlock more characters" and "Collect rewards" into one "Next unlock" block; they say the same thing.

---

## 10. Screen specifications

### 10.1 Landing
Headline "Upload. Listen. Fall in love with books again.", one supporting sentence, sample button, Google button, character art. Three short points below: your file stays on your device, voices you unlock, follow along as it reads.

### 10.2 Upload
- Desktop: drop zone plus button. Mobile: button.
- Accepts `.txt .pdf .epub .docx .jpg .jpeg`. Do not say "and more".
- Limit: 25 MB per file, 10 MB per image.
- Stages shown: Checking, Reading pages (x of y), Finding chapters, Saved.
- Cancel is always available.

### 10.3 Library
Grid on desktop, list on mobile. Each book: generated text cover (title on colour), title, type, percent read, last opened. Actions: open, rename, delete. Sort by recent or title.

### 10.4 Reader
- Top: back, book title, chapter menu, text settings.
- Body: paragraphs, current sentence on `--blush`, spoken sentences in `--ink`, the rest in `--ink` too (do not fade unread text).
- Auto-scroll keeps the current sentence in the upper third. If the user scrolls, auto-scroll pauses and a "Back to reading" button appears.
- Tap any sentence to start from there.
- Side panel (desktop): character portrait and a small decorative scene. Hidden on mobile.

### 10.5 Player
Back 1 sentence, play/pause, forward 1 sentence, progress within chapter, elapsed time, speed, voice, volume, full screen. Keyboard: Space play/pause, ← → sentence, F full screen.

The mockup shows "10 second" skips. Sentence skips are better for us: they stay aligned with the highlight and do not waste credits mid-sentence.

Total duration is unknown until audio exists. Show "about 12 min left", estimated from characters.

### 10.6 Achievements
Grid of hexagon badges. Locked ones show the rule and progress ("18 of 60 minutes").

### 10.7 Rewards
XP total, unlockable voices and themes, what each needs.

### 10.8 Settings
Profile, preferences, voices, listening allowance, storage used, delete books, delete account, privacy note.

---

## 11. Components and states

| Component | Variants | States to build |
|---|---|---|
| Button | primary, secondary, text | default, hover, focus, pressed, disabled, loading |
| Voice card | starter, locked | selected, previewing, locked with progress |
| Upload zone | desktop, mobile | idle, drag over, extracting, success, error |
| Sentence | plain, current | hover, loading audio, failed |
| Player | full, mini | idle, preparing, playing, paused, allowance reached |
| Badge | earned, locked | new |
| Toast | info, reward, error | auto-dismiss 4 s, errors stay |

### Copy for empty, loading and error states

| Case | Text |
|---|---|
| Empty library | "No books yet. Add one, or try the sample." |
| Unsupported file | "This file type isn't supported. Use TXT, PDF, EPUB, DOCX or JPG." |
| Locked PDF | "This PDF is password protected. Upload an unlocked copy." |
| DRM EPUB | "This book is copy protected, so we can't read it." |
| No text found | "We couldn't find text here. Scan this page to read it?" |
| Blurry image | "The photo is hard to read. Retake it in better light." |
| Voice failed | "Couldn't voice this sentence. Retry." |
| Allowance reached | "You've used today's listening time. Already-played parts still work." |
| Storage full | "Your device is out of space. Delete a book to add this one." |

---

## 12. Voices and characters

A **character** is a name, portrait, personality and voice settings. The voice provider sits behind it, so it can change without redesigning anything.

| Character (placeholder) | Feel | Availability |
|---|---|---|
| Hana | soft, warm, friendly | Starter |
| Ren | calm, deep, confident | Starter |
| Mio | bright, energetic | Unlock |
| Kaito | cheerful, playful | Unlock |
| Sensei | slow, clear, for study | Unlock |

Sarvam candidates to audition are listed in `plan.md` section 7.

### Note
Be honest with ourselves: Sarvam's catalogue is built around Indian-language and Indian-English voices. Tuning pitch, pace and expressiveness gets "warm and lively", which may not sound like anime. The best route to a distinct character is Sarvam's voice cloning (beta) using **our own voices or a friend's, with written consent**. Never clone an anime voice actor or a character. Audition on day 1, because this decides how we describe the product.

---

## 13. Motivation system

### 13.1 What counts
**Listening minutes** count only while audio is actually playing and the volume is above zero. Cap: 120 counted minutes per day.

### 13.2 XP

| Action | XP |
|---|---|
| 1 minute listened | 10 |
| Daily goal met | 50 |
| Chapter finished | 100 |
| Recall question correct | 20 |
| Book finished | 500 |

### 13.3 Unlocks

| Reward | Rule |
|---|---|
| Mio | 30 total minutes |
| Kaito | 3-day streak |
| Night sakura theme | 5 chapters |
| Sensei | 7-day streak and 90 minutes |

### 13.4 Achievements

| Badge | Rule |
|---|---|
| First page | Play your first sentence |
| Bookworm | 60 total minutes |
| Seven days | 7-day streak |
| Finisher | Finish a book |
| Night owl | 5 sessions after 10 PM |
| Good memory | 10 recall answers correct |

### 13.5 Streak
A day counts after 5 listening minutes, in the user's local time.

### Note
You asked for a site that is addictive. I'd aim for **a habit people are glad to have**, which also reads better to judges.

- Count minutes listened, not just logins. A login streak rewards opening the app, not reading.
- Give one free "streak freeze" per week.
- No guilt messages, no countdown pressure, no random paid rewards.
- Rewards appear at pauses or chapter ends, never over the reader.
- Streak and reward notifications are off by default.
- Every minute heard costs credits, so long farming sessions cost us money. The daily caps protect both the user and us.
- Judges won't listen for 7 days. Provide a demo account with voices unlocked, clearly labelled.

---

## 14. Motion and sound

- Highlight moves with a 150 ms background fade.
- Play button shows a soft ring while preparing audio.
- Unlock: one petal burst and a short chime, only on user tap.
- No scroll-triggered entrance animations, no hover lift on every card.
- Respect `prefers-reduced-motion`: no petals, no smooth scroll.

---

## 15. Accessibility

- Text contrast at least 4.5:1.
- Visible 2 px focus ring in `--crimson`.
- Touch targets at least 44 px.
- Full keyboard use.
- Screen reader labels on icon buttons.
- Highlight uses background **and** a left marker, not colour alone.
- Decorative art has empty alt text.

---

## 16. Voice and tone of the interface

Plain, warm, short. Say what a button does: "Add to library", "Play", "Delete book". The character can have personality in greetings and unlocks. Errors and privacy text stay plain.

---

## 17. Success measures

- A new user hears audio within 60 seconds.
- Highlight matches the spoken sentence every time.
- Replaying a heard passage costs zero credits.
- All five formats work with our test files.
- Usable on a 360 px phone and a 1440 px laptop.

---

## 18. Decision log

| # | Question | Recommendation | Decision | Date |
|---|---|---|---|---|
| 1 | Final name | Check availability; "Readora" is in the mockups | **Read My Book** (renamed 25 Dec; `lib/brand.ts`) | 25 Dec |
| 2 | Add Recall? | Yes | Yes — implemented (105B when key set, local fallback) | 25 Dec |
| 3 | Sample before login? | Yes | Yes — guest sample chapter, no account | 25 Dec |
| 4 | Voice: catalogue or cloned? | Audition first | Catalogue presets (audition pending ₹50 budget) | 25 Dec |
| 5 | Dark theme in first release? | Only if Phase 3 is on time | Yes — light/dark/system in Settings | 26 Dec |
| 6 | Source of character art | Own or commissioned | Pending — placeholder slots until owner's art is ready | — |
| 7 | Reading languages at launch | English and Hindi | English + Hindi detection/TTS path | 25 Dec |
| 8 | Unlocks & badges (E-05/E-06) | §13.3/§13.4 vs plan §13.3 | Settled 26 Dec: Mio 30 min · Kaito 3-day goal streak · Sensei 10 recall correct; six badges incl. Seven Days + Night Owl (see plan.md §23) | 26 Dec |

### Note
Check that "Readora" isn't already used by another product before adopting it. Keep the name in one config constant so renaming takes a minute.
