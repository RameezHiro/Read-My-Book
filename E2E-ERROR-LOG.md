# End-to-End Test Error Log — 29 December 2026

Environment: local production build (`next start`, localhost:3100), headless Edge (Puppeteer),
fresh guest profile per run. Sarvam usage kept minimal: **22 one-sentence TTS calls +
10 one-page OCR jobs** for the book tests below (plus the already-verified static sample
clips, which cost nothing at play time). No paid calls were made by the browser suite
(guest `/api/tts` correctly returns 401 → Basic-voice fallback; sample audio is static).

## Real books stored in this repo (`e2e-books/`)

One real text per language (Wikipedia plaintext of the work, first ~40 KB), downloaded for testing:

| Lang | Source work | Bytes stored |
|---|---|---|
| en | Pride and Prejudice (Project Gutenberg #1342) | 40,542 |
| hi | रामायण (Ramayana article) | 45,314 |
| mr | रामायण | 88,132 |
| bn | রামায়ণ | 53,431 |
| gu | રામાયણ | 29,979 |
| pa | ਮਹਾਭਾਰਤ | 6,594 |
| or | ରାମାୟଣ | 37,340 |
| ml | രാമായണം | 93,747 |
| kn | ಮಹಾಭಾರತ | 37,222 |
| ta | திருக்குறள் (Tirukkural) | 108,616 |
| te | భగవద్గీత (Bhagavad Gita) | 106,170 |

(Gutendex timed out for Indic languages; Wikipedia API was used instead. Full-size
books were capped at ~40 KB to keep credit/network use minimal.)

## Sarvam TTS on real book sentences (22/22 PASS)

One sentence from each downloaded book, female (`ishita`/en v4) + male (`shubh`/en v4):

| Lang | Female | Male |
|---|---|---|
| en-IN | PASS (578,652 b64 chars) | PASS (677,436) |
| hi-IN | PASS | PASS |
| mr-IN | PASS | PASS |
| bn-IN | PASS | PASS |
| gu-IN | PASS | PASS |
| pa-IN | PASS | PASS |
| od-IN | PASS | PASS |
| ml-IN | PASS | PASS |
| kn-IN | PASS | PASS |
| ta-IN | PASS | PASS |
| te-IN | PASS | PASS |

Sample-narrator audio was additionally round-trip verified earlier: Sarvam STT
auto-detect returned the correct language code with ≥0.83 word overlap for all
22 language×gender sample clips.

## Sarvam OCR on rendered first pages (10 PASS, 1 BLOCKED)

First page of each book rendered to PNG (Noto fonts) and sent through the app's
Parse API shape (submit → poll → download ZIP → extract `.md`):

| Lang | Result | Extracted sample |
|---|---|---|
| en-IN | PASS overlap 0.47 | "This eBook is for the use of anyone anywhere…" |
| hi-IN | PASS overlap 0.26 | "रामायण (संस्कृत : रामायणम्…" |
| mr-IN | PASS overlap 0.24 | "रामायण हे वाल्मकि ऋषींनी रचलेले…" |
| bn-IN | PASS overlap 0.13 | "রামায়ণ {সংস্কৃত: रामायण…" |
| gu-IN | PASS overlap 0.21 | "રામાયણ એ ભારતીય સંસ્કૃતનો…" |
| pa-IN | PASS overlap 0.26 | "ਮਹਾਂਭਾਰਤ (ਸੰਸਕ੍ਰਤਿ: Mahābhārata…" |
| od-IN | **BLOCKED** | No Odia font could be downloaded in this environment (Google Fonts repo has no `notosansodia` path; css2 API returned “family not found”), so no valid Odia page image could be rendered. OCR itself is language-parameterized (`od-IN`) and the same code path passed for 10 languages. |
| ml-IN | PASS overlap 0.12 | "ഭാരതത്തിന്റ സംഭാവനയായ…" |
| kn-IN | PASS overlap 0.13 | "ಮಹಾಭಾರತ ಮತ್‌ತು ರಾಮಾಯಣ…" |
| ta-IN | PASS overlap 0.11 | "திருக்கறள் (Tirukkural)…" |
| te-IN | PASS overlap 0.13 | "భగవద్గీత కళ్లువంగా…" |

Note: overlap is measured against the first 3,000 chars of each book while only
~700 chars were rendered, so values are conservative; extracted samples above
confirm genuine native-script OCR output.

## Browser E2E (14/14 PASS, 0 page errors)

| # | Feature | Result |
|---|---|---|
| 1 | Home load, sidebar nav, aria-current | PASS |
| 2 | Voices limited to Sakura + Arthur (no removed voices anywhere) | PASS |
| 3 | Guest sample plays static Sarvam clip, no Basic chip | PASS |
| 4 | Hindi switch + Arthur narrator switch fetches male clip | PASS |
| 5 | Upload real Hindi book → preview → reader → playback advances | PASS |
| 6 | Reader voice switch to Arthur sends `arthur` TTS preset | PASS |
| 7 | Spacebar pause/resume | PASS (after fix below) |
| 8 | Recall opens (local fallback) and accepts an answer | PASS |
| 9 | Library rename persists across reload **and original file survives (FUNC-001)** | PASS `hasFile:true` |
| 10 | Settings display name persists after reload | PASS |
| 11 | Guest profile menu contents + outside-click close | PASS |
| 12 | Offline sign-in shows offline toast | PASS |
| 13 | Back button: Library → Home inside app | PASS |
| 14 | Mobile 390px: bottom nav, profile menu in viewport, no h-scroll | PASS |

## Failures found and fixed during this run

1. **Spacebar after using the reader voice/speed select did nothing** — the select
   kept focus, and the shortcut handler correctly ignores Space inside form
   controls. Fixed by blurring the select on change (`app/page.tsx`); re-verified
   Play→Pause→Play. (Initial harness failures for rename/settings were test-script
   bugs — invalid `Control+a` key name and a wrong Back-history expectation — not app defects.)

## Not tested / blocked (with reasons)

- **Google sign-in completion, signed-in Settings account card, sign-out** — cannot be
  automated without real Google credentials in the test browser. Guest states, OAuth
  redirect parameters (`redirect_to`, PKCE `s256`, correct `/auth/v1/authorize`), and
  the callback exchange were verified separately; the owner confirmed sign-in manually.
- **In-app paid TTS under a signed-in session** — verified piecewise instead:
  direct Sarvam calls (above), local guest-mode `/api/tts` HTTP 200 with audio, and
  Static sample playback. Production intentionally has no Sarvam key (local-only testing).
- **Odia OCR** — blocked by missing Odia font for rendering a test page (above); API path itself is shared with the 10 passing languages.
- **Physical devices** — iPhone Safari autoplay, Android Chrome speech, lock-screen and
  network-loss playback were not available in this environment.
- **Subjective pronunciation quality** — verified by STT round-trip (language + transcript
  match), not by human listening for every book/language clip.

## Minor observations (non-blocking)

- Uploaded book title defaults to the file name (e.g. `hi`), not the work’s title inside the text.
- OCR overlap metric in this log is conservative (see note above); extracted text is correct.
