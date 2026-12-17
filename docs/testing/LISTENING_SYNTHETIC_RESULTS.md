# Listening engine: results on SYNTHETIC audio

> **These results are SYNTHETIC.** Every number on this page comes from computer-generated guitar
> audio: Karplus–Strong and modal synthesis, with noise, reverb and phone-mic EQ added. **No real
> guitar has been measured.** Real-guitar accuracy is **NOT YET MEASURED**; see
> [LISTENING_REAL_GUITAR_PROTOCOL.md](LISTENING_REAL_GUITAR_PROTOCOL.md).
>
> Any UI that uses listening must carry the label **"Listening — tested on synthetic audio;
> real-guitar accuracy not yet measured"** and must keep the manual path available (ADR 0015).

Engine: `src/audio/listen` (ADR 0015). Corpus: `scripts/listen/corpus.ts`. Evaluation:
`scripts/listen/evaluate.ts`.

## Reproduce

```sh
# Test split. This page is generated from this run (about 90 s on a laptop):
npx vite-node scripts/listen/evaluate.ts -- --out docs/testing/LISTENING_SYNTHETIC_RESULTS.md

# Dev split, the only one thresholds were tuned on:
npx vite-node scripts/listen/evaluate.ts -- --dev
npx vite-node scripts/listen/tune.ts            # threshold grid / frontier, dev seed 101
```

### Seeds and splits

- **Test seed: `20261217`.** The default; it is reported below. Thresholds were never tuned on it.
- **Dev seed: `101`.** All tuning used it (`tune.ts`, earlier sweeps).
- Same seed gives the same clip specs and the same samples, bit for bit. Only `computeMs` and the
  CPU rows depend on the machine.

### Corpus

The corpus has 987 clips. Each clip is 1.1 s at 48 kHz (80%) or 44.1 kHz (20%). Every clip varies at
random in:

- synthesis model (KS or modal);
- strum direction (80% down);
- strum spread (5–40 ms per string, jittered);
- global detune (±30 cents);
- per-string detune (±10 cents);
- pick position (0.08–0.3);
- brightness;
- decay;
- inharmonicity;
- velocity (shaped for upstrokes);
- body resonance filter (70% of clips);
- Schroeder reverb (30%);
- phone-mic EQ: double high-pass at 110–140 Hz, presence peak, 7 kHz low-pass (40%);
- white, pink or room noise at SNR none/30/20/10 dB;
- level (−26 to −3 dBFS peak).

The clips break down as follows:

- **Clean:** 24 per voicing × 21 catalog voicings.
- **Errors:** 3 per voicing for each mistake type:
  - muted (silent) string;
  - dead (touched, thudding) string;
  - adjacent wrong fret;
  - unwanted open string;
  - sloppy partial strum missing the top or bottom strings;
  - a neighbouring catalog chord played instead, e.g. Em7 for Em.
- **Noise and taps:** 60 clips. These are steady noise with a knock, or percussive six-string
  muted taps.
- **Single notes:** 60 plucked notes.

### Definitions

- **False match.** The engine says `match` although the learner made the mistake. This is the most
  important number. A false match teaches a wrong chord.
- **Strict errors.** The mistake changes the chord's pitch-class set or its bass note.
- **Doubling-only errors.** The mistake removes only an octave or unison doubling. The pitch classes
  and the bass stay the same, for example a muted high E in Em, where E is still sounding on two
  other strings. One microphone frame cannot tell these apart reliably. They are reported separately
  and are the main documented limitation.
- **Uncertain.** The engine declines to judge. The UI asks for another strum, or the manual path.
- **Wrongly rejected.** A clean strum got `close` or `not-yet`.
- **Latency.** Measured from the first string's true onset to the verdict. It includes the analysis
  window and main-thread compute. It excludes device audio I/O latency.

<!-- BEGIN GENERATED: scripts/listen/evaluate.ts -->

**SYNTHETIC AUDIO ONLY.** Karplus–Strong and modal-synthesis guitars with noise, reverb and phone-mic EQ. Real-guitar accuracy is NOT measured here.

- Split: **test** · corpus seed **20261217** · 987 clips (504 clean, 363 error, 60 noise/tap, 60 single notes)
- Engine: streaming ListenerCore, 1024-sample blocks, default thresholds; no oracle timing.
- Evaluation wall time: 88 s

### Headline

