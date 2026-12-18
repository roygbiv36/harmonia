# Harmonia
A visual, playable guitar learning environment for discovering harmony by ear and hand. The goal is musical agency, not memorizing songs or passing theory exams.

## First experience
Open the app, hear an E minor chord, see its two fingers on a guitar, play it, then move one finger to hear a new harmonic color. Within a minute the learner should be making choices that sound intentional.

## Specification map
- [Product and learning](docs/PRODUCT.md)
- [Visual interaction](docs/UX.md)
- [Harmony and voicing engine](docs/HARMONY.md)
- [Audio and practice](docs/AUDIO.md)
- [Curriculum and progression](docs/CURRICULUM.md)
- [Architecture and data](docs/ARCHITECTURE.md)
- [Implementation and acceptance](docs/ROADMAP.md)
- [Agent instructions](AGENTS.md)

These are design specifications, not application code. Initial assumptions: mobile-first web app, standard six-string guitar, standard tuning, local-first storage, no account required. Validate these with the owner before expanding scope.

## Current status
_Appended note; the specification text above is unchanged. The original Explore / Journey / Library screens it
describes were replaced by the game world below (CREATIVE-DIRECTION, docs/game/GAME-DESIGN.md, ADRs 0017–0022)._

**Live site:** https://roygbiv36.github.io/harmonia/

Harmonia is a static, offline-capable web app (PWA). **It is a game played with your guitar.** There is one
illustrated world: Lumen's archipelago, floating in the night sky. Lumen is a small lantern-bearer who stands on the
stone of the chord you are playing. Ghost bridges lead to the neighbouring chords. Each bridge shows what the change
costs: planks for the fingers that move and beads for the notes that stay. Play a neighbour and the bridge turns
solid, and Lumen walks across it.

The screen holds the world, a slim place line, a compact controller and Lumen's speech bubble. The controller shows
the shape the world is asking for and its fingering. There is also one pause glyph (Escape opens it too).

**The seven islands** (GAME-DESIGN §5):

1. **The Listening Arch.** Strum to wake its runes. Play Em to raise the first bridge, then answer the sleeping
   Hummer's Em7 (lift one finger).
2. **Lantern Bridge.** Light the Dsus2, D and Dsus4 lanterns, then choose the ending by playing it.
3. **The Color Garden.** Flowers open for Am, Am7 and A. The gate wants "one finger lifted from Am", which is Am7.
4. **Twin Hearths.** The Em and G hearths. Choose home, and the camp is built there.
5. **The Observatory.** Play Cmaj7, then C, to align the telescope. The B to C note opens the sky.
6. **The Falling Stones.** Raise the stones with the bass line G, B, E. There is an optional, honestly flagged
   D/F# path.
7. **The Loom.** Walk a route of three or four stones and the loom weaves it into a song in Lumen's songbook.

Moss Hollow is the free-roam hub: every chord in the catalog has a stone somewhere. Every puzzle has a mist path
around it. There are no points, lives or timers. Zoom out (M, or pinch) for the archipelago map.

### Playing with just the guitar (GAME-DESIGN §9)
After one tap per session ("Tap anywhere, then pick up your guitar"), the world asks for nothing but playing. The
browser needs that tap before it allows the microphone and sound.

- **Crossing.** Every stone in reach carries its fingering, and playing that chord crosses to it.
- **Signposts.** A stone or signpost that does not fit on screen is pinned to the screen edge, with an arrow pointing
  towards it. Signposts are carved with a string (A, D, G or B). Pluck that string twice to follow the path.
- **Stepping back.** Playing the chord Lumen came from steps back.
- **Hearing and help.** Pluck the low E twice to hear the chord again. Pluck the high E twice to ask Lumen for help.
  Hints also arrive on their own after a couple of tries.
- **Characters and choices.** The Hummer sings when Lumen arrives beside it. Endings, homes and the sky-bridges
  between islands are all chosen by playing their chords.
- **Uncertain strums.** When a strum is unclear, Lumen tilts its head ("strum again"). It is never an error.

### Touch and keyboard (full alternatives)
- **Touch.** Tap a stone to aim at it, and tap it again (or press Go) to cross. Tap the controller to strum. Open the
  strings on screen to pluck single strings. Drag to pan the camera and pinch to zoom.
- **Keyboard.** Arrows aim, Enter crosses, Space strums, H hears, B or Backspace steps back, M opens the map, I opens
  "Where am I" and Escape opens the pause menu. Shift and the arrows pan the camera.
- **Pause menu.** The map, Where am I, sound, listening (beta), the tuner, strings on screen, practice, the songbook,
  settings and "Teach Harmonia your guitar".

