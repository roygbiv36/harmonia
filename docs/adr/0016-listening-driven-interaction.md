# ADR 0016: Listening-driven interaction (L2)

Status: Accepted (L2). Listening is labelled beta everywhere. Its accuracy is measured on SYNTHETIC audio only
(ADR 0015, docs/testing/LISTENING_SYNTHETIC_RESULTS.md). Real-guitar accuracy is NOT YET MEASURED.

## Context

The owner said: "i want it to be completely interactive and driven by listening". They found tap-to-self-report
pointless. ADR 0015 built the on-device engine (`src/audio/listen`). L2 makes listening drive the app, and touch
becomes the fallback. These ADR 0015 rules still bind:

- show `LISTENING_LABEL` on every listening surface;
- open the microphone only after an explicit tap;
- no recordings, uploads or new dependencies;
- touch and manual paths always reachable, with calm fallbacks;
- `uncertain` is never an error;
- mute during app playback;
- small candidate sets;
- detected evidence kept apart from self-reported evidence.

The owner waived approval check-ins. Every decision below was taken by the lead and is recorded here for review.

## Decision

### App layer (`src/app/listening.ts`, `src/app/listenFeedback.ts`)

- **One listener per app**, created lazily by an injected `ListenerFactory` (`services.createListener`) on the
  first `startListening()`. It is never created at load time.
- **State:** `state.listening = {status, level, lastHeard, lastVerdict, lastNote, selfMuted, tuningCents,
  tunerOffer, heardMove, notice, tip}`.
  - `status` is one of `off | starting | live | denied | unavailable | paused`.
  - **`paused`** means "persisted on, but not live". This covers a reload with `settings.listening = true`, a
    hidden page, a lost track, an interruption, and a note practice that borrowed the microphone. In every case
    the UI offers **Resume listening**. It never auto-starts: the microphone always needs a fresh tap.
- **`selfMuted` is a separate flag.** While the app sounds (`PLAYING`, playback snapshots), the controller calls
  `setMuted(true)`. Afterwards it calls `setMuted(false)` plus `muteFor(0.3 s)` for the tail. The glyph says
  "paused while Harmonia plays". A one-time tip recommends headphones (`settings.listeningTipSeen`).
- **`level`** is quantized to quarter steps between −60 and −10 dBFS. The glyph breathes with it without
  re-rendering at the block rate.
- **Focus:** what the listener expects and the candidates it may identify are synced from one place, in this
  priority order:
  1. chord practice: the target, or for a transition `[from, to]` with the expectation for the current half of
     the cycle;
  2. the focus of the open scene (`useListenFocus`);
  3. otherwise the current chord.

  Candidate sets stay small (about 2–8). The whole catalog is never searched.