| Metric | Value |
|---|---|
| **False match on errors that change the chord** (pitch-class set or bass) | **2.2%** (6/276) |
| False match on doubling-only errors (an octave/unison doubling missing, chord unchanged) | 46.0% (40/87) |
| False match on noise / percussive taps | 0.0% (0/60) |
| **Em ↔ Em7**: false match when the other is expected | **2.1%** (1/48) |
| Em ↔ Em7: identification within the pair (correct / unknown / wrong) | 47.9% / 50.0% / 2.1% |
| Clean strums verified as match | 61.5% |
| Clean strums uncertain (incl. no verdict) | 29.8% |
| Clean strums wrongly rejected (close / not-yet) | 8.7% |
| Verdict latency after the first string, p50 / p90 (all strums) | 284 / 371 ms |
| Analysis CPU per strum (verify + neighbour identify), p50 / p95 | 12.4 / 25.5 ms |

### Verification of clean strums

| Verdict | Share |
|---|---|
| match | 61.5% (310) |
| close | 7.5% (38) |
| not-yet | 1.2% (6) |
| uncertain | 28.6% (144) |
| no verdict (onset missed) | 1.2% (6) |

Per voicing (clean strums): match / uncertain / wrongly rejected

| Voicing | Frets | Match | Uncertain | Rejected |
|---|---|---|---|---|
| em-open | 022000 | 33.3% | 33.3% | 33.3% |
| em7-open | 020000 | 62.5% | 25.0% | 12.5% |
| e-open | 022100 | 45.8% | 25.0% | 29.2% |
| e7-open | 020100 | 79.2% | 16.7% | 4.2% |
| g-open | 320003 | 66.7% | 16.7% | 16.7% |
| g-easy | xx0003 | 45.8% | 45.8% | 8.3% |
| gb-open | x20003 | 54.2% | 29.2% | 16.7% |
| d-open | xx0232 | 58.3% | 37.5% | 4.2% |
| dsus2-open | xx0230 | 79.2% | 20.8% | 0.0% |
| dsus4-open | xx0233 | 79.2% | 20.8% | 0.0% |
| d7-open | xx0212 | 70.8% | 29.2% | 0.0% |
| dfs-full | 2x0232 | 70.8% | 25.0% | 4.2% |
| dfs-partial | 2x023x | 62.5% | 29.2% | 8.3% |
| am-open | x02210 | 54.2% | 37.5% | 8.3% |
| am7-open | x02010 | 79.2% | 20.8% | 0.0% |
| a-open | x02220 | 62.5% | 29.2% | 8.3% |
| asus2-open | x02200 | 66.7% | 29.2% | 4.2% |
| c-open | x32010 | 62.5% | 25.0% | 12.5% |
| cmaj7-open | x32000 | 66.7% | 29.2% | 4.2% |
| bm7-open | x20202 | 4.2% | 87.5% | 8.3% |
| bm7-d | xx0202 | 87.5% | 12.5% | 0.0% |

### Errors: false-match rate by mistake type

"Caught" = verdict close or not-yet. "Uncertain" = the engine declined to judge. "False match" = the mistake was accepted.

| Mistake | n | False match | Caught | Uncertain |
|---|---|---|---|---|
| dead-string (doubling only) | 27 | 44.4% | 33.3% | 22.2% |
| dead-string | 36 | 5.6% | 77.8% | 16.7% |
| extra-open (doubling only) | 5 | 0.0% | 80.0% | 20.0% |
| extra-open | 43 | 4.7% | 51.2% | 44.2% |
| muted-string (doubling only) | 27 | 22.2% | 40.7% | 37.0% |
| muted-string | 36 | 0.0% | 88.9% | 11.1% |
| neighbor (doubling only) | 4 | 75.0% | 0.0% | 25.0% |
| neighbor | 59 | 0.0% | 91.5% | 8.5% |
| partial-strum (doubling only) | 24 | 79.2% | 12.5% | 8.3% |
| partial-strum | 39 | 0.0% | 89.7% | 10.3% |
| wrong-fret | 63 | 3.2% | 88.9% | 7.9% |

### Per-string error detection (clean + error strums)

| Metric | Value |
|---|---|
| Precision (string flagged missing / wrong-note and really wrong) | 77.4% (271/350) |
| Recall (wrong strings flagged) | 65.1% (271/416) |
| Wrong strings left uncertain | 31.7% |
| Correct strings left uncertain (mostly masked doublings) | 32.3% |
| wrong-note calls naming the actually played note | 79.6% |

### Key pairs

Clean strums of either chord; verified against the OTHER chord (must not match), and identified with the pair as the candidate set.

