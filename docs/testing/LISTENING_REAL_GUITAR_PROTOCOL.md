# Listening engine: real-guitar measurement protocol

**Status: NOT YET RUN.** Every result cell below says `NOT YET RUN`. The listening engine
(`src/audio/listen`, ADR 0015) has only been measured on synthetic audio
([LISTENING_SYNTHETIC_RESULTS.md](LISTENING_SYNTHETIC_RESULTS.md)).

Until this protocol has been run and its results published here, the rules are:

- Any listening UI must be labelled **"Listening — tested on synthetic audio; real-guitar accuracy
  not yet measured"**.
- The manual practice path stays available everywhere.
- No copy may claim that chord recognition works.

## 0. Privacy: recordings stay with the owner

- The app never records. These recordings are made by the **owner, on their own machine**, with a
  separate recorder app, only to replay through `scripts/listen/evaluate-wav.ts`.
- Store them in `scripts/listen/recordings/`. That folder and `*.wav` are gitignored
  (`scripts/listen/.gitignore`). **Never commit, upload or share recordings.** Only the aggregate
  numbers below go into the repository.
- Do not record other people without their consent. Keep sessions free of conversations.

## 1. Equipment

Record every item for every session.

### Devices and browsers

Record the OS and browser version for each:

- iPhone with iOS Safari (recent model and an older one if available)
- iPad with Safari
- Android with Chrome (one mid-range phone, one low-end phone)
- Mac laptop with Chrome and Safari, using the built-in mic
- Windows laptop with Chrome or Edge, using the built-in mic
- optional: a USB microphone on desktop

### Guitars

- steel-string acoustic (required)
- nylon-string classical (required)
- electric through a small amp, picked up by the device mic (required)

Record the string gauge, string age and whether a capo is fitted. Capo tests are a separate row.

### Tuning

- Tune with a hardware tuner before each session and record the readings.
- Run one extra session deliberately detuned about 20 cents flat on every string, to test the global
  tuning offset.

### Placement

| Condition | Distance from the soundhole or amp | Where |
|---|---|---|
| Near | 30 cm | on a stand |
| Typical | 60 cm | on a music stand |
| Far | 1.5 m | on a table |

Note the orientation: screen up or mic facing the guitar.

### Rooms

Measure the background level with an A-weighted SPL meter or app at the device position:

| Room | Background level | Typical source |
|---|---|---|
| Quiet | ≤ 35 dB(A) | — |
| Moderate | 45–55 dB(A) | fan or distant talk |
| Noisy | 60–70 dB(A) | TV or street |
| Live room | — | hard walls, audible reverb |

### Build

Record the app commit. Record the capture path the listener reports (`listener.capturePath`:
`worklet` or `analyser`). Also record whether the browser honoured the raw-audio constraints
(echo cancellation, noise suppression and AGC off). Check this in the browser's media internals where
available.

## 2. Recording set per condition

A *condition* is one device/browser × guitar × placement × room. Record each take as its own WAV,
named `<expected-voicing-id>__<what was played>__<take>.wav`. Examples:

- `em-open__clean__03.wav`
- `em7-open__played-em__01.wav`

The second field is `clean` for a correct take. Anything else marks a deliberate mistake.

1. **Correct strums.** For each of the 21 catalog voicings, play 10 strums:
   - 5 downstrokes and 5 upstrokes;
   - mixed speeds, from fast to a slow 40 ms per string;
   - soft and firm.

   Let each strum ring for about 1 s, with silence between strums.
2. **Mistakes.** 5 takes each, on at least Em, C, G, D, Am and E7:
   - one string muted by the fretting hand;
   - one string touched (dead thud);
   - one adjacent wrong fret;
   - an unwanted open bass string (e.g. low E under C, or low E or A under D);
   - a sloppy partial strum (miss the top two or bottom two strings).
3. **Neighbour chords.** Play the partner while expecting the other, 10 takes per direction:
   - Em ↔ Em7;
   - Am ↔ Am7;
   - Am ↔ A;
   - C ↔ Cmaj7;
   - Dsus2 ↔ D ↔ Dsus4;
   - G ↔ G/B;
   - E ↔ E7.
4. **Single notes.** All six open strings, plus three fretted notes, 5 plucks each. Use this for note
   events and the tuner (record the hardware-tuner reading for comparison).
5. **No-chord files.** 2 files each, named `none__…`:
   - 30 s of room noise;
   - 30 s of talking near the device;
   - knocking on the guitar body;
   - muted string taps.
6. **App playback.** 5 takes of the app playing its own example chord through the device speaker,
   with the listener muted via `muteFor`. Then 5 takes with headphones. Expect no verdicts during the
   muted playback.

## 3. Evaluation

```sh
npx vite-node scripts/listen/evaluate-wav.ts -- scripts/listen/recordings
```

The harness streams each file through the real `ListenerCore`, prints each strum's verdict, per-string
status and identification, then prints totals.

Measure latency separately, live in the browser. Use a ≥ 60 fps screen recording with the guitar
audible, and time from the strum to the verdict appearing. Report this as end-to-end latency, which
includes device audio I/O.

Derived metrics per condition, matching the synthetic report:

- **False-match rate on mistakes.** Report strict errors and doubling-only errors separately. This
  is the release gate.
- **False-match rate on neighbour chords.** Report Em ↔ Em7 separately.
- **False match on no-chord files.**
- **Clean strums.** Report the shares of match, uncertain and wrongly rejected.
- **Per-string error detection.** Report precision and recall.
- **Single notes.** Report correct MIDI note % and median absolute cents error against the hardware
  tuner.
- **End-to-end latency.** Report p50 and p90.

### Acceptance rules

These must be met before the "synthetic only" label may be relaxed:

- False match on strict mistakes ≤ 5% in every quiet and moderate condition.
- False match on Em ↔ Em7 and the other key pairs ≤ 5%.
- False match on no-chord files = 0.
- In noisy rooms the engine must prefer `uncertain` to `match`.

If any rule fails, keep the label, and record the condition in docs/KNOWN_LIMITATIONS.md and
ADR 0015.

## 4. Results

**NOT YET RUN.**

| Device / browser | Guitar | Placement | Room dB(A) | Capture path | Strict FM | Doubling FM | Em↔Em7 FM | No-chord FM | Clean match | Clean uncertain | Wrongly rejected | String P / R | Note accuracy | Latency p50 / p90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| iPhone (iOS Safari) | steel acoustic | 60 cm | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| iPhone (iOS Safari) | steel acoustic | 60 cm | moderate | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| iPhone (iOS Safari) | nylon classical | 60 cm | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| Android (Chrome), mid-range | steel acoustic | 60 cm | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| Android (Chrome), low-end | steel acoustic | 60 cm | moderate | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| Mac laptop (Chrome) | electric + amp | 1.5 m | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| Mac laptop (Safari) | steel acoustic | 60 cm | noisy | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| Windows laptop (Chrome) | nylon classical | 60 cm | live room | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| any | steel acoustic, 20 c flat | 60 cm | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |
| any, app playback via speaker + muteFor | steel acoustic | 60 cm | quiet | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN | NOT YET RUN |

Session log (date, people, commit, notes): NOT YET RUN.
