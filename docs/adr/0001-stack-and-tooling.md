# ADR 0001: Stack and tooling

Status: Accepted (provisional)

## Context
docs/ARCHITECTURE.md recommends TypeScript, React, Vite, a responsive PWA, the Web Audio API and IndexedDB with
versioned migrations, on static hosting with no backend. AGENTS.md says that stack is a recommendation, not a
constraint, and that any change needs an ADR.

## Decision
Adopt the recommended stack, with Tailwind for styling (owner decision):

- **TypeScript (strict, `noUncheckedIndexedAccess`)** for the whole codebase.
- **React 19 + Vite 8** for the UI and build. SVG draws the diagrams; semantic HTML is used for controls.
- **Tailwind CSS v4, utilities only**, for all styling. This is an owner decision that replaces the plain-CSS
  default. One stylesheet, `src/styles/app.css`, holds `@import 'tailwindcss'`, the design tokens and a minimal
  base layer. The tokens (`@theme`) are a warm neutral palette, a terracotta selection accent, a separate teal for
  changed notes and 44 px touch spacing. A `calm:` reduced-motion variant honours both the OS setting and the in-app
  override. Components use utility classes only: no other CSS files, CSS modules or CSS-in-JS. Tailwind compiles at
  build time, so nothing extra ships at runtime.
- **vite-plugin-pwa (Workbox)** generates the service worker and precache manifest. Registration uses the
  `prompt` mode, so an update never takes over mid-playback (see ADR 0010).
- **Web Audio API** with a synthesized plucked string (ADR 0005). No samples ship, so no audio licensing is needed.
- **IndexedDB** via a small hand-written wrapper with a migration registry (ADR 0006). There is no ORM dependency.
- **Vitest + Testing Library (jsdom) + fake-indexeddb** run the deterministic unit and integration tests.
- **Playwright** runs the browser interaction tests against the production build (`vite preview`). Projects:
  mobile Chromium (Pixel 7), mobile WebKit (iPhone 14) and desktop Chromium.
- All dependencies are pinned to exact versions in package.json (`--save-exact`). `npm run licenses` lists them.

No runtime dependency other than React/ReactDOM is shipped. The app makes no network requests.

## Consequences
- The whole app is static files and can be served from any static host.
- The WebKit emulation in Playwright is not real mobile Safari. Real-device checks remain manual
  (docs/testing/MANUAL_TESTS.md).

## Open questions
- Native vs web long term (ROADMAP open decision). The default is web.
