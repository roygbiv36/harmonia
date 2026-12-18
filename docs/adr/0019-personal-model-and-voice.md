# ADR 0019: Personal chord model and own-guitar voice

Status: Accepted (engine, overlay and data controls). The owner waived approval check-ins. **Measured only on
synthetic audio and on the learner's own held-out strums inside the app; not yet run with the owner's real guitar.**

## Context

The owner asked, verbatim:

> "it would be pretty simple and cheap to train a nn on my guitar to recognize chords and sample my own notes to
> create a synthesized guitar that matches"

That asks for two features:

1. **A personal chord model.** A small neural network, trained in the browser on the learner's own guitar,
   microphone and room. It should improve chord recognition and give a REAL measured accuracy on that guitar.
2. **An own-guitar voice.** Harmonia records the learner's notes and builds a sampled voice from them, so the app
   plays with that guitar's sound.

Binding constraints from AGENTS.md and ADRs 0015, 0016 and 0018 still apply:

- everything stays local: no cloud, accounts, backend, paid or external AI services;
- never claim chord recognition works unless it has been measured;
- keep the manual path;
- the microphone starts only from an explicit tap;
- accessibility and touch support are acceptance criteria.

**Recording exception.** ADR 0015 says "no recordings". The owner explicitly opted into recording for this feature,
so recordings are allowed here, for this opt-in feature only, on these terms:

- recordings are stored only in IndexedDB on the device;
- they are deletable from Settings;
- they are never uploaded;
- the UI says so plainly before anything starts.

The listening engine itself still records nothing (its privacy audit is unchanged).

## Decision

### Files

| Where | What |
|---|---|
| `src/audio/listen/personal/` | `features.ts`, `mlp.ts`, `augment.ts`, `calibration.ts` (split, temperature, threshold), `train.ts`, `trainWorker.ts` + `trainHost.ts`, `model.ts`, `fusion.ts`, `collect.ts` (plan and auto-labelling), `registry.ts` |
| `src/audio/voice/personal/` | `plan.ts`, `build.ts` (the browser port of the sample pipeline), `map.ts` (fallback), `bank.ts`, `recorder.ts`, `registry.ts` |
| `src/persistence/personal.ts` | the personal database and its own migration |
| `src/ui/calibrate/` | `CalibrationOverlay.tsx`, `session.ts`, `PersonalSettingsSection.tsx`, `personalService.ts`, `useMicHandoff.ts` |
| `scripts/listen/personal-eval.ts` | synthetic end-to-end evaluation |
| `scripts/perf/measure-personal-train.mjs` | training time in Chromium, with CPU throttle |

There are **zero new dependencies**. The MLP, Adam, augmentation and temperature scaling are about 400 lines of
TypeScript.

### 1. Calibration ("Teach Harmonia your guitar")

**The plan** (`collect.ts calibrationPlan`):

- First the islands' 11 chords, in the order the game meets them: Em, Em7, Dsus2, D, Dsus4, Am, Am7, A, G, Cmaj7,
  C. All 21 is an option.
- N strums per chord. The default is 8, with 6 or 12 offered. The prompt asks the learner to mix down and up
  strums.
- Then 6 **muted brushes**: the fretting hand rests across the strings. These are labelled `other`.
- Then 8 strums of **deliberately wrong shapes**: an island chord with one fretted finger moved up a fret, never a
  catalog shape, two strums each. These are also labelled `other`.

**What each strum keeps.** It is captured by the real listening engine, in its own listener with features on, the
personal model off and identification off. Each strum keeps a **77-number feature vector** taken from the same
170 ms analysis spectrum the DSP verifier uses (`features.ts`):

- salience over MIDI 40–88 at the tuning-corrected pitch (49 values; harmonic sum of the whitened spectrum,
  max-normalised);
- chroma (12);
- per-string evidence (6): the strongest salience over frets 0–4 of each string;
- per-string position (6): the salience-weighted fret on each string;
- a spectral summary (4): level, centroid, flatness and sparsity.

**No audio is kept for chords.**

**Auto-labelling** (`judgeCalibrationStrum`). The label is the requested chord. A strum is rejected as a clear
outlier when the DSP verdict is `not-yet` AND there is either a wrong note with confidence ≥ 0.5, or two or more
missing or wrong strings. Plucks are never examples, because they are gestures. A strum is rejected as "too quiet"
when every string is low-signal. Rejections get a calm line ("That didn't sound like Em, so I left it out").

