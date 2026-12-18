# ADR 0018: Realistic guitar voice (recorded steel-string samples)

Status: Accepted. The owner waived approval check-ins. Nobody has listened to it on a real device yet; see
"Open questions".

## Context

The owner asked for "a better realistic guitar sound", then clarified: **"real sampleds"**. The voice must be
real recordings of an acoustic guitar. A physical model is not acceptable as the main voice; an improved synth
may only be the fallback.

The constraints are those of AGENTS.md and ADR 0005:

- no paid services, accounts or backend;
- only original or permissively licensed content (CC0, public domain, MIT, BSD or Apache; not CC-BY-SA or NC);
- works offline as a PWA;
- sound only after a user gesture, stopped promptly;
- equal-loudness A/B comparison;
- the AudioEngine API (`src/audio/types.ts`, `engine.ts`) stays backward compatible.

The coordinator's brief asked for:

- recorded roots every 2–4 semitones across MIDI 40–76, so pitch shifts stay small;
- total size ≤ about 3 MB;
- pitch within ±3 cents of equal temperament;
- articulation: strum spread, per-string velocity, same-string damping, natural decay, subtle stereo spread.

## Decision

### Source: Martin HD-28 multisamples, CC0 1.0

The samples are `026-Acoustic Guitar (steel)/MartinGM2_*.wav` from the **Discord SFZ General MIDI Bank**,
https://github.com/sfzinstruments/Discord-SFZ-GM-Bank, taken at commit
`2b58d62da87d9cf16dcb6299abd1d298b67bfc4b` (2021-10-01).

- **Instrument:** a 2017 Martin HD-28 Vintage Series dreadnought, a real flat-top steel-string acoustic.
- **Recorded and mapped by:** Jeff Learman.
- **Format:** 15 mono 44.1 kHz 16-bit notes, one every **three semitones** from E2 to B5. Each file has a `smpl`
  sustain loop at its tail.
- **License:** both of the instrument's SFZ files state `// License: Creative Commons CC0`. The bank's README
  says "Each instrument is licensed by its creator … found in the .sfz file", and allows only CC0/CC-BY-style
  licences.
- **Licence text:** https://creativecommons.org/publicdomain/zero/1.0/legalcode. A full copy is in
  `scripts/audio/CC0-1.0.txt` and in docs/THIRD_PARTY_LICENSES.md / public/third-party-licenses.txt, in the
  section written by `scripts/audio/licenses-audio.mjs`.
- CC0 requires no attribution; we credit the author anyway.

Other candidates I checked and rejected:

| Candidate | Licence | Why not |
|---|---|---|
| FreePats "FSS Steel-String Acoustic Guitar" (FlameStudios Seagull) | GPL-3.0+ with a FreePats exception | Not permissive |
| Karoryfer Emilyguitar | CC0 | An electric guitar (Epiphone, flatwound strings, recorded direct) |
| Karoryfer Shinyguitar | CC0 | An archtop guitar, not a flat-top steel-string acoustic; 350 MB source |
| FluidR3 GM program 25, "Steel Str Guitar" (Frank Wen) | MIT | A valid fallback candidate. Not downloaded or measured: the Martin set has a stronger licence (CC0, no notice needed), a single documented instrument, and root spacing (3 semitones) that matches the brief exactly. |
| Freesound packs | mostly CC-BY or unspecified | Licence not permissive enough, or no complete multisample |

### What ships

Only the 13 roots needed for MIDI 40–76 ship (E2 … F5). B5 and Ab5 are not needed.

