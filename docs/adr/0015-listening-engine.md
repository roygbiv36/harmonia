# ADR 0015: On-device listening engine (strums, notes, chords)

Status: Accepted (L1 engine). Accuracy is measured on SYNTHETIC audio only; real-guitar accuracy is
NOT YET MEASURED.

## Context

On 2026-12-17 the owner changed the product direction:

> "i want it to be completely interactive and driven by listening"

This overrides docs/AUDIO.md's "Polyphonic chord recognition is research scope, not MVP" and the
single-note-only scope of ADR 0007. It does not override these binding constraints:

- never claim chord recognition works unless it has been measured;
- keep a manual path (for accessibility, for learners without a mic, and for noisy rooms);
- process everything locally: no uploads, no recordings;
- no paid, AI or cloud dependencies, and no backend;
- ask for mic permission only after an explicit user action.

Phase L1 (this ADR) delivers the engine and a measured validation. Phase L2, done separately, wires
it into the UI.

## Decision

### Scope and files

`src/audio/listen/` contains:

| File | Role |
|---|---|
| `fft.ts` | own radix-2 FFT |
| `analysis.ts` | spectrum, note templates, NNLS |
| `tuning.ts` | global tuning offset |
| `chord.ts` | `verify` and `identify` |
| `onset.ts` | spectral-flux onsets |
| `core.ts` | pure streaming engine, `ListenerCore` |
| `capture.ts` | microphone capture: AudioWorklet with an AnalyserNode fallback |
| `listener.ts` | `createListener` public API |
| `tuner.ts` | single notes and tuner |
| `types.ts` | event contracts |
| `synthetic.ts`, `testing.ts` | test and corpus synthesis only |

`scripts/listen/` contains the corpus, `evaluate.ts`, `tune.ts` and `evaluate-wav.ts`.

There are zero new npm dependencies. `src/audio/mic` is reused unchanged: `MIC_CONSTRAINTS`,
`classifyMicError` and the YIN `detectPitch`.

### Capture

- `getUserMedia` runs only inside `start()`. Echo cancellation, noise suppression and AGC are off,
  via `MIC_CONSTRAINTS`.
- The AudioContext is created and `resume()`d synchronously inside `start()`, before awaiting
  permission. iOS needs this. Whatever rate the context runs at (44.1 or 48 kHz) is used.
- **AudioWorklet.** The worklet is an inline Blob-URL module, so it works offline in the PWA. It
  posts mono 1024-sample blocks stamped with `currentFrame` and transfers them, so no copies are
  kept. It feeds a zero-gain node only so that every browser keeps pulling it.
- **Fallback.** If AudioWorklet is missing, or `addModule` fails (for example under a CSP), the
  engine polls an AnalyserNode every 20 ms (fftSize 8192) for the newest samples. A stream gap makes
  the core re-anchor rather than mix audio.
- **Stopping.** Capture stops and releases every track, node and the context on any of: `stop()`;
  the page becoming hidden; the track ending; a failed resume after an interruption. Each emits an
  `error` event with its reason.
- **Privacy.** A privacy test audits that the listen sources contain no MediaRecorder, network or
  storage APIs, and that only `capture.ts` creates an object URL (for the worklet code).

### Onsets: spectral flux

- Frames are about 21 ms (1024 samples) with a 5.3 ms hop. The engine computes the log magnitude
  `ln(ε + |X|)` over 60 Hz–6 kHz, with ε tied to the running noise floor so the flux does not depend
  on level.
- **Adaptive threshold:** `median(0.4 s) × 1.5 + 0.06`. Post-onset masking is 35% of the last peak,
  decaying with a 100 ms time constant. The frame must rise 9 dB above the noise floor.
- **Grouping.** String attacks within 60 ms of each other, inside 250 ms, form one strum. Two kinds of
  attack extend the strum, and only when the level rises: weaker attacks under the mask, and attacks
  where the level rises ≥ 0.2 dB. Decay flicker does not rise, so it does not extend the strum.
- **Strum vs pluck.** The decision is made 90 ms after the onset:
  - two or more attacks: strum;
  - otherwise a pluck, but only if YIN confidence is ≥ 0.85 AND ≥ 80% of the spectral energy lies
    on that pitch's harmonics. A chord is periodic enough to fool YIN alone.

### Analysis window

