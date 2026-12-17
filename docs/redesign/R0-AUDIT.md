# R0 audit: the app before the visual redesign

Status: written before any redesign change (stage R0 of docs/CREATIVE-DIRECTION.md "Implementation sequence").
Screenshots of the app as it was are in [r0/](r0/), at 390×844 and 1440×900:
`explore-*`, `journey-*`, `lesson-step-*` (discovery 2, step 1), `library-*`, `settings-*` (Settings sheet) and
`practice-*` (Practice sheet for Em).

The app works and is well tested, but it looks like a careful web form. It has a warm-light palette, cards, a
bottom tab bar and a boxed diagram, and the chord name is the largest object on the screen. Everything below that
is functional must survive the redesign. Only the presentation is replaced.

## Screens and their function

| Screen | File | Function |
|---|---|---|
| Shell | `src/ui/App.tsx`, `src/ui/shell/*` | Header (mode title + Settings), status banners, one scrolling `<main>`, playback bar (Stop/Pause/Resume while anything sounds), bottom tab bar (Explore / Journey / Library), the practice sheets, one polite live region. |
| Explore | `src/ui/screens/ExploreScreen.tsx` | Current chord name + hedged description, "also heard as" for ambiguous shapes, a large SVG diagram with change cues from the previous chord, a row of six string-audition buttons, Play / Practice / Practice X to Y / Add / Back, 3–5 neighbor tiles (mini diagram, movement count, shared-notes chip, category chip, Compare), the "no reachable neighbor" state (easier shape, broaden filters, hidden-by-filter reasons), the progression strip with tempo, Play all / Pause / Resume / Stop, Save (inline name form), New sequence, and the experimental single-note practice entry. Wide landscape puts a horizontal neck beside the controls. |
| Journey | `src/ui/screens/JourneyScreen.tsx`, `src/ui/journey/*` | List of the seven discoveries with progress and suggestions. The lesson player runs step by step: listen / compare / choose / try / phrase steps, sound bar, step diagrams, completion (self-report, idempotent). |
| Lesson step | `src/ui/journey/LessonPlayer.tsx` | "Discovery 2 of 7", step N of M, step text, diagrams with the changed string highlighted, Hear / Compare / Next / Back, choice steps, phrase steps that build and save a phrase. |
| Library | `src/ui/screens/LibraryScreen.tsx` | Saved phrases (open in Explore, play, rename, delete, with confirmation and a "replace your current sequence?" guard), learned shapes (comfortable / practising), discovery markers, and "Keep a copy": export JSON, import JSON with per-item errors. |
| Settings sheet | `src/ui/settings/SettingsSheet.tsx` | Volume, mute, tempo, playing hand, pitch names, string labels, reduced motion (system / on / off), tonal centre, neighbor filters (four fingers, stretches, barre), experimental microphone, version info. |
| Practice sheet | `src/ui/practice/PracticeSheet.tsx`, `NotePracticeSheet.tsx` | Chord or transition practice: reference (Play / Skip), "I'm ready", attempt, Got it / Try again / Easier shape, repeat, close. Note practice: reference note, optional microphone (experimental) with listening / uncertain / matched / retry feedback and cents, manual buttons always available. |

## Capabilities that must survive

Each item names where it lives today. After R2 it must still be reachable from the new experience (directly in the
scene, or through Settings / map / phrase view).

- **String audition**: tap one string and hear its actual pitch. Muted strings are announced, not played. (`actions.playString`)
- **Strum / play the chord**: the Play button. (`actions.playCurrent`, `playVoicing`)
- **Compare A/B** between the current chord and a neighbor, at equal loudness and duration. (`actions.compare`)
- **Neighbors with move counts**: 3–5 ranked reachable chords from `rankNeighbors`, with the movement count, shared
  notes and category. Selecting one auditions it if sound is on. Also the empty state (easier shape, broaden filters).
- **Back** to the previous chord through history. (`actions.back`)
- **Practice**: a chord or a transition, with Got it / Try again / Easier shape and the manual path. (`openPractice`, `practice*`)
- **Note practice with the experimental microphone**: off by default, never requested at startup, released on exit.
  (`requestMic`, NotePracticeSheet)
