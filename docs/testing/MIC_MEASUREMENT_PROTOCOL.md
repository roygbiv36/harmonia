# Microphone single-note measurement protocol

**Status: NO MEASUREMENTS EXIST YET.** Every result cell below is `NOT YET MEASURED`. The thresholds in
`src/audio/mic/stability.ts` (`PROVISIONAL_THRESHOLDS`: ±25 cents held 200 ms, confidence ≥ 0.85) are
unvalidated placeholders from docs/AUDIO.md.

This protocol MUST be run, and its results published in this file, before microphone feedback is
enabled by default (roadmap M4 acceptance; ADR 0007). Until then the mic stays an opt-in experimental
setting. This protocol covers **single-note** detection only. Chord recognition is out of scope and must
not be claimed.

## 1. Equipment and setup

- **Devices / browsers** (record OS and browser versions):
  - iOS Safari (iPhone; also an iPad if available)
  - Android Chrome (one mid-range and, if possible, one low-end phone)
  - Desktop Chrome, desktop Safari (macOS), desktop Firefox — built-in laptop mic
- **Guitars:** at least one steel-string acoustic (nylon optional) and one electric played through an
  amplifier and picked up by the device mic (no direct cable input). Record string gauge and age.
- **Tuning reference:** tune every string with a calibrated hardware tuner (or verified tuner app on a
  separate device) immediately before each session; record its readings.
- **Sound level meter:** a meter or calibrated SPL app at the device position, A-weighted, recording
  dB(A) for each room condition.
- **Placement:** device 30–50 cm from the soundhole / amp speaker, screen up, on a stand. Record the
  distance.
- **Rooms:**
  - Quiet: ≤ 35 dB(A) background
  - Moderate: 45–55 dB(A) (e.g. conversation or a fan in the room)
  - Noisy: 60–70 dB(A) (e.g. TV or street noise, recorded playback of crowd noise)
  Measure and record the actual background dB(A) for every session; do not rely on labels.
- Build: record the app version / commit and that the experimental mic setting was enabled manually.
- Headphones: reference playback must not overlap capture. Run trials in sequential listen/play mode
  (reference finished before the attempt starts); repeat a subset with headphones.

## 2. Trials per condition

A *condition* = device/browser × guitar × room. For each condition:

### 2.1 Per open-string accuracy

For each open string E2 (MIDI 40), A2 (45), D3 (50), G3 (55), B3 (59), E4 (64):

1. Start note practice with that target.
2. Pluck the string once at moderate (mezzo-forte) volume and let it ring for 2 s.
3. Repeat 20 plucks per string (10 soft, 10 firm), with silence between plucks.

Record per pluck: final feedback (`matched` / `retry` / `uncertain` / `listening`), the reported
frequency, and time from pluck onset to `matched` (from a debug overlay or a screen recording at
≥ 60 fps with audible onset).

Derived metrics per string:

- **Accuracy %** = plucks that reached `matched` ÷ plucks.
- **Octave error rate %** = frames/plucks where the estimate was ±1200 cents (± tolerance) from the
  target ÷ plucks.
- **Median / 90th-percentile time-to-match latency (ms)** from pluck onset to `matched`.

### 2.2 Wrong-note behaviour

Target A2; play the open low E and the D string 20 times each. Record how often the feedback is
`retry` (expected), `uncertain` (acceptable) and `matched` (**false match** — must be reported).

### 2.3 False-match rate on silence and noise

- 60 s of room silence with the target set to each open string: count any `matched` events
  (must be zero) and the fraction of time showing `uncertain` vs `listening`.
- 60 s of non-guitar noise per room (speech, a clap every few seconds, a door, tapping the guitar body,
  muted string scratches): count `matched` events.
- **False-match rate** = matched events per minute.

### 2.4 Permission and interruption checks (each device/browser, once)

| Check | Expected |
| --- | --- |
| App startup with mic setting off and on | No permission prompt at startup |
| Deny permission | Feedback falls back to manual buttons; "continue manually" message; no error wall |
| Deny, then re-enable in browser settings and retry | Permission request works again |
| Grant, then revoke in browser settings while listening | Adapter stops; manual path continues |
| Exit practice | Browser mic indicator turns off within 1 s |
| Switch tab / lock screen / background the app | Mic released (indicator off); no capture while hidden |
| Incoming phone call / Siri / other app taking audio (mobile) | No crash; mic released or resumes cleanly on return |
| Unplug / switch input device (desktop) | Adapter stops; no stuck "listening" state |
| Network offline (airplane mode) | Mic practice works; no network requests (check devtools) |
| Reference playback through speakers then attempt | Reference audio never produces `matched` |

## 3. Pass criteria (proposed, owner to confirm)

These are proposals, not facts; revise them with the owner before running the protocol.

- Accuracy ≥ 90% per open string in quiet and moderate rooms on every target browser.
- Octave error rate ≤ 2%, and octave errors never reported as `matched`.
- False-match rate on silence and noise = 0 per minute; wrong-note false matches ≤ 1%.
- Median time-to-match ≤ 600 ms, 90th percentile ≤ 1000 ms.
- All permission / interruption checks pass.

If any criterion fails, keep the mic opt-in and adjust thresholds (recording the changes and new
results here), or document the limitation.

## 4. Results

**No measurements exist yet.** Add one table per device/browser × guitar; tester initials, date, app
version and measured background dB(A) are required for every filled cell.

### 4.1 Per-string accuracy, octave errors and latency

| Device / browser | Guitar | Room (measured dB(A)) | String | Accuracy % | Octave error % | Median latency ms | P90 latency ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| iOS Safari | Acoustic | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| iOS Safari | Acoustic | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| iOS Safari | Acoustic | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| iOS Safari | Electric | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| iOS Safari | Electric | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| iOS Safari | Electric | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Acoustic | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Acoustic | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Acoustic | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Electric | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Electric | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Electric | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Acoustic | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Acoustic | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Acoustic | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Electric | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Electric | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Electric | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Acoustic | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Acoustic | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Acoustic | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Electric | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Electric | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Electric | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Acoustic | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Acoustic | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Acoustic | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Electric | Quiet (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Electric | Moderate (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Electric | Noisy (NOT YET MEASURED) | E2–E4 (each) | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |

When filling in, split the "E2–E4 (each)" rows into one row per string (E2, A2, D3, G3, B3, E4).

### 4.2 False matches

| Device / browser | Room (measured dB(A)) | Silence: matched / min | Noise: matched / min | Wrong note: false match % |
| --- | --- | --- | --- | --- |
| iOS Safari | Quiet / Moderate / Noisy | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | Quiet / Moderate / Noisy | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | Quiet / Moderate / Noisy | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | Quiet / Moderate / Noisy | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | Quiet / Moderate / Noisy | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |

### 4.3 Permission and interruption

| Device / browser | No prompt at startup | Denial fallback | Revoke mid-session | Exit releases mic | Background releases mic | Call / audio interruption | Device change | Offline, no requests | Reference not detected |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| iOS Safari | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Android Chrome | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Chrome | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Safari | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |
| Desktop Firefox | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED | NOT YET MEASURED |

## 5. What the automated tests do and do not show

Unit tests (`src/audio/mic/*.test.ts`) verify YIN on synthetic sines and harmonic-rich plucked-like
waveforms at 44.1 and 48 kHz (within ±5 cents), silence and seeded white noise, the stability gate
rules, and the adapter's permission / release behaviour with fake browser APIs. They say **nothing**
about real microphones, real guitars, room noise, mobile browser audio processing or latency. Only this
protocol can provide that evidence.
