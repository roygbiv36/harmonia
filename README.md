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
_Appended note; the specification text above is unchanged._

**Live site:** https://roygbiv36.github.io/harmonia/

Harmonia is a static, offline-capable web app (PWA) for learning harmony on the guitar by ear and hand. You play
chords on an illustrated guitar neck, preview a neighboring chord (which fingers move, which notes stay), move
there, and build short phrases. It has four places in one illustrated world: **Explore** (the playable
instrument and its constellation of nearby chords), **Journey** (an atlas of seven small discoveries), **Phrase**
(a brass orrery that plays your phrase) and **Library** (saved phrases and practiced shapes). Everything runs
in the browser: no account, no backend, no analytics, nothing leaves the device.

**Listening (beta).** Harmonia is driven by listening to your own guitar (ADR 0015 engine, ADR 0016 interaction).
After you tap **Listen to my guitar** (never before), it hears your strums on the device:
- Explore answers each strum: string-by-string marks on the neck ("heard D", "let it ring"), a glow when the chord
  sounds right, and a move with Undo when you play a neighboring chord.
- Practice counts clean changes it heard.
- The seven discovery places react to the chords you play.
- The phrase orrery follows you as you play along, and records the chords you play.
- A tuner is built in.

Every listening surface says **"Listening — tested on synthetic audio; real-guitar accuracy not yet measured"**.
Real-guitar accuracy has not been measured. Nothing is recorded or uploaded. Touch and manual input stay one tap
away everywhere: "Play on screen instead", Got it / Try again / Easier shape.

Built with TypeScript, React, Vite, Tailwind, Web Audio and IndexedDB. Roadmap milestones M1–M3, the visual
redesign R0–R4 and listening L1–L2 are implemented. It is not yet release-ready: real-device, real-guitar and beginner checks have
not been run, and the owner waived the human visual-approval gate (ADR 0014). See
[Known limitations](docs/KNOWN_LIMITATIONS.md) and the [manual test plan](docs/testing/MANUAL_TESTS.md).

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

Art is generated, not hand-drawn: `node scripts/art/generate-art.mjs` (and the other scripts in `scripts/art/`)
write the SVG scenes in `public/art/` and editable masters in `art/`. Performance probe:
`node scripts/perf/measure-r4.mjs http://localhost:4173/` against a running preview. Listening cost:
`scripts/listen/measure-l2.mjs` (docs/redesign/listen/L2-PERFORMANCE.md); listening screenshots:
`scripts/listen/screenshots-l2.mjs` (docs/redesign/listen/).

### Where the docs are
- Specifications (owner documents): the list under "Specification map" above, plus
  [Creative direction](docs/CREATIVE-DIRECTION.md) and the [Art bible](docs/ART-BIBLE.md).
- Decisions: [docs/adr](docs/adr) (0011–0014 cover the redesign).
- Redesign evidence: [docs/redesign](docs/redesign) — audits, art direction, screenshots per stage, the
  [R4 review](docs/redesign/R4-REVIEW.md) and [R4 performance](docs/redesign/R4-PERFORMANCE.md).
- Testing: [manual and real-device tests](docs/testing/MANUAL_TESTS.md),
  [microphone measurement protocol](docs/testing/MIC_MEASUREMENT_PROTOCOL.md).
- [Known limitations](docs/KNOWN_LIMITATIONS.md).

Licenses of the code that ships to the browser: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md),
which also ships with the app as `third-party-licenses.txt`.
