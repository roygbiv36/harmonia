# ADR 0005: Audio synthesis and scheduling

Status: Accepted (provisional)

## Context
docs/AUDIO.md ("Audition", "Rhythm") asks for these things:
- a synthesized plucked-string sound, played only after a user gesture;
- the actual voicing pitches, strummed low to high with a 20–35 ms stagger;
- a fast attack and decay, conservative gain and a limiter;
- individual string audition, volume, stop and mute;
- no muted strings, and cancellation of scheduled notes on stop or mode exit;
- A/B comparison at equal loudness and duration;
- scheduling against the AudioContext clock, with lookahead and a visual beat derived from audio time;
- tempo from 40 to 160 BPM, pause/resume and interruption recovery.

docs/ROADMAP.md lists the exact timbre as an open decision, with "synthesized audio" as the default.
docs/UX.md sets the defaults: 80 BPM, four beats per chord, a stop control that is always visible, and no autoplay
on navigation. The docs do not specify the timbre algorithm, the stagger value, the strum pattern for progressions,
the limiter parameters, how to handle interruptions, or how to get equal loudness. This ADR records those
decisions.

Code: `src/audio/strum.ts`, `synth.ts`, `scheduler.ts`, `engine.ts`.

## Decision
**Timbre: Karplus–Strong** (`renderPluck`).
- The excitation is a noise burst from a seeded PRNG (mulberry32), so it never uses `Math.random`. The same seed
  gives the same buffer.
- Brightness controls a one-pole lowpass on the excitation. A pick-position comb at 0.18 of the string length
  gives a guitar-like spectrum.
- The loop filter is a one-zero lowpass whose damping depends on brightness.
- A first-order all-pass supplies the fractional delay, so pitch is accurate. Tests check it is within 5 cents.
  Integer-only delay lines drift several cents on high strings.
- The loop gain comes from a T60 decay time (default 2.4 s). Low and high strings decay at similar rates; high
  strings get extra damping from the lowpass, which is natural.
- The envelope has a 2 ms attack ramp and a 20 ms fade that ends at exactly 0. The peak is normalised to 0.9.
- Buffers are 3 s long. `PluckCache` renders them once per (MIDI, sample rate), with a deterministic seed for each
  MIDI note. `WebAudioOutput` plays them through `AudioBufferSourceNode`s.
- No samples ship, so no audio licensing is needed.

**Stagger.** The default is 28 ms, and every value is clamped to 20–35 ms. 28 ms sounds like a relaxed strum
without smearing the chord. A full six-string strum spans 140 ms.

**Equal loudness.**
- Each strum note gets gain `0.5 / √n`, where n is the number of sounding strings. The total energy (Σ gain²) is
  then the same for every chord, so a four-string D is as loud as a six-string Em.
- A single-string or single-note audition gets the full 0.5, which is the same energy.
- An A/B comparison (`planCompare`) uses the same stagger and note duration for both chords. Each chord gets a slot
  of `duration + 5 × stagger`, the longest possible strum, so A and B take identical time whatever their string
  count. A fixed 0.4 s gap separates them.

**Progression strum pattern** (`planProgression`).
- A full down-strum on beat 1 of every entry.
- A lighter down-strum (level 0.6) on every second beat after that, while at least two beats remain. With the
  default four beats this gives strums on beats 1 and 3.
- Entries of three beats or fewer get one strum.
- Each strum's notes ring until the next strum or the end of the entry. A re-strum replaces the ringing strings, as
  on a real guitar.
- One pitch per string: after planning, every note is cut off no later than the next note on the same string (and,
  when looping, the first note of the next iteration). Strum offsets count sounding strings, not string indices, so
  without this a chord change such as Em → D would briefly sound Em's E3 and D's D3 together on the D string.
  Strings the next chord does not use keep ringing to their natural end.
- `restrum: false` gives one strum per chord.
- Beat events are produced for every beat.
- Tempo is clamped to 40–160 BPM (non-finite → 80). Beats per entry are rounded and clamped to 1–32
  (missing/invalid → 4).

**Scheduling** (`LookaheadScheduler`).
- An interval timer (25 ms) only wakes the scheduler. Each tick reads `clock.now()` and hands the output the notes
  that start before `now + 0.12 s`.
- Playback starts with a 50 ms pre-roll, so the first note is never in the past.
- If the timer is starved, late notes are skipped rather than played out of time.
- Beat callbacks fire on the first tick at or after the beat's audio time, never early. They can be up to one tick
  late.