All controls are at least 44 px, and the world works with a screen reader and with reduced motion.

### Lumen's songbook (ADR 0022)
Woven routes become songs in a bound book that opens over the world. In the songbook you can:

- replay a song, or play it along on the guitar;
- rename it, write one by hand, or record one by playing;
- export or import it as JSON.

It replaces the earlier Library and Phrase scenes.

### Listening (beta)
Listening uses the ADR 0015 engine with the ADR 0016 interaction. It starts only after your first tap, and it hears
your strums and plucks on the device. Nothing is recorded or uploaded. Every listening surface says **"Listening —
tested on synthetic audio; real-guitar accuracy not yet measured"**. That is the truth: real-guitar accuracy has not
been measured. A tuner is built in, and practice counts the clean changes it hears.

### Your own guitar: personal model and voice (ADR 0019, opt-in)
"Teach Harmonia your guitar" records a short set of chords and notes on your guitar. Recording is opt-in and is said
plainly before it starts.

- **Personal model.** A small chord model is trained in the browser from those recordings. It reports an accuracy
  measured on your own held-out strums.
- **Own-guitar voice.** The same recordings build a sampled voice, so Harmonia can play with your guitar's sound.

The default voice is a recorded CC0 steel-string guitar (ADR 0018). Recordings stay in IndexedDB on the device, and
you can delete them from Settings.

Everything runs in the browser: no account, no backend, no analytics, and nothing leaves the device.

Built with TypeScript, React, Vite, Tailwind, Web Audio and IndexedDB. These are implemented:

- roadmap milestones M1–M3;
- the visual redesign R0–R4;
- listening L1–L2;
- the game G1–G4.

Harmonia is not yet release-ready:

- real-device, real-guitar and beginner checks have not been run;
- the owner waived the human visual-approval gate (ADR 0014).

See [Known limitations](docs/KNOWN_LIMITATIONS.md) and the [manual test plan](docs/testing/MANUAL_TESTS.md).

### Run it
Requires Node.js 22.22.2+, 24.15+ or 26+ (the strictest `engines` range among the pinned dev tools, jsdom).

```sh
npm ci                 # install the pinned dependencies
npm run dev            # development server (no service worker)
npm run build          # validate the catalog, type-check, production build into dist/
npm run preview        # serve dist/ on http://localhost:4173 (service worker enabled)
npx vitest run         # unit and integration tests
npx playwright test    # browser tests against the production build (builds and starts preview itself)
E2E_PORT=4371 npx playwright test   # the same on another port
npm run licenses       # licenses of every installed dependency
```

Playwright is pinned to 1.58.2 (see docs/KNOWN_LIMITATIONS.md). Install its browsers once with
`npx playwright install chromium webkit`.

Art is generated, not hand-drawn: `node scripts/art/generate-art.mjs`, `game-art.mjs`, the `island-*.mjs` scripts
and `songbook.mjs` write the SVG art in `public/art/` and editable masters in `art/`. After changing the game kit or
an island sheet, run `node scripts/art/standalone-symbols.mjs .`: it writes the per-symbol files in `public/art/sym/`
that the world draws (docs/game/G1-PERFORMANCE.md explains why). Performance probe:
`node scripts/perf/measure-g1.mjs http://localhost:4173/ 5` against a running preview. Listening cost:
`scripts/listen/measure-l2.mjs` (docs/redesign/listen/L2-PERFORMANCE.md); listening screenshots:
`scripts/listen/screenshots-l2.mjs` (docs/redesign/listen/).

### Where the docs are
- Specifications (owner documents): the list under "Specification map" above, plus
  [Creative direction](docs/CREATIVE-DIRECTION.md) and the [Art bible](docs/ART-BIBLE.md).
- The game: [docs/game/GAME-DESIGN.md](docs/game/GAME-DESIGN.md), screenshots and the first-minute video in
  [docs/game/final](docs/game/final), [performance](docs/game/G1-PERFORMANCE.md).
- Decisions: [docs/adr](docs/adr) (0011–0014 cover the redesign, 0015–0016 listening, 0017–0022 the game).
- Redesign evidence: [docs/redesign](docs/redesign) — audits, art direction, screenshots per stage, the
  [R4 review](docs/redesign/R4-REVIEW.md) and [R4 performance](docs/redesign/R4-PERFORMANCE.md).
- Testing: [manual and real-device tests](docs/testing/MANUAL_TESTS.md),
  [microphone measurement protocol](docs/testing/MIC_MEASUREMENT_PROTOCOL.md).
- [Known limitations](docs/KNOWN_LIMITATIONS.md).

Licenses of the code that ships to the browser: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md),
which also ships with the app as `third-party-licenses.txt`.
