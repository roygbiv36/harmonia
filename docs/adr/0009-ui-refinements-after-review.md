# ADR 0009: UI refinements after the accessibility, UX and audio review

Status: Accepted (provisional)

## Context
A review of the playable build (accessibility, UX, audio and real-layout checks at 320–1280 px, in portrait and
landscape) found several behaviours the spec does not settle. Each needed a decision. This ADR records them, so
later changes do not quietly undo them. The owner spec (docs/UX.md, docs/AUDIO.md, docs/HARMONY.md) stays the
source of truth. Where this ADR and the spec disagree, the spec wins and this ADR must be corrected.

## Decision

### 1. Audio unlocks only from explicit sound buttons
docs/UX.md: "first sound within two intentional taps", "no auto-play on navigation". docs/AUDIO.md: "Use Web
Audio after user gesture".
- An AudioContext is created and resumed only from a control whose visible purpose is to make sound: "Enable
  sound", Play, Compare, Play all, a string-audition button, or Play reference in Practice and lessons.
- Selecting a neighbor tile, inspecting a sequence entry, navigating, opening Practice and changing Settings never
  unlock audio. A tile auditions only when audio is already running and not muted. The learner never hears sound
  from a control that did not promise sound.
- Startup never creates an AudioContext (this is checked in e2e: `m1-vertical-slice.spec.ts`).

### 2. Pause when hidden or interrupted; resume is explicit and needs no reload
This extends the interruption policy in ADR 0005.
- When the page becomes hidden, or the AudioContext is suspended or interrupted (a phone call, Siri, another app
  taking audio, a locked screen), a playing progression *pauses* at its position and a one-shot stops. The
  microphone is released.
- When the page is visible again, the shell shows a "Resume sound" control while the engine is `suspended`.
  Resume is always an explicit tap, never automatic (there is no surprise sound on return). Pressing it resumes
  the context and continues a paused progression from where it stopped. A reload is never needed (MANUAL_TESTS
  A10). The interruption e2e test in `tests/e2e/layout.spec.ts` simulates this with `AudioContext.suspend()`.

### 3. Threshold for calling a transition ambiguous
Some transitions cannot be described in one direction honestly. Examples: two nearly equal finger assignments,
or a chord whose identification is itself ambiguous (Dsus2 = Asus4/D, ADR 0002). The rule:
- Below the threshold (a clear best reading), the tile and the Practice sheet show the usual hedged descriptor
  ("may feel like it settles").
- At or above it, they show neutral wording without a direction, and the "Also heard as …" note, instead of
  choosing one reading. Musical correctness comes before a tidy label (AGENTS.md priority order).
- The threshold is a named constant next to the descriptor logic in src/domain, with unit tests. It is not
  duplicated in the UI.

### 4. Shared-notes chip on every neighbor tile
docs/UX.md asks tiles to show what stays and what changes. The review found that the "keeps N notes" chip
appeared only when the `common-tone` category applied (≥ 2 shared pitch classes plus an anchored hand, ADR 0003).
As a result, tiles that kept one note, or kept notes after a bigger hand move, said nothing about shared sound.
- Every tile shows the shared pitch-class count as a text chip ("keeps 1 note", "keeps 3 notes", or "no shared
  notes"). It comes from `suggestion.sharedPitchClasses` and is part of the tile's accessible name.
- The `common-tone` *category* keeps its stricter ADR 0003 meaning for ranking and discovery markers. The chip is
  a fact about the sound, the category is a judgement about the hand, and the two are deliberately separate.

### 5. Layout: the bottom navigation never covers content
At 390 × 664 (iPhone 14 in Playwright WebKit, browser chrome subtracted), the sticky bottom navigation overlapped
the string-audition row. axe reported this as a real `target-size` violation (see
docs/testing/MANUAL_TESTS.md, "Resolved: mobile-webkit axe failures"). The shell now reserves the navigation's
height, so focused or scrolled-to content never sits under it. Also:
- the page never scrolls sideways at 320 px or more, and still does not at 320 × 256 or 400 × 300, the
  WCAG 1.4.10 reflow sizes for short landscape windows;
- every `[data-handedness]` element follows the Left hand setting, the sequence strip included;
- a Stop control is always in the viewport while something plays, even after the learner scrolls down to a
  tile's Compare button.
These are locked in by `tests/e2e/layout.spec.ts`.

## Consequences
- Some taps that could have made sound (a tile before "Enable sound") are silent. "Enable sound" stays visible
  until audio runs, so the next step is always clear.
- A learner returning from a phone call must tap once to continue. This is deliberate.
- Tile accessible names are one chip longer.
- Layout regressions in the shell now fail e2e on all three projects, not only in the axe scan.

## Open questions
- The value of the ambiguity threshold (section 3): check with a player on real transitions (MANUAL_TESTS G3).
- Should "Resume sound" also appear inside an open Practice sheet, or should Practice simply restart its step?
- "no shared notes" wording: validate with beginners (MANUAL_TESTS section 3).