**Guitar-drivable** (GAME-DESIGN §9). After the one start tap:

- strums advance the session;
- double-plucks reuse `src/game/gestures.ts` unchanged:

| Double-pluck | Effect |
|---|---|
| low E | hear the shape (the listener is muted while it plays) |
| high E | help: the next hint, and the shape plays |
| B | undo the last strum |
| G | skip this chord |

Every action also has a button.

**Resuming.** Progress (step, strums kept, plan options) and every kept example are stored as they happen.
"Pause" releases the microphone, and the next visit offers "Continue where I left off".

**Microphone hand-off.** Calibration pauses the app's own listening while it listens, so the game does not react
to calibration strums, and resumes it afterwards if it was on (`useMicHandoff`).

### 2. Model

**Network:** 77 → 64 → 32 → K. K is the calibrated chords + `other`, which also serves as "unknown". The hidden
layers are ReLU and the output is softmax. That is 7 468 weights for 11 chords and 7 798 for 21.

**Training** (`train.ts`) runs in a Web Worker (`trainHost.ts`), falling back to the main thread.

| Setting | Value |
|---|---|
| Hold-out | stratified, 25% of every class (8 strums → 2 held out) |
| Standardisation | computed from the training split |
| Optimiser | Adam: lr 3e-3 with cosine decay to 10%, L2 1e-3 |
| Batches and epochs | batch 32, 160 epochs |
| Loss | class-balanced cross-entropy |

Each training example is augmented with probability 0.85 (`augment.ts`):

- gain ±6 dB;
- a tuning shift of ±20 cents, by interpolating between salience bins;
- salience noise and a raised floor;
- a random string drop (30%): one **doubled** chord note attenuated (its pitch class is also on another string),
  along with its octave and twelfth. A lost doubling is not a learner error (ADR 0015 addendum). Dropping a note
  the chord plays only once is a negative instead (below). An earlier version dropped any note, and the synthetic
  run then upgraded an open Bm7 missing its only F♯;
- a spectral tilt of ±6 dB plus a random bass cut, standing in for another mic or room.

**Synthetic negatives.** With probability 0.25 per chord example, the batch also gets an `other` example. Half
the time it is that strum with one added note outside the chord's pitch classes, standing in for a wrong fret, an
unwanted open string or a neighbour chord's note. The other half it is that strum with a note the chord plays only
once removed, standing in for a missed or muted string that changes the chord.

**Calibrated confidence.** Temperature scaling on the hold-out: the single T that minimises hold-out NLL
(golden-section search over 0.05–20).

**Accept threshold τ.** τ is the smallest value ≥ 0.7 at which at most 2% of held-out "wrong scores" reach it. A
wrong score is, for each held-out strum, the highest calibrated probability given to a chord that strum is not.
If τ would have to exceed 0.995, it becomes 1.01 and the model never upgrades anything.

**Metrics.** These are computed on the hold-out and stored with the model:

- accuracy and chord accuracy;
- per-class counts;
- the confusion matrix;
- the false-accept rate (overall, and on `other` strums);
- the accept rate at τ;
- NLL before and after scaling;
- train size, epochs and time.

**The shipped model is the one trained on the training split**, so the numbers shown describe exactly the model in
use. Weights and metrics are persisted with `PERSONAL_MODEL_VERSION` 1 and `FEATURE_VERSION` 1. A model with
another version is ignored, and the learner re-calibrates.

### 3. Fusion (`fusion.ts`) and the hooks

The DSP stays in charge. The personal model only resolves its doubt:

| DSP verdict | Model confident it is E (p_E ≥ τ) | Model confidently names ANOTHER calibrated chord (p ≥ τ, p_E < 0.05) |
|---|---|---|
| match | match | **uncertain** (strong disagreement) |
| uncertain | **match** (upgrade), unless blocked | uncertain |
| close | close | close |
| not-yet | **uncertain**, unless blocked | not-yet |

**Blocked** means either of these:

- a DSP per-string `wrong-note` with confidence ≥ **0.3** (`STRONG_WRONG_NOTE`). The model never overrides a
  confident wrong note.
- a DSP hint of a mistake: a string `uncertain` because a mistake note competes (`conflict`), or a string that
  should be muted left `uncertain`.

The second guard was added after the synthetic run showed it was needed: without it, an extra low E2 (which the
phone EQ hides) and an extra B3 (which the DSP called masked) were upgraded to matches.

Further rules:

- If the model was not trained on the expected chord, it has no opinion.
- **Per-string feedback always comes from the DSP, unchanged.**