- **Phrase editing**: add the current chord, reorder (menu + buttons), remove, inspect, tempo 40–160, play all,
  pause / resume / stop, save with a name, new sequence, editing an existing saved phrase. (`addToDraft`,
  `moveInDraft`, `removeFromDraft`, `inspectEntry`, `setTempo`, `playDraft`, `pausePlayback`, `resumePlayback`,
  `stop`, `saveDraft`, `newDraft`)
- **Library**: open, play, rename, delete, export, import. (`loadSequence`, `renameSequence`, `deleteSequence`,
  `exportSequences`, `importSequences`)
- **Seven lessons**: First sound, One finger changes everything, A new color, Home and departure, Open question,
  Bass motion, Make a phrase. Completion is idempotent and self-reported. (`openLesson`, `lessonGoTo`,
  `lessonChoose`, `completeLesson`, `closeLesson`)
- **Settings**: volume, mute, handedness (mirrored, explicit "Mirrored for left hand" label), pitch names, string
  labels, reduced motion (OS + in-app override), tonal centre, neighbor filters, experimental mic.
- **Storage warning**: session-only mode when IndexedDB is unavailable (dismissible).
- **Enable-sound recovery**: "Enable sound" when locked, "Resume sound" after a device interruption, a calm note when
  Web Audio is unsupported.
- **Offline** after the first load (service worker precache), and **PWA update** offered, never forced (ADR 0010),
  with a "save your sequence first" hint when the draft is unsaved.
- **Discovery markers**: one-time, gentle notes (first sound, first contrast, first kept-note change, first phrase).
- **Live-region announcements** for every action, keyboard operation and 44 px targets everywhere.

## Engines and app actions that are reused unchanged

- `src/domain`: pitch, chord identification, voicing validation, `analyzeTransition`, `voiceLeading`,
  `rankNeighbors`, `easierAlternatives`, `excludedByFilters`, sequence editing.
- `src/catalog`: voicings (now including `em7-open`, 020000), lessons, validators.
- `src/audio`: `AudioEngine` (unlock in gesture, strum plan with 20–35 ms stagger, lookahead progression
  scheduler with beat callbacks in audio time, limiter), the microphone adapter, YIN and the stability gate.
- `src/practice`: the practice state machine and progress/marker rules.
- `src/persistence`: IndexedDB repositories, migrations, session fallback, JSON transfer, `requestPersistentStorage`.
- `src/app`: state, reducer and every action listed above. These are extended additively only.
- UI pieces that stay useful: `fretboardText.ts` (spoken string descriptions, labels), `fretboardLayout.ts`
  (`stringOrder`), `Sheet` (modal focus handling), `SettingsSheet`, `PracticeSheet`, `NotePracticeSheet`,
  `ProgressionStrip` and `TempoControl` (inside the phrase view until R3), `StatusBanners`, `PlaybackBar`, `LiveRegion`.

## What gets replaced

- **The Explore screen layout**: the stacked page of heading, boxed diagram, button row, tile grid and strip. It
  becomes one full-bleed illustrated scene. The landscape is a constellation of chord bodies around a flowering
  tree, with the instrument as a crafted wooden fretboard and a thin phrase ribbon at the edge.
- **NeighborTile cards**: they become chord bodies connected by encoded paths. A semantic list is kept for screen
  readers and the keyboard.
- **The bottom tab bar** (`BottomNav`): it is replaced by a quiet top bar with a chapter label, a map glyph
  (Journey / Library) and a settings glyph. Legacy screens get an explicit back control.
- **The warm-light palette tokens**: they become the art-bible night palette (night, indigo, teal, moss, amber, rose,
  ivory). Fonts become Cormorant Garamond (display) and Inter (functional labels).
- **The always-visible "Enable sound" banner on Explore**: the first string touch unlocks audio. A quiet sound
  glyph and recovery notices remain for blocked, suspended or unsupported audio.
- **Journey and Library visuals**: they keep the legacy layout, restyled by the new tokens, until R3 replaces them
  with the atlas and the collection.