- The window starts at `max(first + 60 ms, min(last attack, first + 200 ms) + 30 ms)` and lasts
  170 ms, about 8160 samples at 48 kHz.
- The spectrum uses a Hann window, zero-padded to 16384, which gives 2.9 Hz bins.
- **Why 170 ms.** Dev sweeps compared window lengths:

  | Window | Clean match | Strict false match |
  |---|---|---|
  | 128 ms | about 62% | 0.6% |
  | 150 ms | worse than 170 ms | — |
  | 170 ms | best | — |

  Semitone separation near low E needs the resolution.
- A new strum before the window completes abandons the old analysis.

### Polyphonic salience and verification

- **Whitening.** The spectrum is whitened by `env^-0.3`, where env is the ±1/6-octave smoothed
  spectrum, over 65–2500 Hz.
- **Note templates.** Each note is a set of non-negative columns built from the exact Hann kernel at
  inharmonic partials `f_k = k·f0·√((1+Bk²)/(1+B))`:
  - free columns for partials 1–4, pairs up to partial 8, groups of four up to partial 48;
  - f0 refined within ±12 cents, using the global tuning offset;
  - inharmonicity B refined over a small grid.
- **Evidence.** For a note, evidence is how much a sparse NNLS fit's residual grows when the note is
  removed (coordinate descent with warm starts, cached by subset). "Low evidence" is the same growth
  measured only on the bins of the note's first four partials.
- **String-aware decoding.** For the expected voicing, every string considers three candidates:
  - its expected note;
  - its likely mistakes: adjacent frets, the open string, and notes from neighbour catalog chords
    such as E3 → D3 for Em → Em7;
  - nothing.

  A mistake replaces the expected note only if:
  - it explains energy the expected note cannot (score ≥ 0.06);
  - the expected note adds little beyond it;
  - it fits better alone.
- **Octave ambiguity.** It is handled by **detectability**: the share of a note's typical 1/k
  template that the other sounding notes cannot reproduce. Examples:
  - E3 above E2 is about 0.02, which is masked;
  - B3 above E2 is not masked, because only some of its partials coincide.

  A masked note is never called present or missing; it is `uncertain (masked)`.
- **Global tuning.** A circular kernel histogram of 24 peak deviations mod 100 cents gives the
  offset (measured −19.5 c for a guitar 20 c flat). A session `TuningTracker` takes the median of
  confident strums.

**Thresholds** (`DEFAULT_THRESHOLDS`), tuned on dev seed 101 only:

| Threshold | Value | Meaning |
|---|---|---|
| present | 0.03 | whole-spectrum evidence needed to call a note present |
| presentLow | 0.004 | low-partial evidence also needed for present; misfit evidence lacks it, real notes have it |
| absent | 0.02 | at or below this, an unmasked note may be called missing |
| mistake | 0.02 | evidence needed to call a mistake note heard |
| mistakeLow | 0.02 | low-partial evidence also needed for a mistake |
| mistakeMargin | 1.5 | if the expected note still adds more than 1/1.5 of the mistake's score, the result is `uncertain (conflict)`, not wrong-note |
| maskedUniqueness | 0.4 | detectability below which a note counts as masked |
| minRms | 0.0015 | below this the whole frame is `uncertain (low-signal)` |
| minExplained | 0.45 | below this share of explained energy, likewise |

Why these values:

- They sit on the dev frontier point with **0.0% strict false matches** and 0.9% key-pair false
  matches, at the cost of a 61.5% clean match rate.
- `present 0.02` without `presentLow` would match about 74% of clean strums, but with about 2.6%
  strict and about 5% pair false matches.
- The task orders "low false positives first".

An expected-muted string is `muted` only if no mistake note shows evidence. A masked note that would
become the new bass makes it `uncertain`. Without this, G could pass as G/B.

**Overall verdict:**

| Verdict | When |
|---|---|
| `match` | no missing or wrong strings, ≥ 2 strings present, and every uncertain string is a masked doubling of a pitch class confirmed on another string |
| `close` | exactly one problem, with ≥ 2 present |
| `uncertain` | fewer than 2 informative strings, or any other uncertainty |
| `not-yet` | otherwise |

The engine never guesses.

### identify()

- It verifies the frame against every candidate, using one shared note model, with the other
  candidates' differing notes as mistakes.