**A confident `other` does not veto a DSP match by default** (`FusionOptions.disagreeOnOther = false`). With the
veto on, the full-catalog synthetic run prevented no false match. In a different room, though, it turned 18 points
of correct strums into "strum again" (72.6% → 54.8% matched). With it off, the same run went 72.6% → 75.4%. The
brief's "disagree strongly → uncertain" is therefore applied when the model names a *different chord*, which is
specific evidence, not when it falls back to its catch-all class.

**Identification.** The model can name a chord the DSP left `unknown` only when all of these hold:

- the model is confident (≥ τ);
- the chord is in the candidate pool;
- the DSP's own verification of that chord is `match` or `uncertain`, with no block.

A DSP-named chord becomes `unknown` when the model confidently names another calibrated chord.

**Hooks** (additive):

- `CoreConfig.personal?: PersonalModel | null` and `emitFeatures?: boolean`. Also `fusion?` (evaluation only).
- `ListenerCore.setPersonalModel()`.
- A `personal` worker command.
- `Listener.setPersonalModel()`. Without an explicit `config.personal`, the listener follows the session registry
  (`getActivePersonalModel`), so the app's listener picks the model up with no app-layer change.
- `ChordEvent.features?` (calibration only).
- `ChordEvent.personal?`, carrying the label, the confidence, `expectedConfidence`, `dspVerdict`, `dspBest` and
  `effect`. When a model is active, `verdict` and `identified` are the fused results.

### 4. Own-guitar voice

**What is recorded** (`plan.ts`): 14 single plucks. These are the six open strings plus fretted notes about every
3 semitones: E2, G2, A2, C3, D3, F3, G3, B3, D4, E4, G4, B♭4, C♯5, E5. No gap is wider than 4 semitones.

**Recording** (`recorder.ts`):

- it uses the listening engine's `AudioCapture`, with the same constraints (no echo cancellation, noise
  suppression or AGC), started from a tap;
- it waits for a pluck (a block 6× above the running floor, at least 0.01 RMS) and keeps 0.1 s before and 3.4 s
  after it;
- the raw recording lives only in memory until it is built.

**Build** (`build.ts`), a port of `scripts/audio/build-guitar-samples.ts`:

1. Find the pick attack and trim to it (2 ms pre-roll, 0.5 ms fade-in).
2. Measure the YIN median pitch over 0.15–0.9 s. A pluck more than 60 cents from the asked note is rejected with
   "That sounded like B2. Let's try A2 again."
3. Choose the loop. The usable end is where the envelope falls 45 dB below the opening. The loop is a whole number
   of periods, at least 120 ms long, placed in the last 0.6 s. Start and length (±3 samples) are refined by the
   normalised correlation of one period across the seam. The decay rate is measured before the loop and clamped
   to −3…−36 dB/s.
4. Extend to the Martin baked lengths (5 / 4.2 / 3.6 s), flattening the loop by the same decay first, and end with
   a 60 ms cosine fade.
5. Normalise: RMS over the first 0.4 s is set equal to the synth's, with peaks at most −1 dBFS. Any shortfall is
   carried as a playback gain.
6. Re-measure the baked root to get `tuneCents`. Playback divides it out, exactly like the Martin map:

   ```
   rate = 2^((midi − root)/12 − tuneCents/1200)
   ```

7. **Pitch check.** Resample at the runtime rate for every note the root may play (±3 semitones) and measure again.
   Anything more than **±3 cents** out rejects the root with a calm redo.

**Storage.** Roots are stored as 16-bit PCM with their tuning, gain and worst pitch-check error.

**Playback** (`bank.ts`, plus one engine hook). `WebAudioOutput` asks the personal voice first:

```
personal()?.voiceFor(midi, ctx) ?? MartinSampleBank.voiceFor(midi)
```

`AudioEngineDeps.personal` defaults to the session registry, which is active only when a bank is loaded **and**
"Play with my guitar's sound" is on.

**Fallback.** A note without a personal root within ±3 semitones plays the Martin sample, or the synth while the
Martin samples load. A chord can therefore mix voices when roots are missing; the UI says "the rest play the Martin
guitar". Deleting the voice returns everything to the Martin voice.

### 5. Storage, privacy and deletion

**A separate IndexedDB database, `harmonia-personal`.** It has its own migration registry (`PERSONAL_MIGRATIONS`
v1: stores `examples`, `models`, `voice` and `meta`) and is opened through the app's `openDatabase`. A separate
database, rather than a v3 step in the app schema, because:

