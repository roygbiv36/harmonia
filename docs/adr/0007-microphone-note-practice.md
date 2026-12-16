# ADR 0007: Microphone single-note practice and practice state machine

Status: Accepted (provisional)

## Context

docs/AUDIO.md ("Microphone phase 2", "Practice state"), docs/UX.md ("Feedback") and roadmap M4 call for
optional single-note microphone feedback on top of an always-available manual practice path. The
specs give provisional thresholds (±25 cents held for 200 ms), require explicit permission, local
processing with no recordings, and say polyphonic chord recognition is research scope. No real-device
measurements exist yet. Several details of the state machine and the gate were not specified and are
recorded here.

## Decision

### Scope and default

- The microphone is **opt-in and experimental**, behind a setting that is **off by default**. It is
  **single-note only** (isolated open strings / single target notes). There is **NO chord recognition**,
  and no pitch-class-energy "chord detection" either. The UI must not suggest otherwise.
- Mic feedback may only be enabled by default after the protocol in
  docs/testing/MIC_MEASUREMENT_PROTOCOL.md has been run and the results published. **No measurements
  exist yet.**
- The manual path (Got it / Try again / Easier shape) is always available and never blocked by
  microphone state. Mic denial or unavailability returns the learner to the manual path with no error
  wall ("No microphone: continue manually").

### Pipeline (src/audio/mic)

- `MicAdapter` calls `getUserMedia` only inside `start()` (after an explicit learner action), never at
  construction or app startup. Constraints disable echo cancellation, noise suppression and auto gain
  (they distort or gate sustained instrument tones).
- Analysis: `AnalyserNode.getFloatTimeDomainData` (fftSize 2048) once per animation frame →
  `detectPitch` (YIN: difference function, CMND, absolute threshold 0.12, parabolic interpolation on the
  raw difference function, RMS silence gate 0.01, range 70–1000 Hz) → `NoteStabilityGate`.
- Error mapping: `NotAllowedError` / `SecurityError` (and legacy `PermissionDeniedError`) → `'denied'`;
  everything else, including a missing API or a failure creating the AudioContext → `'unavailable'`.
- If `stop()` is called while the permission prompt is still open, the stream is released as soon as it
  arrives and `start()` resolves `'unavailable'` (the caller must not believe the mic is live). A new
  `start()` after that `stop()` issues a fresh request rather than joining the cancelled one. If the
  page is already hidden when the stream arrives, it is released, `start()` resolves `'unavailable'`
  and `onStopped` is not called (the session was never reported live).
- `start()` while already active (or while the prompt is open) does not prompt again; it redirects
  estimates to the newest `onEstimate` callback (e.g. a new gate for a new target). A throwing
  callback does not stop the frame loop, so the mic is never left open with analysis frozen.

### Provisional thresholds

- `PROVISIONAL_THRESHOLDS = { toleranceCents: 25, stableMs: 200 }`, minimum confidence 0.85. These are
  **unmeasured** placeholders taken from the spec.
- Interpretations the spec left open:
  - While an in-tolerance run is building (< 200 ms) the gate reports `'listening'` (not yet matched).
  - While an off-target confident run is building it reports `'uncertain'`; only after it is held
    ≥ 200 ms does it become `'retry'`. "Held" means staying within 50 cents of the run's first frame
    (`jumpCents`); larger movement counts as "pitch jumping" → `'uncertain'`.
  - Continuity: any off / silent / unpitched / low-confidence frame restarts the timer, and so does a gap
    of more than 100 ms between frames (`maxFrameGapMs`, e.g. a throttled tab), time going backwards,
    or a non-finite timestamp (reported `'uncertain'`, or `'listening'` for silence).

### Octave handling

- A confident pitch within tolerance of a whole non-zero number of octaves from the target (±1200,
  ±2400 … cents) is reported `'uncertain'`: it may be an estimator octave error, or the learner may be
  playing the right pitch class in another register. It is **never guessed to be a match**, and never
  called wrong (`'retry'`). The spec only mentions ±1200; extending to all octave multiples is an
  interpretation.