| Pair | n | False match vs partner | Self match | Identify correct | Unknown | Wrong |
|---|---|---|---|---|---|---|
| em-open / em7-open | 48 | 2.1% | 47.9% | 47.9% | 50.0% | 2.1% |
| e-open / e7-open | 48 | 0.0% | 62.5% | 62.5% | 37.5% | 0.0% |
| g-open / gb-open | 48 | 2.1% | 60.4% | 60.4% | 37.5% | 2.1% |
| dsus2-open / d-open | 48 | 0.0% | 68.8% | 68.8% | 31.3% | 0.0% |
| d-open / dsus4-open | 48 | 0.0% | 68.8% | 68.8% | 31.3% | 0.0% |
| dsus2-open / dsus4-open | 48 | 0.0% | 79.2% | 79.2% | 20.8% | 0.0% |
| am-open / am7-open | 48 | 2.1% | 66.7% | 66.7% | 33.3% | 0.0% |
| am-open / a-open | 48 | 0.0% | 58.3% | 58.3% | 41.7% | 0.0% |
| c-open / cmaj7-open | 48 | 2.1% | 64.6% | 64.6% | 33.3% | 2.1% |

### Identification

| Candidate set | n | Correct | Unknown | Wrong |
|---|---|---|---|---|
| Expected chord + its catalog neighbours (clean + error strums; answer = played chord if in the set, else unknown) | 885 | 66.9% | 25.5% | 7.6% |
| Whole catalog (21 voicings) | 578 | 53.6% | 45.0% | 1.4% |
| Noise / taps named as a chord (whole catalog) | 60 | — | — | 0.0% |

Confusion matrix, whole-catalog identification (rows = played, columns = identified; "?" = unknown):

| played \ heard | em | em7 | e | e7 | g | g-easy | g/b | d | dsus2 | dsus4 | d7 | d/f#-full | d/f#-partial | am | am7 | a | asus2 | c | cmaj7 | bm7 | bm7-d | ? |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| em | 8 | 1 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 16 |
| em7 | · | 17 | · | 1 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 11 |
| e | · | · | 12 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 15 |
| e7 | · | · | · | 22 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 5 |
| g | · | 1 | · | · | 16 | 1 | 1 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 8 |
| g-easy | · | · | · | · | · | 12 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 17 |
| g/b | · | · | · | · | · | · | 13 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 12 |
| d | · | · | · | · | · | · | · | 16 | · | · | · | · | · | · | · | · | · | · | · | · | · | 13 |
| dsus2 | · | · | · | · | · | · | · | · | 18 | · | · | · | · | · | · | · | · | · | · | · | · | 6 |
| dsus4 | · | · | · | · | · | · | · | · | · | 21 | · | · | · | · | · | · | · | · | · | · | · | 6 |
| d7 | · | · | · | · | · | · | · | · | · | · | 17 | · | · | · | · | · | · | · | · | · | · | 10 |
| d/f#-full | · | · | · | · | · | · | · | · | · | · | · | 17 | · | · | · | · | · | · | · | · | · | 8 |
| d/f#-partial | · | · | · | · | · | · | · | · | · | · | · | 3 | 1 | · | · | · | · | · | · | · | · | 26 |
| am | · | · | · | · | · | · | · | · | · | · | · | · | · | 14 | · | · | · | · | · | · | · | 16 |
| am7 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 20 | · | · | · | · | · | · | 8 |
| a | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 15 | · | · | · | · | · | 13 |
| asus2 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 11 | · | · | · | · | 15 |
| c | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 17 | · | · | · | 11 |
| cmaj7 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 16 | · | · | 12 |
| bm7 | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 1 | · | 27 |
| bm7-d | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 26 | 5 |
| noise/tap | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | 60 |

### Onsets, strum/pluck and single notes

| Metric | Value |
|---|---|
| Strums detected | 98.6% |
| Onset time error vs first string, p5 / p50 / p95 | -12.7 / -6.9 / 27.7 ms |
| Extra onset events per strum (re-triggers) | 0.05 |
| Strums classified as strum | 99.5% |
| Single notes detected / classified as pluck | 98.3% / 100.0% |
| Single notes: correct MIDI note | 100.0% (59 reported) |
| Single notes: pitch error p50 / p95 | 0.2 / 7.6 cents |
| Noise/tap clips producing a chord analysis | 50.0% (verdicts uncertain unless a match is listed above) |

### Latency and CPU

Verdict latency = end of the analysed window − first string's true onset + main-thread compute. Audio output/input device latency (typically 10–40 ms on phones) is NOT included.