| Root | File | Size | Length | Measured tuning | Plays MIDI | Natural decay at end of recording |
|---|---|---|---|---|---|---|
| E2 40 | 040-e2.m4a | 85 136 B | 5.0 s | −7.40 c | 40–41 | −4.5 dB/s |
| G2 43 | 043-g2.m4a | 85 047 B | 5.0 s | −6.93 c | 42–44 | −15.3 dB/s |
| B♭2 46 | 046-bb2.m4a | 85 172 B | 5.0 s | −5.62 c | 45–47 | −5.4 dB/s |
| D♭3 49 | 049-db3.m4a | 72 062 B | 4.2 s | −7.89 c | 48–50 | −9.3 dB/s |
| E3 52 | 052-e3.m4a | 72 096 B | 4.2 s | −5.17 c | 51–53 | −7.4 dB/s |
| G3 55 | 055-g3.m4a | 72 110 B | 4.2 s | −5.69 c | 54–56 | −14.7 dB/s |
| B♭3 58 | 058-bb3.m4a | 72 082 B | 4.2 s | −10.74 c | 57–59 | −5.7 dB/s |
| D♭4 61 | 061-db4.m4a | 72 101 B | 4.2 s | −9.92 c | 60–62 | −6.2 dB/s |
| E4 64 | 064-e4.m4a | 62 756 B | 3.6 s | −11.23 c | 63–66 | −12.7 dB/s |
| A♭4 68 | 068-ab4.m4a | 62 756 B | 3.6 s | −10.67 c | 67–69 | −7.4 dB/s |
| B4 71 | 071-b4.m4a | 62 756 B | 3.6 s | −11.73 c | 70–72 | −28.5 dB/s |
| D5 74 | 074-d5.m4a | 62 756 B | 3.6 s | −13.58 c | 73–75 | −25.0 dB/s |
| F5 77 | 077-f5.m4a | 62 756 B | 3.6 s | −12.05 c | 76 | −14.7 dB/s |

- **Total:** 929 586 bytes (908 KiB). The files are AAC-LC, 128 kbit/s CBR, mono, 44.1 kHz, in `.m4a`.
- **Root choice:** each note plays from the nearest root (on a tie, the lower root). The largest shift is
  ±2 semitones, for MIDI 66 only; every other note is within ±1 semitone.
- **Tuning:** the recording is consistently 5–14 cents flat. The measured tuning of each shipped (decoded) file
  is divided out at playback:

  ```
  playbackRate = 2^((midi − root)/12 − tuneCents/1200)
  ```

### Build pipeline (`scripts/audio/build-guitar-samples.ts`, macOS `afconvert`)

1. Read each WAV and its `smpl` loop. The recordings stop after 0.7–4.7 s.
2. **Extend the note.** Measure the natural decay rate over the last second before the loop, then extend the
   note to its baked length:
   - 5 s below MIDI 48, 4.2 s below 62, 3.6 s above.

   The extension repeats the author's loop with that exponential decay applied. The loop is first flattened by
   the same decay, so it does not flutter at the seam. A 60 ms cosine fade ends each file.
3. **Normalise loudness.** Every root gets the same RMS over its first 0.4 s, at the highest common level that
   keeps every peak ≤ −1 dBFS. `makeupGain` (0.945) then matches the sampled voice's RMS to the synth's, so
   switching voices does not change the level.
4. **Encode and verify.** Encode with `afconvert -d aac -b 128000`, then decode again with afconvert. Trim the
   decoded audio to the onset, exactly as the browser loader does. Measure the steady-state pitch with the app's
   own YIN (`src/audio/mic/yin.ts`; median over 0.15–0.9 s) to get `tuneCents`.
5. **Verify every note.** For every MIDI note 40–76, resample the decoded root at the runtime `playbackRate`,
   measure it again, and write the result to `src/audio/voice/pitchReport.generated.ts`.
   - Worst error: **−0.71 cents** (MIDI 66).
   - The script fails if any note is more than 3 cents out.

The script writes `public/audio/guitar/*.m4a`, `src/audio/voice/guitarSamples.generated.ts` (the sample map)
and the pitch report. Re-run it with:

```
npx vite-node scripts/audio/build-guitar-samples.ts -- <dir with the MartinGM2_*.wav files> <scratch dir>
```

### Loading strategy and fallback (`src/audio/voice/sampleBank.ts`)

**Loading**

