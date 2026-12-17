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
_Appended note; the specification text above is unchanged._ The app is implemented: a static, offline-capable PWA
(TypeScript, React, Vite, Tailwind, Web Audio, IndexedDB) covering roadmap milestones M1–M3, with the M4
microphone note practice behind an experimental setting. It is not yet release-ready: real-device, real-guitar
and beginner checks are still open. See [Known limitations](docs/KNOWN_LIMITATIONS.md), the
[manual test plan](docs/testing/MANUAL_TESTS.md) and the decision records in [docs/adr](docs/adr).

### Run it
Requires Node.js 22.22.2+, 24.15+ or 26+ (the strictest `engines` range among the pinned dev tools, jsdom).

```sh
npm ci                 # install the pinned dependencies
npm run dev            # development server (no service worker)
npm run build          # validate the catalog, type-check, production build into dist/
npm run preview        # serve dist/ on http://localhost:4173 (service worker enabled)
npx vitest run         # unit and integration tests
npx playwright test    # browser tests against the production build (builds and starts preview itself)
npm run licenses       # licenses of every installed dependency
```

Playwright is pinned to 1.58.2 (see docs/KNOWN_LIMITATIONS.md). Install its browsers once with
`npx playwright install chromium webkit`.

Licenses of the code that ships to the browser: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md),
which also ships with the app as `third-party-licenses.txt`.
