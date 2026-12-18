# Guitar voice: listening comparison

These files compare the **old** voice (the Karplus–Strong synth, now used only as the fallback) with the **new**
voice (recorded Martin HD-28 steel-string samples, CC0; see docs/adr/0018-realistic-guitar-voice.md). Nobody has
listened to them yet. Please listen on headphones and on a phone speaker.

Every clip in `compare/` is mono, 22.05 kHz, 16-bit WAV, 1.6 MB in total. Each sound has an `-old.wav` and a
`-new.wav` file.

| Clip | What is played |
|---|---|
| `em-*` | Em open strum (022000), down, 28 ms per string |
| `em7-*` | Em7 open strum (catalog voicing `em7-open`) |
| `g-*` | G open strum (320033) |
| `c-*` | C open strum (x32010) |
| `d-*` | D open strum (xx0232) |
| `pluck-e2-*` | single open low E string (82 Hz) |
| `pluck-g3-*` | single open G string (196 Hz) |
| `pluck-c4-*` | single B string at fret 1, C4 (262 Hz), pitch-shifted from the D♭4 recording |

## How they were made

`scripts/audio/render-compare.ts` made the clips (`npx vite-node scripts/audio/render-compare.ts -- <scratch dir>`).

- Both voices use the app's own plans: `planStrum` and `planString`, with strum velocities and the default 1.6 s
  note length.
- Both use the engine's note envelope (60 ms release for the synth, 120 ms for the samples), the master volume
  of 0.7 and an approximation of the limiter. The only difference between old and new is the voice.
- The new voice is rendered from the **shipped** `.m4a` files, decoded with macOS `afconvert`, trimmed to the
  attack like the browser loader, and pitch-shifted by the runtime `playbackRate` (linear interpolation here;
  browsers interpolate better).
- What the clips do not show:
  - the ±0.2 per-string stereo spread, because the files are mono;
  - same-string damping, because each clip is a single strum.

## What the analysis shows

These measurements were printed by the same script. Values marked "below f0" are the share of energy in the
first 1.2 s that lies between 60 Hz and 90% of the lowest note's fundamental. No string partial lies there, so
that energy is body and air resonance.

| Clip | Voice | Above 4 kHz, first 30 ms | Centroid, 0–30 ms → 0.6–0.9 s | Below f0 (peak) | Decay 0.3–1.4 s |
|---|---|---|---|---|---|
| Em | old | −3.4 dB | 4015 → 805 Hz | −64 dB | −28.6 dB/s |
| Em | new | −30.0 dB | 229 → 316 Hz | −44 dB (73 Hz) | −7.9 dB/s |
| G | old | −3.6 dB | 3384 → 841 Hz | −56 dB | −28.3 dB/s |
| G | new | −27.0 dB | 223 → 252 Hz | −30 dB (86 Hz) | −9.9 dB/s |
| C | old | −2.8 dB | 4186 → 859 Hz | −61 dB | −28.9 dB/s |
| C | new | −30.2 dB | 225 → 296 Hz | **−17 dB (94 Hz)** | −7.3 dB/s |
| D | old | −4.2 dB | 3655 → 810 Hz | −61 dB | −28.6 dB/s |
| D | new | −25.9 dB | 285 → 291 Hz | **−17 dB (92 Hz)** | −8.8 dB/s |
| pluck E2 | old | −3.5 dB | 3964 → 1033 Hz | −65 dB | −27.6 dB/s |
| pluck E2 | new | −28.5 dB | 230 → 297 Hz | −54 dB | −5.2 dB/s |
| pluck G3 | old | −3.1 dB | 4070 → 977 Hz | −83 dB | −29.4 dB/s |
| pluck G3 | new | −28.6 dB | 227 → 260 Hz | **−19 dB (97 Hz)** | −12.7 dB/s |
| pluck C4 | old | −6.4 dB | 2951 → 828 Hz | −89 dB | −29.1 dB/s |
| pluck C4 | new | −18.5 dB | 600 → 320 Hz | **−19 dB (92 Hz)** | −5.9 dB/s |

Em7 is close to Em in every column.

What these numbers mean:

- **Body resonance: real, and absent from the old voice.**
  - The new voice has a broad resonance at about 92–97 Hz, below the strings. This is the dreadnought's air (Helmholtz) mode.
  - In the C, D, G3 and C4 clips, where the lowest string is above it, that band holds −17 to −19 dB of the
    total energy (about 1–2%). The synth has essentially nothing there (−61 to −89 dB).
  - In Em and G the low E and G strings sit on top of the resonance, so the measure there is less clean.
- **Decay: much longer and register-dependent, like a real guitar.**
  - The new voice decays at 5–13 dB/s, a T60 of about 5–12 s; the open G and treble notes decay faster than
    the low E.
  - The synth decays at a uniform 28–29 dB/s (T60 2.1 s), which is why it sounds short and "plinky".
- **Attack: warmer, not brighter.**
  - The synth's attack is a bright noise burst: about half of its first 30 ms lies above 4 kHz, with a
    centroid near 4 kHz. That is the main reason it sounds synthetic and harpsichord-like.
  - The Martin recording's attack is dominated by the fundamental and low partials; above 4 kHz is −26 to
    −30 dB for strums, and −18.5 dB for the treble pluck.
  - The pick noise is there, but subtle. This is a warm recording of a warm (and famously bass-heavy) guitar.
  - On small phone speakers it may sound darker than people expect from a strummed steel-string.
- **Attack time:**
  - Single notes reach their envelope peak in 4.5 ms (C4), 19.5 ms (G3) and 44 ms (E2). The low notes bloom
    as the body responds.
  - The synth peaks in 1.5–8.5 ms.

## Honest limitations of the comparison

- These are offline renders. In the app, the browser's resampler and the real `DynamicsCompressorNode` replace
  the approximations used here.
- There is one recorded velocity layer and no round-robin: strums vary only in gain (about ±1 dB per string).
- After each recording ends (0.7–4.7 s), the tail is the author's loop, repeated with the measured decay. It is
  35–45 dB below the attack. A very quiet tail may sound slightly static.
- Nobody has compared these against a real guitar in the same room. The verdict is the owner's ears.