| Strum speed | n | p50 | p90 | max | ≤ 250 ms |
|---|---|---|---|---|---|
| fast (5–15 ms/string) | 225 | 246 ms | 276 ms | 388 ms | 63.1% |
| medium-spread (15–28 ms/string) | 335 | 285 ms | 350 ms | 411 ms | 13.7% |
| slow (28–40 ms/string) | 295 | 330 ms | 390 ms | 419 ms | 7.1% |
| all | 855 | 284 ms | 371 ms | 419 ms | 24.4% |

Measured from the LAST string instead (the strum itself is over): p50 208 ms, p90 235 ms, max 361 ms.

| CPU (this machine, Node, single thread) | p50 | p95 | max |
|---|---|---|---|
| Verify + neighbour identify, per strum | 12.4 ms | 25.5 ms | 55.1 ms |
| Whole-catalog identify, per strum | 79.2 ms | 129.4 ms | 167.0 ms |
| Streaming real-time factor (pass A: onset detection + analyses) | 2.1% of real time | | |

<!-- END GENERATED -->

## Reading these numbers

**Tuned for few false matches first, as the task requires.** On the dev split the chosen thresholds
gave:

| Metric (dev split) | Result |
|---|---|
| Strict false-match rate | 0.0% |
| Key-pair false-match rate | 0.9% |
| Clean strums matched | 61.5% |
| Clean strums wrongly rejected | 10.3% |

On the held-out test split, strict false matches rose to **2.2%** and Em ↔ Em7 to **2.1%**. That is
the honest generalisation gap. Lower settings are available:

- `present 0.02` with no low-partial requirement raises clean matches to about 74%, but strict
  false matches rise to 2.6% and pair false matches to about 5% (dev).
- Stricter settings (`presentLow 0.008`) bring dev false matches to zero at about 57% clean matches.

The `tune.ts` frontier lists these options.

**What `uncertain` means for the learner.** About 30% of clean strums come back `uncertain`, not
`match`. For those, the engine could not prove every string sounded. This happens most often:

- on masked strings, where the note's partials are all shared with other strings (Bm7's F#4 above
  B2, a G chord's doublings);
- in noisy or phone-EQ clips.

The UI should treat `uncertain` as "didn't catch that — strum again", never as a failure.

### Failure modes seen on synthetic audio

1. **Doubling-only mistakes are often accepted** (46%). Examples are a muted string that only
   doubled an octave, or a partial strum that dropped a duplicate. The chord's sound is still the
   same chord, so this is musically minor. Report it to learners as "sounds like Em", not "every
   string rang".
2. **Bm7 open (x20202)** is almost never confirmed (4% match, 88% uncertain). Its F#4 is masked by
   B2 harmonics and is the only F#, so the engine refuses to confirm it. Correct, but unhelpful.
3. **The bass string is wrongly reported "missing" under phone-mic EQ.** A 110–140 Hz high-pass
   removes the fundamental of low E (82 Hz) or G (98 Hz). Its other partials are shared with higher
   strings. This drives most wrongly rejected clean strums, for example Em 33% and E 29% on the test
   split. An attempt to discount filtered bands made no measurable difference on dev and was
   reverted. L2 should phrase a lone "low string missing" softly.
4. **Unwanted open strings** are caught only about half the time (51%). The rest are mostly
   uncertain, with 4.7% false matches. An extra open low E under C (x32010 → 032010) is hard when E2's
   partials coincide with the chord's E3/E4.
5. **D/F# partial (2x023x).** In the Karplus–Strong model the top strings sometimes read as a
   neighbouring note, which gives a false `not-yet`. Whole-catalog identification usually returns
   `unknown`, or names D/F# full.
6. **Latency exceeds the 250 ms target** except for fast strums (p50 246 ms). A strum at 30–40 ms
   per string takes up to 200 ms just to play. The analysis waits for the last string plus 30 ms,
   then uses a 170 ms window. Measured from the last string, latency is p50 208 ms. Shorter windows
   (128 ms) cut clean matches from about 76% to about 62% in dev sweeps, so they were rejected.
7. **Whole-catalog identification costs 80–130 ms of main-thread CPU in Node.** It verifies all 21
   voicings, and phones may be 2–4× slower. L2 should pass a small candidate set, such as the
   expected chord plus its neighbours (12 ms p50), or run the engine in a worker.

### Not measured here

The following were not measured at all:

- real guitars, strings, rooms and microphones;
- browser audio paths (AGC or noise suppression left on by some devices, Bluetooth, resampling);
- people strumming with real timing and muting habits;
- fingerpicked arpeggios;
- capos;
- alternate tunings;
- simultaneous app playback without headphones.

See the real-guitar protocol.