- **Explore:**
  - A strum that verifies the previewed chord commits it.
  - A heard neighbor moves there if it is a visible candidate, is not the current chord, and its identification
    margin is at least **0.15** (the engine's naming rule). The scene shows an Undo chip ("Heard Em7 — moved
    here · Undo").
  - Undo goes back only if nothing else changed since.
  - Heard moves never audition: the learner just played the chord.
  - Anything else is described ("Sounds like Em." / "Nearly Em7. D string: heard E, Em7 wants D — lift your
    ring finger.") and never called "correct".
- **First run:**
  - "Strum your guitar", with **Listen to my guitar** (primary) and **Play on screen instead**.
  - A heard strum plays the touch step's role.
  - Em7 then emerges with the hand movement in words ("Lift your ring finger, then strum.").
  - Playing Em7 moves there with a bloom. Two more paths open, and playing either one counts as choosing it.
  - Denied or unavailable falls back to "Touch a string" with a calm notice.
- **Practice:**
  - The machine's existing `mic` field is reused for chord listening: `granted` while live, `unavailable`
    otherwise.
  - Single chord: a `match` completes it with `evidence: 'detected'` and increments `heardMatches` on the shape.
    `close`/`not-yet` give per-string words. `uncertain` gives "Didn't quite catch that — strum again."
  - Transition: the target is **3 clean A→B cycles**. A miss while listening for B resets the cycle to A, so the
    count only covers clean changes.
  - Got it / Try again / Easier shape stay, as secondary buttons. Got it records `self-report`.
- **Discoveries:**
  - Each step listens for its own shapes. The single target is expected; otherwise the step identifies among
    its 2–4 options.
  - Heard objects stay lit in ivory; amber stays reserved for app sound.
  - Imitate/apply steps advance about 1.2 s after every target is heard.
  - Choose steps choose by playing, but do not advance, so the learner can try the others.
  - A last step heard in full completes the discovery with `evidence: 'detected'`.
  - The first-sound step accepts plucked open strings (note events), or any strum, as "your strings ring". Its
    Em step needs a verified Em.
- **Phrase:** play-along follows the orbit at the learner's pace; each heard match moves the arm on. A summary
  lists which changes were clean. Record-by-playing appends identified chords (candidates: the last chord plus
  its `nearNeighbors`, at most 6) and skips repeats.
- **Tuner:**
  - An overlay with `setTunerMode(true)`, a needle at ±50 cents, and "In tune" when within ±5 cents and stable.
  - The accessible readout only changes when its words change.
  - Tuning is offered when the session offset exceeds **30 cents**, or when the same open string is a semitone
    off in 2 of the last 3 strums.
- **Note practice** (ADR 0007's microphone) borrows the microphone: listening pauses and offers Resume.
- **Errors:**
  - denied, unavailable or insecure-context → status plus a calm notice, `settings.listening = false`, touch;
  - hidden, track-ended or interrupted → paused plus Resume.
  - No error wall, and nothing uses `role="alert"`.
- **Evidence:**
  - `ShapeProgress.heardMatches` / `lastHeardAt` (detected) are kept apart from `comfortable` (self-report).
  - The Library shows "Heard N times".
  - Lesson and exercise completions keep the existing `detected | self-report` field.

### Main thread: ListenerCore runs in a Worker

Measured in Chromium (Pixel 7 profile, production build, synthetic strum loop through the real capture path;
docs/redesign/listen/L2-PERFORMANCE.md):

- **In-thread:** about 45 ms per strum analysis, and a 54 ms long task in steady state. Under a 4× CPU throttle
  it was about 180 ms per analysis, with 10 long tasks up to 226 ms in 15 s and p99 frame time of 102 ms. That
  is jank.
- **Worker:** `src/audio/listen/coreWorker.ts` hosts the unchanged ListenerCore, and the main thread only
  forwards blocks. Steady state then had **0 long tasks**, both unthrottled and under 4×.

If the Worker cannot be created or fails, the remaining analysis falls back to the main thread without dropping
the session (tested). Tests and injected capture dependencies use the in-thread core.

### Testing seam

- `window.__HARMONIA_LISTEN_HOOK__` (set by a test before the app loads) makes `listenerFactory` return a
  `ScriptedListener`. That listener emits deterministic onset/chord/note/level events and records
  expectation, candidates, mutes and tuner mode.
- Unit and component tests use `createTestServices({ listenResult })`.
- The production build has no other listening test path. The hook is inert unless a page script defines it
  before load.
- An e2e test stubs `navigator.mediaDevices` with no hook installed, and asserts getUserMedia is not called
  before the Listen button.

### Measurement marks

Each chord analysis adds `performance.mark('harmonia:listen-analysis', {detail: {computeMs}})`. The marks are
local only and never leave the device. They make the browser measurement reproducible.

## Consequences

- Listening is the first offer everywhere, and touch is always one tap away. Learners without a microphone, deaf
  or hard-of-hearing learners, and noisy rooms keep the full touch/manual path.
- Every claim is "sounds like" or "heard", never "correct". The beta label stays until
  docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md has been run and meets its acceptance rules.
- Detected completions in discoveries are stored as `detected`. The Library shows detected counts for shapes;
  discovery completions look the same in the UI whatever their evidence.

## Open questions (for the owner)

1. The move margin (0.15) and the 3-cycle transition target are synthetic-audio choices; revisit them after real
   guitar results.
2. Whether discovery choose-steps should advance automatically after a heard choice. Today they don't.
3. Whether the first-sound step should verify the open-strings chord. Today any strum counts there.
4. Whether phrase play-along feedback should also go to the global live region. Today it uses the panel's own
   polite region.
5. Release thresholds for false matches and uncertain rates on real guitars (carried over from ADR 0015).