- It ranks candidates by per-string verdict scores plus a verdict bonus. Only a verified `match`
  that beats the runner-up by ≥ 0.15 is named; otherwise the result is `unknown`.
- It returns the top 3 with `unknown` included, and accepts a candidate subset.

### Self-playback

- `muteDuring(from, to)`, `muteFor(s)` and `setMuted(b)` discard input, cancel overlapping analyses
  and restart onset detection. The UI must mute while the app's synth plays: sequential listen/play.
- Headphones are recommended. This has not been measured with the speaker on.

### Event API

The API is `createListener({ onEvent })`. See `types.ts` for the event shapes:

- `onset`
- `chord` (emitted for every onset; its `kind` field says strum or pluck, and L2 normally ignores
  pluck verdicts)
- `note` (with a `tuner` reading in tuner mode)
- `tuning`
- `level` (10 per second)
- `silence`
- `error`

## What is measured, and what is not

**Measured, on SYNTHETIC audio only** (docs/testing/LISTENING_SYNTHETIC_RESULTS.md, test seed
20261217, 987 clips):

| Metric | Result |
|---|---|
| Strict false-match rate on mistakes | 2.2% (6/276) |
| Doubling-only false-match rate | 46% |
| Noise false-match rate | 0% (0/60) |
| Em ↔ Em7 false-match rate | 2.1% (1/48) |
| Clean strums: match / uncertain / wrongly rejected | 61.5% / 29.8% / 8.7% |
| Per-string error detection, precision / recall | 77% / 65% |
| Single notes: correct note / pitch error p95 | 100% / 7.6 cents |
| Verdict latency p50, fast / medium / slow strums | 246 / 285 / 330 ms |
| Verify CPU per strum, p50, Node | 12 ms |

**Not measured:** any real guitar, microphone, room, browser audio path or player. The
real-guitar protocol (docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md) is **NOT YET RUN**.

## Required rules for L2

1. Every listening surface carries the label **"Listening — tested on synthetic audio; real-guitar
   accuracy not yet measured"** (exported as `LISTENING_LABEL`). It stays until the real-guitar
   protocol meets its acceptance rules.
2. **The manual fallback is required.** "Got it / Try again / Easier shape" stays reachable on every
   listening screen. Denied, unavailable or insecure-context errors, a hidden page or a lost mic
   all return the learner to the manual path, with no error wall. Listening is never the only way
   forward.
3. Permission is requested only from an explicit control. `createListener()` itself touches nothing.
4. Show `uncertain` as "didn't catch that — strum again", never as a mistake. Phrase `close` with
   only the lowest string missing softly: phone mics cut bass (see the failure modes in the results
   doc).
5. Mute the listener whenever the app plays audio.

## Consequences

- AUDIO.md's research-scope statement and ADR 0007's single-note limit are superseded for listening
  by the owner's decision. They are kept for history and not edited.
- The engine runs on the main thread. Whole-catalog identification (about 80 ms p50 in Node) is too
  heavy to run on every strum on phones, so pass a candidate subset. Moving the core into a worker is
  a possible L2 follow-up, since the core is pure and already block-based.
- **Unresolved, for the owner:**
  - acceptable false-match and uncertain rates for a real release;
  - whether doubling-only mistakes should count as errors for learners;
  - whether to ship a "listening (beta)" toggle before real-guitar results exist.

## Addendum: lead decisions for L2 (2026-12-17, owner waived approval check-ins)

- **Ship listening as the primary input, labelled beta.** The owner asked for the app to be
  "completely interactive and driven by listening". Listening is therefore offered first, as
  "Listening (beta)". It always shows `LISTENING_LABEL` until the real-guitar protocol has been run
  and its results published. Touch and manual input stay one tap away.
- **Tuned for few false matches, not for coverage.** We keep the current thresholds: on the
  synthetic test set, 2.2% of chord-changing mistakes are accepted as a match, and about 30% of
  correct strums come back uncertain. Telling a learner "correct" when they were wrong is worse than
  asking for another strum. The UI shows `uncertain` as "Didn't quite catch that — strum again",
  never as an error.
- **A lost octave doubling is not a learner error.** The chord's pitch classes and bass are intact,
  and one microphone snapshot cannot reliably detect the loss (46% accepted). The engine does not
  claim to catch it, and the UI does not suggest it does.
- These release thresholds must be revisited after the first real-guitar results
  (docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md).