- Nothing is fetched at start-up.
- `AudioEngine.unlock()` (a user gesture) creates and resumes the context, then calls `SampleBank.load(ctx)`
  without awaiting it. The unlock is never delayed.
- `load` fetches all 13 files in parallel with `fetch()`, then calls `decodeAudioData` (promise or callback
  form). Each file decodes from a copy of the cached bytes, so a later context (after `dispose()` or a
  browser-closed context) only decodes again; it does not refetch.

**Onset alignment**

- Decoders disagree about AAC priming: Chromium returns 5.014 s for the 5.0 s E2 root, WebKit returns 5.0 s.
- So the loader finds the pick attack in the audio itself: the first sample at 10% of the opening peak, with a
  2 ms pre-roll (`trim.ts`). It copies the buffer from there.

**When the samples play**

- The bank becomes usable only when **every** root has decoded for the current context. A chord therefore never
  mixes synth and sampled strings.
- Until then the engine plays the Karplus–Strong synth (ADR 0005).
- The synth also plays if:
  - a fetch fails;
  - a decode fails;
  - `decodeAudioData` is missing;
  - the deps pass `samples: null`.

  A failed bank retries on the next `unlock()`.
- `AudioEngine.voice` (`'synth' | 'loading' | 'sampled' | 'failed'`) and `whenVoiceReady()` expose the
  state for diagnostics. `EngineSnapshot` is unchanged.

**Offline**

- `vite.config.ts` adds `m4a` to the workbox `globPatterns`, so the files are precached. The precache now holds
  91 entries (3188 KiB).
- I measured this with Playwright Chromium on the production build:
  1. load and wait for the precache (13/13 `.m4a`);
  2. go offline and reload;
  3. Enable sound, then Play.

  Result: 13/13 decoded offline, and the Em strum played 6 sampled sources (playbackRate 1.00428, 1.06291,
  1.00299, 1.00329, 1.06606, 1.00651).
- WebKit decoded all 13 and played samples online. Playwright WebKit cannot reload offline (an "internal error"
  on reload); the existing offline e2e test also runs on Chromium only.
- Firefox was not tested: it is not installed in this environment.

### Articulation (both voices)

**Strums** (`planStrum` + `voice/articulation.ts`)

- Strum notes carry an optional `velocity` (a new optional field on `ScheduledNote`, so the change is backward
  compatible).
- The first string struck is about 12% (≈1 dB) stronger than the last, because the pick loses energy at each
  string. Each string also gets a deterministic ±6% variation, seeded by the strum's pitches and start time:
  repeated strums differ, but every run is the same.
- Velocities are energy-normalised (Σ v² = strings), so ADR 0005's equal-loudness rule (equal Σ gain² for every
  chord) still holds exactly. Tests check this at the output in both voices.
- In an up-strum the high string is struck first, so the treble is the stronger side, as on a real guitar.

**Strum timing**

- The planned stagger is unchanged: 28 ms by default, clamped to 20–35 ms by docs/AUDIO.md.
- The visuals use these exact offsets (`planStrum` in `src/app/actions.ts`), and the strum tests pin them. See
  the open questions.

**Muted strings**

- The planner never schedules them; the tests check this in sampled mode too.

**Same-string damping** (`WebAudioOutput.dampString`)

- When a string is struck while its previous note is still sounding or releasing, the old note ramps from its
  current envelope value to 0 within `STRING_DAMP_SEC` (12 ms) and its source stops.
- The progression scheduler already ends the old note where the new one starts. The output also cuts the old
  note's release tail, so two pitches never ring on one string for more than 12 ms.
- Free notes (`string: −1`) are not damped.

**Decay and release**

- The natural decay is the recording's. Its tail is extended with the measured decay rate.
- When a note's planned duration ends, a sampled note releases over `SAMPLE_RELEASE_SEC` (120 ms, a hand
  damping the string). The synth keeps 60 ms.
- Stop and cancel still ramp to 0 in 10 ms (`STOP_RAMP_SEC`). Stop promptness is tested in sampled mode.

