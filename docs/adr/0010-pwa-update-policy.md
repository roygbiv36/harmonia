# ADR 0010: PWA update policy (prompt, never auto-reload)

Status: Accepted (provisional)

## Context
docs/ARCHITECTURE.md requires a static, offline-capable PWA and says "PWA cache update must not interrupt
playing". ADR 0001 chose vite-plugin-pwa (Workbox) and referred to this ADR for the update policy.

The first implementation (src/app/pwa.ts) used `registerType: 'prompt'`, but it called `updateSW(true)` on its own
as soon as nothing was playing. That still reloaded the page without the learner asking, which:
- threw away the unsaved Explore draft (the draft is held in memory and is not persisted; see
  docs/KNOWN_LIMITATIONS.md),
- threw away all data in session-only storage mode (`repositories.mode === 'session'`, ADR 0006), and
- could happen in the middle of a practice attempt or a lesson, which breaks the core loop just as badly as cutting
  off audio.

The client code in vite-plugin-pwa (`virtual:pwa-register`, prompt mode) has a second trap. Once `onNeedRefresh`
has fired, it listens for the Workbox `controlling` event. If no `onNeedReload` callback is given, it calls
`window.location.reload()` whenever the new worker takes control. A worker that another tab (or an installed copy
of the app) activates takes control of *every* tab, so consenting in one tab would silently reload all the others.
`updateSW(reloadPage)` itself ignores its argument in prompt mode: it only posts `SKIP_WAITING`, and the reload
comes from that `controlling` listener.

## Decision
1. **`registerType: 'prompt'`** (vite.config.ts). The generated worker does not call `skipWaiting()` or
   `clientsClaim()` on its own. A new version installs in the background and waits.
2. **Never auto-reload.** The app never reloads itself, or activates a waiting worker, without an explicit learner
   action. That holds even when audio is idle. The old "apply when idle" behaviour has been removed.
3. **"Update ready" banner.** `onNeedRefresh` puts the app into an *update ready* state, and the shell shows a calm,
   dismissible info banner (never red) saying that a new version is ready, with a reload button. The exact wording
   lives in the shell components.
   Dismissing the banner hides it for this page session. The update then applies on the next natural launch, once
   every Harmonia tab has closed.
4. **Reload only on consent: `actions.applyUpdate()`.** This is the only path that activates the waiting worker. It:
   1. stops all playback (`audio.stop()`) and releases the microphone, as `closePractice` does, so no scheduled
      notes or open tracks survive into the reload;
   2. records that *this* tab consented;
   3. calls `updateSW()` (posts `SKIP_WAITING`);
   4. reloads when the new worker takes control (`onNeedReload`, see 5).
5. **`onNeedReload` is always provided.** This stops vite-plugin-pwa's built-in `window.location.reload()`.
   - If this tab consented (step 4), `onNeedReload` reloads the page.
   - If it did not (another tab or window activated the update), this tab does **not** reload. It shows an info
     banner saying that Harmonia was updated in another tab, with a reload button that goes through the same
     consent path (stop playback, then reload). The page keeps working: the old JS stays in memory, and the
     new worker serves the new precache on the next navigation.
6. **The banner warns about data loss before consent.**
   - If the Explore draft has entries that are not saved (no `editingSequenceId`, or changes since the last
     save), the banner says the current sequence will be cleared unless it is saved first, and offers Save.
   - In session-only storage mode, the banner says that reloading will clear everything made in this session
     (sequences and progress), because nothing is stored on the device.
7. Offline readiness is still announced once (`onOfflineReady`, polite live region).
8. Icons and all build assets (`js, css, html, svg, png, txt`, plus the web manifest) are precached. A reload after an update
   therefore works offline.

## Consequences
- An update can never cut off a progression, a practice attempt or a lesson, and it never discards a draft
  without warning.
- Learners who keep a single tab open for days keep running the old version until they accept the banner. That
  is acceptable for a local-first app with no server API to fall out of step with.
- Because consent in one tab activates the worker for every tab, the other tabs run old JS against a new cache
  until they reload. All assets are content-hashed, and the old JS has already loaded its chunks, so this is safe
  as long as nothing loads lazily after start-up. A lazily loaded chunk that was removed from the new precache
  would fail to load. Keep code-splitting out, or make lazy imports tolerate a missing chunk.
- The update flow needs a unit test with an injected `registerSW` (src/app/pwa.test.ts). The test checks: no
  reload without consent, playback stopped before a consented reload, and that `onNeedReload` without consent
  shows "updated in another tab" instead of reloading. The real two-tab flow is a manual check (MANUAL_TESTS A14).

## Open questions
- Wording of the two banners and of the draft and session-mode warnings: validate with beginners
  (MANUAL_TESTS section 3).
- Should the draft be persisted (for example as an autosaved scratch sequence), so a reload never loses it? That
  would remove the need for the draft warning, but it is a product change (docs/ARCHITECTURE.md only requires
  saved sequences to persist).
- Whether to surface the update in Settings as well, for learners who dismiss the banner.