- For a smooth visual indicator, `currentBeat()` derives the beat from the clock and can be polled from rAF.
- Pause records the audio position and cancels sounding notes.
- Resume continues from that exact position. The strum that was ringing at the pause point is struck again at the
  resume point with its original stagger (including any of its strings that had not sounded yet when the pause
  landed mid-strum), and each note ends where it would have ended without the pause, so a mid-chord resume is not
  silent and string order is kept. Notes with less than 150 ms left are not re-struck.
- Beats that are more than 250 ms late and already superseded by a later due beat (a starved timer, e.g. a blocked
  main thread) are dropped instead of being replayed in a burst. No beat is ever dispatched early.
- Scheduler options are sanitised: a non-finite or non-positive lookahead/tick falls back to the default, and the
  lookahead is kept at least two tick periods long (otherwise most notes would arrive "late" and be skipped).
- Looping wraps seamlessly.
- `stop()` clears the timer and cancels every handle that has not finished, including notes in their release tail.
  Handles are kept for 250 ms past the note's end for this.
- `onEnd` fires only on a natural end. The engine resolves its promises on both end and stop.

**Output and master chain** (`AudioEngine`).
- Signal path: per-note gain → master `GainNode` (default 0.7, volume changes smoothed with a 15 ms time constant)
  → `DynamicsCompressorNode` set up as a limiter → destination. Limiter settings: threshold −6 dB, knee 0,
  ratio 20, attack 2 ms, release 120 ms.
- Notes release over 60 ms after their end.
- Before a play starts, the engine renders (or fetches from the cache) the buffers for every pitch it will play, so
  first-use synthesis never happens inside a scheduler tick and pushes notes late. A pitch the context cannot render
  (too high for its sample rate) is skipped rather than throwing.
- Cancelling a note ramps its gain to 0 over 10 ms, then stops the source.

**Engine behaviour**
- Constructing the engine never creates an AudioContext. `unlock()` creates the context and resumes it, so it must
  be called from a user gesture. Inside that gesture it also plays a one-sample silent buffer to unlock iOS.
- If the context cannot resume without a gesture, the status stays `locked`.
- Every `play*` call first calls `stop()`, so sounds never pile up. Calls made while locked, suspended or
  unsupported resolve at once without sound. There is no implicit unlock, which keeps autoplay on navigation
  impossible.

**Muting.**
- Muted means the output wrapper schedules nothing.
- Muting stops a one-shot audition. During a progression it cancels the notes already scheduled, and the
  progression keeps running silently so the visual beat continues.
- The master gain also goes to 0.

**Interruption policy.**
- A context `statechange` to `suspended`, `interrupted` (iOS Safari) or `closed` pauses a progression and stops a
  one-shot. The status becomes `suspended`, or `locked` if the context never ran or was closed.
- `document.visibilitychange` to hidden does the same, so nothing keeps playing in the background.
- There is no auto-resume when the page becomes visible or the context runs again. The user resumes explicitly
  with `resume()` or `unlock()`, both of which resume the context.
- A context closed by the browser is discarded, and the next `unlock()` creates a new one.
- `dispose()` (mode exit) stops playback, closes the context and detaches listeners. The engine can be unlocked
  again later.

## Consequences
- Output is deterministic and covered by tests: identical buffers, exact schedules with a fake clock, fake output
  and fake timers, and a minimal fake AudioContext for the engine.
- Buffers are rendered on the main thread the first time each pitch is used, before playback starts (about 0.5 ms
  per 3 s buffer on a desktop; slower phones may add a few ms of latency to the first chord). Memory is about
  1.2 MB per distinct pitch at 48 kHz (the cached samples plus the AudioBuffer copy).
- Notes ring for at most about 3 s, the buffer length. At 40 BPM a four-beat chord lasts 6 s; the re-strum on
  beat 3 keeps it sounding.
- Equal energy is not equal perceived loudness. Register and spectrum affect loudness (Fletcher–Munson), but this
  approximation is simple, deterministic and testable.
- Beats dispatched on ticks can lag by up to 25 ms; this never comes before the sound. Visuals that need precision
  should poll `currentBeat()`.

## Open questions
- Timbre: validate the Karplus–Strong sound with the owner and beginners on phone speakers, and decide whether
  licensed samples should replace it (docs/ROADMAP.md open decision).
- Is a 28 ms stagger and the "beat 1 full + beat 3 light" pattern the right feel for learners? Should beat 3 be an
  up-strum, or should the pattern be user-selectable?
- Should we move from equal energy (`base/√n`) to a perceptual loudness model (e.g. A-weighted by register)?
- Should playback auto-resume when the page becomes visible again? It is currently explicit, per "never keep
  playing in background".
- Is a muted progression running silently with a visual beat the desired behaviour, or should mute stop playback?
- Check the −6 dB limiter threshold and 0.7 default volume on real devices (docs/ROADMAP.md QA matrix: volume and
  interruption).