**Stereo**

- Each string has a persistent `StereoPannerNode` bus: ±0.2, low E left of high E.
- The buses are created only where `createStereoPanner` exists; otherwise notes connect straight to the master.

**Master chain**

- Unchanged: master gain (0.7 default) → limiter (−6 dB, ratio 20, 2 ms / 120 ms) → destination.

### Synth fallback

As the owner asked, I spent minimal effort on it. `renderPluck` is unchanged. A new test confirms it is within
±3 cents for every MIDI 40–76 at 44.1 and 48 kHz (measured: within 0.03 cents).

## Consequences

**Measured:** see docs/audio/README.md and the renders in docs/audio/compare/.

- **Decay:** the sampled voice decays at 5–13 dB/s, a T60 of about 5–12 s. The synth decays at a fixed
  28–29 dB/s (T60 2.1 s).
- **Body resonance:** below the lowest string's fundamental, the sampled voice has a broad resonance peaking at
  92–97 Hz, the dreadnought's air mode. In C and D strums and in G3/C4 plucks, the band below f0 holds −17 to
  −19 dB of the total energy. The synth has −61 to −89 dB there, i.e. none.
- **Attack:** the attack is warmer than the synth's. Energy above 4 kHz in the first 30 ms is −26 to −30 dB of
  the total for strums (synth −3 dB), and −18.5 dB for the C4 pluck. The synth's noise burst is unrealistically
  bright; this recording is a warm one.

**Size**

- Download: +908 KiB, one-time, precached.
- Memory: the decoded buffers take about 10 MB at 48 kHz (54 s of float32 audio). The synth cache used about
  1.2 MB per distinct pitch, so it grew to a similar size after about eight pitches.

**Not measured**

- decode time on phones (it runs off the main thread in browsers);
- loudness on phone speakers;
- any human listening.

**Code**

- `src/audio/voice/`:
  - `sampleMap.ts`, `sampleBank.ts`, `articulation.ts`, `trim.ts`, `index.ts`;
  - generated: `guitarSamples.generated.ts`, `pitchReport.generated.ts`;
  - `voice.test.ts`.
- `engine.ts`: `WebAudioOutput` gains a sampled voice, damping and panning. `AudioEngine` gains the `samples`
  dependency, lazy loading, `voice` and `whenVoiceReady`.
- Small changes to `strum.ts` (velocity), `scheduler.ts` (passes `velocity` through), `types.ts` (optional
  `velocity`) and `vite.config.ts` (precache `m4a`).

## Open questions

1. **Strum speed.** docs/AUDIO.md mandates a 20–35 ms stagger (28 ms default, a 140 ms six-string strum). A
   relaxed real strum is faster, about 8–25 ms per string. I kept the spec because:
   - it is a learning aid (each string is audible);
   - the visuals and tests depend on it.

   If the owner wants a more realistic strum, change `DEFAULT_STAGGER` and `STAGGER_MIN` in `src/audio/strum.ts`
   (and their tests and AUDIO.md). The lights follow automatically, because they use the same plan.
2. **Brightness.** The Martin recording is warm. Should the build add a gentle presence boost (a high shelf near
   3 kHz) for phone speakers? Decide by listening on devices.
3. **Variety.** There is one velocity layer and no round-robin. A repeated single note sounds the same apart from
   its gain. CC0 alternatives with layers were not found for flat-top steel-string guitar.
4. **Pitch shifting.** It also moves the body resonance, by up to ±2 semitones (for example, the C4 pluck from the
   D♭4 root puts the air mode at 92 Hz instead of 97 Hz). Usually inaudible, but not physically exact.
5. **Firefox on Linux** decodes AAC only through system codecs. Where they are missing, it falls back to the
   synth. This is not measured.
6. **Device check.** Listen on real phones (the docs/ROADMAP.md QA matrix): level against the limiter, and the
   tails at 40 BPM. The longest baked note is 5 s; a re-strum every two beats needs ≤ 3 s.