- YIN's first-dip rule plus the threshold already resists "octave-high" errors on tones with a strong
  2nd harmonic (unit-tested with the 2nd harmonic at 3× the fundamental's amplitude). Octave-low
  (subharmonic) errors on real guitars are not yet measured.

### Privacy guarantees

- No recording, no recorder APIs, no storage, no network. Samples exist only in one reusable analysis
  buffer that is overwritten each frame and zeroed on stop. The analyser is never connected to the
  output (no monitoring). A unit test audits the mic sources for recorder / network / storage APIs.
- `stop()` stops every `MediaStreamTrack`, disconnects nodes, closes the AudioContext and cancels the
  frame loop; it is idempotent. It also runs automatically when the document becomes hidden and when an
  input track ends. The app must call `stop()` when it dispatches `EXIT` to the practice machine.

### Sequential listen / play

- Reference playback and microphone listening must not overlap: the reference is played in the
  `reference` phase, and mic feedback only completes the exercise during `attempt`. The app should not
  feed mic estimates to the gate while reference audio is sounding (or should require headphones), so
  the synthesised reference cannot be "detected" as the learner's note. The reducer additionally
  ignores `MIC_FEEDBACK` during `reference`, and the app should call `NoteStabilityGate.reset()` on
  `BEGIN_ATTEMPT` so a run that started while a reference tail was still ringing cannot carry over.

### Practice state machine (src/practice/machine.ts)

Interpretations where the spec was silent:

- `START` is accepted from `idle`, `feedback` and `complete`. From `feedback`/`complete` it is a restart
  with a (possibly new) target — this is how "Easier shape" works: the app swaps the voicing and
  dispatches `START`. A restart resets attempts and keeps microphone state.
- `MANUAL 'try-again'` and `'easier-shape'` are accepted in the same phases as `'got-it'`
  (`ready`/`attempt`/`feedback`).
- `attempts` counts finished attempts: incremented by `got-it`, `try-again` and a detected match; **not**
  by `easier-shape` (a request for a different shape, not an attempt).
- `MIC_REQUESTED` is accepted in any phase when the mic is `unrequested`, `denied` or `unavailable`
  (the learner can retry). `MIC_GRANTED` only while `requesting`. `MIC_DENIED`/`MIC_UNAVAILABLE` while
  `requesting` or `granted` (permission revoked / device lost mid-session).
- `MIC_FEEDBACK` is ignored unless the mic is `granted`, and is only accepted in `ready`, `attempt` and
  `feedback`. It is ignored in `reference` (defence in depth for sequential listen/play: the reference
  picked up by the mic can never show as `'matched'`), in `idle` (no target) and in `complete` (the
  result is frozen until `REPEAT`/`START`, so a decaying note cannot overwrite `'matched'`).
  `'matched'` completes only during `attempt`; in `ready`/`feedback` it just updates `micFeedback`. A detected completion sets `lastOutcome` to `null` (it is not a
  manual outcome) and `evidence` to `'detected'`.
- `REPEAT` clears `evidence`; `BEGIN_ATTEMPT`/`REPEAT`/restart reset `micFeedback` to `'listening'`
  when the mic is granted.
- Invalid events return the same state object. `EXIT` returns the frozen `initialPracticeState`.

## Consequences

- The practice loop is fully usable without a microphone; mic feedback is an enhancement only.
- Thresholds, the confidence gate and the octave rule may produce false "uncertain" / "retry" or missed
  matches on real instruments until measured. Because the feature is off by default and never shows a
  failure state, the cost of a wrong estimate is low.
- Self-report and detected evidence remain distinguishable in progress records.

## Open questions

- Are ±25 cents / 200 ms / confidence 0.85 right for beginners on real acoustic and electric guitars,
  phone microphones and noisy rooms? (Run MIC_MEASUREMENT_PROTOCOL.md.)
- Should an octave-displaced correct pitch class eventually count as a match for some exercises
  (e.g. "play any E")? Currently never.
- Should the gate wait for the pluck transient to settle (strings are sharp at attack) before starting
  the timer?
- iOS Safari: AudioContext `interrupted` state, permission prompt frequency, and whether disabling
  voice processing is honoured. Should the adapter also react to AudioContext state changes?
- Frame rate is tied to `requestAnimationFrame`; is that adequate on low-end Android, or should analysis
  run on an audio-clock-driven timer?
- Owner to confirm that "Easier shape" should restart via `START` rather than a dedicated event.