- the game agents own and are changing the app schema right now (v2 `world`), and a parallel v3 would collide;
- a few MB of PCM stay out of the app's export/transfer and start-up reads;
- "delete all recordings" is one transaction, and no progress can be touched.

The app's own migrations are unchanged.

**Start-up.** `bootstrapPersonal()` (one line in `src/main.tsx`) loads the model and voice only if the database
exists. It uses `indexedDB.databases()` where available, so people who never calibrated do not get an empty
database.

**Deletion.** Settings → "Your guitar" offers three controls, each with a confirm step:

- **Delete personal model**: back to the general engine;
- **Delete my guitar's voice**: back to the Martin voice;
- **Delete all recordings**: strums, model, voice and progress.

Settings also shows the storage used.

**Privacy audit.** `src/audio/listen/personal/privacy.test.ts` checks these folders and the store:

- no `fetch`, XHR, WebSocket, beacon, EventSource, MediaRecorder, share or web storage;
- only the personal store, and the start-up existence check, touch IndexedDB.

The plain-language statement (`PERSONAL_PRIVACY`) is shown in the overlay and in Settings before anything starts.

### 6. Measurement honesty

**Labels.** Settings and the overlay show exactly:

> "Personal model: measured X% on N of your held-out strums (your guitar, this mic)"

- X = top-1 accuracy on every held-out strum, `other` included.
- N = held-out strums.
- The per-chord counts and the false-accept rate are one tap away.

The global beta label (`LISTENING_LABEL`) stays on every listening surface, because the general engine is still
unmeasured on real guitars.

**What is measured where:**

- **The learner's own number** is a genuine measurement on that learner's strums, but a small one: about 26 strums
  for 11 chords. The same hold-out also fits T and τ, which is optimistic. The overlay says that other guitars,
  mics or rooms may score differently.
- **The synthetic end-to-end check** is in docs/testing/PERSONAL_MODEL.md. It uses a fixed modal-synthesis "owner
  guitar", labelled SYNTHETIC there. It is evidence about the method, not about any real guitar. For the island
  chords in the owner's room:
  - clean strums matched: 89.4% → 96.2%;
  - "strum again": 6.8% → 0.0%;
  - false matches on chord-changing mistakes: unchanged at 1/53;
  - taps and noise: 0 accepted.

  Over all 21 chords: 84.5% → 89.7% matched, and false matches unchanged at 1/100. In a different room without
  recalibrating, the gains shrink but do not reverse, and no false matches are added. Two rules were tuned on this
  synthetic set (see §2 and §3), so it is optimistic.

**Training time** (Chromium, Pixel 7 profile, `scripts/perf/measure-personal-train.mjs`):

| Chords (examples) | Unthrottled | 4× CPU throttle | 6× CPU throttle |
|---|---|---|---|
| 11 (102) | 0.5 s | 1.8 s | 2.4 s |
| 21 (182) | 0.7 s | 3.0 s | 4.5 s |

This has not been measured on a physical phone.

### Sizes

| Item | Size |
|---|---|
| Model | 7.5–7.8 k weights; about 60 KB in IndexedDB (numbers), about 155 KB as JSON |
| Examples | 77 numbers each; about 65 KB for 11 chords × 8 |
| Voice | 14 roots, 57.6 s of 16-bit mono in total: about 5.5 MB at 48 kHz (5.1 MB at 44.1 kHz) |
| Added JS | the trainer worker is a separate chunk loaded only when training starts |

## Consequences and open questions

**Unresolved, for the owner:**

- Should the model detect when it no longer fits the room and suspend itself? This is not built. Today the disagree
  rule is limited to naming another chord, so a mismatched model mostly loses its upgrades rather than causing
  harm. The synthetic different-room run showed no added false matches, but that is synthetic.
- Is 8 strums per chord enough on a real guitar? The synthetic owner guitar reached 96% held out. Real guitars,
  players and rooms are noisier.
- Building the voice runs YIN on the main thread, about 0.5–1 s per note on a laptop. A worker would be smoother on
  phones.
- A partial personal voice mixes timbres within a chord.

**Measurements still needed:**

- the real-guitar run of docs/testing/PERSONAL_MODEL.md;
- the general real-guitar protocol (docs/testing/LISTENING_REAL_GUITAR_PROTOCOL.md).

**G4 integration.** G4 will place calibration in the world. The overlay is self-contained, with two additive entry
points: the pause menu and Settings.
