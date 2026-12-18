# Personal chord model and own-guitar voice: how to run it, and what is measured

See docs/adr/0019-personal-model-and-voice.md for the design. This page covers three things:

- how the owner runs both features with a real guitar (about 10 minutes for the chords, 3 for the voice);
- what to write down;
- the **SYNTHETIC** end-to-end result we have so far.

## Before you start

- **Equipment:** your guitar, tuned (use Pause → Tune my guitar), and the phone, tablet or laptop you normally
  practise with.
- **Room:** a quiet room. Headphones are not needed, because calibration plays sound only when you ask to hear a
  shape, and it ignores the microphone while it does.
- **Privacy:** everything stays on the device. For the chords, Harmonia keeps 77 numbers per strum, never the
  sound. For the voice, it keeps one short recording per note (about 5.5 MB in total). Settings → Your guitar
  shows what is stored and deletes it.

## 1. Teach the chords (about 10 minutes)

1. Open Pause → **Teach Harmonia your guitar**, or Settings → Your guitar → Teach Harmonia your guitar.
2. Choose **Teach my chords**. Keep 8 strums per chord, and the islands' 11 chords. Tick "All 21 chords" for the
   full catalog, which takes about 18 minutes.
3. Tap **Start listening**. The browser asks for the microphone now, and never earlier. From here on you can put
   the screen down and play.
4. For each chord shown, strum it 8 times, mixing down and up strums. Let each strum ring for a moment. The dots
   fill as strums are kept. A strum that clearly isn't the chord is left out, with a calm note saying so.
5. Guitar shortcuts (double-pluck the open string within about 1.5 s):

   | Double-pluck | Effect |
   |---|---|
   | low E | hear the shape |
   | high E | help |
   | B | undo the last strum |
   | G | skip this chord |

6. After the chords:
   - **Brush the muted strings** 6 times: rest your fretting hand lightly across all six strings and strum.
   - **Play the shape on purpose** for the "one finger moved" shapes, 2 strums each. They teach the model what
     "not quite" sounds like.
7. Training starts by itself and takes a few seconds on the device. The microphone is already off.
8. Write down the result line exactly as shown:
   `Personal model: measured X% on N of your held-out strums (your guitar, this mic)`.
   Open **Per chord** and note every chord whose held-out strums were not all right, and the "wrongly accepted"
   percentage.

You can pause at any point. "Pause (progress is kept)" releases the microphone, and the next visit offers
**Continue where I left off**.

### Check that it helps

The personal model never overrules a wrong note the engine heard clearly. It only settles "didn't catch that".

1. Play through Moss Hollow and the first islands as usual. Note roughly how often you get "Didn't quite catch
   that — strum again" on chords you played cleanly. Compare with a session before calibrating, or turn the model
   off with Settings → Delete personal model and recalibrate afterwards.
2. Play some deliberate mistakes: one wrong fret, a missed string, the neighbouring chord. Note any that are
   accepted. **An accepted mistake is the important failure**; please report it, with the chord and the mistake.
3. Repeat once in a different room, or with a different device. Expect a worse score there. The model is specific
   to "your guitar, this mic", so recalibrate whenever you change room or device.

## 2. Record your guitar's voice (about 3 minutes)

1. In the same overlay, choose **Record my guitar's voice**, then tap **Start recording**.
2. Pluck each note shown once and let it ring for about three seconds without touching the string. There are 14
   notes: the six open strings, then fretted notes on the low E, A, D and B strings (3rd fret) and on the high E
   string (3rd, 6th, 9th and 12th frets). Each kept note says how closely it was tuned. A wrong note, or one that
   wobbles by more than 3 cents after correction, gets a calm "let's try that again".
3. At the end, tick **Play with my guitar's sound**, or do it later in Settings. Every chord and note Harmonia
   plays then uses your recordings. A note without one of yours within 3 semitones plays the recorded Martin
   guitar.
4. **Listen.** Compare a few chords with the switch on and off. Note any click at the loop point, any warble, or
   any note that sounds out of tune or much louder or softer than its neighbours.
5. **Delete my guitar's voice** in Settings returns to the Martin voice.

## What to report back

- The result line and the per-chord misses, for the device and room you used.
- Accepted mistakes, if any (chord, mistake, how often).
- Whether "strum again" happened noticeably less after calibrating.
- Voice: notes that were hard to record (which redo message appeared), and anything that sounded wrong.
- **Device, browser, guitar type, room.**

## Automated checks (already run)

`npx vitest run` covers all of the following:

- **The MLP:** forward pass, a backward pass checked against a numerical gradient, serialisation, and convergence
  on synthetic separable data with honest held-out metrics.
- **The data tools:** augmentation, the stratified split, temperature scaling and the threshold choice.
- **Fusion:** never overrides a confident wrong note; upgrades `uncertain` only above τ; strong disagreement gives
  `uncertain`; no upgrade while the DSP hints at a mistake.
- **The listener core hooks.**
- **Persistence:** round-trip for IndexedDB and memory, and that the v1 migration leaves the app database alone.
- **The voice builder on synthetic plucks:** trim, tuning correction to ±3 cents, whole-period loop, loudness,
  and rejections.
- **Fallback mapping, the bank and the engine hook.**
- **The calibration overlay,** with a fake listener: guitar-driven end to end, outlier rejection, the gestures,
  resume, and a denied microphone.
- **Voice recording,** with a fake recorder.
- **A privacy source audit.**

## SYNTHETIC end-to-end result

Produced by `npx vite-node scripts/listen/personal-eval.ts` (seed 20261218).

**SYNTHETIC: none of this is a real guitar.** A fixed modal-synthesis "owner guitar" stands in for the learner's
instrument. It has:

- one fixed per-string timbre and body resonance;
- a tuning 12 cents flat;
- one fixed phone-style microphone EQ;
- one room (reverb and a noise floor at 30 dB SNR).

Calibration follows the app's own plan and rules: 8 strums per chord through the real `ListenerCore`, DSP outlier
rejection, muted brushes and wrong shapes. The model comes from the app's own trainer.

Evaluation uses fresh clips of the same guitar: 12 clean strums per chord, plus the corpus's error types (wrong
fret, neighbour chord, muted string, extra open string, dead string), taps and noise. Each clip is streamed through
`ListenerCore` twice, once DSP-only and once fused.

A second run uses the **same guitar in a different room and mic**: SNR 16 dB, more reverb, and a steeper bass cut.
It shows what happens without recalibrating.

### Results (latest rules; 8 calibration strums per chord, 12 fresh clean strums per chord)

**What the app would show after calibrating:**

| Chords | Held-out label | Held-out false-accept | τ | T |
|---|---|---|---|---|
| 11 island chords | "measured 92% on 26 of your held-out strums" | 0.0% | 0.700 | 0.68 |
| all 21 chords | "measured 96% on 46 of your held-out strums" | 0.0% | 0.700 | 0.61 |

**Same guitar, same mic, same room:**

| Chords | Clean matched (DSP → fused) | "Strum again" on clean strums | Clean wrongly rejected | False matches on chord-changing mistakes | Taps/noise accepted |
|---|---|---|---|---|---|
| 11 island chords (132 clean, 53 mistakes) | 89.4% → **96.2%** | 6.8% → **0.0%** | 3.8% → 3.8% | 1/53 → 1/53 | 0 → 0 |
| all 21 chords (252 clean, 100 mistakes) | 84.5% → **89.7%** | 9.1% → **4.0%** | 6.3% → 6.3% | 1/100 → 1/100 | 0 → 0 |

**Same guitar, a different room and mic, without recalibrating:**

| Chords | Clean matched | "Strum again" | False matches on chord-changing mistakes |
|---|---|---|---|
| 11 island chords | 72.0% → 81.1% | 12.9% → 3.8% | 1/53 → 0/53 |
| all 21 chords | 72.6% → 77.0% | 15.1% → 10.7% | 0/100 → 0/100 |

**Reading this honestly:**

- **The gain** is fewer "strum again" prompts on strums the DSP already half-heard (`uncertain` → `match`). The
  personal model does not rescue strums the DSP rejected (the "wrongly rejected" column is unchanged), by design.
- **Mistakes.** The one remaining fused false match is a DSP false match the model did not veto: an open Asus2
  with an extra open string, where the DSP marked two strings "masked". Fusion added no false matches in any run.
- **How the rules were chosen.** Two rules were changed after measurement on this synthetic set:
  - a confident `other` no longer vetoes a DSP match. That veto cost 18 points of clean matches in the other room
    and prevented nothing.
  - the "string drop" augmentation now drops only doubled notes, with removed unique notes as negatives. Before
    this change an open Bm7 missing its only F♯ was upgraded.

  An evaluation that chose rules on the same synthetic set is optimistic. **The real-guitar run above is the
  measurement that counts.**
- **Variability.** Held-out numbers rest on 26–46 strums, so a single strum moves them by 2–4 points. Over runs
  during development, the islands label ranged from 92% to 96%.
- **Training time in Node.** It was 0.4–0.6 s on an idle laptop. The 10–12 s printed by the last run was measured
  while the full test suite ran alongside it.

### Training time in a browser

Measured with `node scripts/perf/measure-personal-train.mjs` (Vite dev server, Chromium, Pixel 7 profile, CDP CPU
throttle). **This is not a physical phone.**

| Chords (examples) | Unthrottled | 4× throttle | 6× throttle |
|---|---|---|---|
| 11 (102) | 498 ms | 1 799 ms | 2 402 ms |
| 21 (182) | 717 ms | 3 031 ms | 4 450 ms |

### Re-run

```
npx vite-node scripts/listen/personal-eval.ts -- --chords islands --clean 12 --out /tmp/personal.md
npx vite-node scripts/listen/personal-eval.ts -- --chords all --clean 12
# options: --strums N (calibration strums per chord), --seed S, --debug (lists every false match),
#          --disagree-other / --block-weak (the rejected fusion variants, for comparison)
```

Each run takes 2–5 minutes, because every clip is synthesised and streamed through the core twice.
